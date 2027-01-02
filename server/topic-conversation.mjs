import {currentDecisions} from './reconciliation.mjs';
import {buildStationRegistry} from './stations.mjs';
import {describePath} from './structural-memory.mjs';
import { sharedContext } from './connections.mjs';
import { memoryCandidates } from './memory.mjs';
import { randomUUID } from 'node:crypto';
import { db } from './db.mjs';
import { interpretTopicMessage, structurePaths } from './ai.mjs';
import { loadProjectContext,selectProjectContext } from './project-context.mjs';
import { scopedNodes,validateTopicPlan } from './topic-conversation-policy.mjs';
const parse=value=>typeof value==='string'?JSON.parse(value):value;
const tick=old=>new Date(Math.max(Date.now(),Date.parse(old||'')+1||0)).toISOString();
const conflict=()=>Object.assign(new Error('O assunto mudou desde esta conversa. Envie o pedido novamente para considerar a versão atual.'),{status:409});
export async function loadTopicConversation(projectId,nodeId,database=db()){
  const [allNodes]=await database.execute('SELECT id,parent_id,title FROM structure_nodes WHERE project_id=? AND archived=0',[projectId]);
  const topic=allNodes.find(n=>n.id===nodeId);if(!topic)throw new Error('Tópico indisponível.');
  const nodes=scopedNodes(allNodes,nodeId),ids=nodes.map(n=>n.id);
  const [items]=await database.execute(`SELECT items.*,(SELECT e.equipment FROM equipment_items e WHERE e.project_id=items.project_id AND e.item_id=items.id) AS equipment FROM items WHERE project_id=? AND node_id IN (${ids.map(()=>'?').join(',')}) ORDER BY id`,[projectId,...ids]);
  const [summaries]=await database.execute('SELECT state_json,generated_at FROM topic_summaries WHERE project_id=? AND state_json IS NOT NULL ORDER BY generated_at DESC',[projectId]);
  const [boundaries]=await database.execute('SELECT * FROM item_memory_boundaries WHERE project_id=?',[projectId]);
  const memories=new Map();for(const row of summaries){let bullets;try{bullets=parse(row.state_json);}catch{continue;}if(!Array.isArray(bullets))continue;for(const b of bullets)if(!memories.has(b.item_id))memories.set(b.item_id,{at:row.generated_at,text:[b.text,...(b.locations||[]).map(l=>`${l.name}: ${l.text}`)].filter(Boolean).join('\n')});}
  const [dates]=await database.execute('SELECT item_id,fact_date,item_updated_at FROM item_fact_dates WHERE project_id=?',[projectId]);
  const byDate=new Map(dates.map(d=>[d.item_id,d]));
  const byBoundary=new Map(boundaries.map(b=>[b.item_id,b]));
  for(const item of items){item.previous_fact_date=byDate.get(item.id)?.item_updated_at===item.updated_at?byDate.get(item.id).fact_date:'';const memory=memories.get(item.id),boundary=byBoundary.get(item.id);item.consolidated_text=memory && memory.at>item.updated_at && (!boundary||memory.at>boundary.cutoff_at)
      ?memory.text:item.summary;}
  // Resolve ancestors before discarding other branches. Only scoped IDs are editable.
  const paths=new Map(structurePaths(allNodes).map(n=>[n.id,n.path]));
  const decisions=await currentDecisions(database,projectId,items,paths);
  const sources=new Map(decisions.flatMap(d=>d.sources.map(s=>[s.id,{primary:d.sources[0].id,title:d.title,summary:d.summary}])));
  for(const item of items)item.report_memory=sources.get(item.id);
  const registry=buildStationRegistry(allNodes);
  const scoped=nodes.map(n=>({...n,path:paths.get(n.id),context:describePath(paths.get(n.id),registry)}));
  return {topic:scoped.find(n=>n.id===nodeId),nodes:scoped,items,registry};
}
async function invalidateTopicMemories(sql,projectId,nodeIds,presentationNode=''){
  const [nodes]=await sql.execute('SELECT id,parent_id FROM structure_nodes WHERE project_id=?',[projectId]);
  const byId=new Map(nodes.map(n=>[n.id,n])),ids=new Set(nodeIds);
  if(presentationNode)for(const node of scopedNodes(nodes,presentationNode))ids.add(node.id);
  for(const id of [...ids]){let parent=byId.get(id)?.parent_id;const seen=new Set();while(parent&&!seen.has(parent)){seen.add(parent);ids.add(parent);parent=byId.get(parent)?.parent_id;}}
  if(ids.size)await sql.execute(`UPDATE topic_summaries SET revision=?,analysis_status='pending' WHERE project_id=? AND node_id IN (${[...ids].map(()=>'?').join(',')})`,[randomUUID(),projectId,...ids]);
}
export async function applyTopicPlan(sql,source,snapshot,rawPlan){
  const projectId=source.project_id;
  await sql.execute('SELECT id FROM projects WHERE id=? FOR UPDATE',[projectId]);
  const [[job]]=await sql.execute('SELECT state FROM topic_messages WHERE source_id=? AND project_id=? FOR UPDATE',[source.id,projectId]);
  if(!job||!['pending','failed'].includes(job.state))return false;
  // Recheck additions under the project lock, including concurrent messages.
  let plan=validateTopicPlan(rawPlan,snapshot.items,snapshot.nodes,source.body,snapshot.registry);
  if(plan.patches.some(p=>!p.item_id)){
    const targets=[...new Set(plan.patches.filter(p=>!p.item_id).map(p=>p.node_id))];
    const [fresh]=await sql.execute(`SELECT id,node_id,title,summary,location,discipline FROM items WHERE project_id=? AND node_id IN (${targets.map(()=>'?').join(',')}) FOR UPDATE`,[projectId,...targets]);
    const current=new Map(snapshot.items.map(i=>[i.id,i]));
    for(const row of fresh)current.set(row.id,{...current.get(row.id),...row});
    plan=validateTopicPlan(rawPlan,[...current.values()],snapshot.nodes,source.body,snapshot.registry);
  }
  const beforeMap=new Map(snapshot.items.map(i=>[i.id,i])),changes=[];
  for(const patch of plan.patches){
    if(patch.item_id){const [[fresh]]=await sql.execute('SELECT * FROM items WHERE id=? AND project_id=? FOR UPDATE',[patch.item_id,projectId]);if(!fresh||fresh.updated_at!==beforeMap.get(patch.item_id)?.updated_at)throw conflict();}
    const [[node]]=await sql.execute('SELECT id FROM structure_nodes WHERE id=? AND project_id=? AND archived=0',[patch.node_id,projectId]);if(!node)throw conflict();
  }
  for(const patch of plan.patches){
    const before=patch.item_id?beforeMap.get(patch.item_id):null,id=patch.item_id||randomUUID(),stamp=tick(before?.updated_at);
    const fields=['summary','location','discipline','supplier','responsible','status','due_date','attention'];
    if(before&&(!patch.fact_date||patch.fact_date===before.previous_fact_date)&&fields.every(f=>f==='attention'?Boolean(before[f])===patch[f]:String(before[f]||'')===patch[f]))continue;
    if(before){
      await sql.execute(`UPDATE items SET ${fields.map(f=>`${f}=?`).join(',')},latest_source_id=?,updated_at=? WHERE id=? AND project_id=?`,[...fields.map(f=>f==='attention'?Number(patch[f]):patch[f]),source.id,stamp,id,projectId]);
    }else{
      await sql.execute(`INSERT INTO items (id,project_id,node_id,title,${fields.join(',')},confidence,latest_source_id,created_at,updated_at) VALUES (${Array(16).fill('?').join(',')})`,[id,projectId,patch.node_id,patch.title,...fields.map(f=>f==='attention'?Number(patch[f]):patch[f]),plan.confidence,source.id,stamp,stamp]);
    }
    await sql.execute('INSERT INTO item_updates (id,item_id,source_id,author_id,summary,evidence,previous_status,new_status,created_at) VALUES (?,?,?,?,?,?,?,?,?)',[randomUUID(),id,source.id,source.author_id,patch.summary,source.body.slice(0,2000),before?.status||null,patch.status,stamp]);
    await sql.execute('INSERT INTO item_memory_boundaries (item_id,project_id,cutoff_at,canonical_text,source_id) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE cutoff_at=VALUES(cutoff_at),canonical_text=VALUES(canonical_text),source_id=VALUES(source_id)',[id,projectId,stamp,patch.summary,source.id]);
    // User assertion is current, but its reception date is not a fabricated fact date.
    await sql.execute('INSERT INTO item_fact_dates (item_id,project_id,fact_date,item_updated_at) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE fact_date=VALUES(fact_date),item_updated_at=VALUES(item_updated_at)',[id,projectId,patch.fact_date||before?.previous_fact_date||'',stamp]);
    changes.push({id,title:before?.title||patch.title,before,after:patch,applied_at:stamp});
  }
  let presentation=null;
  if(plan.style!=='unchanged'){
    const [[old]]=await sql.execute('SELECT style,updated_at FROM topic_presentation WHERE node_id=? AND project_id=? FOR UPDATE',[source.target_node_id,projectId]);
    // A stale organization response must not overwrite another user's preference.
    if((old?.updated_at||'')!==(snapshot.presentation?.updated_at||''))throw conflict();
    const at=tick(old?.updated_at);presentation={before:old||null,after:plan.style,applied_at:at};
    await sql.execute('INSERT INTO topic_presentation (node_id,project_id,style,updated_at) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE style=VALUES(style),updated_at=VALUES(updated_at)',[source.target_node_id,projectId,plan.style,at]);
  }
  if(changes.length||presentation)await invalidateTopicMemories(sql,projectId,plan.patches.map(p=>p.node_id),presentation?source.target_node_id:'');
  const state=plan.intent==='clarify'?'clarify':changes.length||presentation?'applied':'unchanged';
  await sql.execute('UPDATE topic_messages SET state=?,message=?,question=?,changes_json=? WHERE source_id=? AND project_id=?',[state,plan.message,plan.question,JSON.stringify({items:changes,presentation}),source.id,projectId]);
  await sql.execute("UPDATE sources SET analysis_status='completed',analysis_error=NULL WHERE id=? AND project_id=?",[source.id,projectId]);
  return state==='applied';
}
export async function processTopicConversation(source){
  try{
    const snapshot=await loadTopicConversation(source.project_id,source.target_node_id);
    const [[presentation]]=await db().execute('SELECT style,updated_at FROM topic_presentation WHERE node_id=? AND project_id=?',[source.target_node_id,source.project_id]);snapshot.presentation=presentation||null;
    const [previous]=await db().execute("SELECT s.body,m.question,m.message,m.state FROM topic_messages m JOIN sources s ON s.id=m.source_id WHERE m.project_id=? AND m.node_id=? AND s.author_id=? AND m.source_id<>? AND m.state IN ('clarify','applied','unchanged') ORDER BY m.created_at DESC LIMIT 3",[source.project_id,source.target_node_id,source.author_id,source.id]);
    const context=selectProjectContext(await loadProjectContext(source.project_id),[snapshot.topic.path,source.body].join("\n"),8000);
    // Keep the full authorized snapshot for validation even when the LLM sees a shortlist.
    const ranked=await memoryCandidates(source.project_id,snapshot.items,snapshot.topic.path+' '+source.body,new Map(snapshot.nodes.map(n=>[n.id,n.path])));
    const payload={shared_updates:await sharedContext(db(),source.project_id,source.target_node_id),message:source.body,likely_item_ids:ranked.slice(0,8).map(i=>i.id),topic:snapshot.topic,nodes:snapshot.nodes,items:snapshot.items.map(({id,node_id,title,summary,equipment,report_memory,consolidated_text,previous_fact_date,location,discipline,supplier,responsible,status,due_date,attention})=>({id,node_id,title,summary,equipment,report_memory,consolidated_text,previous_fact_date,location,discipline,supplier,responsible,status,due_date,attention:Boolean(attention)})),previous:previous.reverse(),context};
    const plan=Buffer.byteLength(JSON.stringify(payload))>180000?{intent:'clarify',confidence:1,message:'Este tópico reúne muitas informações.',question:'Pode enviar o pedido no subtópico correspondente para limitar a revisão?',style:'unchanged',patches:[]}:await interpretTopicMessage(payload);
    const sql=await db().getConnection();let applied;
    try{await sql.beginTransaction();applied=await applyTopicPlan(sql,source,snapshot,plan);await sql.commit();}catch(error){await sql.rollback();throw error;}finally{sql.release();}
    return {status:'completed',applied};
  }catch(error){
    const message=error.status===409?error.message:'Não foi possível interpretar esta mensagem. Tente novamente indicando o assunto e a mudança desejada.';
    await db().execute("UPDATE topic_messages SET state='failed',message=? WHERE source_id=? AND project_id=? AND state='pending'",[message,source.id,source.project_id]);
    await db().execute("UPDATE sources SET analysis_status='failed',analysis_error=? WHERE id=? AND project_id=? AND analysis_status<>'completed'",[message,source.id,source.project_id]);
    console.warn('topic_conversation_failed',error.status||error.name||'Error');return {status:'failed',applied:false};
  }
}
export async function undoTopicMessage(sql,projectId,sourceId,userId){
  await sql.execute('SELECT id FROM projects WHERE id=? FOR UPDATE',[projectId]);
  const [[job]]=await sql.execute('SELECT * FROM topic_messages WHERE source_id=? AND project_id=? FOR UPDATE',[sourceId,projectId]);
  if(!job||job.state!=='applied')throw conflict();
  const changes=parse(job.changes_json);
  if(changes.items.some(c=>!c.before))throw Object.assign(new Error('Este envio criou assuntos novos. Envie uma correção específica para ajustar essas informações.'),{status:409});
  for(const change of changes.items){const [[current]]=await sql.execute('SELECT updated_at FROM items WHERE id=? AND project_id=? FOR UPDATE',[change.id,projectId]);if(current?.updated_at!==change.applied_at)throw conflict();}
  if(changes.presentation){const [[current]]=await sql.execute('SELECT updated_at FROM topic_presentation WHERE node_id=? AND project_id=? FOR UPDATE',[job.node_id,projectId]);if(current?.updated_at!==changes.presentation.applied_at)throw conflict();}
  for(const change of changes.items){
    const old=change.before,stamp=tick(change.applied_at),fields=['summary','location','discipline','supplier','responsible','status','due_date','attention','latest_source_id'];
    await sql.execute(`UPDATE items SET ${fields.map(f=>`${f}=?`).join(',')},updated_at=? WHERE id=? AND project_id=?`,[...fields.map(f=>old[f]),stamp,change.id,projectId]);
    await sql.execute('INSERT INTO item_updates (id,item_id,source_id,author_id,summary,evidence,previous_status,new_status,created_at) VALUES (?,?,?,?,?,?,?,?,?)',[randomUUID(),change.id,sourceId,userId,old.consolidated_text||old.summary,'Correção desfeita pelo usuário; memória anterior restaurada.',change.after.status,old.status,stamp]);
    await sql.execute('UPDATE item_memory_boundaries SET cutoff_at=?,canonical_text=?,source_id=? WHERE item_id=? AND project_id=?',[stamp,old.consolidated_text||old.summary,sourceId,change.id,projectId]);
    await sql.execute('UPDATE item_fact_dates SET fact_date=?,item_updated_at=? WHERE item_id=? AND project_id=?',[old.previous_fact_date||'',stamp,change.id,projectId]);
  }
  if(changes.presentation){const old=changes.presentation.before;await sql.execute('INSERT INTO topic_presentation (node_id,project_id,style,updated_at) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE style=VALUES(style),updated_at=VALUES(updated_at)',[job.node_id,projectId,old?.style||'inherit',tick(changes.presentation.applied_at)]);}
  await invalidateTopicMemories(sql,projectId,changes.items.map(c=>c.before.node_id),changes.presentation?job.node_id:'');
  await sql.execute("UPDATE topic_messages SET state='undone',undone_at=?,undone_by=? WHERE source_id=? AND project_id=?",[tick(),userId,sourceId,projectId]);
}

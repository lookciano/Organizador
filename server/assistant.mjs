import { randomUUID } from 'node:crypto';
import { interpretTopicMessage } from './ai.mjs';
import { loadProjectContext, selectProjectContext } from './project-context.mjs';
import { db } from './db.mjs';
import { conflict, sharedContext, transaction } from './connections.mjs';
import { applyTopicPlan, loadTopicConversation } from './topic-conversation.mjs';
import { validateTopicPlan } from './topic-conversation-policy.mjs';
import { differentEquipment, normalized } from './ingestion-policy.mjs';

const previews=new Map();
const active=new Set();
const fields=['summary','status','due_date','responsible','supplier','attention','location','discipline'];

export function weekdayDeadline(message,today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'}).format(new Date())){
  const text=normalized(message);
  const match=text.match(/^(?:corrija|altere|mude|ajuste|atualize|defina|troque) (?:o )?prazo (?:para |pra )?(?:a )?(segunda|terca|quarta|quinta|sexta|sabado|domingo)(?: feira)?$/);
  if(!match)return '';
  const date=new Date(today+'T12:00:00Z');
  const day=['domingo','segunda','terca','quarta','quinta','sexta','sabado'].indexOf(match[1]);
  date.setUTCDate(date.getUTCDate()+((day-date.getUTCDay()+7)%7||7));
  return date.toISOString().slice(0,10);
}

async function preview(project,user,{nodeId,itemId,message}){
  if(typeof nodeId!=='string'||typeof itemId!=='string'||typeof message!=='string'||!message.trim()||message.length>4000)conflict('Selecione um assunto e escreva uma atualização.');
  const [[node]]=await db().execute('SELECT id FROM structure_nodes WHERE project_id=? AND id=? AND archived=0',[project,nodeId]);
  if(!node)conflict('Tópico indisponível.');
  const {topic,items,registry}=await loadTopicConversation(project,nodeId);
  const item=items.find(i=>i.id===itemId&&i.node_id===nodeId);
  if(!item||differentEquipment(item.title,message))conflict('Confira o assunto e o código do equipamento.');
  const [[identity]]=await db().execute('SELECT equipment FROM equipment_items WHERE project_id=? AND item_id=?',[project,item.id]);
  if(identity&&differentEquipment(identity.equipment.split(' / ').at(-1),message))conflict('O código informado difere da identificação confirmada.');
  const snapshot={topic,nodes:[topic],items:[item],registry};
  const due=weekdayDeadline(message);
  const {id,node_id,title,summary,consolidated_text,previous_fact_date,status,due_date,attention,location,supplier,discipline,responsible}=item;
  const target={id,node_id,title,summary,consolidated_text,previous_fact_date,status,due_date,attention:!!attention,location,supplier,discipline,responsible,equipment:identity?.equipment,report_memory:item.report_memory};
  const references=due?[]:await sharedContext(db(),project,nodeId,item.id);
  const plan=due?{
    intent:'correct',confidence:1,message:'Prazo atualizado.',question:'',style:'unchanged',
    patches:[{item_id:item.id,node_id:nodeId,title:item.title,summary:item.summary,attention:!!item.attention,
      status:item.status,location:item.location||'',supplier:item.supplier||'',responsible:item.responsible||'',discipline:item.discipline||'',due_date:due}]
  }:await interpretTopicMessage({message,topic,nodes:[topic],items:[target],likely_item_ids:[item.id],previous:[],
    context:selectProjectContext(await loadProjectContext(project),[topic.path,title,message].join(' '),8000),shared_updates:references});
  const validated=validateTopicPlan(plan,[item],[topic],message,registry);
  const patch=validated.patches[0];
  if(validated.style!=='unchanged'||validated.patches.length!==1||patch.item_id!==item.id)
    conflict(validated.question||'Nenhuma alteração segura para este assunto. Especifique a mudança.');
  const changes=fields.map(field=>({field,before:field==='attention'?!!item[field]:item[field]||'',after:patch[field]}))
    .filter(change=>change.before!==change.after);
  if(!changes.length)conflict('A informação já consta no assunto.');
  const token=randomUUID();
  for(const [key,p] of previews)if(p.expires<Date.now()||p.user===user&&p.project===project)previews.delete(key);
  if(previews.size>=100)conflict('Há muitas prévias em andamento. Tente mais tarde.');
  previews.set(token,{project,user,message,plan,snapshot,references:due?null:references,equipment:identity?.equipment,expires:Date.now()+300000});
  return {token,changes,path:topic.path,title:item.title};
}

async function confirm(project,user,token){
  const entry=previews.get(token);
  if(!entry||entry.user!==user||entry.project!==project||entry.expires<Date.now())conflict('Prévia expirada. Gere outra antes de confirmar.');
  previews.delete(token);
  const {message,plan,snapshot}=entry;
  const {topic}=snapshot;
  const id=randomUUID(), stamp=new Date().toISOString();
  await transaction(db(),async sql=>{
    await sql.execute('SELECT id FROM projects WHERE id=? FOR UPDATE',[project]);
    const [[identity]]=await sql.execute('SELECT equipment FROM equipment_items WHERE project_id=? AND item_id=? FOR UPDATE',[project,snapshot.items[0].id]);
    if(identity?.equipment!==entry.equipment)conflict('A identificação mudou. Gere outra prévia.');
    if(entry.references&&JSON.stringify(await sharedContext(sql,project,topic.id,snapshot.items[0].id))!==JSON.stringify(entry.references))
      conflict('As referências compartilhadas mudaram. Gere outra prévia.');
    const fresh=await loadTopicConversation(project,topic.id,sql);
    if(fresh.topic.path!==topic.path||!fresh.items.some(i=>i.id===snapshot.items[0].id&&i.node_id===topic.id&&i.title===snapshot.items[0].title))conflict('O tópico mudou. Gere outra prévia.');
    await sql.execute('INSERT INTO sources (id,project_id,author_id,title,kind,body,analysis_status,created_at) VALUES (?,?,?,?,?,?,?,?)',
      [id,project,user,('Assistente · '+topic.title).slice(0,255),'topic_note',message,'pending',stamp]);
    await sql.execute('INSERT INTO source_targets (source_id,project_id,node_id) VALUES (?,?,?)',[id,project,topic.id]);
    await sql.execute('INSERT INTO topic_messages (source_id,project_id,node_id,state,message,question,changes_json,created_at) VALUES (?,?,?,?,?,?,?,?)',[id,project,topic.id,'pending','','','{}',stamp]);
    const applied=await applyTopicPlan(sql,{id,project_id:project,author_id:user,target_node_id:topic.id,body:message},snapshot,plan);
    if(!applied)conflict('Nenhuma alteração aplicada.');
  });
  return {id};
}

export function registerAssistant(app,auth,member,run,refresh){
  const base='/api/projects/:projectId/assistant';
  app.post(base+'/preview',auth,member,run(async(req,res)=>{
    const user=req.user.id;
    if(active.has(user)||active.size>=3)conflict('Aguarde a análise em andamento.');
    active.add(user);
    try { res.set('Cache-Control','no-store').json(await preview(req.params.projectId,user,req.body||{})); }
    finally {active.delete(user);}
  }));
  app.post(base+'/confirm',auth,member,run(async(req,res)=>{
    const result=await confirm(req.params.projectId,req.user.id,req.body?.token);
    refresh(req.params.projectId);
    res.json(result);
  }));
  app.get(base+'/changes',auth,member,run(async(req,res)=>{
    const project=req.params.projectId;
    const [[meeting]]=await db().execute(`SELECT title,created_at FROM sources WHERE project_id=? AND kind<>'topic_note' AND (LOWER(title) LIKE '%reunião%' OR LOWER(title) LIKE '%reuniao%') ORDER BY created_at DESC LIMIT 1`,[project]);
    if(!meeting)return res.json({meeting:null,rows:[]});
    const [rows]=await db().execute(`SELECT i.id,i.title,u.summary,u.created_at FROM item_updates u JOIN items i ON i.id=u.item_id
      JOIN structure_nodes n ON n.id=i.node_id AND n.project_id=i.project_id AND n.archived=0
      WHERE i.project_id=? AND u.created_at>? ORDER BY u.created_at DESC LIMIT 51`,[project,meeting.created_at]);
    res.json({meeting,rows:rows.slice(0,50),limited:rows.length>50});
  }));
}

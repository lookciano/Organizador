import {randomUUID,createHash} from 'node:crypto';
import {conflict,transaction} from './connections.mjs';
import {buildStationRegistry} from './stations.mjs';
import {structurePaths,contextCheck} from './structural-memory.mjs';
import {reportStation} from './report-stations.mjs';
import {relatedSubject,stages,auditFacts,stableTitle,dependencyWarnings} from './subject-identity.mjs';

export function fingerprint(item,path){
  return createHash('sha256').update(JSON.stringify([item.id,item.updated_at,item.node_id,path,item.title,item.location,item.equipment||''])).digest('hex');
}
export async function currentDecisions(db,project,items,paths){
  const [rows]=await db.execute('SELECT id,payload FROM report_decisions WHERE project_id=? AND undone_at IS NULL ORDER BY created_at DESC',[project]);
  const versions=new Map(items.filter(i=>paths.has(i.node_id)||!i.node_id).map(i=>[i.id,fingerprint(i,paths.get(i.node_id))]));
  const used=new Set(),result=[];
  for(const row of rows){
    const data=JSON.parse(row.payload);
    if(data.sources.every(s=>versions.get(s.id)===s.version&&!used.has(s.id))){
      data.sources.forEach(s=>used.add(s.id));
      result.push({id:row.id,...data});
    }
  }
  return result;
}
async function snapshot(sql,project,lock=false){
  const [nodes]=await sql.execute('SELECT id,parent_id,title FROM structure_nodes WHERE project_id=? AND archived=0'+(lock?' FOR UPDATE':''),[project]);
  const paths=new Map(structurePaths(nodes).map(n=>[n.id,n.path]));
  const [rows]=await sql.execute('SELECT i.id,i.title,i.node_id,i.summary,i.updated_at,i.location,i.status,i.due_date,e.equipment FROM items i LEFT JOIN equipment_items e ON e.project_id=i.project_id AND e.item_id=i.id WHERE i.project_id=? ORDER BY i.id'+(lock?' FOR UPDATE':''),[project]);
  return {paths,nodes,items:rows.filter(i=>!i.node_id||paths.has(i.node_id))};
}
export async function inspectReport(sql,project){
  const {paths,nodes,items}=await snapshot(sql,project);
  const registry=buildStationRegistry(nodes);
  const active=await currentDecisions(sql,project,items,paths);
  const done=new Set(active.flatMap(d=>d.sources.map(s=>s.id)));
  const groups=new Map(),reviews=[];
  const dependencies=dependencyWarnings(items,i=>{
    const site=reportStation({node_path:paths.get(i.node_id),location:i.location},registry);
    return !site.warning&&site.names.length===1?site.names[0]:'';
  });
  const counts={withoutBox:0,location:0,chronology:0,connections:0};
  let total=0;
  for(let offset=0;offset<items.length;offset+=40){
    const batch=items.slice(offset,offset+40);
    const [rows]=await sql.execute(`SELECT u.item_id,u.summary,u.evidence,u.created_at FROM item_updates u JOIN items i ON i.id=u.item_id WHERE i.project_id=? AND u.item_id IN (${batch.map(()=>'?').join(',')}) ORDER BY u.created_at DESC,u.id`,[project,...batch.map(i=>i.id)]);
    total+=rows.length;
    for(const item of batch){
      if(done.has(item.id))continue;
      const history=rows.filter(h=>h.item_id===item.id);
      const path=paths.get(item.node_id);
      const site=reportStation({node_path:path,location:item.location},registry);
      const warning=site.warning||contextCheck({path},registry,item,null,item.summary).warning;
      const reasons=auditFacts(item,history);
      if(dependencies.has(item.id))reasons.unshift(dependencies.get(item.id));
      if(warning)reasons.unshift(warning);
      if(!path){reasons.push('Sem caixa definida.');counts.withoutBox++;}
      if(warning)counts.location++;
      if(reasons.some(r=>/histórico|prazo|previsão|etapa|solução mudou/i.test(r)))counts.chronology++;
      const entry={id:item.id,suggestedTitle:stableTitle(item.title),version:fingerprint(item,path),path:path||'Sem caixa',reasons,stages:stages(item.summary),related:[],count:history.length,
        previous:history.find(h=>h.summary!==item.summary)?.summary?.slice(0,450)};
      reviews.push(entry);
      if(site.warning||site.names.length>1||!path)continue;
      const key=site.names[0]||'box:'+item.node_id;
      const group=groups.get(key)||[];
      for(const other of group){
        if(!relatedSubject(item,other.item))continue;
        if(entry.related.length<5)entry.related.push(other.item.id);
        if(other.entry.related.length<5)other.entry.related.push(item.id);
      }
      group.push({item,entry});
      groups.set(key,group);
    }
  }
  counts.connections=reviews.filter(r=>r.related.length).length;
  const flagged=reviews.filter(r=>r.reasons.length||r.related.length).sort((a,b)=>b.related.length-a.related.length);
  const others=reviews.filter(r=>!r.reasons.length&&!r.related.length).map(({previous,...entry})=>entry);
  return {total,counts,checked:items.length,reviews:flagged,others};
}
async function checkedSources(sql,project,sources,lock){
  if(!Array.isArray(sources)||sources.length<1||sources.length>6||sources.some(s=>typeof s?.id!=='string'||typeof s.version!=='string')||new Set(sources.map(s=>s?.id)).size!==sources.length)
    conflict('Confira as fichas selecionadas.');
  const {items,paths,nodes}=await snapshot(sql,project,lock);
  const active=await currentDecisions(sql,project,items,paths);
  const records=sources.map(s=>{
    const item=items.find(i=>i.id===s?.id);
    if(!item||fingerprint(item,paths.get(item.node_id))!==s.version||active.some(d=>d.sources.some(x=>x.id===s.id)))
      conflict('A ficha ou a estrutura mudou. Repita a análise.');
    return item;
  });
  if(records.length>1){
    const registry=buildStationRegistry(nodes);
    const sites=records.map(i=>reportStation({node_path:paths.get(i.node_id),location:i.location},registry));
    const mismatch=sites.some((site,i)=>site.warning||site.names.length>1||
      site.names[0]!==sites[0].names[0]||(!site.names.length&&(!records[i].node_id||records[i].node_id!==records[0].node_id)));
    // Comparing every pair prevents a generic middle record bridging two distinct assets.
    if(mismatch||records.some((a,i)=>records.slice(i+1).some(b=>!relatedSubject(a,b))))
      conflict('Confira a identidade e o local das fichas.');
  }
  return {records,paths};
}

export async function previewSources(sql,project,sources){
  const {records,paths}=await checkedSources(sql,project,sources,false);
  const [dates]=await sql.execute(`SELECT item_id,fact_date,item_updated_at FROM item_fact_dates
    WHERE project_id=? AND item_id IN (${records.map(()=>'?').join(',')})`,[project,...records.map(i=>i.id)]);
  return records.map(item=>({
    caminho:paths.get(item.node_id)||'Sem caixa',local:item.location,equipamento:item.equipment,
    assunto:item.title,texto:item.summary.slice(0,4000),situacao:item.status,prazo:item.due_date,
    fato:dates.find(d=>d.item_id===item.id&&d.item_updated_at===item.updated_at)?.fact_date||''
  }));
}

export function decide(db,project,user,body){
  return transaction(db,async sql=>{
    await sql.execute('SELECT id FROM projects WHERE id=? FOR UPDATE',[project]);
    if(typeof body?.undo==="string"&&body.undo){
      const [result]=await sql.execute('UPDATE report_decisions SET undone_at=?,undone_by=? WHERE id=? AND project_id=? AND undone_at IS NULL',[new Date().toISOString(),user,body.undo,project]);
      if(!result.affectedRows)conflict('A decisão já mudou.');
      return {ok:true};
    }
    const {sources,title,summary}=body||{};
    if(typeof title!=='string'||!title.trim()||title.length>255||typeof summary!=='string'||!summary.trim()||summary.length>1000)
      conflict('Confira o título e a situação.');
    await checkedSources(sql,project,sources,true);
    const payload={sources:sources.map(({id,version})=>({id,version})),title:title.trim(),summary:summary.trim()};
    await sql.execute('INSERT INTO report_decisions (id,project_id,author_id,payload,created_at) VALUES (?,?,?,?,?)',[randomUUID(),project,user,JSON.stringify(payload),new Date().toISOString()]);
    return {ok:true};
  });
}

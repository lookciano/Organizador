import { normalized } from './ingestion-policy.mjs';

export function conflict(message) {
  throw Object.assign(new Error(message), {status:409});
}

export async function transaction(database, work) {
  const sql=await database.getConnection();
  try {
    await sql.beginTransaction();
    const result=await work(sql);
    await sql.commit();
    return result;
  } catch(error) {
    await sql.rollback();
    throw error;
  } finally { sql.release(); }
}

export function equipmentKey(site,tag) {
  if(typeof site!=='string'||typeof tag!=='string')conflict('Local ou código inválido.');
  const place=normalized(site), code=normalized(tag).replaceAll(' ','');
  if (!place || !code || place.length>160 || code.length>40) conflict('Informe o local e a identificação do equipamento.');
  return place+' / '+code.toUpperCase();
}

export function reaches(edges,start,end) {
  const seen=new Set(), stack=[start];
  while(stack.length) {
    const current=stack.pop();
    if(current===end)return true;
    if(seen.has(current))continue;
    seen.add(current);
    for(const edge of edges)if(edge.origin_id===current)stack.push(edge.target_id);
  }
  return false;
}

export async function connect(sql,project,user,input) {
  const {action,origin,target,version,kind}=input;
  const single=['identify','detach'].includes(action);
  if(typeof origin!=='string'||(!single&&(typeof target!=='string'||origin===target)))conflict('Selecione assuntos diferentes.');
  await sql.execute('SELECT id FROM projects WHERE id=? FOR UPDATE',[project]);
  const [rows]=await sql.execute(`SELECT i.id,i.updated_at,i.title,i.summary,i.status,i.due_date
    FROM items i JOIN structure_nodes n ON n.project_id=i.project_id AND n.id=i.node_id
    WHERE i.project_id=? AND i.id IN (?,?) AND n.archived=0 FOR UPDATE`,[project,origin,single?origin:target]);
  const item=rows.find(i=>i.id===origin);
  if(rows.length!==(single?1:2)||!item||item.updated_at!==version)conflict('Assunto indisponível ou alterado. Atualize a página.');
  if(single){
    const [[existing]]=await sql.execute('SELECT equipment FROM equipment_items WHERE project_id=? AND item_id=? FOR UPDATE',[project,origin]);
    if((existing?.equipment||'')!==input.previous)conflict('Identificação alterada. Recarregue o projeto.');
    if(action==='detach')await sql.execute('DELETE FROM equipment_items WHERE project_id=? AND item_id=?',[project,origin]);
    else {
      const key=equipmentKey(input.site,input.tag);
      await sql.execute('INSERT INTO equipment_items (project_id,item_id,equipment) VALUES (?,?,?) ON DUPLICATE KEY UPDATE equipment=VALUES(equipment)',[project,origin,key]);
    }
    return;
  }
  const ids=[project,origin,target];
  if(action==='link'&&['dependency','related'].includes(kind)){
    const [links]=await sql.execute('SELECT origin_id,target_id,kind FROM item_links WHERE project_id=? FOR UPDATE',[project]);
    if(links.some(e=>e.origin_id===origin&&e.target_id===target))conflict('Este vínculo já existe.');
    if(kind==='dependency'&&reaches(links.filter(e=>e.kind==='dependency'),target,origin))conflict('Esta dependência criaria um ciclo.');
    await sql.execute('INSERT INTO item_links (project_id,origin_id,target_id,kind) VALUES (?,?,?,?)',[...ids,kind]);
    return;
  }
  const [[edge]]=await sql.execute('SELECT shared_at FROM item_links WHERE project_id=? AND origin_id=? AND target_id=? FOR UPDATE',ids);
  if(!edge||edge.shared_at!==input.previous)conflict('O vínculo mudou. Atualize o projeto.');
  if(action==='unlink')await sql.execute('DELETE FROM item_links WHERE project_id=? AND origin_id=? AND target_id=?',ids);
  else if(action==='share'){
    const {title,summary,status,due_date}=item;
    await sql.execute('UPDATE item_links SET snapshot=?,shared_version=?,shared_at=?,shared_by=? WHERE project_id=? AND origin_id=? AND target_id=?',
      [JSON.stringify({title,summary,status,due_date}),version,new Date().toISOString(),user,...ids]);
  } else conflict('Ação desconhecida.');
}

// Only explicitly published snapshots can enter the interpretation context.
export async function sharedContext(sql,project,node,item=null){
  const [rows]=await sql.execute(`SELECT t.title AS destination,l.snapshot,l.shared_at,o.updated_at=l.shared_version AS current_version
    FROM item_links l JOIN items t ON t.id=l.target_id AND t.project_id=l.project_id
    JOIN items o ON o.id=l.origin_id AND o.project_id=l.project_id
    JOIN structure_nodes n ON n.id=o.node_id AND n.project_id=o.project_id AND n.archived=0
    WHERE l.project_id=? AND t.node_id=? AND (? IS NULL OR t.id=?) AND l.snapshot IS NOT NULL AND o.updated_at=l.shared_version ORDER BY l.shared_at DESC,l.origin_id,l.target_id LIMIT 8`,[project,node,item,item]);
  return rows.map(({snapshot,...row})=>({...row,...JSON.parse(snapshot)})).filter(r=>r.current_version)
    .map(r=>({...r,summary:r.summary.slice(0,700)}));
}

import { randomUUID } from 'node:crypto';
import { structureRevision } from './structure-csv.mjs';
const error=(status,message)=>Object.assign(new Error(message),{status,structureValidation:true});
export function branchIds(nodes,id){
  const ids=new Set([id]);let changed=true;
  while(changed){changed=false;for(const n of nodes)if(ids.has(n.parent_id)&&!ids.has(n.id)){ids.add(n.id);changed=true;}}
  return ids;
}
export function planStructureEdit(existing,input,newId=randomUUID()){
  if(!input||!['create','rename','move','remove','restore'].includes(input.action))throw error(400,'Operação inválida.');
  const nodes=existing.map(n=>({...n})),byId=new Map(nodes.map(n=>[n.id,n]));
  const active=id=>{const seen=new Set();while(id){const n=byId.get(id);if(!n||n.archived||seen.has(id))return false;seen.add(id);id=n.parent_id;}return true;};
  const title=()=>{if(typeof input.title!=='string'||!input.title.trim()||input.title.trim().length>255)throw error(400,'Informe um título de até 255 caracteres.');return input.title.trim();};
  let node=input.action==='create'?undefined:byId.get(input.nodeId);
  if(input.action!=='create'&&!node)throw error(404,'Item não encontrado neste projeto.');
  if(input.action!=='create'&&input.action!=='restore'&&!active(node.id))throw error(400,'Restaure o item antes de editá-lo.');
  if(input.action==='create'||input.action==='move'){
    const parentId=input.parentId||null,beforeId=input.beforeId||null;
    if(parentId&&!active(parentId))throw error(400,'Item superior inválido.');
    if(node&&branchIds(nodes,node.id).has(parentId))throw error(400,'Não é possível mover um item para dentro dele mesmo ou de seus subitens.');
    const siblings=nodes.filter(n=>!n.archived&&n.parent_id===parentId&&n.id!==node?.id).sort((a,b)=>a.sort_order-b.sort_order||a.title.localeCompare(b.title,'pt-BR'));
    if(beforeId&&!siblings.some(n=>n.id===beforeId))throw error(400,'Posição de destino inválida.');
    if(!node){node={id:newId,parent_id:parentId,title:title(),sort_order:0,archived:0};nodes.push(node);}
    node.parent_id=parentId;
    siblings.splice(beforeId?siblings.findIndex(n=>n.id===beforeId):siblings.length,0,node);
    siblings.forEach((n,i)=>n.sort_order=i);
  }else if(input.action==='rename')node.title=title();
  else {
    if(input.action==='restore'&&!node.archived)throw error(400,'Este item já está ativo.');
    if(input.action==='restore'&&node.parent_id&&!active(node.parent_id))throw error(400,'Restaure primeiro o item superior.');
    const ids=branchIds(nodes,node.id);
    for(const n of nodes)if(ids.has(n.id))n.archived=input.action==='remove'?1:0;
  }
  return {nodes,nodeId:node.id};
}
export const readStructure=async(sql,projectId,lock=false)=>{
  const [rows]=await sql.execute(`SELECT id,parent_id,title,sort_order,archived FROM structure_nodes WHERE project_id=?${lock?' FOR UPDATE':''}`,[projectId]);return rows;
};
export async function editStructure(pool,projectId,input,{requireRevision=true}={}){
  const sql=await pool.getConnection();
  try{
    await sql.beginTransaction();
    await sql.execute('SELECT id FROM projects WHERE id=? FOR UPDATE',[projectId]);
    const previous=await readStructure(sql,projectId,true);
    if(requireRevision&&input.revision!==structureRevision(previous))throw error(409,'A estrutura foi alterada por outra pessoa. A lista será atualizada; repita sua alteração.');
    const result=planStructureEdit(previous,input),old=new Map(previous.map(n=>[n.id,n]));
    for(const n of result.nodes){
      if(!old.has(n.id))await sql.execute('INSERT INTO structure_nodes (id,project_id,parent_id,title,sort_order,archived,created_at) VALUES (?,?,?,?,?,?,?)',[n.id,projectId,n.parent_id,n.title,n.sort_order,n.archived,new Date().toISOString()]);
      else if(structureRevision([n])!==structureRevision([old.get(n.id)]))await sql.execute('UPDATE structure_nodes SET parent_id=?,title=?,sort_order=?,archived=? WHERE id=? AND project_id=?',[n.parent_id,n.title,n.sort_order,n.archived,n.id,projectId]);
    }
    await sql.commit();return {...result,revision:structureRevision(result.nodes)};
  }catch(e){await sql.rollback();throw e;}finally{sql.release();}
}

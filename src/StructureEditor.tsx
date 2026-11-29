import {useEffect,useRef,useState} from 'react';
import type {DragEvent,ReactNode} from 'react';
export type StructureNode={id:string;parent_id:string|null;title:string;sort_order:number;archived:number};
type Snapshot={nodes:StructureNode[];revision:string};
type Edit={action:'create'|'rename'|'move'|'remove';nodeId?:string;parentId?:string};
type Drop={id:string;position:'before'|'inside'|'after'};
async function request(url:string,body?:unknown):Promise<Snapshot>{
 const response=await fetch(url,{credentials:'include',...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
 const data=await response.json();if(!response.ok)throw Object.assign(new Error(data.error||'Não foi possível atualizar a estrutura.'),{status:response.status});return data;
}
function branch(nodes:StructureNode[],id:string){const ids=new Set([id]);let changed=true;while(changed){changed=false;for(const n of nodes)if(ids.has(n.parent_id||'')&&!ids.has(n.id)){ids.add(n.id);changed=true;}}return ids;}
export function StructureEditor({nodes,projectId,owner,onRefresh}:{nodes:StructureNode[];projectId:string;owner:boolean;onRefresh:(message?:string)=>Promise<void>}){
 const [snapshot,setSnapshot]=useState<Snapshot>({nodes,revision:''});
 const [expanded,setExpanded]=useState(new Set(nodes.filter(n=>!n.parent_id).map(n=>n.id)));
 const [edit,setEdit]=useState<Edit|null>(null),[title,setTitle]=useState(''),[parent,setParent]=useState(''),[before,setBefore]=useState('');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[retry,setRetry]=useState(0);
 const [dragged,setDragged]=useState(''),[drop,setDrop]=useState<Drop|null>(null);
 const working=useRef(false),sequence=useRef(0),nameRef=useRef<HTMLInputElement>(null);
 const base=`/api/projects/${projectId}/structure`;
 const signature=JSON.stringify(nodes.map(n=>[n.id,n.parent_id,n.title,n.sort_order,n.archived]));
 useEffect(()=>{let active=true;const serial=++sequence.current;request(base).then(value=>{if(active&&serial===sequence.current)setSnapshot(value);}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[base,signature,retry]);
 useEffect(()=>{if(edit?.action==='create'||edit?.action==='rename')nameRef.current?.focus();},[edit]);
 const list=snapshot.nodes,byId=new Map(list.map(n=>[n.id,n]));
 const children=(id:string|null)=>list.filter(n=>!n.archived&&n.parent_id===id).sort((a,b)=>a.sort_order-b.sort_order||a.title.localeCompare(b.title,'pt-BR'));
 const path=(id:string)=>{const parts:string[]=[],seen=new Set<string>();let n=byId.get(id);while(n&&!seen.has(n.id)){seen.add(n.id);parts.unshift(n.title);n=n.parent_id?byId.get(n.parent_id):undefined;}return parts.join(' › ');};
 const active=list.filter(n=>!n.archived);
 const blocked=edit?.nodeId?branch(list,edit.nodeId):new Set<string>();
 const destinations=active.filter(n=>!blocked.has(n.id)).sort((a,b)=>path(a.id).localeCompare(path(b.id),'pt-BR'));
 const canEdit=owner&&!busy&&Boolean(snapshot.revision);
 const open=(value:Edit)=>{setEdit(value);setTitle(value.action==='rename'?byId.get(value.nodeId||'')?.title||'':'');setParent(value.parentId??byId.get(value.nodeId||'')?.parent_id??'');setBefore('');setError('');};
 const mutate=async(payload:Record<string,unknown>,message:string)=>{
  if(working.current||!canEdit)return;working.current=true;setBusy(true);setError('');++sequence.current;
  try{const value=await request(`${base}/edit`,{...payload,revision:snapshot.revision});setSnapshot(value);setEdit(null);setNotice(message);setExpanded(previous=>{const next=new Set(previous);if(payload.parentId)next.add(String(payload.parentId));return next;});await onRefresh(message);}
  catch(e){setError(e instanceof Error?e.message:'Falha ao salvar.');if((e as {status?:number}).status===409){try{setSnapshot(await request(base));}catch{setSnapshot(previous=>({...previous,revision:''}));}}}
  finally{working.current=false;setBusy(false);setDragged('');setDrop(null);}
 };
 const target=(event:DragEvent,id:string)=>{const rect=event.currentTarget.getBoundingClientRect(),ratio=(event.clientY-rect.top)/(rect.height||1);return {id,position:ratio<0.25?'before':ratio>0.75?'after':'inside'} as Drop;};
 const accept=(id:string)=>Boolean(dragged&&canEdit&&!branch(list,dragged).has(id));
 const moveDrop=(destination:Drop)=>{
  const n=byId.get(destination.id);if(!n||!accept(n.id))return;
  const parentId=destination.position==='inside'?n.id:n.parent_id;
  const siblings=children(n.parent_id).filter(s=>s.id!==dragged);
  const beforeId=destination.position==='before'?n.id:destination.position==='after'?siblings[siblings.findIndex(s=>s.id===n.id)+1]?.id||null:null;
  void mutate({action:'move',nodeId:dragged,parentId,beforeId},'Item movido com seus subitens.');
 };
 const editor=edit&&<form className="structure-edit-form" onSubmit={event=>{event.preventDefault();void mutate({action:edit.action,nodeId:edit.nodeId,title,parentId:parent||null,beforeId:before||null},edit.action==='create'?'Item criado.':edit.action==='rename'?'Nome atualizado.':edit.action==='remove'?'Ramo excluído da estrutura ativa. Conteúdo preservado.':'Item movido com seus subitens.');}}>
  <strong>{edit.action==='create'?'Novo item':edit.action==='rename'?'Editar nome':edit.action==='move'?'Mover item':`Excluir “${byId.get(edit.nodeId||'')?.title}”?`}</strong>
  {(edit.action==='create'||edit.action==='rename')&&<label>Nome<input ref={nameRef} aria-label="Nome do item" required maxLength={255} value={title} onChange={e=>setTitle(e.target.value)} disabled={busy}/></label>}
  {(edit.action==='create'||edit.action==='move')&&<><label>Item superior<select aria-label="Item superior" value={parent} onChange={e=>{setParent(e.target.value);setBefore('');}} disabled={busy}><option value="">Nível principal</option>{destinations.map(n=><option key={n.id} value={n.id}>{path(n.id)}</option>)}</select></label><label>Posição<select aria-label="Posição" value={before} onChange={e=>setBefore(e.target.value)} disabled={busy}><option value="">No final</option>{children(parent||null).filter(n=>n.id!==edit.nodeId).map(n=><option key={n.id} value={n.id}>Antes de {n.title}</option>)}</select></label></>}
  {edit.action==='remove'&&<p>Este item e seus {branch(list,edit.nodeId!).size-1} subitem(ns) sairão da estrutura ativa. As informações, sínteses e o histórico permanecerão salvos. Você poderá restaurar o ramo em “Itens excluídos”.</p>}
  <div className="structure-edit-buttons"><button className="button primary" disabled={!canEdit}>{busy?'Salvando…':edit.action==='remove'?'Confirmar exclusão':'Salvar'}</button><button className="button ghost" type="button" disabled={busy} onClick={()=>setEdit(null)}>Cancelar</button></div>
 </form>;
 const render=(n:StructureNode,depth:number,code:string,ancestors=new Set<string>()):ReactNode=>{
  if(ancestors.has(n.id))return null;const seen=new Set(ancestors).add(n.id),sub=children(n.id);
  return <div key={n.id} className="structure-branch">
   <div className={`structure-row dynamic-row${dragged===n.id?' is-dragging':''}${drop?.id===n.id?' drop-'+drop.position:''}`} data-node-id={n.id} style={{paddingLeft:`${14+Math.min(depth,8)*20}px`}}
    onDragOver={event=>{if(accept(n.id)){event.preventDefault();event.dataTransfer.dropEffect='move';setDrop(target(event,n.id));}}}
    onDrop={event=>{event.preventDefault();event.stopPropagation();if(accept(n.id))moveDrop(target(event,n.id));}}>
    {owner&&<button type="button" className="structure-drag" draggable={canEdit&&!edit} disabled={!canEdit||Boolean(edit)} aria-label={`Arrastar ${n.title}`} title="Arraste para reordenar ou colocar dentro de outro item"
     onDragStart={event=>{if(!canEdit)return;event.dataTransfer.setData('text/plain',n.id);event.dataTransfer.effectAllowed='move';setDragged(n.id);setDrop(null);}}
     onDragEnd={()=>{setDragged('');setDrop(null);}}>⠿</button>}
    <button type="button" className="expand" aria-label={`${expanded.has(n.id)?'Recolher':'Expandir'} ${n.title}`} aria-expanded={sub.length?expanded.has(n.id):undefined} disabled={!sub.length} onClick={()=>setExpanded(previous=>{const next=new Set(previous);next.has(n.id)?next.delete(n.id):next.add(n.id);return next;})}>{sub.length?expanded.has(n.id)?'⌄':'›':'·'}</button>
    <span className="structure-number">{code}</span><strong className="structure-title">{n.title}</strong>
    {owner&&<div className="structure-actions"><button disabled={!canEdit} onClick={()=>open({action:'rename',nodeId:n.id})}>Editar</button><button disabled={!canEdit} onClick={()=>open({action:'create',parentId:n.id})}>＋ Subitem</button><button disabled={!canEdit} onClick={()=>open({action:'move',nodeId:n.id})}>Mover</button><button disabled={!canEdit} onClick={()=>open({action:'remove',nodeId:n.id})}>Excluir</button></div>}
   </div>
   {edit&&(edit.nodeId===n.id||edit.action==='create'&&edit.parentId===n.id)&&editor}
   {expanded.has(n.id)&&sub.map((child,i)=>render(child,depth+1,`${code}.${i+1}`,seen))}
  </div>;
 };
 const trash=list.filter(n=>n.archived&&(!n.parent_id||!byId.get(n.parent_id)?.archived));
 return <section className="panel structure-editor" aria-label="Editor da estrutura">
  <div className="structure-toolbar"><div><strong>Estrutura atual</strong><p>{owner?'Arraste pela alça ⠿: na borda para reordenar; no centro para criar um subitem.':'Consulte a estrutura do projeto.'}</p></div><div><button type="button" className="button ghost" onClick={()=>setExpanded(new Set(active.map(n=>n.id)))}>Expandir tudo</button><button type="button" className="button ghost" onClick={()=>setExpanded(new Set())}>Recolher tudo</button>{owner&&<button type="button" className="button primary" disabled={!canEdit} onClick={()=>open({action:'create',parentId:''})}>＋ Novo item</button>}</div></div>
  {error&&<div role="alert" className="structure-editor-error">{error} {!snapshot.revision&&<button onClick={()=>{setError('');setRetry(v=>v+1);}}>Tentar novamente</button>}</div>}
  <div role="status" className="structure-status">{busy?'Salvando…':dragged?drop?`${drop.position==='inside'?'Colocar dentro de':drop.position==='before'?'Mover antes de':'Mover depois de'} ${byId.get(drop.id)?.title}`:'Arraste até o destino. Para cancelar, solte fora da lista.':notice}</div>
  {edit?.action==='create'&&!edit.parentId&&editor}
  {children(null).map((n,i)=>render(n,0,String(i+1)))}
  {!active.length&&<p className="structure-empty">Nenhum item ativo. Crie o primeiro item para organizar o projeto.</p>}
  {dragged&&<div className="structure-root-drop" onDragOver={e=>{e.preventDefault();e.dataTransfer.dropEffect='move';setDrop(null);}} onDrop={e=>{e.preventDefault();void mutate({action:'move',nodeId:dragged,parentId:null,beforeId:null},'Item movido para o nível principal.');}}>Solte aqui para mover ao final do nível principal</div>}
  {trash.length>0&&<details className="structure-trash"><summary>Itens excluídos ({list.filter(n=>n.archived).length})</summary><p>Restaurar um ramo recupera este item e todos os seus subitens arquivados. O conteúdo permanece vinculado aos mesmos itens.</p>{trash.map(n=><div key={n.id}><span>{path(n.id)}</span>{owner&&<button className="button ghost" disabled={!canEdit} onClick={()=>void mutate({action:'restore',nodeId:n.id},'Ramo restaurado com seu conteúdo.')}>Restaurar ramo</button>}</div>)}</details>}
 </section>;
}

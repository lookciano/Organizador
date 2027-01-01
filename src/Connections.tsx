import {useState} from "react";
import type {Item} from "./App";

export type Link={origin_id:string;target_id:string;kind:"related"|"dependency";shared_at:string|null;shared_version:string|null;snapshot:Pick<Item,"title"|"summary"|"status"|"due_date">|null};
type Props={item:Item;items:Item[];paths:{id:string;label:string}[];links:Link[];save:(body:unknown)=>Promise<void>};
const code=(title:string)=>title.match(/\b[A-Z]{1,6}[-_]?\d{1,8}[A-Z]?\b/i)?.[0]||"";
const fold=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"");
const tag=(i:Item)=>fold(code(i.title));
export function Connections({item,items,paths,links,save}:Props){
  const [site,setSite]=useState(item.location||"");
  const [token,setToken]=useState(code(item.title));
  const [target,setTarget]=useState("");
  const [kind,setKind]=useState("related");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [preview,setPreview]=useState("");
  const pathsById=new Map(paths.map(p=>[p.id,p.label]));
  const others=items.filter(i=>i.id!==item.id&&i.node_id&&pathsById.has(i.node_id));
  const label=(i:Item)=>[pathsById.get(i.node_id!),i.title,i.location].filter(Boolean).join(" · ");
  const edges=links.filter(e=>e.origin_id===item.id||e.target_id===item.id);
  const suggestions=others.filter(i=>!edges.some(e=>[e.origin_id,e.target_id].includes(i.id))).map(i=>{
    const same=item.equipment&&item.equipment===i.equipment;
    if(item.equipment&&i.equipment&&!same)return null;
    if(!same&&item.location&&i.location&&fold(item.location)!==fold(i.location))return null;
    const waits=(a:Item,b:Item)=>/aguarda|depende|após|condicionad/i.test(a.summary)&&
      (tag(b)&&fold(a.summary).includes(tag(b))||fold(b.title).length>5&&fold(a.summary).includes(fold(b.title)));
    const forward=waits(i,item),reverse=waits(item,i);
    if(!same&&!forward&&!reverse&&!(tag(item)&&tag(item)===tag(i)))return null;
    return <button key={i.id} type="button" onClick={()=>{setTarget(i.id);setKind(forward?"dependency":reverse?"reverse":"related")}}>
      {forward?"Pode depender deste assunto":reverse?"Possível pré-requisito":same?"Mesmo equipamento":"Código parecido"} · {label(i)}</button>;
  }).filter(Boolean);
  async function send(body:Record<string,unknown>){
    if(busy)return;
    setBusy(true);setError("");
    try{await save({origin:item.id,version:item.updated_at,...body});setTarget("");setPreview("");}
    catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  const selected=others.find(i=>i.id===target);
  return <section className="connections">
    <h3>Conexões entre áreas · {edges.length}</h3>
    <details><summary>{item.equipment||"Identificar equipamento"}</summary>
      <p>Use o mesmo local e código em todas as etapas deste equipamento.</p>
      {item.equipment?<button disabled={busy} onClick={()=>send({action:"detach",previous:item.equipment})}>Retirar identificação deste assunto</button>:
      <div><input aria-label="Local do equipamento" placeholder="Local" maxLength={160} value={site} onChange={e=>setSite(e.target.value)}/>
        <input aria-label="Código do equipamento" placeholder="Ex. TR-02" maxLength={40} value={token} onChange={e=>setToken(e.target.value)}/>
        <button disabled={busy||!token.trim()||!site.trim()} onClick={()=>send({action:"identify",previous:"",site,tag:token})}>Confirmar identificação</button></div>}
    </details>
    {edges.map(edge=>{
      const outgoing=edge.origin_id===item.id;
      const peer=others.find(i=>i.id===(outgoing?edge.target_id:edge.origin_id));
      if(!peer)return null;
      const origin=outgoing?item:peer;
      const stale=edge.shared_version!==origin.updated_at;
      const key=edge.origin_id+":"+edge.target_id;
      const data={origin:origin.id,target:edge.target_id,version:origin.updated_at,previous:edge.shared_at};
      return <article key={key}>
        <strong>{edge.kind==="dependency"?(outgoing?"Pré-requisito de":"Depende de"):(outgoing?"Informa":"Recebe de")}</strong> · {label(peer)}
        {edge.snapshot&&<details><summary>Compartilhado em {new Date(edge.shared_at!).toLocaleString("pt-BR")}{stale?" · Desatualizado":""}</summary>
          <p>{edge.snapshot.title} · {edge.snapshot.status} {edge.snapshot.due_date}</p>{edge.snapshot.summary}</details>}
        {outgoing&&stale&&(preview===key+item.updated_at?<div><p>{item.title} · {item.status} {item.due_date}</p><p>{item.summary}</p>
          <small>Será enviado como contexto. A situação da outra etapa será mantida.</small>
          <button disabled={busy} onClick={()=>send({...data,action:"share"})}>Confirmar envio</button><button onClick={()=>setPreview("")}>Cancelar</button></div>
          :<button onClick={()=>setPreview(key+item.updated_at)}>Compartilhar atualização</button>)}
        <button disabled={busy} onClick={()=>{if(window.confirm("Retirar este vínculo e a referência compartilhada?"))void send({...data,action:"unlink"})}}>Desvincular</button>
      </article>;
    })}
    <details open={!!target||undefined}><summary>Conectar assunto {suggestions.length>0&&"· "+suggestions.length+" sugestões"}</summary>
      {suggestions.slice(0,6)}
      <select aria-label="Outro assunto" value={target} onChange={e=>setTarget(e.target.value)}><option value="">Escolha outro assunto</option>{others.map(i=><option key={i.id} value={i.id}>{label(i)}</option>)}</select>
      <select aria-label="Tipo de vínculo" value={kind} onChange={e=>setKind(e.target.value)}><option value="related">Este assunto informa o escolhido</option><option value="dependency">O escolhido depende deste</option><option value="reverse">Este depende do escolhido</option></select>
      <button disabled={busy||!selected} onClick={()=>selected&&send({action:"link",kind:kind==="reverse"?"dependency":kind,target,...(kind==="reverse"?{origin:target,target:item.id,version:selected.updated_at}:{})})}>Confirmar vínculo</button>
    </details>
    {error&&<p role="alert">{error}</p>}
  </section>;
}

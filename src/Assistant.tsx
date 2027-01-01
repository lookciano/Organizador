import {useState} from "react";
import type {Item} from "./App";

type Preview={token:string;path:string;title:string;changes:{field:string;before:string|boolean;after:string|boolean}[]};
type Choice={id:string;label:string};
type Change={id:string;title:string;summary:string;created_at:string};
export type MeetingChanges={meeting:{title:string;created_at:string}|null;rows:Change[];limited?:boolean};
const labels:Record<string,string>={status:"Situação",summary:"Resumo",due_date:"Prazo",responsible:"Responsável",supplier:"Fornecedor",location:"Local",attention:"Atenção",discipline:"Disciplina"};
const display=(v:string|boolean)=>typeof v==="boolean"?(v?"Sim":"Não"):v?.replace(/^(\d{4})-(\d{2})-(\d{2})$/,"$3/$2/$1").replaceAll("_"," ")||"Sem valor";
const normalize=(v:string)=>v.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g," ").trim().replace(/\btrafo\b/g,"transformador");
export function intent(message:string){
  const q=normalize(message);
  if(/\b(mudou|mudancas|alteracoes|novidades|alterado|atualizacoes)\b/.test(q)&&q.includes("reuniao")&&q.includes("desde"))return "changes";
  if(/\b(equipamentos|assuntos|itens)\b/.test(q)&&/\b(atrasados|vencidos|em atraso)\b/.test(q)&&!/(resumo|relatorio|por que|motivo|analise)/.test(q))return "late";
  if(message.includes("?")||/^(o que|qual|quando|como|onde|quem|quais|me fale|me diga|resuma|liste|mostre|prepare|gere|explique|compare)\b/.test(q))return "report";
  return /\b(corrija|corrigir|altere|alterar|mude|ajuste|atualize|atualizar|registre|registrar|marque|troque|defina|chegou|chegaram|recebid[oa]s?|recebemos|entregues?|concluid[oa]s?|finalizad[oa]s?|aprovad[oa]s?|adiad[oa]s?|cancelad[oa]s?|liberad[oa]s?|iniciou|terminou|quebrou|faltam|falta|entregaram|passou para)\b/.test(q)?"write":"report";
}

export function useAssistant(projectId:string,items:Item[],paths:Choice[],post:<T>(url:string,body:unknown)=>Promise<T>,refresh:()=>Promise<void>){
  const [draft,setDraft]=useState<{message:string;choices:Choice[];id:string;preview?:Preview}>();
  const [last,setLast]=useState<{id:string;source:string;title:string}>();
  const [working,setWorking]=useState(false);
  const [error,setError]=useState("");
  const base="/api/projects/"+projectId;
  const reset=()=>{setDraft(undefined);setLast(undefined);setError("");};
  function begin(message:string){
    const terms=normalize(message).split(" ").filter(t=>(t.length>2||/^\d+$/.test(t))&&!["para","hoje","prazo","corrija","feira"].includes(t));
    const tree=new Map(paths.map(p=>[p.id,p.label]));
    const pool=items.filter(i=>i.node_id&&tree.has(i.node_id)).map(i=>{
      const label=[tree.get(i.node_id!),i.title,i.location,i.equipment].filter(Boolean).join(" · ");
      const text=normalize(label);
      return {id:i.id,label,score:terms.filter(t=>text.split(" ").includes(t)).length};
    }).sort((a,b)=>b.score-a.score);
    const best=pool[0];
    const id=best?.score&&best.score!==pool[1]?.score?best.id:!best?.score&&/prazo|mesmo assunto|desse|deste/.test(normalize(message))&&last&&pool.some(p=>p.id===last.id)?last.id:"";
    setDraft({message,choices:pool,id});setError("");
  }
  async function run(fn:()=>Promise<void>){
    setWorking(true);setError("");
    try{await fn();}catch(e){setError((e as Error).message);}finally{setWorking(false);}
  }
  const panel=(draft||last||error)&&<section className="panel assistant-plan">
    {draft?<><h2>Revisar atualização</h2><p>{draft.message}</p>
      {draft.preview?<><strong>{draft.preview.path} · {draft.preview.title}</strong>
        {draft.preview.changes.map(c=><div className="change-line" key={c.field}><b>{labels[c.field]}</b><del>{display(c.before)}</del><span>{display(c.after)}</span></div>)}
        <small>Somente este assunto será alterado. O envio a outras áreas é separado.</small>
        <button className="button primary" disabled={working} onClick={()=>run(async()=>{
          const result=await post<{id:string}>(base+"/assistant/confirm",{token:draft.preview!.token});
          setLast({id:draft.id,title:draft.preview!.title,source:result.id});setDraft(undefined);await refresh();
        })}>Confirmar alteração</button></>:draft.choices.length?<><label>Em qual assunto?
          <select disabled={working} value={draft.id} onChange={e=>setDraft({...draft,id:e.target.value})}>
            <option value="">Escolha a área e o assunto</option>{draft.choices.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}
          </select></label>
          <button className="button primary" disabled={working||!draft.id} onClick={()=>run(async()=>{
            const preview=await post<Preview>(base+"/assistant/preview",{message:draft.message,itemId:draft.id,nodeId:items.find(i=>i.id===draft.id)?.node_id});
            setDraft({...draft,preview});
          })}>Ver prévia</button></>:<p>Cadastre um assunto na estrutura antes de atualizá-lo.</p>}
      <button className="button secondary" disabled={working} onClick={()=>{setDraft(undefined);setError("");}}>Cancelar</button></>:
      last&&<><strong>Atualizado · {last.title}</strong><button className="button secondary" disabled={working} onClick={()=>run(async()=>{
        await post(base+"/topic-messages/"+last.source+"/undo",{});setLast(undefined);await refresh();
      })}>Desfazer</button></>}
    {working&&<p role="status">Processando…</p>}{error&&<p role="alert">{error}</p>}
  </section>;
  return {panel,begin,reset,working,pending:!!draft};
}

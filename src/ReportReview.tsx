import {useState} from "react";
import type {Item} from "./App";

type Source={id:string;version:string}
export type Decision={id:string;sources:Source[];title:string;summary:string}
type Entry=Source & {suggestedTitle?:string;path:string;reasons:string[];related:string[];stages:string[];previous?:string;count:number}
type Scan={others?:Entry[];counts?:{withoutBox:number;location:number;chronology:number;connections:number};checked:number;total:number;reviews:Entry[]}
type Suggestion={question:string}|{title:string;summary:string;quotes:string[]}
type Props={preview:(sources:Source[])=>Promise<Suggestion>;items:Item[];decisions:Decision[];open:(item:Item)=>void;scan:()=>Promise<Scan>;save:(body:unknown)=>Promise<void>}

export function ReportReview({items,decisions,open,scan,save,preview}:Props){
  const [result,setResult]=useState<Scan>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [query,setQuery]=useState("");
  const [suggestion,setSuggestion]=useState<Suggestion>();
  const [draft,setDraft]=useState<Omit<Decision,"id">>();
  const byId=new Map(items.map(i=>[i.id,i]));
  const entries=new Map([...(result?.reviews||[]),...(result?.others||[])].map(r=>[r.id,r]));
  const fold=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  const filtered=query.trim()?[...entries.values()].filter(r=>fold([r.path,byId.get(r.id)?.title,byId.get(r.id)?.location,...r.reasons].join(" ")).includes(fold(query.trim()))):result?.reviews;
  async function run(action:()=>Promise<void>){
    setBusy(true);setError("");
    try{await action()}catch(e){setError(e instanceof Error?e.message:"Falha na revisão.")}
    finally{setBusy(false)}
  }
  function prepare(first:Entry,second?:Entry){
    const item=byId.get(first.id)!;
    setSuggestion(undefined);
    setDraft({sources:(second?[first,second]:[first]).map(({id,version})=>({id,version})),title:first.suggestedTitle||item.title,summary:item.summary});
  }
  const apply=(body:unknown)=>run(async()=>{await save(body);setDraft(undefined);setResult(undefined)});
  function evidence(id:string){
    const entry=entries.get(id),item=byId.get(id);
    if(!item||!entry)return null;
    return <article key={id}>
      <small>{entry.path} · {entry.count} registro(s) no histórico</small>
      <h4>{item.title}</h4><p>{item.summary}</p>
      <small>{[item.status,item.location,item.supplier,item.responsible,item.due_date,...entry.stages].filter(Boolean).join(" · ")}</small>
      {entry.previous&&<p>Versão anterior disponível — {entry.previous}</p>}
      {entry.reasons.map(note=><p key={note}>{note}</p>)}
      <button type="button" className="button secondary" onClick={()=>open(item)}>Consultar ficha</button>
    </article>
  }
  return <details className="report-review">
    <summary>Revisar assuntos e históricos {decisions.length>0&&`· ${decisions.length} consolidação(ões)`}</summary>
    <p>A análise preserva as fichas. Ao confirmar, a primeira ficha fornece o estado e o prazo na leitura revisada. Confira se há outras pendências antes de consolidar até seis fichas. Uma nova alteração nas fontes invalida a consolidação.</p>
    <button className="button secondary" disabled={busy} onClick={()=>run(async()=>{setDraft(undefined);setQuery("");setResult(await scan())})}>{busy?"Aguarde…":"Analisar registros"}</button>
    {error&&<p role="alert">{error}</p>}
    {draft?<section>
      <h3>Conferir antes de publicar no relatório</h3>
      {draft.sources.length>1 && draft.sources.some(({id})=>{
        const row=byId.get(id),main=byId.get(draft.sources[0].id);
        return row && main && (row.status!==main.status || row.due_date!==main.due_date || row.responsible!==main.responsible);
      }) && <p role="alert" className="station-warning">As fichas divergem em situação, prazo ou responsável. Se houver ações independentes, mantenha as fichas separadas.</p>}
      {draft.sources.map(s=>evidence(s.id))}
      {draft.sources.slice(1).map((s,n)=><div key={s.id}>
        <button type="button" className="button secondary" disabled={busy} onClick={()=>{setSuggestion(undefined);setDraft({...draft,sources:[s,...draft.sources.filter(v=>v.id!==s.id)]})}}>
          {n===0?"Usar a segunda ficha como principal":"Usar ficha "+(n+2)+" como principal"}
        </button>
        <button type="button" className="button secondary" disabled={busy} onClick={()=>{setSuggestion(undefined);setDraft({...draft,sources:draft.sources.filter(v=>v.id!==s.id)})}}>Retirar ficha {n+2} da seleção</button>
      </div>)}
      {draft.sources.length<6&&result?.reviews.filter(r=>byId.has(r.id)&&draft.sources.every(s=>s.id!==r.id&&entries.get(s.id)?.related.includes(r.id))).map(r=>
        <button type="button" key={r.id} className="button secondary" disabled={busy} onClick={()=>{setSuggestion(undefined);setDraft({...draft,sources:[...draft.sources,{id:r.id,version:r.version}]})}}>Incluir {byId.get(r.id)?.title}</button>)}
      <p>Principal · {byId.get(draft.sources[0].id)?.title}. A situação, o prazo e o responsável exibidos serão os da ficha principal. Confira o texto final ao trocar a principal.</p>
      <button type="button" className="button secondary" disabled={busy} onClick={()=>run(async()=>{
        setSuggestion(undefined);setSuggestion(await preview(draft.sources));
      })}>Sugerir síntese com IA</button>
      <small> Envia ao modelo configurado o contexto e a situação das fichas selecionadas. Nenhuma mudança é publicada nesta etapa.</small>
      {suggestion&&<article role="status">{"question" in suggestion?<p>{suggestion.question}</p>:<>
        <h4>{suggestion.title}</h4><p>{suggestion.summary}</p>
        <details><summary>Conferir trechos das fichas</summary>
          {suggestion.quotes.map((q,i)=><p key={i}>Ficha {i+1} · {q}</p>)}
        </details>
        <button type="button" className="button secondary" disabled={busy} onClick={()=>{
          setDraft({...draft,title:suggestion.title,summary:suggestion.summary});setSuggestion(undefined);
        }}>Usar no rascunho</button>
      </>}</article>}
      <label>Nome estável do assunto<input value={draft.title} maxLength={255} onChange={e=>setDraft({...draft,title:e.target.value})}/></label>
      <label>Situação atual e próxima ação<textarea rows={4} maxLength={1000} value={draft.summary} onChange={e=>setDraft({...draft,summary:e.target.value})}/></label>
      <button className="button" disabled={busy||!draft.title.trim()||!draft.summary.trim()} onClick={()=>apply(draft)}>Confirmar consolidação</button>
      <button className="button secondary" disabled={busy} onClick={()=>setDraft(undefined)}>Cancelar</button>
    </section>:result&&<>
      <p>{result.checked} fichas · {result.total} atualizações lidas · {result.reviews.length} fichas para conferir</p>
      {result.counts&&<p>{result.counts.location} com contexto a conferir · {result.counts.withoutBox} sem caixa · {result.counts.chronology} com prazo ou etapa a conferir · {result.counts.connections} com possíveis relações</p>}
      {!!entries.size&&<label>Buscar também nas fichas sem alerta<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Local, caixa, assunto ou alerta"/></label>}
      {!!query&&!filtered?.length&&<p>Nenhum resultado para esta busca.</p>}
      {filtered?.map(r=>byId.has(r.id)&&<details key={r.id}>
        <summary>{r.path} · {byId.get(r.id)?.title} · {r.related.length?"Possível relação":r.reasons[0]||"Revisão manual"}</summary>
        {evidence(r.id)}
        <button className="button secondary" onClick={()=>prepare(r)}>Revisar texto</button>
        {r.related.map(id=>entries.has(id)&&byId.has(id)&&<button key={id} className="button secondary" onClick={()=>prepare(r,entries.get(id))}>Comparar com {byId.get(id)?.title}</button>)}
      </details>)}
    </>}
    {decisions.map(d=><article key={d.id}><strong>{d.title}</strong><p>{d.summary}</p>
      <button className="button secondary" disabled={busy} onClick={()=>apply({undo:d.id})}>Desfazer consolidação</button></article>)}
  </details>
}

export const site=(i:Item)=>i.report_station?.warning?"Local a conferir":i.report_station?.names.join(" / ")||i.location||"Geral";
export function situation(item:Item){
  if(item.situation)return item.situation;
  const value=(item.summary||item.latest_update||"").trim();
  if(value.length<=190)return value;
  const sentences=value.match(/[^.!?]+[.!?](?=\s|$)/g)||[];
  const action=sentences.find(s=>/pendente|aguarda|falta|depende|bloquead/i.test(s));
  return [sentences[0],action].filter((s,i,a)=>s&&s.length<210&&a.indexOf(s)===i).join(" ").trim()||"Consultar a ficha para conferir a situação.";
}
export function projectDecisions(items:Item[],decisions:Decision[]){
  const result=new Map(items.map(i=>[i.id,i]));
  for(const d of decisions){
    const main=result.get(d.sources[0].id);
    if(!main||!d.sources.every(s=>result.has(s.id)))continue;
    result.set(main.id,{...main,title:d.title,summary:d.summary,situation:d.summary,scope_warning:undefined});
    for(const s of d.sources.slice(1))result.delete(s.id);
  }
  return [...result.values()];
}
export function diversify(items:Item[]){
  const seen=new Set<string>(),first:Item[]=[],rest:Item[]=[];
  for(const i of items){
    const key=site(i);
    if(seen.has(key)&&i.status!=="bloqueado")rest.push(i);
    else first.push(i);
    seen.add(key);
  }
  return [...first,...rest];
}

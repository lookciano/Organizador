import {useEffect, useRef, useState} from "react";
import type {ReactNode} from "react";
import {ArrowUpRight, BookOpen, ChevronDown, ChevronRight, Folder, FolderOpen, Search, X, Plus, Network, Files, CalendarDays, Clock3, CheckCircle2, CircleAlert, Layers3, Sparkles} from "lucide-react";
import type {Item,Node,Project} from "./App";

type Path = {id:string;label:string};
type Open = (item:Item)=>void;
const day=(value:string)=>new Date(value.length===10?value+"T12:00:00":value).toLocaleDateString("pt-BR",{day:"2-digit",month:"short",year:"numeric"});
const labels:Record<string,string>={concluido:"Concluído",pendente:"Pendente",em_andamento:"Em andamento",bloqueado:"Bloqueado",informativo:"Informativo"};
const pending=(item:Item)=>!["concluido","informativo"].includes(item.status);
const late=(item:Item)=>pending(item)&&!!item.due_date&&Date.parse(item.due_date+"T23:59:59")<Date.now();
const risk=(item:Item)=>pending(item)&&(late(item)||item.status==="bloqueado"||!!item.attention);
const priority=(item:Item)=>risk(item)?0:pending(item)?1:2;
const sortItems=(a:Item,b:Item)=>priority(a)-priority(b)||b.updated_at.localeCompare(a.updated_at);

export function ProjectTree({nodes,selected,go,edit}:{nodes:Node[];selected:string;go:(id:string)=>void;edit:()=>void}){
  const [expanded,setExpanded]=useState<Set<string>>(new Set());
  const active=nodes.filter(n=>!n.archived);
  const index=new Map(active.map(n=>[n.id,n]));
  const groups=new Map<string,Node[]>();
  for(const n of active){
    const p=n.parent_id&&index.has(n.parent_id)?n.parent_id:"";
    const group=groups.get(p)||[];group.push(n);groups.set(p,group);
  }
  useEffect(()=>{
    setExpanded(old=>{
      const next=new Set(old);
      let id=index.get(selected)?.parent_id;
      const seen=new Set<string>();
      while(id&&!seen.has(id)){seen.add(id);next.add(id);id=index.get(id)?.parent_id;}
      return next;
    });
  },[selected]);
  const branch=(parent:string,depth:number):ReactNode=>(groups.get(parent)||[]).map(n=>{
    const children=groups.has(n.id), open=expanded.has(n.id);
    const Icon=open?FolderOpen:Folder;
    const toggle=()=>setExpanded(old=>{const next=new Set(old);if(open)next.delete(n.id);else next.add(n.id);return next;});
    return <div key={n.id}><div className="tree-line" data-active={selected===n.id} style={{paddingLeft:Math.min(depth,5)*11}}>
      {children?<button aria-label={(open?"Recolher ":"Expandir ")+n.title} aria-expanded={open} onClick={toggle}>{open?<ChevronDown/>:<ChevronRight/>}</button>:<i/>}
      <button title={n.title} aria-current={selected===n.id?"page":undefined} onClick={()=>{if(children&&!open)toggle();go(n.id);}}><Icon/><span>{n.title}</span></button>
    </div>{children&&open&&branch(n.id,depth+1)}</div>;
  });
  return <section className="studio-tree"><div className="rail-label">Estrutura<button aria-label="Editar estrutura" onClick={edit}><Network size={15}/></button></div>
    {branch("",0)}{!active.length&&<button onClick={edit}>Criar estrutura</button>}</section>;
}

export function ProjectHome({project,items,paths,open,report,search,go,children}:{project:Project;items:Item[];paths:Path[];open:Open;report:()=>void;search:()=>void;go:(id:string)=>void;children:ReactNode}){
  const [filter,setFilter]=useState(0);
  const recent=[...items].sort((a,b)=>b.updated_at.localeCompare(a.updated_at));
  const groups=[items,items.filter(pending),items.filter(risk),items.filter(i=>i.status==="concluido")];
  const icons=[Layers3,Clock3,CircleAlert,CheckCircle2];
  const names=["Assuntos","Em andamento ou pendentes","Pedem atenção","Concluídos"];
  const visible=filter===0?recent:[...groups[filter]].sort(sortItems);
  const path=new Map(paths.map(p=>[p.id,p.label]));
  return <div className="studio-home"><div className="studio-hero">
    <svg className="contours" viewBox="0 0 400 220" fill="none" aria-hidden="true">{Array.from({length:23},(_,i)=><path key={i} d={`M ${14*i} 245 C ${-50+15*i} 110 ${240+11*i} ${220-9*i} ${149+12*i} -40`} stroke="currentColor"/>)}</svg>
    <div className="studio-kicker">VISÃO GERAL</div><h1>{project.name}</h1>
    <button onClick={search}><Search size={17}/>Pesquisar na memória do projeto<ArrowUpRight size={16}/></button></div>
    <div className="studio-metrics">{groups.map((list,i)=>{const Icon=icons[i];return <button key={i} onClick={()=>setFilter(i)} aria-pressed={filter===i}>
      <Icon/><strong>{list.length}</strong><span>{names[i]}</span></button>;})}</div>
    {children}
    <div className="activity"><div className="studio-row"><h2>{filter?names[filter]:"Últimas atualizações"}</h2><button onClick={report}>Relatório vivo <ArrowUpRight size={15}/></button></div>
      {visible.slice(0,6).map(item=><div className="activity-line" key={item.id}>
        <button onClick={()=>open(item)}><small>{path.get(item.node_id||"")||"Sem categoria"}</small><strong>{item.title}</strong>
        <span>{item.situation||item.summary||item.latest_update}</span></button>
        <div><span className={"status status-"+item.status}>{late(item)?"Atrasado":labels[item.status]}</span><small>{day(item.updated_at)}</small></div>
      </div>)}
      {!visible.length&&<p>{items.length?"Nenhum assunto nesta seleção.":"Escolha um tópico da estrutura para registrar a primeira informação."}</p>}
      {visible.length>6&&<details><summary>Mais {visible.length-6} assuntos</summary>{visible.slice(6).map(item=><button key={item.id} className="more-item" onClick={()=>open(item)}>{item.title} · {day(item.updated_at)}</button>)}</details>}
    </div>
    {paths.length>0&&<div className="home-folders"><h2>Explorar a estrutura</h2>{paths.filter(p=>!p.label.includes(" › ")).map(p=><button key={p.id} onClick={()=>go(p.id)}><Folder size={16}/>{p.label}<ChevronRight size={15}/></button>)}</div>}
  </div>;
}

export function TopicSpace({node,nodes,path,items,go,open,search,children,synthesis,connections}:{connections?:(item:Item)=>ReactNode;synthesis?:ReactNode;node:Node;nodes:Node[];path:string;items:Item[];go:(id:string)=>void;open:Open;search:(q:string,id:string)=>void;children:ReactNode}){
  const direct=items.filter(i=>i.node_id===node.id).sort(sortItems);
  const [focus,setFocus]=useState(direct[0]?.id);
  const item=direct.find(i=>i.id===focus)||direct[0];
  const childrenNodes=nodes.filter(n=>n.parent_id===node.id&&!n.archived);
  return <div className="topic-space"><div className="studio-kicker">{path}</div><h1>{node.title}</h1>
    {childrenNodes.length>0&&<div className="child-links">{childrenNodes.map(n=><button key={n.id} onClick={()=>go(n.id)}><Folder size={15}/>{n.title}</button>)}</div>}
    <div className="focus-grid"><section className="subject-list"><h2>Assuntos <small>{direct.length}</small></h2>
      {direct.map(i=><button key={i.id} aria-pressed={item===i} onClick={()=>setFocus(i.id)}><small>{labels[i.status]}</small>{i.title}</button>)}
      {!item&&<p>Nenhum assunto direto neste tópico.</p>}</section>
      <div>{item&&<article className="current-subject"><div className="studio-row"><span className={"status status-"+item.status}>{labels[item.status]}</span><small>{day(item.updated_at)}</small></div>
        <h2>{item.title}</h2><div className="studio-kicker">SITUAÇÃO ATUAL</div><p>{item.summary||item.latest_update}</p>
        <div className="subject-info">{item.location&&<span>{item.location}</span>}{item.supplier&&<span>Fornecedor · {item.supplier}</span>}{item.responsible&&<span>Responsável · {item.responsible}</span>}{item.due_date&&<span><CalendarDays size={14}/> Prazo · {day(item.due_date)}</span>}</div>
        {item.source_title&&<p><small>Fonte · {item.source_title}</small></p>}
        <div className="studio-row"><button onClick={()=>open(item)}><BookOpen size={15}/>Histórico e edição</button><button onClick={()=>search([item.title,item.location].join(" ").trim().slice(0,500),item.id)}><Files size={15}/>Buscar relacionados</button></div>
      </article>}
      {item&&connections?.(item)}
      {synthesis}
      <section className="write-here"><h2><Plus size={17}/> Atualizar o tópico</h2><small>{path}</small>{children}</section></div>
    </div>
  </div>;
}

type Hit={id:string;possibleDuplicate?:boolean;kind:string;item_id?:string;node_id?:string;title:string;path:string;excerpt:string;match:string;created_at:string};
type Results={results:Hit[];warnings:string[];semantic:boolean};
const kinds:Record<string,string>={assunto:"Estado atual",historico:"Histórico",fonte:"Fonte original",sintese:"Síntese",resumo:"Resumo",contexto:"Contexto"};
export function MemoryDialog({projectId,initial,relatedId,close,select,ask}:{projectId:string;initial:string;relatedId?:string;close:()=>void;select:(hit:Hit)=>void;ask:()=>void}){
  const [query,setQuery]=useState(initial),[busy,setBusy]=useState(false),[result,setResult]=useState<Results>(),[error,setError]=useState("");
  const dialog=useRef<HTMLDialogElement>(null);
  const controller=useRef<AbortController | undefined>(undefined);
  const field=useRef<HTMLInputElement>(null);
  async function submit(text:string){
    if(text.trim().length<2)return;
    controller.current?.abort();
    const request=new AbortController();controller.current=request;
    setBusy(true);setError("");setResult(undefined);
    try{
      const response=await fetch(`/api/projects/${projectId}/memory/search`,{method:"POST",credentials:"include",signal:request.signal,headers:{"Content-Type":"application/json"},body:JSON.stringify({query:text.trim(),relatedId:text===initial?relatedId:undefined})});
      const body=await response.json();
      if(!response.ok)throw new Error(body.error||"Falha na pesquisa.");
      if(!request.signal.aborted)setResult(body);
    }catch(e){if(!request.signal.aborted)setError(e instanceof Error?e.message:"Busca indisponível.");}
    finally{if(!request.signal.aborted)setBusy(false);}
  }
  useEffect(()=>{
    const element=dialog.current!;
    element.showModal();
    const timer=initial?setTimeout(()=>{if(field.current?.value===initial)void submit(initial);},50):undefined;
    return ()=>{clearTimeout(timer);controller.current?.abort();element.close();};
  },[]);
  return <dialog className="memory-dialog" aria-label="Memória do projeto" ref={dialog} onCancel={close}>
    <div className="studio-row"><h2>Memória do projeto</h2><button aria-label="Fechar pesquisa" onClick={close}><X size={18}/></button></div>
    <form onSubmit={e=>{e.preventDefault();void submit(query);}}><input ref={field} autoFocus aria-label="Pesquisar na memória" placeholder="Ex. Quais painéis chegaram com danos?" maxLength={500} value={query} onChange={e=>{controller.current?.abort();setBusy(false);setResult(undefined);setQuery(e.target.value);}}/><button className="button primary" disabled={busy||query.trim().length<2}><Search size={16}/> Buscar</button></form>
    <p role="status">{busy?"Comparando informações e fontes…":result?(result.results.length?result.results.length+(result.results.length===1?" resultado":" resultados"):"Nenhum resultado. Tente indicar o equipamento ou local."):"Busque por significado, código ou nome em assuntos, histórico, documentos e sínteses."}</p>
    {error&&<p role="alert">{error}</p>}
    {result?.warnings.map(w=><p key={w}>{w}</p>)}
    {result?.results.map(hit=><article key={hit.kind+hit.id}><small>{kinds[hit.kind]} · {day(hit.created_at)} · {hit.match}</small>
      <h3>{hit.title}</h3>{hit.possibleDuplicate&&<strong>Possível duplicidade · confira antes de atualizar</strong>}{hit.path&&<small>{hit.path}</small>}<p>{hit.excerpt}</p>
      <button onClick={()=>select(hit)}>Abrir {hit.item_id?"assunto":hit.kind==="fonte"?"fonte original":hit.node_id?"tópico":"contexto"} <ArrowUpRight size={14}/></button>
    </article>)}
    <button onClick={ask}><Sparkles size={16}/> Conversar com o assistente</button>
  </dialog>;
}

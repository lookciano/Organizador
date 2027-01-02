import {CurrentBrief,type BriefGroup} from './CurrentBrief';
import {ReportReview, type Decision, site, situation, diversify, projectDecisions} from "./ReportReview";
import { Connections, type Link } from "./Connections";
import { intent, useAssistant, type MeetingChanges } from "./Assistant";
import { ProjectTree, ProjectHome, TopicSpace, MemoryDialog } from "./Studio";
import { LayoutDashboard, BookOpen, Sparkles, ListChecks, Inbox, Settings2, Network, Users, Files, FileText, Library, Layers, Menu, X, Search, Plus, LogOut, PanelsTopLeft } from "lucide-react";
import { followUp } from "./followUp";
export { followUp } from "./followUp";
import { StructureEditor } from "./StructureEditor";
export { StructureEditor } from "./StructureEditor";
import { useProjectAnalysis, AnalysisProgress, AnalysisCoverage, AnalysisComparisons, comparisonText } from "./ProjectAnalysis";
import type { Coverage, Comparison } from "./ProjectAnalysis";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { TasksView } from "./ChataskTasks";
export { TasksView } from "./ChataskTasks";

type User = { id: string; email: string };
export type Project = { id: string; name: string; description: string; role: string; created_at: string };
export type Node = { id: string; parent_id: string | null; title: string; sort_order: number; archived: number };
type Source = { id: string; title: string; kind: string; body: string; file_name: string | null; analysis_status: string; analysis_error: string | null; topic_count?: number; review_count?: number; repeat_count?: number; author_email: string | null; created_at: string };
export type Item = { scope_warning?:string;fact_date?:string; situation?:string; memory_warning?:string; report_station?:{names:string[];warning:string};equipment?:string; id: string; node_id: string | null; title: string; summary: string; location: string; discipline: string; supplier: string; responsible: string; status: string; due_date: string; attention: number; confidence: number; source_title: string | null; latest_update: string | null; latest_update_at: string | null; latest_update_author: string | null; update_count: number; created_at: string; updated_at: string };
type SourceObservation = {previous_summary?:string;id:string;item_id:string;decision:string;reason:string;fact_date:string;created_at:string;title:string;summary:string;evidence:string;current_summary:string;expected_updated_at:string};
type ReviewEntry = { item: Item; excerpts: { id: string; summary: string; evidence: string; created_at: string }[] };
type Member = { id: string; email: string; role: string };
type Invitation = { id: string; email: string; role: string; expires_at: string; accepted_at: string | null; created_at: string };
type ContextEntry = { id: string; title: string; body: string; excerpt: string; file_name: string | null; archived: number; created_at: string; author_email: string | null };
type MatrixContextRow = { item_id: string; title: string; topic: string; responsible: string; supplier: string; contact: string; action: string; channel: string; frequency: string; evidence: string };
type Update = { id: string; summary: string; evidence: string; previous_status: string | null; new_status: string; created_at: string; source_title: string | null; author_email: string | null };
type HistoryEntry = { id: string; item_id: string; summary: string; evidence: string; created_at: string; source_title: string | null; author_email: string | null };
type TopicSummary = { brief?:BriefGroup[]; node_id: string; summary: string; important_change: string; analysis_status: string; analysis_error: string | null; generated_at: string | null; progress_completed?: number; progress_total?: number };
type ExecutiveSummary = { node_id: string; summary: string; analysis_status: string; analysis_error: string | null; generated_at: string | null };
type State = { decisions?:Decision[];links?:Link[]; user: User; projects: Project[]; project?: Project; nodes?: Node[]; sources?: Source[]; items?: Item[]; members?: Member[]; invitations?: Invitation[]; contextEntries?: ContextEntry[]; topicSummaries?: TopicSummary[]; executiveSummaries?: ExecutiveSummary[] };
type View = "home" | "topic" | "brain" | "tasks" | "overview" | "items" | "organize" | "sources" | "context" | "structure" | "people" | "reports";

async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, { credentials: "include", ...options, headers: { ...(options?.body instanceof FormData ? {} : { "Content-Type": "application/json" }), ...options?.headers } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Não foi possível concluir a operação");
  return data as T;
}

const post = <T,>(path: string, body: unknown, method = "POST") => api<T>(path, { method, body: JSON.stringify(body) });
const date = (value: string | null | undefined) => value ? new Date(value).toLocaleDateString("pt-BR") : "—";
const dateTime = (value: string | null | undefined) => value ? new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—";
function categoryOptions(nodes: Node[]) {
  const active = nodes.filter((node) => !node.archived);
  const byId = new Map(active.map((node) => [node.id, node]));
  return active.map((node) => {
    const titles = [node.title];
    const seen = new Set([node.id]);
    let parent = node.parent_id ? byId.get(node.parent_id) : undefined;
    while (parent && !seen.has(parent.id)) {
      titles.unshift(parent.title);
      seen.add(parent.id);
      parent = parent.parent_id ? byId.get(parent.parent_id) : undefined;
    }
    return { id: node.id, label: titles.join(" › ") };
  }).sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
}
const statusName: Record<string, string> = { pendente: "Pendente", em_andamento: "Em andamento", bloqueado: "Bloqueado", concluido: "Concluído", informativo: "Informativo" };
const views: {id: View; label: string; icon: typeof Inbox}[] = [
  {id:"home",label:"Visão geral",icon:LayoutDashboard},
  {id:"overview",label:"Relatório vivo",icon:BookOpen},
  {id:"brain",label:"Assistente IA",icon:Sparkles},
  {id:"tasks",label:"Tarefas",icon:ListChecks},
  {id:"organize",label:"Revisões",icon:Inbox},
  {id:"items",label:"Todos os assuntos",icon:Layers},
  {id:"sources",label:"Registros e arquivos",icon:Files},
  {id:"context",label:"Contexto",icon:Library},
  {id:"structure",label:"Editar estrutura",icon:Network},
  {id:"people",label:"Usuários",icon:Users},
  {id:"reports",label:"Matrizes e PDF",icon:FileText},
];

function isOverdue(item: Item) {
  return Boolean(item.due_date && item.status !== "concluido" && new Date(`${item.due_date}T23:59:59`) < new Date());
}

function Status({ item }: { item: Item }) {
  return <span className={`status status-${item.status}`}>{statusName[item.status] || item.status}{isOverdue(item) && <strong> · Atrasado</strong>}</span>;
}

function linkedTopic(){
  return /^#topico-([a-zA-Z0-9_-]{1,36})$/.exec(window.location.hash)?.[1] || "";
}
function clearTopicLink(){
  if(linkedTopic()) window.history.replaceState(null,"",window.location.pathname+window.location.search);
}

export default function App() {
  const pendingLink=useRef(linkedTopic());
  const [target,setTarget]=useState("");
  const inviteToken = new URLSearchParams(window.location.search).get("convite");
  const [state, setState] = useState<State | null>(null);
  const [projectId, setProjectId] = useState(localStorage.getItem("organizador_project") || "");
  const [view, setView] = useState<View>("overview");
  const [menu,setMenu]=useState(false);
  const [memory,setSearch]=useState<{text:string;relatedId?:string}|null>(null);
  function setMemory(text:string|null,relatedId?:string){setSearch(text===null?null:{text,relatedId});}
  const [sourceFocus,setSourceFocus]=useState("");
  const [topicId,setTopicId]=useState("");
  const refreshId=useRef(0);
  const drawerId=useRef(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [composerFocus, setComposerFocus] = useState(0);
  const [reviewSourceId, setReviewSourceId] = useState("");
  const [reviewDirty, setReviewDirty] = useState(false);
  const [showCreateProject, setShowCreateProject] = useState(false);
  const [showManual, setShowManual] = useState(false);
  const [selectedItem, setSelectedItem] = useState<Item | null>(null);
  const [updates, setUpdates] = useState<Update[]>([]);
  const [syncedAt, setSyncedAt] = useState<string | null>(null);

  useEffect(()=>{
    const shortcuts=(event:KeyboardEvent)=>{
      if(event.key==="Escape")setMenu(false);
      if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==="k"&&state?.project&&!selectedItem&&!showManual&&!showCreateProject){
        event.preventDefault();setMenu(false);setMemory("");
      }
    };
    window.addEventListener("keydown",shortcuts);
    return ()=>window.removeEventListener("keydown",shortcuts);
  },[state?.project,selectedItem,showManual,showCreateProject]);
  const refresh = useCallback(async (id = projectId) => {
    const sequence=++refreshId.current;
    try {
      let next: State;
      const topic=pendingLink.current;
      let missing=false;
      if(topic && topic!=="sem-categoria"){
        try {
          next=await api<State>(`/api/state?topicId=${encodeURIComponent(topic)}`);
          id=next.project!.id;
        } catch(cause) {
          if(!(cause instanceof Error)||cause.message!=="Tópico indisponível")throw cause;
          missing=true;
          next=await api<State>("/api/state");
          id=next.projects.some(p=>p.id===id)?id:"";
          if(id)next=await api<State>(`/api/state?projectId=${encodeURIComponent(id)}`);
        }
      } else try { next = await api<State>(`/api/state${id ? `?projectId=${encodeURIComponent(id)}` : ""}`); }
      catch (cause) {
        if (!id || !(cause instanceof Error) || cause.message !== "Projeto não autorizado") throw cause;
        next = await api<State>("/api/state");
        id = "";
      }
      if(sequence!==refreshId.current)return;
      if (!id && next.projects.length) {
        const fallback = next.projects[0].id;
        localStorage.setItem("organizador_project", fallback);
        next = await api<State>(`/api/state?projectId=${encodeURIComponent(fallback)}`);
        id=fallback;
        if(sequence===refreshId.current)setProjectId(id);
      }
      if(sequence!==refreshId.current)return;
      if(topic){
        pendingLink.current="";
        if(topic==="sem-categoria"&&!next.items?.some(i=>!next.nodes?.some(n=>!n.archived&&n.id===i.node_id)))missing=true;
        if(missing){
          clearTopicLink();
          setNotice("Tópico indisponível. Confira se o link continua ativo e se sua conta tem acesso.");
        }else{
          setTarget(topic);
          setView("overview");
          setShowCreateProject(false);
          setSelectedItem(null);
          setMenu(false);
          setProjectId(id);
          localStorage.setItem("organizador_project",id);
        }
      }
      setState(next);
      setSyncedAt(new Date().toISOString());
      setError("");
    } catch (cause) {
      if(sequence!==refreshId.current)return;
      if(cause instanceof Error&&/login|sessão/i.test(cause.message)){setState(null);setError("");}
      else setError(cause instanceof Error ? cause.message : "Falha ao carregar dados");
    } finally { if(sequence===refreshId.current)setLoading(false); }
  }, [projectId]);

  // Login and project selection refresh explicitly. A resolved deep link should
  // not immediately reload the entire project a second time.
  const initialRefresh=useRef(refresh);
  useEffect(() => { if (!inviteToken) void initialRefresh.current(); else setLoading(false); }, [inviteToken]);

  useEffect(() => {
    if (!state || !projectId || inviteToken) return;
    const updateIfVisible = () => { if (!document.hidden) void refresh(projectId); };
    const interval = window.setInterval(updateIfVisible, 60_000);
    document.addEventListener("visibilitychange", updateIfVisible);
    return () => { window.clearInterval(interval); document.removeEventListener("visibilitychange", updateIfVisible); };
  }, [Boolean(state), projectId, inviteToken, refresh]);

  const hasProcessingSource = Boolean(state?.sources?.some((source) => ["pending", "processing"].includes(source.analysis_status)) || state?.topicSummaries?.some((summary) => ["pending", "processing"].includes(summary.analysis_status)) || state?.executiveSummaries?.some((summary) => ["pending", "processing"].includes(summary.analysis_status)));
  useEffect(() => {
    if (!hasProcessingSource || !projectId) return;
    const interval = window.setInterval(() => { if (!document.hidden) void refresh(projectId); }, 8000);
    return () => window.clearInterval(interval);
  }, [hasProcessingSource, projectId, refresh]);

  const leaveReview = () => {
    if (view === "organize" && reviewDirty && !window.confirm("Há correções não salvas. Sair e descartá-las?")) return false;
    setReviewDirty(false);
    return true;
  };
  useEffect(()=>{
    const follow=()=>{
      const id=linkedTopic();
      if(!id){setTarget("");return;}
      if(!leaveReview()){clearTopicLink();return;}
      if(view==="overview"&&document.getElementById("topico-"+id)){setTarget(id);return;}
      pendingLink.current=id;
      void refresh();
    };
    window.addEventListener("hashchange",follow);
    return ()=>window.removeEventListener("hashchange",follow);
  },[refresh,view,reviewDirty]);

  const chooseProject = (id: string) => { if (!leaveReview()) return; clearTopicLink();setTarget(""); setShowCreateProject(false); setSelectedItem(null); setShowManual(false); setProjectId(id); setReviewSourceId(""); localStorage.setItem("organizador_project", id); setView("overview"); setMenu(false);setMemory(null);setTopicId("");setSourceFocus("");setUpdates([]);void refresh(id); };
  const after = async (message = "Alterações salvas") => { await refresh(); setNotice(message); setTimeout(() => setNotice(""), 5000); };
  const openItem = async (item: Item) => {
    const seq=++drawerId.current;setUpdates([]);setSelectedItem(item);
    try { const result = await api<{ updates: Update[] }>(`/api/projects/${projectId}/items/${item.id}/updates`); if(seq===drawerId.current)setUpdates(result.updates); }
    catch { if(seq===drawerId.current)setUpdates([]); }
  };

  if (inviteToken) return <InviteScreen token={inviteToken} />;
  if (loading) return <div className="center-screen"><div className="spinner" /><p>Carregando seu espaço de trabalho...</p></div>;
  if (!state&&error) return <div className="center-screen"><p role="alert">Não foi possível abrir o Organizador. {error}</p><button className="button primary" onClick={()=>{setLoading(true);setError("");void refresh();}}>Tentar novamente</button></div>;
  if (!state) return <LoginScreen onLogin={() => { setLoading(true); void refresh(); }} />;

  const project = state.project;
  const items = state.items || [];
  const sources = state.sources || [];
  const nodes = state.nodes || [];
  const paths=categoryOptions(nodes);
  const focusedSummary=state.topicSummaries?.find(s=>s.node_id===topicId);
  const byId=new Map(items.map(i=>[i.id,i]));
  const openOriginal=(item:Item)=>openItem(byId.get(item.id)||item);
  const focus=nodes.find(n=>!n.archived&&n.id===topicId);
  const navigate=(next:View,id="")=>{
    if((next!==view||showCreateProject)&&!leaveReview())return;
    if(next!=="overview"){clearTopicLink();setTarget("");}
    setShowCreateProject(false);setMenu(false);setView(next);setTopicId(id);setSourceFocus("");
    window.scrollTo(0,0);
  };
  const go=(id:string)=>navigate("topic",id);
  const nav=(entries:typeof views)=>entries.map(({id,label,icon:Icon})=>
    <button key={id} aria-current={!showCreateProject&&view===id?"page":undefined} className="rail-link" disabled={!project} onClick={()=>navigate(id)}><Icon/>{label}</button>);

  return <div className="shell studio">
    {menu&&<button aria-label="Fechar menu" className="rail-mask" onClick={()=>setMenu(false)}/>}
    <aside className="sidebar rail" data-open={menu}>
      <div className="rail-brand"><PanelsTopLeft/>Organizador<button className="mobile-toggle" onClick={()=>setMenu(false)} aria-label="Fechar navegação"><X/></button></div>
      <div className="rail-label">Projeto<button title="Novo projeto" aria-label="Novo projeto" onClick={()=>{if(leaveReview()){setShowCreateProject(true);setMenu(false);setError("");}}}><Plus size={16}/></button></div>
      <select className="project-select" value={projectId} onChange={(event) => chooseProject(event.target.value)} aria-label="Selecionar projeto">
        <option value="">Selecionar projeto</option>
        {state.projects.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
      </select>
      <button type="button" className="development-project" onClick={() => {
        if (leaveReview()) window.location.assign("/relatorio-vivo");
      }}><PanelsTopLeft size={17} aria-hidden="true"/>Projeto em desenvolvimento</button>
      <nav aria-label="Navegação principal">{nav(views.slice(0,5))}</nav>
      {project&&<ProjectTree key={project.id} nodes={nodes} selected={view==="topic"?topicId:""} go={go} edit={()=>navigate("structure")}/>}
      <div className="rail-end"><details open={views.slice(5).some(v=>v.id===view)}><summary><Settings2 size={17}/>Ferramentas e ajustes</summary>{nav(views.slice(5))}</details>
      <div className="account"><span className="avatar">{state.user.email.charAt(0).toUpperCase()}</span><div><strong>{state.user.email.split("@")[0]}</strong><small>{state.user.email}</small></div><button title="Sair" onClick={async()=>{if(!leaveReview())return;await post("/api/auth/logout",{});refreshId.current++;setState(null);setMenu(false);setView("overview");}}><LogOut size={16}/></button></div></div>
    </aside>
    <main className="main">
      <header className="topbar">
        <button aria-label="Abrir navegação" aria-expanded={menu} className="mobile-toggle" onClick={()=>setMenu(true)}><Menu/></button>
        <div className="breadcrumb">{project?.name||"Organizador"} <span>/</span> {showCreateProject?"Novo projeto":view==="topic"?focus?.title:views.find(v=>v.id===view)?.label}</div>
        {project&&!showCreateProject&&<div className="top-actions">
          <button className="memory-trigger" onClick={()=>setMemory("")} aria-label="Pesquisar na memória"><Search size={17}/><span>Pesquisar</span><kbd>Ctrl K</kbd></button>
          <button className="button primary" onClick={()=>{if(!leaveReview())return;setSourceFocus("");setView("sources");setComposerFocus(v=>v+1);}}><Plus size={16}/>Registrar</button></div>}
      </header>
      {memory!==null&&project&&project.id===projectId&&<MemoryDialog key={"memory-"+project.id} projectId={project.id} initial={memory.text} relatedId={memory.relatedId} close={()=>setMemory(null)} ask={()=>{setMemory(null);navigate("brain");}} select={hit=>{
        setMemory(null);
        const item=items.find(i=>i.id===hit.item_id);
        if(item)void openItem(item);
        else if(hit.node_id&&hit.kind!=="fonte")go(hit.node_id);
        else if(hit.kind==="fonte"){if(!leaveReview())return;setComposerFocus(0);setSourceFocus(hit.id);setView("sources");}
        else {
          if(!leaveReview())return;
          setView("context");
          requestAnimationFrame(()=>document.getElementById("context-"+hit.id)?.scrollIntoView({block:"center"}));
        }
      }}/>}
      {error && <div className="alert error" role="alert">{error}<button onClick={() => setError("")}>×</button></div>}
      {notice && <div className="alert success" role="status">{notice}<button onClick={() => setNotice("")}>×</button></div>}
      {!project || showCreateProject ? <CreateProject key={showCreateProject?"new":"first"} projects={state.projects} currentProjectId={projectId} onCancel={project?()=>setShowCreateProject(false):undefined} onCreated={(id) => chooseProject(id)} setBusy={setBusy} busy={busy} setError={setError} /> : project.id!==projectId ? <p role="status">Abrindo projeto…</p> : <div className="content" key={project.id}>
        {view==="home"&&<ProjectHome project={project} items={projectDecisions(items,state.decisions||[])} paths={paths} open={openOriginal} report={()=>navigate("overview")} search={()=>setMemory("")} go={go}>
          <FollowUpPanel links={state.links} items={items} options={paths} onOpen={openItem}/>
        </ProjectHome>}
        {view==="topic"&&(focus?<TopicSpace key={focus.id} node={focus} nodes={nodes} path={paths.find(p=>p.id===focus.id)?.label||focus.title} items={items} open={openItem} search={setMemory} go={go}
          connections={item=><Connections key={projectId+item.id} item={item} items={items} paths={paths} links={state.links||[]} save={async body=>{await post("/api/projects/"+projectId+"/connections",body);await refresh(projectId);}}/>}
          synthesis={focusedSummary&&<details className="brief-details"><summary>Ver síntese do tópico</summary>
            <TopicSynthesis key={focus.id} open={id=>{const item=byId.get(id);if(item)void openItem(item);}} value={focusedSummary} isMainSection={!focus.parent_id} onRetry={async()=>{await post(`/api/projects/${project.id}/topics/${focus.id}/summary/retry`,{});await refresh(projectId);}}/>
          </details>}>
          <TopicQuickUpdate projectId={projectId} node={focus} onRefresh={()=>refresh(projectId)}/>
        </TopicSpace>:<p>Tópico indisponível. Escolha outro na estrutura.</p>)}
        {view === "brain" && project.id === projectId && <SecondBrainView key={projectId} items={items} paths={paths} onRefresh={()=>refresh(projectId)} projectId={projectId} onOpenSource={(source) => { const item = items.find(i => i.id === source.item_id); if(item) void openItem(item); else setView(source.kind === "estrutura" ? "structure" : source.kind === "tarefa" ? "tasks" : source.node_id ? "overview" : source.kind === "contexto" ? "context" : source.kind === "fonte" ? "sources" : "items"); }} />}
        {view === "tasks" && project.id === projectId && <TasksView key={projectId} projectId={projectId} owner={project.role === "owner"} />}
        {view === "overview" && <LivingReportView target={target} decisions={state.decisions} links={state.links} project={project} items={items} nodes={nodes} topicSummaries={state.topicSummaries || []} executiveSummaries={state.executiveSummaries || []} syncedAt={syncedAt} onRefresh={() => refresh(projectId)} onOpen={openItem} onCompose={() => { setView("sources"); setComposerFocus((value) => value + 1); }} />}
        {view === "items" && <ItemsView items={items} nodes={nodes} onOpen={openItem} onManual={() => setShowManual(true)} />}
        {view === "organize" && <OrganizeView projectId={projectId} items={items} nodes={nodes} sources={sources} sourceId={reviewSourceId} onSourceChange={setReviewSourceId} onDirtyChange={setReviewDirty} onRefresh={after} onOpen={openItem} setError={setError} />}
        {view === "sources" && <SourcesView sources={sources} projectId={projectId} onRefresh={after} onReview={(id) => { setReviewSourceId(id); setView("organize"); }} setError={setError} focusSignal={composerFocus} target={sourceFocus} />}
        {view === "context" && <ContextView key={projectId} entries={state.contextEntries || []} projectId={projectId} owner={project.role === "owner"} onRefresh={after} setError={setError} />}
        {view === "structure" && <StructureView nodes={nodes} projectId={projectId} owner={project.role === "owner"} onRefresh={after} setError={setError} />}
        {view === "people" && <PeopleView members={state.members || []} invitations={state.invitations || []} projectId={projectId} owner={project.role === "owner"} onRefresh={after} setError={setError} />}
        {view === "reports" && <ReportsView items={items} nodes={nodes} project={project} contextCount={(state.contextEntries || []).filter((entry) => !entry.archived).length} />}
      </div>}
    </main>
    {showManual && project && <ManualModal projectId={projectId} nodes={nodes} close={() => setShowManual(false)} onDone={async (message) => { await after(message); setView("overview"); }} setError={setError} />}
    {selectedItem && project && <ItemDrawer item={selectedItem} nodes={nodes} updates={updates} projectId={projectId} close={() => setSelectedItem(null)} onDone={async () => { await after(); setSelectedItem(null); }} setError={setError} />}
  </div>;
}

function LoginScreen({ onLogin }: { onLogin: () => void }) {
  const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  return <div className="auth-page"><div className="auth-art"><div className="auth-logo">GS</div><div><span className="eyebrow">INTELIGÊNCIA COMPARTILHADA</span><h1>Informação organizada.<br /><i>Decisões mais claras.</i></h1><p>Um lugar para reunir o que o projeto sabe, acompanhar o que mudou e encontrar o próximo passo.</p></div><small>Organizador Grande Sertão · Acesso restrito</small></div><div className="auth-side"><form className="auth-card" onSubmit={async (event) => { event.preventDefault(); setBusy(true); try { await post("/api/auth/login", { email, password }); onLogin(); } catch (cause) { setError(cause instanceof Error ? cause.message : "Falha no login"); } finally { setBusy(false); } }}><div className="eyebrow">BEM-VINDO DE VOLTA</div><h2>Acesse seu espaço</h2><p>Entre com o e-mail que recebeu acesso ao projeto.</p>{error && <div className="form-error">{error}</div>}<label>E-mail<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required placeholder="voce@empresa.com" /></label><label>Senha<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required placeholder="Sua senha" /></label><button className="button primary wide" disabled={busy}>{busy ? "Entrando..." : "Entrar no Organizador →"}</button><small>Recebeu um convite? Abra o link enviado ao seu e-mail.</small></form></div></div>;
}

function InviteScreen({ token }: { token: string }) {
  const [details, setDetails] = useState<{ email: string; projectName: string } | null>(null); const [password, setPassword] = useState(""); const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  useEffect(() => { void api<{ email: string; projectName: string }>(`/api/invitations/${token}`).then(setDetails).catch((cause) => setError(cause.message)); }, [token]);
  return <div className="invite-page"><div className="brand-mark big">GS</div><div className="auth-card"><div className="eyebrow">CONVITE PARA COLABORAR</div><h1>{details ? `Participe de ${details.projectName}` : "Abrindo convite"}</h1>{error && <div className="form-error">{error}</div>}{details && <form onSubmit={async (event) => { event.preventDefault(); setBusy(true); try { const result = await post<{ projectId: string }>(`/api/invitations/${token}/accept`, { password }); localStorage.setItem("organizador_project", result.projectId); window.location.href = "/"; } catch (cause) { setError(cause instanceof Error ? cause.message : "Falha ao aceitar convite"); } finally { setBusy(false); } }}><p>Convite para <strong>{details.email}</strong>. Se você já tem conta, informe sua senha; caso contrário, crie uma senha de pelo menos 12 caracteres.</p><label>Senha<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Sua senha" required /></label><button className="button primary wide" disabled={busy}>{busy ? "Confirmando..." : "Aceitar convite →"}</button></form>}</div></div>;
}

export function CreateProject({ onCreated, busy, setBusy, setError, projects=[], currentProjectId='', onCancel }: { onCreated: (id: string) => void; busy: boolean; setBusy: (value: boolean) => void; setError: (value: string) => void; projects?: Project[]; currentProjectId?: string; onCancel?:()=>void }) {
  const [name,setName]=useState(''),[description,setDescription]=useState('');
  const [template,setTemplate]=useState(currentProjectId||'template');const submitting=useRef(false);
  return <div className="content"><div className="empty-project"><div className="eyebrow">ESPAÇO DE TRABALHO</div><h1>Novo projeto</h1><p>Comece com a estrutura de um projeto existente, com o modelo inicial ou em branco. Você poderá adaptar os tópicos depois.</p><form onSubmit={async event=>{event.preventDefault();if(submitting.current)return;submitting.current=true;setBusy(true);try{const result=await post<{id:string}>('/api/projects',{name,description,withTemplate:template==='template',...(template!=='template'&&template!=='blank'?{structureProjectId:template}:{})});onCreated(result.id);}catch(cause){setError(cause instanceof Error?cause.message:'Falha ao criar projeto');}finally{submitting.current=false;setBusy(false);}}}><label>Nome do projeto<input required minLength={3} maxLength={200} placeholder="Ex.: Guaporé" value={name} onChange={e=>setName(e.target.value)}/></label><label>Descrição <span>(opcional)</span><textarea value={description} onChange={e=>setDescription(e.target.value)} rows={3}/></label><label>Estrutura inicial<select value={template} onChange={e=>setTemplate(e.target.value)}>{projects.map(p=><option key={p.id} value={p.id}>Copiar estrutura de {p.name}</option>)}<option value="template">Modelo inicial Grande Sertão</option><option value="blank">Começar em branco</option></select></label><p className="muted-text">São copiados somente os tópicos ativos e sua hierarquia. Assuntos, documentos, histórico, participantes e vínculo com o Chatask não são copiados.</p><div className="modal-actions">{onCancel&&<button type="button" className="button ghost" disabled={busy} onClick={onCancel}>Cancelar</button>}<button className="button primary" disabled={busy}>{busy?'Criando…':'Criar projeto'}</button></div></form></div></div>;
}

function Empty({ icon, title, text }: { icon: string; title: string; text: string }) { return <div className="empty"><div className="empty-icon">{icon}</div><strong>{title}</strong><p>{text}</p></div>; }

function CategoryQuestion({ item, projectId, options, onRefresh }: { item: Item; projectId: string; options: { id: string; label: string }[]; onRefresh: () => Promise<void> }) {
  const [nodeId, setNodeId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  if (!options.length) return null;
  return <form className="category-question" onSubmit={async (event) => {
    event.preventDefault();
    if (!nodeId) return;
    setBusy(true);
    setError("");
    try {
      await post(`/api/projects/${projectId}/items/${item.id}/category`, { nodeId }, "PATCH");
      await onRefresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível salvar o tópico"); }
    finally { setBusy(false); }
  }}><label htmlFor={`categoria-${item.id}`}>Em qual tópico esta informação entra?</label><div><select id={`categoria-${item.id}`} value={nodeId} onChange={(event) => setNodeId(event.target.value)} required><option value="">Escolha pela estrutura do projeto</option>{options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select><button type="submit" className="button secondary" disabled={!nodeId || busy}>Confirmar tópico</button><button type="button" className="button ghost" disabled={busy} onClick={async () => {
    setBusy(true);
    setError("");
    setInfo("");
    try {
      const result = await post<{ classification: string }>(`/api/projects/${projectId}/items/${item.id}/category/suggest`, {});
      if (result.classification === "automatic") await onRefresh();
      else setInfo("A IA ainda encontrou mais de um tópico possível. Escolha o caminho acima para confirmar.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Não foi possível analisar o tópico"); }
    finally { setBusy(false); }
  }}>{busy ? "Analisando..." : "Tentar identificar com IA"}</button></div>{info && <small>{info}</small>}{error && <small role="alert">{error}</small>}</form>;
}

export function CopyTextButton({ text, label }: { text: string; label: string }) {
  const [notice,setNotice] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(()=>()=>clearTimeout(timer.current),[]);
  return <span className="copy-text-control"><button type="button" className="copy-text-button" title={label} aria-label={label} onClick={async()=>{
    clearTimeout(timer.current);
    try { await navigator.clipboard.writeText(text); setNotice("Copiado"); }
    catch { setNotice("Não foi possível copiar. Selecione o texto e copie manualmente."); }
    timer.current=setTimeout(()=>setNotice(""),3000);
  }}><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></svg></button><span className="copy-text-notice" role="status">{notice}</span></span>;
}

export function TopicSynthesis({ value, open, onRetry, isMainSection = false }: { open?:(id:string)=>void; value?: TopicSummary; onRetry: () => Promise<void>; isMainSection?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const updating = ["pending", "processing"].includes(value?.analysis_status || "");
  const unavailable = ["failed", "needs_key"].includes(value?.analysis_status || "");
  const progressLabel = value?.analysis_status === "pending" ? "Na fila para atualizar" : value?.analysis_status === "processing" ? `Analisando o histórico${value.progress_completed && value.progress_total ? ` · ${value.progress_completed}/${value.progress_total} assuntos` : ""}` : "";
  const [showOriginal,setShowOriginal]=useState(false);
  const brief=value?.brief;
  const concise=Boolean(brief?.length);
  const points: { text: string; locations: string[] }[] = [];
  if(!concise||showOriginal)for (const line of value?.summary?.split(/\r?\n/) || []) {
    const location = line.match(/^\s*◦\s+(.+)$/);
    if (location && points.length) points[points.length - 1].locations.push(location[1].trim());
    else if (line.trim()) points.push({ text: line.replace(/^\s*[•\-*]\s*/, "").trim(), locations: [] });
  }
  const bulletSummary = Boolean(value?.summary && /^[•\-*]\s/.test(value.summary));
  return <div className={`live-topic-synthesis${isMainSection ? " live-main-section-synthesis" : ""}`}>
    <div className="live-synthesis-heading"><span className="summary-title"><strong>{isMainSection ? "SÍNTESE GERAL DA SEÇÃO · POR SUBESTAÇÃO" : "SÍNTESE DO TÓPICO"}</strong>{(!concise||showOriginal)&&value?.summary && <CopyTextButton label={concise?"Copiar síntese integral":"Copiar síntese"} text={value.summary + (value.important_change ? `\n\nMudança relevante\n${value.important_change}` : "")} />}</span><small>{updating ? `${progressLabel}${value?.generated_at ? ` · versão anterior: ${dateTime(value.generated_at)}` : ""}` : value?.generated_at ? `Gerada em ${dateTime(value.generated_at)}` : ""}</small></div>
    {concise&&<CurrentBrief groups={brief!} saved={value?.analysis_status==="completed"} open={open} copy={text=><CopyTextButton label="Copiar síntese visível" text={text}/>}/>}
    {concise&&value?.summary&&<button className="brief-original" aria-expanded={showOriginal} onClick={()=>setShowOriginal(!showOriginal)}>
      {showOriginal?"Ocultar versão da IA":"Consultar síntese integral da IA, sem revisões"}
    </button>}
    {(!concise||showOriginal)&&<>{value?.summary ? bulletSummary ? <ul className="live-synthesis-points">{points.map((point, index) => <li key={index}>{point.text}{point.locations.length > 0 && <ul className="live-synthesis-locations">{point.locations.map((location, locationIndex) => <li key={locationIndex}>{location}</li>)}</ul>}</li>)}</ul> : <p>{value.summary}</p> : <p className="live-synthesis-placeholder">{unavailable ? "Síntese ainda indisponível." : "Analisando o histórico deste tópico..."}</p>}
    {value?.important_change && readableChange(value.important_change) && <div className="live-synthesis-change"><strong>Mudança relevante</strong><p>{value.important_change}</p></div>}
    </>}
    {unavailable && <div className="live-synthesis-error"><span>{/síntese incompleta|deixou de atualizar um assunto/.test(value?.analysis_error || "") ? "A IA retornou uma resposta incompleta. A síntese anterior foi preservada." : "Não foi possível atualizar a síntese."}</span><button disabled={busy} onClick={async () => { setBusy(true); setError(""); try { await onRetry(); } catch (cause) { setError(cause instanceof Error ? cause.message : "Falha ao tentar novamente"); } finally { setBusy(false); } }}>{busy ? "Tentando..." : "Tentar novamente"}</button>{error && <span role="alert">{error}</span>}</div>}
  </div>;
}

export function ExecutiveSummaryView({ value, onRetry }: { value?: ExecutiveSummary; onRetry: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const updating = ["pending", "processing", "waiting"].includes(value?.analysis_status || "");
  const unavailable = ["failed", "needs_key"].includes(value?.analysis_status || "");
  const status = value?.analysis_status === "waiting" ? "Aguardando a síntese detalhada" : value?.analysis_status === "pending" ? "Na fila para atualizar" : value?.analysis_status === "processing" ? "Preparando resumo" : "";
  return <div className="live-executive-summary">
    <div className="live-synthesis-heading"><span className="summary-title"><strong>RESUMO EXECUTIVO · POR SUBESTAÇÃO</strong>{value?.summary && <CopyTextButton label="Copiar resumo executivo" text={value.summary} />}</span><small>{updating ? `${status}${value?.generated_at ? ` · versão anterior: ${dateTime(value.generated_at)}` : ""}` : value?.generated_at ? `Atualizado em ${dateTime(value.generated_at)}` : ""}</small></div>
    {value?.summary ? value.summary.startsWith("• ")?<div className="station-executive">{value.summary.split(/(?:^|\n)• /).filter(Boolean).map((part,index)=>{
      const [heading,...body]=part.trim().split("\n");
      return <section key={index}><strong>{heading}</strong>{body.length>0&&<p>{body.join("\n")}</p>}</section>;
    })}</div>:<p>{value.summary}</p> : <p className="live-executive-placeholder">{unavailable ? "Resumo executivo indisponível." : "O resumo aparecerá após a síntese desta seção."}</p>}
    {unavailable && <div className="live-synthesis-error"><span>Não foi possível atualizar o resumo executivo.</span><button disabled={busy} onClick={async () => { setBusy(true); setError(""); try { await onRetry(); } catch (cause) { setError(cause instanceof Error ? cause.message : "Falha ao tentar novamente"); } finally { setBusy(false); } }}>{busy ? "Tentando..." : "Tentar novamente"}</button>{error && <span role="alert">{error}</span>}</div>}
  </div>;
}

type TopicMessage = {source_id:string;state:string;body:string;message:string;question:string;can_undo:boolean;author:string;created_at:string;changes:{title:string;before:string;after:string}[]};
export function TopicQuickUpdate({ projectId, node, onRefresh }: { projectId: string; node: Node; onRefresh: () => Promise<void> }) {
  const [body,setBody]=useState("");
  const [sending,setSending]=useState(false);
  const [messages,setMessages]=useState<TopicMessage[]>([]);
  const [error,setError]=useState("");
  const [revision,setRevision]=useState(0);
  const [conversationOpen,setConversationOpen]=useState(false);
  const refresh=useRef(onRefresh);refresh.current=onRefresh;
  const delivered=useRef(new Set<string>());
  const base=`/api/projects/${projectId}/nodes/${node.id}`;
  useEffect(()=>{
    if(!conversationOpen&&!revision)return;
    let active=true;let timer:ReturnType<typeof setTimeout>;
    const load=async()=>{try{
      const result=await api<{messages:TopicMessage[]}>(`${base}/conversation`);
      if(!active)return;setMessages(result.messages);
      let changed=false;
      for(const m of result.messages)if(m.state!=='pending'&&!delivered.current.has(m.source_id+':'+m.state)){delivered.current.add(m.source_id+':'+m.state);if(revision>0)changed=true;}
      if(changed)await refresh.current();
      if(active&&result.messages.some(m=>m.state==='pending'))timer=setTimeout(()=>void load(),2000);
    }catch(cause){if(active){setError(cause instanceof Error?cause.message:"Falha ao consultar a conversa");timer=setTimeout(()=>void load(),5000);}}};
    void load();return()=>{active=false;clearTimeout(timer);};
  },[base,revision,conversationOpen]);
  const pending=messages.some(m=>m.state==='pending');
  return <div className="live-quick-update">
    {!conversationOpen&&!revision&&<button type="button" className="chat-link" onClick={()=>setConversationOpen(true)}>Ver conversas anteriores</button>}
    {messages.length>0&&<details open={Boolean(revision)}><summary>Conversa e correções deste tópico ({messages.length})</summary>{messages.map(m=><article key={m.source_id} className="knowledge-block"><small>{m.author} · {dateTime(m.created_at)}</small><p><strong>Pedido:</strong> {m.body}</p><p role="status">{m.state==='pending'?'Interpretando a mensagem…':m.state==='undone'?'Alteração desfeita. A memória anterior foi restaurada.':m.state==='applied'?`Aplicado. ${m.message} A síntese e os resumos serão atualizados.`:m.message}</p>{m.question&&m.state==='clarify'&&<p><strong>{m.question}</strong> Responda no campo abaixo.</p>}{m.changes.length>0&&<details><summary>Conferir o que mudou</summary>{m.changes.map((c,i)=><div key={i}><strong>{c.title}</strong><p>Antes: {c.before||'Assunto novo'}</p><p>Agora: {c.after}</p></div>)}</details>}{m.can_undo&&<button type="button" disabled={sending} onClick={async()=>{setSending(true);setError("");try{await post(`/api/projects/${projectId}/topic-messages/${m.source_id}/undo`,{});setRevision(v=>v+1);await onRefresh();}catch(cause){setError(cause instanceof Error?cause.message:"Não foi possível desfazer");}finally{setSending(false);}}}>Desfazer alteração</button>}{m.state==='failed'&&<button type="button" onClick={()=>setBody(m.body)}>Editar e reenviar pedido</button>}</article>)}</details>}
    <form onSubmit={async event=>{
      event.preventDefault();const note=body.trim();if(!note||sending||pending)return;
      setSending(true);setError("");try{await post(`${base}/updates`,{body:note});setBody("");setRevision(v=>v+1);}catch(cause){setError(cause instanceof Error?cause.message:"Não foi possível enviar");}finally{setSending(false);}
    }}><div className="live-quick-update-row"><textarea aria-label={`Escrever atualização em ${node.title}`} onFocus={()=>setConversationOpen(true)} rows={2} maxLength={180000} value={body} onChange={event=>{setBody(event.target.value);setError("");}} placeholder="Conte uma novidade ou peça uma correção: ‘já foi entregue, falta apenas comissionar’ ou ‘deixe mais objetivo’…"/><button type="submit" disabled={!body.trim()||sending||pending}>{sending?'Enviando…':pending?'Interpretando…':'Enviar'}</button></div></form>
    <small>Novidades, correções e organização são interpretadas automaticamente. O histórico fica preservado.</small>
    {error&&<small className="live-quick-update-error" role="alert">{error}</small>}
  </div>;
}

const urgentItem = (item: Item) => item.status !== "concluido" && Boolean(item.attention || item.status === "bloqueado" || isOverdue(item));
const openItem = (item: Item) => !["concluido", "informativo"].includes(item.status);
const priority = (item: Item) => urgentItem(item) ? 0 : openItem(item) ? 1 : item.status === "informativo" ? 2 : 3;
const byPriority = (a: Item, b: Item) => priority(a) - priority(b) || b.updated_at.localeCompare(a.updated_at);

function readableChange(value?:string){
  return Boolean(value&&!/changed_item_id|change_before|change_after|[a-f0-9]{8}-[a-f0-9]{4}-/i.test(value));
}

function briefText(text: string, limit: number) {
  const words = text.trim().split(/\s+/);
  if (words.length <= limit) return text.trim();
  const excerpt = words.slice(0, limit).join(" ");
  const end = excerpt.search(/[.!?](?=\s|$)/);
  return end >= 0 ? excerpt.slice(0, end + 1) + " …" : excerpt + "…";
}

function TopicBrief({ items, open }: { items: Item[]; open: (item: Item) => void }) {
  const ordered = [...items].sort(byPriority);
  const visible = ordered.filter(item => priority(item) < 3).slice(0, 3);
  const row = (item: Item) => <div className="brief-row" key={item.id}>
    <div><button onClick={() => open(item)}>{item.title}</button> <Status item={item} />
      {!!item.attention && <span className="live-attention">Ponto de atenção</span>}</div>
    <p>{situation(item)}</p>
    {(item.report_station?.warning||item.scope_warning)&&<small className="station-warning">{item.report_station?.warning||item.scope_warning}</small>}
    <small>{[item.report_station?.names.join(" / ")||(!item.report_station?.warning&&item.location), item.responsible, item.due_date && "Prazo " + date(item.due_date+"T12:00:00"), "Atualizado em " + date(item.updated_at)].filter(Boolean).join(" · ")}</small>
  </div>;
  const more = ordered.slice(visible.length);
  return <>{visible.map(row)}{more.length > 0 && <details className="brief-details">
    <summary>{more.filter(urgentItem).length > 0 && "Há outros pontos de atenção · "}{more.every(i => i.status === "concluido") ? "Concluídos" : "Outros assuntos"} ({more.length})</summary>
    {more.map(row)}
  </details>}</>;
}

function FollowUpPanel({items, options, onOpen,links}: {
  links?:Link[];
  items: Item[];
  options: {id: string; label: string}[];
  onOpen: (item: Item) => Promise<void>;
}) {
  const paths = new Map(options.map(node => [node.id, node.label]));
  const alerts = followUp(items.filter(item => !item.node_id || paths.has(item.node_id)),new Date(),links);
  if (!alerts.length) return null;
  const link = (item: Item) => <button key={item.id} type="button" onClick={() => void onOpen(item)}>
    <small>{item.node_id ? paths.get(item.node_id) : "Sem categoria"}</small>
    <strong>{item.title}</strong>{item.location && " · " + item.location}
    {item.due_date && " · " + item.due_date.split("-").reverse().join("/")} ↗
  </button>;
  const row = ({item,reasons,related}: typeof alerts[number]) => <li key={item.id}>
    {link(item)}
    <p>{reasons.join(" ")}</p>
    {related.length > 0 && <div>Comparar com {related.map(link)}</div>}
  </li>;
  return <details className="follow-up" aria-label="Acompanhamento proativo">
    <summary>O que precisa de revisão <span>{alerts.length}</span></summary>
    <ul>{alerts.slice(0,3).map(row)}</ul>
    {alerts.length > 3 && <details className="brief-details">
      <summary>Ver mais avisos ({alerts.length - 3})</summary>
      <ul>{alerts.slice(3).map(row)}</ul>
    </details>}
  </details>;
}

function StructureDigest({synthesis, executive, records}:{
  synthesis?:TopicSummary; executive?:ExecutiveSummary; records:Item[];
}) {
  const groups=synthesis?.brief?.filter(group=>group.rows.length) || [];
  const reviewed=groups.some(group=>group.rows.some(row=>row.reviewed || row.warning));
  const current=executive?.analysis_status==="completed" && !reviewed &&
    (!synthesis || synthesis.analysis_status==="completed" &&
      (!synthesis.generated_at || Date.parse(executive.generated_at || "")>=Date.parse(synthesis.generated_at)));
  const summary=current && executive.summary.trim() || (!groups.length && synthesis?.analysis_status==="completed" && synthesis.summary.trim());
  if(summary) return <div className="structure-digest">{summary}</div>;
  if(groups.length) return <div className="structure-digest">{groups.map(group=>{
    const rows=group.rows.filter((row,index)=>index<2 || row.priority===0 || row.reviewed || row.warning);
    return <div key={group.name}>
      <strong>{group.name}</strong>
      <ul>{rows.map((row,index)=><li key={index}>{row.title}{row.detail && row.detail!==row.title && " — "+row.detail}
        {row.warning && <em> · {row.warning}</em>}</li>)}</ul>
      {rows.length<group.rows.length && <small>Mais {group.rows.length-rows.length} na síntese</small>}
    </div>;
  })}</div>;
  const latest=records.reduce((a,b)=>a.updated_at>b.updated_at?a:b);
  return <div className="structure-digest"><small>Último registro · </small>{latest.title}{latest.summary && " — "+latest.summary}</div>;
}

const reportModes = [
  {label:"Por caixa", icon:Library, hint:"Sínteses e atualizações na ordem da estrutura"},
  {label:"Executiva", icon:LayoutDashboard, hint:"Prioridades e bloqueios do projeto"},
  {label:"Gerencial", icon:Layers, hint:"Assuntos agrupados por subestação"},
  {label:"Analítica", icon:BookOpen, hint:"Relatório completo com acesso às fontes"},
];

function searchTerms(value:string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase()
    .replace(/\b([a-z]{1,4})[-_ ]+(\d+[a-z]?)\b/g,"$1$2")
    .replace(/\b(?:trafos?|transformadores)\b/g,"transformador")
    .match(/[a-z0-9]+/g) || [];
}

export function LivingReportView({ target, project, items, nodes, topicSummaries, executiveSummaries, syncedAt, onRefresh, onOpen, onCompose,links,decisions=[] }: {
  target?:string;
  decisions?:Decision[];
  links?:Link[];
  project: Project;
  items: Item[];
  nodes: Node[];
  topicSummaries: TopicSummary[];
  executiveSummaries: ExecutiveSummary[];
  syncedAt: string | null;
  onRefresh: () => Promise<void>;
  onOpen: (item: Item) => Promise<void>;
  onCompose: () => void;
}) {
  const [itemHistory, setItemHistory] = useState<Record<string, HistoryEntry[]>>({});
  const [historyError, setHistoryError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [mode,setMode]=useState("Por caixa");
  const [place,setPlace]=useState("");
  const [search,setSearch]=useState("");
  const reading=mode==="Por caixa";
  const full=mode==="Analítica";
  const [filter, setFilter] = useState("Destaques");
  const [expandedHistoryNodes, setExpandedHistoryNodes] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    setPlace("");
    setSearch("");
    setMode("Por caixa");
    setFilter("Destaques");
    setExpandedHistoryNodes(new Set());
    setItemHistory({});
    setHistoryError(false);
  }, [project.id]);

  useEffect(()=>{
    if(!target)return;
    if(mode!=="Analítica")setMode("Por caixa");
    const timer=window.setTimeout(()=>{
      const section=document.getElementById("topico-"+target);
      section?.scrollIntoView?.({block:"start"});
      section?.focus({preventScroll:true});
    },0);
    return ()=>window.clearTimeout(timer);
  },[project.id,target]);

  const activeNodes = nodes.filter((node) => !node.archived);
  const activeIds = new Set(activeNodes.map((node) => node.id));
  const unclassified = items.filter((item) => !item.node_id || !activeIds.has(item.node_id));
  const needsHistory = expandedHistoryNodes.size > 0 && (full||mode==="Por caixa");
  useEffect(() => {
    if (!needsHistory) return;
    let active = true;
    api<{ updates: HistoryEntry[] }>(`/api/projects/${project.id}/history`)
      .then(({ updates }) => {
        if (!active) return;
        const grouped: Record<string, HistoryEntry[]> = {};
        for (const update of updates) (grouped[update.item_id] ||= []).push(update);
        setItemHistory(grouped);
        setHistoryError(false);
      })
      .catch(() => { if (active) setHistoryError(true); });
    return () => { active = false; };
  }, [project.id, items, needsHistory]);

  const childrenByParent = new Map<string | null, Node[]>();
  for (const node of activeNodes) {
    const parent = node.parent_id && activeIds.has(node.parent_id) ? node.parent_id : null;
    const children = childrenByParent.get(parent) || [];
    children.push(node);
    childrenByParent.set(parent, children);
  }
  for (const children of childrenByParent.values()) children.sort((a, b) => a.sort_order - b.sort_order || a.title.localeCompare(b.title, "pt-BR"));

  const itemsByNode = new Map<string, Item[]>();
  for (const item of items) {
    if (!item.node_id || !activeIds.has(item.node_id)) continue;
    const group = itemsByNode.get(item.node_id) || [];
    group.push(item);
    itemsByNode.set(item.node_id, group);
  }
  const options = categoryOptions(nodes);
  const reviewed=new Set(decisions.flatMap(d=>d.sources.map(s=>s.id)));
  const stationChecks=items.filter(i=>i.node_id&&activeIds.has(i.node_id)&&(i.report_station?.warning||(!reviewed.has(i.id)&&(i.memory_warning||i.scope_warning))));
  const stationPaths=new Map(options.map(p=>[p.id,p.label]));
  const summaryByNode = new Map(topicSummaries.map((summary) => [summary.node_id, summary]));
  const executiveByNode = new Map(executiveSummaries.map((summary) => [summary.node_id, summary]));
  const roots = childrenByParent.get(null) || [];
  const countUnder = (id: string): number => (itemsByNode.get(id)?.length || 0) + (childrenByParent.get(id) || []).reduce((total, child) => total + countUnder(child.id), 0);
  const historyNodesUnder = (id: string): string[] => [
    ...((itemsByNode.get(id)?.length || 0) > 0 ? [id] : []),
    ...(childrenByParent.get(id) || []).flatMap((child) => historyNodesUnder(child.id)),
  ];
  const toggleHistory = (id: string) => {
    const ids = historyNodesUnder(id);
    setExpandedHistoryNodes((current) => {
      const next = new Set(current);
      const allExpanded = ids.every((nodeId) => next.has(nodeId));
      for (const nodeId of ids) if (allExpanded) next.delete(nodeId); else next.add(nodeId);
      return next;
    });
  };
  const openCount = items.filter((item) => item.status !== "concluido" && item.status !== "informativo").length;
  const attentionCount = items.filter((item) => item.attention || item.status === "bloqueado").length;
  const overdueCount = items.filter(isOverdue).length;
  const emptyLeafCount = activeNodes.filter((node) => !(childrenByParent.get(node.id)?.length) && !(itemsByNode.get(node.id)?.length)).length;
  const queuedSummaries = topicSummaries.filter((summary) => summary.analysis_status === "pending").length;
  const processingSummaries = topicSummaries.filter((summary) => summary.analysis_status === "processing").length;
  const completedSummaries = topicSummaries.filter((summary) => summary.analysis_status === "completed").length;

  const changed = topicSummaries.filter(s => s.analysis_status === "completed" && s.important_change && activeIds.has(s.node_id))
    .sort((a,b) => (b.generated_at || "").localeCompare(a.generated_at || ""));
  const latestChange = changed.find(s=>readableChange(s.important_change));
  const recent = (item: Item) => Date.parse(item.updated_at) >= Date.now() - 7 * 86400000;
  const views: Record<string, (item: Item) => boolean> = {
    Destaques: item => urgentItem(item) || openItem(item) || recent(item),
    Pendências: openItem, Riscos: urgentItem, "Últimos 7 dias": recent,
    Concluídos: item => item.status === "concluido", Todos: () => true,
  };
  const projected=projectDecisions(items,decisions);
  const byItem=new Map(items.map(i=>[i.id,i]));
  const highlightsBySite=[...new Set(projected.map(site))].sort((a,b)=>a.localeCompare(b,"pt-BR"));
  const selectedPlace=highlightsBySite.includes(place)?place:"";
  const terms=searchTerms(search);
  const matches=(item:Item)=>{
    if(!terms.length)return true;
    const words=searchTerms([item.title,site(item),stationPaths.get(item.node_id||""),item.supplier,
      item.responsible,item.discipline,item.summary].join(" | "));
    return terms.every(term=>words.some(word=>/\d/.test(term)?word===term:word.startsWith(term)));
  };
  const ranked=projected.filter(i=>!selectedPlace||site(i)===selectedPlace).filter(views[filter]).filter(matches).sort(filter==="Últimos 7 dias"
    ? (a,b)=>b.updated_at.localeCompare(a.updated_at)
    : (a,b)=>Number(b.status==="bloqueado")-Number(a.status==="bloqueado")||byPriority(a,b));
  const highlights=filter==="Destaques"?diversify(ranked):ranked;
  const limit=filter==="Destaques"?Math.max(4,ranked.filter(i=>i.status==="bloqueado").length):4;
  const siteLimit=(list:Item[])=>filter==="Destaques"?Math.max(3,list.filter(i=>i.status==="bloqueado").length):3;
  const stations=new Map<string,Item[]>();
  for(const item of ranked){
    const key=site(item);
    if(!stations.has(key))stations.set(key,[]);
    stations.get(key)!.push(item);
  }
  const highlight = (item:Item) => <li key={item.id}>
    <button className="report-subject" onClick={()=>void onOpen(byItem.get(item.id)||item)}>
      {mode!=="Gerencial"&&site(item)+" · "}{item.title}</button>
    <Status item={item} />
    {item.scope_warning&&<p className="station-warning">{item.scope_warning}</p>}
    {situation(item)!==item.title&&<p>{situation(item)}</p>}
    <small>{[item.discipline,item.responsible,item.due_date&&"Prazo "+date(item.due_date+"T12:00:00"),"Atualizado em "+date(item.updated_at)].filter(Boolean).join(" · ")}</small>
  </li>;

  const topic = (item: Item, needsCategory = false) => {
    const allUpdates = itemHistory[item.id] || [];
    const previous = allUpdates.slice(1);
    const latest = item.latest_update?.trim();
    const summary = item.summary?.trim();
    const details = [
      item.location && `Local: ${item.location}`,
      item.discipline && `Disciplina: ${item.discipline}`,
      item.responsible && `Responsável: ${item.responsible}`,
      item.supplier && `Fornecedor: ${item.supplier}`,
      item.due_date && `Prazo: ${date(item.due_date)}`,
    ].filter(Boolean);
    return <article className="live-topic" key={item.id}>
      <div className="live-topic-heading"><h4>{item.title}</h4><Status item={item} />{Boolean(item.attention) && <span className="live-attention">Ponto de atenção</span>}</div>
      <p className="live-topic-summary">{summary || latest || "Ainda sem resumo do assunto."}</p>
      {details.length > 0 && <p className="live-topic-details">{details.join(" · ")}</p>}
      <div className="live-topic-update"><strong>Última atualização · {dateTime(item.latest_update_at || item.updated_at)}</strong>{latest && latest !== summary && <p>{latest}</p>}{allUpdates[0]?.evidence && allUpdates[0].evidence !== latest && allUpdates[0].evidence !== summary && <blockquote>“{allUpdates[0].evidence}”</blockquote>}<small>{item.source_title ? `Fonte: ${item.source_title}` : "Registro manual"} · {item.update_count || 0} registro(s)</small></div>
      {previous.length > 0 && <div className="live-topic-history"><strong>Histórico de atualizações</strong>{previous.map((update) => <div className="live-history-entry" key={update.id}><p><time>{dateTime(update.created_at)}</time> · {update.summary}</p>{update.evidence && update.evidence !== update.summary && <blockquote>“{update.evidence}”</blockquote>}{update.source_title && <small>Fonte: {update.source_title}</small>}</div>)}</div>}
      {needsCategory && <CategoryQuestion item={item} projectId={project.id} options={options} onRefresh={onRefresh} />}
      <button className="live-topic-action" onClick={() => void onOpen(item)}>Abrir histórico completo e atualizar →</button>
    </article>;
  };

  const renderNode = (node: Node, depth: number, sectionNumber: string): ReactNode => {
    const direct = itemsByNode.get(node.id) || [];
    const children = childrenByParent.get(node.id) || [];
    const total = countUnder(node.id);
    const branch=historyNodesUnder(node.id);
    const records=reading ? branch.flatMap(id=>itemsByNode.get(id)||[]) : [];
    const last=records.reduce((stamp,item)=>item.updated_at>stamp?item.updated_at:stamp,"");
    const historyOpen = total > 0 && branch.every((id) => expandedHistoryNodes.has(id));
    const title = depth === 0 ? <h2>{node.title}</h2> : depth === 1 ? <h3>{node.title}</h3> : <h4>{node.title}</h4>;
    const synthesis = summaryByNode.get(node.id);
    return <section className={`live-node live-depth-${Math.min(depth, 2)}`} tabIndex={-1} id={`topico-${node.id}`} key={node.id}>
      <div className="live-node-heading">{reading ? <span className="live-section-number">{sectionNumber}</span> : depth === 0 && <span className="live-section-number">{String(sectionNumber || 1).padStart(2, "0")}</span>}<div>{title}{!reading && depth === 0 && <small>{total} assunto(s) com informação</small>}</div>{last && <time dateTime={last} title={"Última atualização em "+dateTime(last)}>{date(last)}</time>}</div>
      {records.length>0 && <StructureDigest synthesis={synthesis} executive={depth===0?executiveByNode.get(node.id):undefined} records={records}/>}
      {!reading && !full && direct.length > 0 && <TopicBrief items={projectDecisions(direct,decisions)} open={item=>void onOpen(byItem.get(item.id)||item)} />}
      {total > 0 && <details className="brief-details" key={String(full)} open={full}>
        <summary>{reading ? "Ver síntese" : depth === 0 ? "Resumo executivo e síntese" : "Síntese detalhada"}{synthesis?.analysis_status === "failed" && " · Falha na atualização"}</summary>
      {depth===0&&!!synthesis?.brief?.length&&<details className="saved-executive"><summary>Consultar resumo executivo da IA, sem revisões</summary>
        <ExecutiveSummaryView value={executiveByNode.get(node.id)} onRetry={async()=>{await post(`/api/projects/${project.id}/topics/${node.id}/executive/retry`,{});await onRefresh();}}/>
      </details>}
      {depth === 0 && !synthesis?.brief?.length && <ExecutiveSummaryView value={executiveByNode.get(node.id)} onRetry={async () => { await post(`/api/projects/${project.id}/topics/${node.id}/executive/retry`, {}); await onRefresh(); }} />}
      {total > 0 && <TopicSynthesis open={id=>{const item=byItem.get(id);if(item)void onOpen(item);}} value={synthesis} isMainSection={depth === 0} onRetry={async () => { await post(`/api/projects/${project.id}/topics/${node.id}/summary/retry`, {}); await onRefresh(); }} />}
      </details>}
      <details className="brief-details brief-compose">
        <summary>{reading?"＋ Atualizar":"＋ Atualizar este tópico ou consultar a conversa"}</summary>
        <TopicQuickUpdate projectId={project.id} node={node} onRefresh={onRefresh} />
      </details>
      {total > 0 && <button type="button" className="live-history-toggle" aria-expanded={historyOpen} aria-label={`${historyOpen ? "Ocultar" : "Ver"} histórico e fontes de ${node.title}`} onClick={() => toggleHistory(node.id)}><span aria-hidden="true">{historyOpen ? "⌃" : "⌄"}</span>{reading ? (historyOpen?"Ocultar histórico":"Histórico") : historyOpen ? "Ocultar histórico e fontes" : "Ver histórico e fontes"}{!reading && <small>{total} assunto(s)</small>}</button>}
      {expandedHistoryNodes.has(node.id) && direct.map((item) => topic(item))}
      {!direct.length && !children.length && <p className="live-empty-topic">Sem informação registrada neste tópico.</p>}
      {children.map((child,i) => renderNode(child, depth + 1, sectionNumber+"."+(i+1)))}
    </section>;
  };

  return <div className="living-report" data-mode={mode}>
    <header className="living-header"><div><div className="eyebrow">RELATÓRIO VIVO{!reading && " · "+mode.toUpperCase()}</div><h1>{project.name}</h1><p>{project.description || "Acompanhe todos os tópicos do projeto, as pendências e o que mudou em cada assunto."}</p><small>Sincronizado em {dateTime(syncedAt)} · Atualização automática</small>{queuedSummaries + processingSummaries > 0 && <div className="report-summary-progress">Sínteses: {completedSummaries} concluídas · {processingSummaries} em análise · {queuedSummaries} na fila. O relatório anterior permanece disponível durante a atualização.</div>}</div><div className="living-header-actions"><button className="button secondary" disabled={refreshing} onClick={async () => { setRefreshing(true); try { await onRefresh(); } finally { setRefreshing(false); } }}>{refreshing ? "Atualizando..." : "↻ Atualizar agora"}</button><button className="button secondary" onClick={() => printReport("Relatório Vivo - " + project.name)}>Imprimir / PDF ↗</button></div></header>
    <div className="brief-tabs mode-selector" role="group" aria-label="Modo de leitura">
      {reportModes.map(({label,icon:Icon,hint})=><button type="button" key={label} title={hint} aria-pressed={mode===label} onClick={()=>setMode(label)}><Icon size={16} aria-hidden="true"/>{label==="Por caixa"?"Estrutura":label}</button>)}
    </div>
    <p className="mode-hint">{reportModes.find(m=>m.label===mode)?.hint}</p>
    {historyError && <p className="report-history-error">O histórico anterior não carregou. Atualize a página para tentar novamente.</p>}
    <details className="report-options" open={!reading}>
      <summary>Indicadores e revisão</summary>
    <div className="living-summary" aria-label="Indicadores das fichas originais"><span><strong>{items.length}</strong> fichas originais</span><span><strong>{openCount}</strong> em acompanhamento</span><span className={overdueCount ? "urgent" : ""}><strong>{overdueCount}</strong> atrasados</span><span className={attentionCount ? "urgent" : ""}><strong>{attentionCount}</strong> pontos de atenção</span>{unclassified.length > 0 && <a href="#topico-sem-categoria" onClick={()=>setMode("Por caixa")} className="category-summary"><strong>{unclassified.length}</strong> aguardando tópico</a>}<span><strong>{emptyLeafCount}</strong> tópicos sem registro</span></div>
    <ReportReview key={project.id} items={items} decisions={decisions} open={onOpen}
      scan={()=>api(`/api/projects/${project.id}/reconciliation`)}
      preview={sources=>post(`/api/projects/${project.id}/reconciliation/preview`,{sources})}
      save={async body=>{await post(`/api/projects/${project.id}/reconciliation`,body);await onRefresh()}}/>
    {!!stationChecks.length&&<details className="station-checks">
      <summary>Conferir subestações, frentes e possíveis duplicidades ({stationChecks.length})</summary>
      <p>Abra cada assunto para conferir a caixa, o equipamento e o histórico. Os avisos preservam os registros originais.</p>
      {stationChecks.map(i=><button type="button" key={i.id} onClick={()=>void onOpen(i)}>
        <small>{stationPaths.get(i.node_id!)}</small><strong>{i.title}</strong><span>{i.report_station?.warning||i.scope_warning||i.memory_warning}</span>
      </button>)}
    </details>}
    <FollowUpPanel links={links} items={items} options={options} onOpen={onOpen} />
    </details>
    <section className="brief-overview" aria-label="Visão executiva">
      <h2>{mode==="Gerencial"?"Por subestação":"Visão executiva"}</h2>
      {mode==="Executiva" && !terms.length && !selectedPlace && !decisions.length && filter === "Destaques" && latestChange && <p className="brief-change">
        <a onClick={()=>setMode("Analítica")} href={`#topico-${latestChange.node_id}`}>Mudança relevante · {date(latestChange.generated_at)}</a>
        {" "}{briefText(latestChange.important_change, 24)}
      </p>}
      <div className="brief-tools">
        <label className="brief-search"><Search size={17} aria-hidden="true"/>
          <input type="search" aria-label="Buscar nos assuntos" placeholder="Assunto, equipamento, local ou responsável" value={search}
            onChange={e=>{setSearch(e.target.value);if(!search && e.target.value && filter==="Destaques")setFilter("Todos");}}/>
        </label>
      {highlightsBySite.length>1&&<label className="report-place">Local <select value={selectedPlace} onChange={e=>setPlace(e.target.value)}>
        <option value="">Todos os locais</option>{highlightsBySite.map(name=><option key={name}>{name}</option>)}
      </select></label>}
      {(search||selectedPlace||filter!=="Destaques")&&<button type="button" className="chat-link" onClick={()=>{setSearch("");setPlace("");setFilter("Destaques");}}>Limpar filtros</button>}
      </div>
      <div className="brief-tabs">{Object.keys(views).map(label =>
        <button key={label} aria-pressed={filter === label} onClick={() => setFilter(label)}>{label}</button>)}</div>
      {ranked.length>0&&<small>{mode==="Gerencial"?"Até três por local e todos os bloqueios em Destaques":`Exibindo ${Math.min(limit,ranked.length)} de ${ranked.length}`} · {filter}</small>}
      {mode==="Gerencial"&&ranked.length>0?[...stations].sort(([a],[b])=>a.localeCompare(b,"pt-BR")).map(([name,list])=>
        <section key={name}><h3>{name} · {list.length}</h3><ul>{list.slice(0,siteLimit(list)).map(highlight)}</ul>
          {list.length>siteLimit(list)&&<details className="brief-details"><summary>Mais {list.length-siteLimit(list)} nesta subestação</summary><ul>{list.slice(siteLimit(list)).map(highlight)}</ul></details>}</section>
      ):highlights.length ? <ul>{highlights.slice(0, limit).map(highlight)}</ul> : <p>Nenhum assunto encontrado. Confira a busca e os filtros.</p>}
      {mode!=="Gerencial"&&highlights.length > limit && <details className="brief-details" key={filter}>
        <summary>Ver mais {highlights.length - limit} nesta seleção</summary><ul>{highlights.slice(limit).map(highlight)}</ul>
      </details>}
    </section>
    <button className="button secondary brief-switch" aria-pressed={full} onClick={() => setMode(full?"Executiva":"Analítica")}>
      {full ? "Voltar à visão executiva" : "Abrir relatório completo"}
    </button>
    <div className="living-layout"><nav className="living-contents" aria-label="Sumário do relatório"><strong>NESTA PÁGINA</strong>{roots.map((root, index) => <div className="living-contents-group" key={root.id}><a href={`#topico-${root.id}`}><span>{String(index + 1).padStart(2, "0")}</span>{root.title}<small>{countUnder(root.id)}</small></a>{(childrenByParent.get(root.id) || []).map((child) => <a className="living-contents-child" href={`#topico-${child.id}`} key={child.id}>{child.title}</a>)}</div>)}{unclassified.length > 0 && <a href="#topico-sem-categoria">Sem categoria <small>{unclassified.length}</small></a>}</nav>
      <article className="living-document" aria-label="Relatório completo do projeto">{roots.map((root, index) => renderNode(root, 0, String(index + 1)))}{unclassified.length > 0 && <section className="live-node live-depth-0" tabIndex={-1} id="topico-sem-categoria"><div className="live-node-heading"><div><h2>Aguardando confirmação do tópico</h2><small>{unclassified.length} assunto(s) para organizar</small></div></div>{unclassified.map((item) => topic(item, true))}</section>}{!roots.length && !unclassified.length && <div className="living-start"><h2>O relatório ainda não tem tópicos</h2><p>Crie uma estrutura ou registre a primeira informação para começar.</p><button className="button primary" onClick={onCompose}>Escrever atualização</button></div>}<footer className="living-footer">Fim do relatório · {items.length} assunto(s) · Sincronizado em {dateTime(syncedAt)}</footer></article>
    </div>
  </div>;
}

function ItemsView({ items, nodes, onOpen, onManual }: { items: Item[]; nodes: Node[]; onOpen: (item: Item) => void; onManual: () => void }) {
  const [search, setSearch] = useState(""); const [status, setStatus] = useState(""); const [node, setNode] = useState("");
  const visible = useMemo(() => items.filter((item) => (!status || item.status === status) && (!node || item.node_id === node) && (!search || `${item.title} ${item.summary} ${item.location} ${item.responsible} ${item.supplier}`.toLowerCase().includes(search.toLowerCase()))), [items, search, status, node]);
  return <><div className="page-heading"><div><div className="eyebrow">MAPA DE CONHECIMENTO</div><h1>Assuntos</h1><p>O estado atual de cada assunto, com responsáveis, prazos e fontes.</p></div><button className="button secondary" onClick={onManual}>＋ Registro manual</button></div><div className="filters"><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar assuntos, pessoas ou fornecedores..." /><select value={status} onChange={(event) => setStatus(event.target.value)}><option value="">Todos os estados</option>{Object.entries(statusName).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select><select value={node} onChange={(event) => setNode(event.target.value)}><option value="">Todas as categorias</option>{nodes.filter((entry) => !entry.archived).map((entry) => <option key={entry.id} value={entry.id}>{entry.title}</option>)}</select></div><div className="panel table-panel"><div className="list-head"><span>ASSUNTO</span><span>ESTADO</span><span>ATUALIZAÇÃO</span></div>{visible.map((item) => <button className="topic-row" key={item.id} onClick={() => onOpen(item)}><div><strong>{item.title}</strong><small>{[item.location, item.discipline, item.responsible].filter(Boolean).join(" · ") || "Sem detalhes adicionais"}</small><span className="topic-latest">{item.latest_update || item.summary || "Sem atualização resumida"}</span><small className="topic-history">{item.update_count || 0} atualização(ões) no histórico · Última em {date(item.latest_update_at || item.updated_at)}</small></div><Status item={item} /><span className="row-date">{date(item.latest_update_at || item.updated_at)}</span></button>)}{!visible.length && <Empty icon="▤" title="Nenhum assunto encontrado" text="Ajuste os filtros ou adicione uma informação ao projeto." />}</div></>;
}

export function OrganizeView({ projectId, items, nodes, sources, sourceId, onSourceChange, onDirtyChange, onRefresh, onOpen, setError }: { projectId: string; items: Item[]; nodes: Node[]; sources: Source[]; sourceId: string; onSourceChange: (id: string) => void; onDirtyChange: (value: boolean) => void; onRefresh: (message?: string) => Promise<void>; onOpen: (item: Item) => void; setError: (value: string) => void }) {
  const [sourceEntries, setSourceEntries] = useState<ReviewEntry[]>([]);
  const [observations,setObservations]=useState<SourceObservation[]>([]);
  const [resolving,setResolving]=useState("");
  const [loading, setLoading] = useState(false);
  const [revision, setRevision] = useState(0);
  const [search, setSearch] = useState("");
  const [onlyUnclassified, setOnlyUnclassified] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [bulkNodeId, setBulkNodeId] = useState("");
  const [drafts, setDrafts] = useState<Record<string, { title: string; nodeId: string }>>({});
  const [saving, setSaving] = useState(false);
  const options = useMemo(() => categoryOptions(nodes), [nodes]);
  useEffect(() => { setSelected([]); }, [search, onlyUnclassified]);

  useEffect(() => {
    setSelected([]); setDrafts({}); setSourceEntries([]); setObservations([]);
    if (!sourceId) { setLoading(false); return; }
    let active = true;
    setLoading(true);
    void api<{ entries: ReviewEntry[]; observations?: SourceObservation[] }>(`/api/projects/${projectId}/sources/${sourceId}/review`)
      .then((result) => { if (active) {setSourceEntries(result.entries);setObservations(result.observations||[]);} })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Falha ao carregar a revisão"); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [projectId, sourceId, revision]);

  const entries = sourceId ? sourceEntries : items.map((item) => ({ item, excerpts: [] }));
  const visible = entries.filter(({ item, excerpts }) => {
    const draft = drafts[item.id];
    const nodeId = draft ? draft.nodeId : item.node_id || "";
    if (onlyUnclassified && nodeId) return false;
    if (!search) return true;
    return `${draft?.title || item.title} ${item.summary} ${item.location} ${item.discipline} ${excerpts.map((part) => `${part.summary} ${part.evidence}`).join(" ")}`.toLocaleLowerCase("pt-BR").includes(search.toLocaleLowerCase("pt-BR"));
  }).sort((a, b) => Number(!b.item.node_id) - Number(!a.item.node_id) || a.item.title.localeCompare(b.item.title, "pt-BR"));
  const changed = entries.filter(({ item }) => {
    const draft = drafts[item.id];
    return draft && (draft.title.trim() !== item.title || draft.nodeId !== (item.node_id || ""));
  });
  useEffect(() => { onDirtyChange(changed.length > 0); }, [changed.length, onDirtyChange]);
  useEffect(() => {
    if (!changed.length) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changed.length]);
  const unclassifiedCount = entries.filter(({ item }) => !(drafts[item.id]?.nodeId ?? item.node_id)).length;

  const edit = (item: Item, patch: Partial<{ title: string; nodeId: string }>) => setDrafts((before) => ({ ...before, [item.id]: { title: before[item.id]?.title ?? item.title, nodeId: before[item.id]?.nodeId ?? item.node_id ?? "", ...patch } }));
  const changeScope = (id: string) => {
    if (changed.length && !window.confirm("Há correções não salvas. Trocar de lista e descartá-las?")) return;
    onSourceChange(id);
  };
  const reload = async () => {
    if (changed.length && !window.confirm("Descartar as correções não salvas e atualizar a lista?")) return;
    setDrafts({}); setSelected([]);
    await onRefresh("Lista de organização atualizada");
    if (sourceId) setRevision((value) => value + 1);
  };
  const save = async () => {
    if (!changed.length || saving) return;
    if (changed.length > 500) { setError("Salve até 500 assuntos por vez."); return; }
    setSaving(true);
    try {
      await post(`/api/projects/${projectId}/items/organize`, { changes: changed.map(({ item }) => ({ id: item.id, title: drafts[item.id].title.trim(), nodeId: drafts[item.id].nodeId || null, expectedUpdatedAt: item.updated_at })) }, "PATCH");
      setDrafts({}); setSelected([]);
      await onRefresh(`${changed.length} assunto(s) reorganizado(s). As sínteses estão sendo atualizadas.`);
      if (sourceId) setRevision((value) => value + 1);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Falha ao salvar as correções"); }
    finally { setSaving(false); }
  };

  return <div className="organize-page">
    <div className="page-heading"><div><div className="eyebrow">REVISÃO DA ORGANIZAÇÃO</div><h1>Organizar assuntos</h1><p>Confira o que a análise colocou em cada tópico. Ajuste os títulos e destinos e salve tudo de uma vez.</p></div><div className="organize-heading-actions"><button className="button secondary" onClick={() => void reload()}>↻ Atualizar lista</button><button className="button primary" onClick={() => void save()} disabled={!changed.length || saving}>{saving ? "Salvando..." : `Salvar ${changed.length} correção(ões)`}</button></div></div>
    {sourceId && observations.length>0 && <section className="panel"><h2>O que este envio trouxe</h2><p>{observations.filter(o=>['applied','confirmed'].includes(o.decision)).length} incorporado(s) · {observations.filter(o=>o.decision==='repeat').length} repetido(s) · {observations.filter(o=>['review','historical'].includes(o.decision)).length} preservado(s) para conferir</p>{observations.map(o=><details key={o.id}><summary>{o.title} — {{applied:'Incorporado',repeat:'Já registrado',historical:'Informação anterior',review:'Precisa confirmar',confirmed:'Confirmado',kept:'Situação atual mantida'}[o.decision]||o.decision}</summary><p>{o.reason}</p><small>Recebido: {dateTime(o.created_at)} · Data de referência: {o.fact_date||'Não comprovada'}</small>{o.previous_summary&&o.decision==='applied'&&<p><strong>Situação antes do envio</strong> {o.previous_summary}</p>}<p><strong>Informação recebida:</strong> {o.summary}</p>{o.evidence&&<blockquote>{o.evidence}</blockquote>}{['review','historical'].includes(o.decision)&&<><p><strong>Situação atual:</strong> {o.current_summary}</p><div className="organize-heading-actions">{(['accept','keep'] as const).map(action=><button className="button secondary" disabled={Boolean(resolving)} key={action} onClick={async()=>{setResolving(o.id);try{await post(`/api/projects/${projectId}/observations/${o.id}/resolve`,{action,expectedUpdatedAt:o.expected_updated_at});setRevision(v=>v+1);await onRefresh("Revisão registrada");}catch(cause){setError(cause instanceof Error?cause.message:"Falha ao revisar");}finally{setResolving("");}}}>{action==='accept'?'Confirmar como atualização atual':'Manter situação atual'}</button>)}</div></>}</details>)}</section>}
    <div className="organize-toolbar panel"><label>Revisar<select value={sourceId} onChange={(event) => changeScope(event.target.value)}><option value="">Todos os assuntos do projeto</option>{sources.filter((source) => (source.topic_count || 0) > 0).map((source) => <option key={source.id} value={source.id}>{date(source.created_at)} · {source.file_name || source.title.slice(0, 70)} ({source.topic_count})</option>)}</select></label><label>Buscar<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Assunto, local ou texto da fonte" /></label><label className="organize-check"><input type="checkbox" checked={onlyUnclassified} onChange={(event) => setOnlyUnclassified(event.target.checked)} /> Só sem tópico</label></div>
    <div className="organize-count"><span><strong>{entries.length}</strong> assunto(s) nesta lista · <strong>{unclassifiedCount}</strong> sem tópico</span>{sourceId && <span>A correção de um assunto atualiza sua posição em todo o relatório.</span>}</div>
    {!!visible.length && <div className="organize-bulk panel"><label><input type="checkbox" checked={visible.every(({ item }) => selected.includes(item.id))} onChange={(event) => setSelected((before) => event.target.checked ? [...new Set([...before, ...visible.map(({ item }) => item.id)])] : before.filter((id) => !visible.some(({ item }) => item.id === id)))} /> Selecionar os {visible.length} exibidos</label><select value={bulkNodeId} onChange={(event) => setBulkNodeId(event.target.value)} aria-label="Tópico para os selecionados"><option value="">Escolha o tópico para aplicar em lote</option>{options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select><button className="button secondary" disabled={!selected.length || !bulkNodeId} onClick={() => { for (const entry of entries) if (selected.includes(entry.item.id)) edit(entry.item, { nodeId: bulkNodeId }); setSelected([]); setBulkNodeId(""); }}>Aplicar a {selected.length} selecionado(s)</button></div>}
    <div className="organize-list">{loading && <p className="organize-loading">Carregando assuntos desta informação...</p>}{!loading && visible.map(({ item, excerpts }) => {
      const draft = drafts[item.id];
      const title = draft?.title ?? item.title;
      const nodeId = draft?.nodeId ?? item.node_id ?? "";
      const dirty = title.trim() !== item.title || nodeId !== (item.node_id || "");
      const activeNode = nodes.find((node) => node.id === item.node_id);
      return <article className={`organize-card panel${dirty ? " is-dirty" : ""}`} key={item.id}><div className="organize-card-top"><label className="organize-select"><input type="checkbox" checked={selected.includes(item.id)} onChange={(event) => setSelected((before) => event.target.checked ? [...before, item.id] : before.filter((id) => id !== item.id))} aria-label={`Selecionar ${item.title}`} /></label><div><small>{item.location || item.discipline || item.source_title || "Assunto do projeto"}{dirty && <b> · Alterado</b>}</small>{excerpts.length > 0 && <p>{excerpts.map((part) => part.summary).join(" · ")}</p>}{!excerpts.length && <p>{item.latest_update || item.summary}</p>}</div><button className="chat-link" onClick={() => onOpen(items.find((entry) => entry.id === item.id) || item)}>Ver histórico ↗</button></div>{excerpts.some((part) => part.evidence) && <details className="organize-evidence"><summary>Ver trecho da fonte</summary>{excerpts.filter((part) => part.evidence).map((part) => <blockquote key={part.id}>{part.evidence}</blockquote>)}</details>}<div className="organize-fields"><label>Título do assunto<input value={title} maxLength={255} onChange={(event) => edit(item, { title: event.target.value })} /></label><label>Tópico do relatório<select value={nodeId} onChange={(event) => edit(item, { nodeId: event.target.value })}><option value="">Aguardando confirmação</option>{activeNode?.archived && <option value={activeNode.id} disabled>{activeNode.title} (arquivado)</option>}{options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label></div></article>;
    })}{!loading && !visible.length && <Empty icon="▤" title="Nenhum assunto nesta seleção" text="Troque a fonte ou remova o filtro para continuar a revisão." />}</div>
    {!!changed.length && <div className="organize-save"><span>{changed.length} correção(ões) pronta(s) para salvar</span><button className="button primary" disabled={saving} onClick={() => void save()}>{saving ? "Salvando..." : "Salvar correções"}</button></div>}
  </div>;
}

function SourcesView({ sources, projectId, onRefresh, onReview, setError, focusSignal, target }: { target:string; sources: Source[]; projectId: string; onRefresh: (message?: string) => Promise<void>; onReview: (sourceId: string) => void; setError: (value: string) => void; focusSignal: number }) {
  const [body, setBody] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const [processing, setProcessing] = useState("");
  const [expanded, setExpanded] = useState<string[]>([]);
  const [pending, setPending] = useState<{ body: string; fileName: string } | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => { if (focusSignal) textRef.current?.focus(); }, [focusSignal]);
  useEffect(() => {
    const record=target && !pending ? document.getElementById("record-"+target) : null;
    if(record)record.scrollIntoView({block:"center"});
    else endRef.current?.scrollIntoView({block:"end"});
  }, [sources.length,pending,target]);

  async function send() {
    const message = body.trim();
    const attachment = file;
    if (sending || (!message && !attachment)) return;
    setSending(true);
    setPending({ body: message, fileName: attachment?.name || "" });
    setBody("");
    setFile(null);
    if (fileRef.current) fileRef.current.value = "";
    try {
      let fileData = "";
      if (attachment) {
        if (attachment.size > 5 * 1024 * 1024) throw new Error("O arquivo deve ter até 5 MB");
        fileData = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
          reader.onerror = () => reject(new Error("Falha ao ler o arquivo"));
          reader.readAsDataURL(attachment);
        });
      }
      const extension = attachment?.name.toLowerCase().split(".").pop() || "";
      const fallbackMime: Record<string, string> = { pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", txt: "text/plain", md: "text/markdown", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };
      const title = message.split(/\r?\n/).find((line) => line.trim())?.slice(0, 120) || attachment?.name || "Nova informação";
      const result = await post<{ status: string; extractedCount: number; error?: string }>(`/api/projects/${projectId}/sources`, {
        title, body: message, fileName: attachment?.name, contentType: attachment?.type || fallbackMime[extension] || "", fileData,
      });
      await onRefresh(result.status === "completed" ? `Informação analisada · ${result.extractedCount} atualização(ões) identificada(s)` : result.status === "processing" ? "Arquivo recebido. A análise dos tópicos está em andamento." : "Informação registrada");
      if (result.status !== "completed" && result.error) setError(result.error);
    } catch (cause) {
      setBody(message);
      setFile(attachment);
      setError(cause instanceof Error ? cause.message : "Falha ao enviar informação");
    } finally {
      setPending(null);
      setSending(false);
    }
  }

  return <div className="conversation-page">
    <div className="page-heading conversation-heading"><div><div className="eyebrow">MEMÓRIA COMPARTILHADA</div><h1>Conversa do projeto</h1><p>Conte o que aconteceu ou anexe um arquivo. A análise organiza as informações na estrutura do projeto.</p></div></div>
    <div className="conversation-feed" aria-label="Informações do projeto">
      {!sources.length && !pending && <div className="conversation-empty"><span>✦</span><h2>Comece com uma mensagem</h2><p>Escreva uma atualização, cole uma transcrição ou anexe um arquivo. Você não precisa escolher categoria nem preencher formulário.</p></div>}
      {sources.slice().reverse().map((source) => {
        const isExpanded = expanded.includes(source.id);
        const longBody = source.body && source.body.length > 1800;
        return <article id={"record-"+source.id} className="chat-message" data-target={source.id===target} key={source.id}>
          <span className="chat-avatar">{source.kind === "file" ? "▧" : "≡"}</span>
          <div className="chat-bubble">
            <div className="chat-meta"><strong className="chat-author">{source.author_email || "Participante"}</strong><time>{date(source.created_at)}</time><span className={`source-state ${source.analysis_status}`}>{source.analysis_status === "completed" ? `Analisado · ${source.topic_count || 0} assunto(s)` : source.analysis_status === "needs_key" ? "IA pendente" : source.analysis_status === "failed" ? "Falha na análise" : source.analysis_status === "manual" ? "Manual" : "Analisando"}</span></div>
            {Boolean(source.review_count||source.repeat_count)&&<p>{source.review_count||0} informação(ões) para confirmar · {source.repeat_count||0} repetida(s), preservada(s) como fonte adicional</p>}
            {(!source.body || !source.body.startsWith(source.title)) && <strong className="chat-title">{source.title}</strong>}
            {source.body && <p className="chat-body">{longBody && !isExpanded ? `${source.body.slice(0, 1800)}…` : source.body}</p>}
            {longBody && <button className="chat-link" onClick={() => setExpanded((current) => isExpanded ? current.filter((id) => id !== source.id) : [...current, source.id])}>{isExpanded ? "Mostrar menos" : "Ler mensagem completa"}</button>}
            {source.file_name && <a className="chat-file" href={`/api/projects/${projectId}/sources/${source.id}/file`}>▧ {source.file_name} <span>Baixar ↗</span></a>}
            {source.analysis_status === "completed" && <button className="chat-link" onClick={() => onReview(source.id)}>Conferir organização e resultado deste envio →</button>}
            {source.analysis_error && <div className="source-error">{source.analysis_error}</div>}
            {["failed", "needs_key"].includes(source.analysis_status) && <button className="chat-link" disabled={processing === source.id} onClick={async () => { setProcessing(source.id); try { const result = await post<{ status: string; error?: string }>(`/api/projects/${projectId}/sources/${source.id}/reprocess`, {}); await onRefresh(result.status === "completed" ? "Informação analisada" : "Análise pendente"); if (result.error) setError(result.error); } catch (cause) { setError(cause instanceof Error ? cause.message : "Falha ao reprocessar"); } finally { setProcessing(""); } }}>{processing === source.id ? "Analisando..." : "Tentar analisar novamente"}</button>}
          </div>
        </article>;
      })}
      {pending && <div className="chat-message pending-message"><span className="chat-avatar">≡</span><div className="chat-bubble"><div className="chat-meta"><span className="source-state pending">Analisando...</span></div>{pending.body && <p className="chat-body">{pending.body}</p>}{pending.fileName && <div className="chat-file">▧ {pending.fileName}</div>}</div></div>}
      <div ref={endRef} />
    </div>
    <form className="chat-composer" onSubmit={(event) => { event.preventDefault(); void send(); }}>
      <label className="sr-only" htmlFor="chat-input">Nova informação</label>
      <textarea id="chat-input" ref={textRef} value={body} onChange={(event) => setBody(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} placeholder="Escreva uma atualização ou cole uma transcrição..." rows={3} disabled={sending} />
      {file && <div className="attachment-chip">▧ {file.name}<button type="button" onClick={() => { setFile(null); if (fileRef.current) fileRef.current.value = ""; }} aria-label="Remover anexo">×</button></div>}
      <div className="composer-actions"><button className="attach-button" type="button" title="Anexar arquivo" aria-label="Anexar arquivo" disabled={sending} onClick={() => fileRef.current?.click()}>＋</button><input ref={fileRef} type="file" accept=".pdf,.docx,.txt,.md,.png,.jpg,.jpeg,.webp" onChange={(event) => setFile(event.target.files?.[0] || null)} hidden /><span>PDF, DOCX, texto ou imagem · até 5 MB</span><button className="button primary" disabled={sending || (!body.trim() && !file)}>{sending ? "Analisando..." : "Enviar ↗"}</button></div>
    </form>
  </div>;
}

function StructureView({ nodes, projectId, owner, onRefresh, setError }: { nodes: Node[]; projectId: string; owner: boolean; onRefresh: (message?: string) => Promise<void>; setError: (value: string) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [csv, setCsv] = useState("");
  const [preview, setPreview] = useState<{ revision: string; total: number; changes: { code: string; title: string; kind: string }[] } | null>(null);
  const [importing, setImporting] = useState(false);
  const exportCsv = async () => {
    try {
      const response = await fetch(`/api/projects/${projectId}/structure/export`, { credentials: "include" });
      if (!response.ok) throw new Error("Não foi possível exportar a estrutura");
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a"); link.href = url; link.download = "estrutura-projeto.csv"; link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Falha ao exportar"); }
  };
  const readCsv = async (file?: File) => {
    if (!file) return;
    setPreview(null);
    if (file.size > 1024 * 1024) { setError("A planilha deve ter até 1 MB"); return; }
    setImporting(true);
    try {
      const content = await file.text();
      const result = await post<{ revision: string; total: number; changes: { code: string; title: string; kind: string }[] }>(`/api/projects/${projectId}/structure/preview`, { csv: content });
      setCsv(content); setPreview(result);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Falha ao ler a planilha"); }
    finally { setImporting(false); if (fileRef.current) fileRef.current.value = ""; }
  };
  const applyCsv = async () => {
    if (!preview) return;
    setImporting(true);
    try {
      const result = await post<{ changed: number }>(`/api/projects/${projectId}/structure/import`, { csv, revision: preview.revision });
      setPreview(null); setCsv("");
      await onRefresh(`${result.changed} alteração(ões) na estrutura importada(s)`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Falha ao importar a planilha"); }
    finally { setImporting(false); }
  };

  return <><div className="page-heading"><div><div className="eyebrow">ORGANIZAÇÃO FLEXÍVEL</div><h1>Estrutura do projeto</h1><p>Use o modelo como ponto de partida. Categorias novas e renomeadas não apagam o histórico.</p></div><span className="subtle-tag">{nodes.filter((node) => !node.archived).length} categorias ativas</span></div><div className="panel structure-spreadsheet"><div><strong>Editar a estrutura em planilha</strong><p>Baixe o CSV, abra no Excel, edite título, código do tópico superior, ordem ou arquivado (0 ou 1). Para criar um tópico, adicione uma linha com código novo e deixe o ID vazio. Preserve todas as linhas e os IDs existentes.</p></div><div className="structure-spreadsheet-actions"><button className="button secondary" type="button" onClick={() => void exportCsv()}>↓ Baixar planilha</button>{owner && <><button className="button secondary" type="button" onClick={() => fileRef.current?.click()} disabled={importing}>↑ Enviar planilha</button><input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={(event) => void readCsv(event.target.files?.[0])} /></>}</div>{preview && <div className="structure-preview"><strong>{preview.changes.length} alteração(ões) em {preview.total} tópico(s)</strong><div className="structure-preview-list">{preview.changes.slice(0, 20).map((change) => <p key={change.code}>{change.code} · {change.title} — {change.kind}</p>)}{preview.changes.length > 20 && <p>Mais {preview.changes.length - 20} alterações.</p>}</div><button className="button primary" type="button" disabled={importing || !preview.changes.length} onClick={() => void applyCsv()}>{importing ? "Importando..." : "Confirmar alterações"}</button><button className="button ghost" type="button" onClick={() => { setPreview(null); setCsv(""); }}>Cancelar</button></div>}</div><StructureEditor key={projectId} nodes={nodes} projectId={projectId} owner={owner} onRefresh={onRefresh} /></>;
}

function ContextView({ entries, projectId, owner, onRefresh, setError }: { entries: ContextEntry[]; projectId: string; owner: boolean; onRefresh: (message?: string) => Promise<void>; setError: (value: string) => void }) {
  const [body, setBody] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [workingId, setWorkingId] = useState("");
  const [expanded, setExpanded] = useState<string[]>([]);
  const [fullText, setFullText] = useState<Record<string, string>>({});
  const [showArchived, setShowArchived] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const active = entries.filter((entry) => !entry.archived);
  const visible = showArchived ? entries : active;
  const send = async () => {
    if (saving || (!body.trim() && !file)) return;
    setSaving(true);
    try {
      let fileData = "";
      if (file) {
        if (file.size > 5 * 1024 * 1024) throw new Error("O documento deve ter até 5 MB");
        fileData = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
          reader.onerror = () => reject(new Error("Falha ao ler o documento"));
          reader.readAsDataURL(file);
        });
      }
      const extension = file?.name.toLowerCase().split(".").pop() || "";
      const fallbackMime: Record<string, string> = { pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", txt: "text/plain", md: "text/markdown" };
      await post(`/api/projects/${projectId}/context`, { body: body.trim(), fileName: file?.name, contentType: file?.type || fallbackMime[extension] || "", fileData });
      setBody(""); setFile(null); if (fileRef.current) fileRef.current.value = "";
      await onRefresh("Contexto registrado. A IA usará essa informação nas próximas análises e sínteses.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Falha ao salvar o contexto"); }
    finally { setSaving(false); }
  };
  const toggle = async (entry: ContextEntry) => {
    if (expanded.includes(entry.id)) { setExpanded((current) => current.filter((id) => id !== entry.id)); return; }
    setExpanded((current) => [...current, entry.id]);
    if (entry.file_name && !fullText[entry.id]) {
      try {
        const result = await api<{ entry: { extracted_text: string } }>(`/api/projects/${projectId}/context/${entry.id}`);
        setFullText((current) => ({ ...current, [entry.id]: result.entry.extracted_text }));
      } catch (cause) { setError(cause instanceof Error ? cause.message : "Falha ao abrir o contexto"); }
    }
  };
  const archive = async (entry: ContextEntry) => {
    setWorkingId(entry.id);
    try {
      await post(`/api/projects/${projectId}/context/${entry.id}`, { archived: !entry.archived }, "PATCH");
      await onRefresh(entry.archived ? "Contexto reativado" : "Contexto arquivado");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Falha ao alterar o contexto"); }
    finally { setWorkingId(""); }
  };
  return <div className="context-page"><div className="page-heading"><div><div className="eyebrow">REFERÊNCIAS DO PROJETO</div><h1>Contexto do projeto</h1><p>Registre contratos, fabricantes, fornecedores, pessoas, funções e outras relações duradouras. Acrescente novas informações conforme o projeto avançar.</p></div><span className="subtle-tag">{active.length} registro(s) ativo(s)</span></div>
    <form className="panel context-composer" onSubmit={(event) => { event.preventDefault(); void send(); }}><label htmlFor="project-context-text">Adicionar informação ao contexto</label><textarea id="project-context-text" rows={5} value={body} onChange={(event) => setBody(event.target.value)} maxLength={30000} placeholder="Ex.: O contrato de fornecimento dos reatores de Ourolândia foi fechado com a fabricante X. Maria será a interlocutora técnica." /><div className="context-composer-actions"><input ref={fileRef} type="file" accept=".pdf,.docx,.txt,.md" hidden onChange={(event) => setFile(event.target.files?.[0] || null)} /><button type="button" className="button secondary" onClick={() => fileRef.current?.click()}>＋ Anexar documento</button>{file && <span className="context-attachment">▧ {file.name}<button type="button" onClick={() => { setFile(null); if (fileRef.current) fileRef.current.value = ""; }} aria-label="Remover anexo">×</button></span>}<button className="button primary" disabled={saving || (!body.trim() && !file)}>{saving ? "Salvando..." : "Adicionar ao contexto"}</button></div><small>PDF com texto selecionável, DOCX, TXT ou Markdown · até 5 MB. Cada acréscimo fica registrado com data e autor.</small></form>
    <div className="context-list-heading"><h2>Histórico do contexto</h2>{entries.some((entry) => entry.archived) && <label><input type="checkbox" checked={showArchived} onChange={(event) => setShowArchived(event.target.checked)} /> Mostrar arquivados</label>}</div>
    {!visible.length && <div className="panel"><Empty icon="✦" title="Ainda não há contexto registrado" text="Escreva uma informação ou anexe um documento para ajudar a IA a interpretar o projeto." /></div>}
    <div className="context-list">{visible.map((entry) => <article id={"context-"+entry.id} className={`panel context-card${entry.archived ? " archived" : ""}`} key={entry.id}><div className="context-card-top"><div><strong>{entry.title}</strong><small>{dateTime(entry.created_at)} · {entry.author_email || "Participante"}{entry.archived ? " · Arquivado" : ""}</small></div>{owner && <button type="button" disabled={workingId === entry.id} onClick={() => void archive(entry)}>{workingId === entry.id ? "Salvando..." : entry.archived ? "Reativar" : "Arquivar"}</button>}</div>{entry.body && <p>{entry.body.length > 650 && !expanded.includes(entry.id) ? `${entry.body.slice(0, 650)}…` : entry.body}</p>}{entry.file_name && <a href={`/api/projects/${projectId}/context/${entry.id}/file`} className="context-file">▧ {entry.file_name} · Baixar</a>}{entry.file_name && <p className="context-excerpt">{expanded.includes(entry.id) ? fullText[entry.id] || "Carregando texto do documento..." : `${entry.excerpt || ""}${entry.excerpt?.length >= 1200 ? "…" : ""}`}</p>}{(entry.file_name || entry.body.length > 650) && <button type="button" className="context-expand" onClick={() => void toggle(entry)}>{expanded.includes(entry.id) ? "Mostrar menos" : "Ler conteúdo completo"}</button>}</article>)}</div>
  </div>;
}

function PeopleView({ members, invitations, projectId, owner, onRefresh, setError }: { members: Member[]; invitations: Invitation[]; projectId: string; owner: boolean; onRefresh: (message?: string) => Promise<void>; setError: (value: string) => void }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [actingId, setActingId] = useState("");
  const [link, setLink] = useState<{ email: string; url: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const pending = invitations.filter((entry) => !entry.accepted_at);

  const copyLink = async () => {
    if (!link) return;
    try { await navigator.clipboard.writeText(link.url); setCopied(true); }
    catch { setError("Não foi possível copiar automaticamente. Selecione o link no campo e copie manualmente."); }
  };
  const renew = async (entry: Invitation) => {
    setActingId(entry.id); setCopied(false);
    try {
      const result = await post<{ inviteUrl: string; email: string }>(`/api/projects/${projectId}/invitations/${entry.id}/link`, {});
      setLink({ email: result.email, url: result.inviteUrl });
      await onRefresh(`Novo link criado para ${entry.email}. O link anterior deixou de funcionar.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Falha ao renovar o convite"); }
    finally { setActingId(""); }
  };
  const cancel = async (entry: Invitation) => {
    if (!window.confirm(`Cancelar o convite de ${entry.email}? O link deixará de funcionar.`)) return;
    setActingId(entry.id);
    try {
      await post(`/api/projects/${projectId}/invitations/${entry.id}`, {}, "DELETE");
      if (link?.email === entry.email) setLink(null);
      await onRefresh(`Convite de ${entry.email} cancelado`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Falha ao cancelar o convite"); }
    finally { setActingId(""); }
  };

  return <>
    <div className="page-heading"><div><div className="eyebrow">ACESSO POR PROJETO</div><h1>Usuários</h1><p>Adicione pessoas ao projeto por convite e veja quem já tem acesso.</p></div></div>
    {owner && <form className="panel invite-form" onSubmit={async (event) => {
      event.preventDefault(); setBusy(true); setCopied(false);
      try {
        const invitedEmail = email.trim().toLowerCase();
        const result = await post<{ emailed: boolean; inviteUrl?: string; renewed: boolean }>(`/api/projects/${projectId}/invitations`, { email: invitedEmail });
        setEmail("");
        setLink(result.inviteUrl ? { email: invitedEmail, url: result.inviteUrl } : null);
        await onRefresh(result.emailed ? `Convite enviado para ${invitedEmail}` : `Convite criado para ${invitedEmail}. Copie o link abaixo e envie à pessoa.`);
      } catch (cause) { setError(cause instanceof Error ? cause.message : "Falha ao criar convite"); }
      finally { setBusy(false); }
    }}>
      <div><h2>Adicionar novo usuário</h2><p>Informe o e-mail da pessoa. Ela receberá acesso a este projeto ao abrir o convite e criar sua senha. O link vale por sete dias.</p></div>
      <div className="invite-controls"><label className="sr-only" htmlFor="new-user-email">E-mail do novo usuário</label><input id="new-user-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="nome@empresa.com" required /><button className="button primary" disabled={busy}>{busy ? "Criando..." : "Criar convite"}</button></div>
      {link && <div className="invite-link" role="status"><strong>Link para {link.email}</strong><p>Copie e envie diretamente à pessoa convidada. Quem tiver este link poderá aceitar o convite; compartilhe-o com cuidado.</p><div className="invite-link-controls"><input value={link.url} readOnly onFocus={(event) => event.currentTarget.select()} aria-label="Link de convite" /><button className="button secondary" type="button" onClick={() => void copyLink()}>{copied ? "Copiado ✓" : "Copiar link"}</button></div></div>}
    </form>}
    <div className="panel members-panel"><div className="panel-head"><div><h2>Usuários com acesso</h2><p>{members.length} pessoa(s) no projeto</p></div></div>{members.map((member) => <div className="member-row" key={member.id}><span className="avatar">{member.email.charAt(0).toUpperCase()}</span><div><strong>{member.email}</strong><small>{member.role === "owner" ? "Responsável pelo projeto" : "Colaborador"}</small></div><span className="member-active">Ativo</span></div>)}</div>
    {!!pending.length && <div className="panel members-panel"><div className="panel-head"><div><h2>Convites pendentes</h2><p>Renove um link perdido ou vencido sem digitar o e-mail novamente.</p></div></div>{pending.map((entry) => {
      const expired = new Date(entry.expires_at) < new Date();
      return <div className="member-row invite-pending-row" key={entry.id}><span className="avatar muted">✉</span><div><strong>{entry.email}</strong><small>{expired ? "Link expirado" : `Válido até ${date(entry.expires_at)}`}</small></div><span className={`source-state ${expired ? "failed" : "pending"}`}>{expired ? "Expirado" : "Pendente"}</span>{owner && <div className="invite-pending-actions"><button type="button" disabled={!!actingId} onClick={() => void renew(entry)}>{actingId === entry.id ? "Gerando..." : "Novo link"}</button><button type="button" disabled={!!actingId} onClick={() => void cancel(entry)}>Cancelar</button></div>}</div>;
    })}</div>}
  </>;
}

const reportTypes: Record<string,string> = {
  general: "Acompanhamento geral", responsibility: "Matriz de responsabilidades",
  communication: "Matriz de comunicação", subject: "Relatório por assunto", recent: "Últimas atualizações",
};

function reportName(title: string, generatedAt = new Date().toISOString()) {
  const day = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date(generatedAt));
  const safe = title.replace(/[\\/:*?"<>|\x00-\x1f]+/g, "-").slice(0, 110).trim();
  return safe + " - " + day;
}

function printReport(title: string, generatedAt?: string) {
  const original = document.title;
  const restore = () => {
    document.title = original;
    window.removeEventListener("afterprint", restore);
  };
  document.title = reportName(title, generatedAt);
  window.addEventListener("afterprint", restore);
  try { window.print(); } catch (error) { restore(); throw error; }
}

function downloadReport(text: string, generatedAt: string) {
  const link = document.createElement("a");
  link.download = reportName("Relatório do Segundo Cérebro", generatedAt) + ".txt";
  link.href = URL.createObjectURL(new Blob(["\uFEFF", text], { type: "text/plain;charset=utf-8" }));
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

export function ReportsView({ items, nodes, project, contextCount }: { items: Item[]; nodes: Node[]; project: Project; contextCount: number }) {
  const [kind, setKind] = useState("general"); const [filter, setFilter] = useState(""); const [period, setPeriod] = useState<"today" | "week">("today");
  const [matrixAnalysis, setMatrixAnalysis] = useState<{ kind: string; filter: string; rows: MatrixContextRow[]; generatedAt: string } | null>(null);
  const [matrixBusy, setMatrixBusy] = useState(false);
  const [matrixError, setMatrixError] = useState("");
  useEffect(() => { setMatrixAnalysis(null); setMatrixError(""); }, [project.id, contextCount, items]);
  const [itemHistory, setItemHistory] = useState<Record<string, HistoryEntry[]>>({});
  const [historyError, setHistoryError] = useState(false);
  useEffect(() => {
    let active = true;
    setItemHistory({});
    setHistoryError(false);
    api<{ updates: HistoryEntry[] }>(`/api/projects/${project.id}/history`)
      .then(({ updates }) => {
        if (!active) return;
        const grouped: Record<string, HistoryEntry[]> = {};
        for (const update of updates) (grouped[update.item_id] ||= []).push(update);
        setItemHistory(grouped);
      })
      .catch(() => { if (active) setHistoryError(true); });
    return () => { active = false; };
  }, [project.id]);
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const belongsToCategory = (nodeId: string | null) => {
    const seen = new Set<string>(); let node = nodeId ? nodeById.get(nodeId) : undefined;
    while (node && !seen.has(node.id)) {
      if (node.id === filter) return true;
      seen.add(node.id); node = node.parent_id ? nodeById.get(node.parent_id) : undefined;
    }
    return false;
  };
  const list = filter ? items.filter((item) => belongsToCategory(item.node_id)) : items;
  const byResponsible = list.reduce<Record<string, Item[]>>((groups, item) => { const key = item.responsible || "Não atribuído"; (groups[key] ||= []).push(item); return groups; }, {});
  const byPartner = list.reduce<Record<string, Item[]>>((groups, item) => { const key = item.supplier || "Não identificado"; (groups[key] ||= []).push(item); return groups; }, {});
  const currentAnalysis = matrixAnalysis?.kind === kind && matrixAnalysis.filter === filter ? matrixAnalysis : null;
  const generatedAt = currentAnalysis?.generatedAt || new Date().toISOString();
  const analyzeMatrix = async () => {
    setMatrixBusy(true); setMatrixError("");
    try {
      const result = await post<{ rows: MatrixContextRow[]; generatedAt: string }>(`/api/projects/${project.id}/matrix/analyze`, { kind, nodeId: filter });
      setMatrixAnalysis({ kind, filter, ...result });
    } catch (cause) { setMatrixError(cause instanceof Error ? cause.message : "Falha ao analisar a matriz"); }
    finally { setMatrixBusy(false); }
  };
  const matrixPanel = (kind === "responsibility" || kind === "communication") && <section className="matrix-context"><div className="matrix-context-head"><div><h3>Análise com contexto do projeto</h3><p>A IA consulta o contexto e os assuntos atuais para sugerir relações entre ações, responsáveis, fornecedores e interlocutores. Confira as sugestões antes de utilizá-las.</p></div><button type="button" className="button secondary" disabled={matrixBusy || !list.length} onClick={() => void analyzeMatrix()}>{matrixBusy ? "Analisando..." : currentAnalysis ? "Atualizar análise" : "Analisar com contexto"}</button></div>{!contextCount && <p className="matrix-context-hint">Adicione fatos e documentos em Contexto para tornar a análise mais precisa.</p>}{matrixError && <p className="report-history-error">{matrixError}</p>}{currentAnalysis && <><small>Análise gerada em {dateTime(currentAnalysis.generatedAt)} · {currentAnalysis.rows.length} assunto(s)</small><div className="matrix-context-table"><table><thead><tr><th>Assunto / tópico</th><th>Responsável e ação</th><th>Fornecedor / contato</th><th>Comunicação e apoio</th></tr></thead><tbody>{currentAnalysis.rows.map((row) => <tr key={row.item_id}><td><strong>{row.title}</strong><small>{row.topic}</small></td><td>{row.responsible || "A definir"}{row.action && <small>Ação: {row.action}</small>}</td><td>{row.supplier || "Não identificado"}{row.contact && <small>Contato: {row.contact}</small>}</td><td>{row.channel && <small>Canal: {row.channel}</small>}{row.frequency && <small>Frequência: {row.frequency}</small>}{row.evidence && <small>Trecho de apoio: “{row.evidence}”</small>}{!row.channel && !row.frequency && !row.evidence && "A definir"}</td></tr>)}</tbody></table></div></>}</section>;
  return <><div className="page-heading"><div><div className="eyebrow">SAÍDAS DO PROJETO</div><h1>Relatórios e matrizes</h1><p>Visões geradas a partir dos assuntos e suas fontes registradas.</p></div><button className="button secondary" onClick={() => printReport(reportTypes[kind] + " - " + project.name, generatedAt)}>Imprimir / salvar PDF ↗</button></div><div className="report-controls"><label>Tipo de relatório<select value={kind} onChange={(event) => setKind(event.target.value)}><option value="general">Acompanhamento geral</option><option value="responsibility">Matriz de responsabilidades</option><option value="communication">Matriz de comunicação</option><option value="subject">Relatório por assunto</option><option value="recent">Últimas atualizações</option></select></label><label>Categoria<select value={filter} onChange={(event) => setFilter(event.target.value)}><option value="">Todas as categorias</option>{nodes.filter((node) => !node.archived).map((node) => <option value={node.id} key={node.id}>{node.title}</option>)}</select></label>{kind === "recent" && <label>Período<select value={period} onChange={(event) => setPeriod(event.target.value as "today" | "week")}><option value="today">Hoje</option><option value="week">Últimos 7 dias</option></select></label>}</div>{matrixPanel}<article className="panel report"><div className="report-title"><span>RELATÓRIO DO PROJETO</span><h2>{project.name}</h2><p>Gerado em {new Date(generatedAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })} · {list.length} assunto(s)</p></div>{historyError && <p className="report-history-error">Não foi possível carregar o histórico anterior; tente atualizar a página.</p>}{kind === "general" && <><div className="report-summary"><span><strong>{list.filter((item) => item.status !== "concluido").length}</strong> em acompanhamento</span><span><strong>{list.filter(isOverdue).length}</strong> atrasados</span><span><strong>{list.filter((item) => item.attention).length}</strong> pontos de atenção</span></div>{list.map((item) => <div className="report-entry" key={item.id}><div><h3>{item.title}</h3><Status item={item} /></div><p>{item.summary || "Sem resumo"}</p><small>{[item.location, item.discipline, item.supplier && `Fornecedor: ${item.supplier}`, item.responsible && `Responsável: ${item.responsible}`, item.due_date && `Prazo: ${date(item.due_date)}`].filter(Boolean).join(" · ")}</small><small>Última atualização em {date(item.latest_update_at || item.updated_at)}: {item.latest_update || item.summary || "Sem resumo"}</small><small>{item.update_count || 0} registro(s) no histórico · Fonte mais recente: {item.source_title || "Registro manual"}</small>{(itemHistory[item.id] || []).length > 1 && <div className="report-history"><strong>Atualizações anteriores</strong>{itemHistory[item.id].slice(1, 3).map((update, index) => <p key={`${update.created_at}-${index}`}><time>{date(update.created_at)}</time> · {update.summary}{update.source_title && <span> · Fonte: {update.source_title}</span>}</p>)}</div>}</div>)}</>}{kind === "responsibility" && Object.entries(byResponsible).map(([responsible, group]) => <div className="report-group" key={responsible}><h3>{responsible}</h3><ReportTable items={group || []} /></div>)}{kind === "communication" && <><p className="report-note">Esta matriz reúne interlocutores citados nas fontes. Canal e frequência de contato devem ser definidos pelo grupo.</p>{Object.entries(byPartner).map(([partner, group]) => <div className="report-group" key={partner}><h3>{partner}</h3><table><thead><tr><th>Assunto</th><th>Responsável</th><th>Situação</th><th>Última atualização</th></tr></thead><tbody>{(group || []).map((item) => <tr key={item.id}><td>{item.title}</td><td>{item.responsible || "A definir"}</td><td>{statusName[item.status]}</td><td>{date(item.updated_at)}</td></tr>)}</tbody></table></div>)}</>}{kind === "subject" && <ReportTable items={list} />}{kind === "recent" && <RecentUpdatesReport items={list} nodes={nodes} history={itemHistory} period={period} historyError={historyError} />}{kind !== "recent" && !list.length && <Empty icon="▣" title="Sem dados para este relatório" text="Registre informações ou altere o filtro para gerar a visão." />}</article></>;
}

function RecentUpdatesReport({ items, nodes, history, period, historyError }: { items: Item[]; nodes: Node[]; history: Record<string, HistoryEntry[]>; period: "today" | "week"; historyError: boolean }) {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  if (period === "week") start.setDate(start.getDate() - 6);
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const pathFor = (nodeId: string | null) => {
    const titles: string[] = []; const seen = new Set<string>(); let node = nodeId ? nodeById.get(nodeId) : undefined;
    while (node && !seen.has(node.id)) { titles.unshift(node.title); seen.add(node.id); node = node.parent_id ? nodeById.get(node.parent_id) : undefined; }
    return titles.join(" › ") || "Aguardando confirmação do tópico";
  };
  const recent = items.flatMap((item) => (history[item.id] || []).filter((entry) => new Date(entry.created_at) >= start).map((entry) => ({ item, entry })))
    .sort((a, b) => b.entry.created_at.localeCompare(a.entry.created_at) || b.entry.id.localeCompare(a.entry.id));
  return <div className="recent-report"><div className="recent-report-head"><h3>{period === "today" ? "Atualizações de hoje" : "Atualizações dos últimos sete dias"}</h3><span>{recent.length} registro(s) · {new Set(recent.map(({ item }) => item.id)).size} assunto(s)</span></div><p className="report-note">Cada registro mostra quando a informação entrou no projeto. Informações repetidas aparecem para que você possa conferir o que foi enviado.</p>{recent.map(({ item, entry }) => <div className="recent-entry" key={entry.id}><div><time>{dateTime(entry.created_at)}</time><span>{pathFor(item.node_id)}</span></div><h4>{item.title}</h4><p>{entry.summary}</p><small>{[item.location && `Local: ${item.location}`, entry.source_title && `Fonte: ${entry.source_title}`, entry.author_email && `Por: ${entry.author_email}`].filter(Boolean).join(" · ")}</small></div>)}{!recent.length && !historyError && <Empty icon="◷" title="Nenhuma atualização nesse período" text="Mude o período ou a categoria para ver outros registros." />}</div>;
}

function ReportTable({ items }: { items: Item[] }) { return <table><thead><tr><th>Assunto</th><th>Estado</th><th>Prazo</th><th>Última atualização</th></tr></thead><tbody>{items.map((item) => <tr key={item.id}><td>{item.title}</td><td>{statusName[item.status]}</td><td>{date(item.due_date)}</td><td>{date(item.latest_update_at || item.updated_at)} · {item.latest_update || item.summary || "Sem resumo"}</td></tr>)}</tbody></table>; }

function ManualModal({ projectId, nodes, close, onDone, setError }: { projectId: string; nodes: Node[]; close: () => void; onDone: (message?: string) => Promise<void>; setError: (value: string) => void }) {
  const [form, setForm] = useState({ title: "", summary: "", nodeId: "", location: "", discipline: "", supplier: "", responsible: "", status: "pendente", dueDate: "", attention: false });
  const [saving, setSaving] = useState(false);
  const change = (key: keyof typeof form, value: string | boolean) => setForm((before) => ({ ...before, [key]: value }));
  return <div className="modal-backdrop" onMouseDown={close}><div className="modal" onMouseDown={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-label="Registro manual"><button className="close" onClick={close}>×</button><div className="eyebrow">REGISTRO DIRETO</div><h2>Novo assunto manual</h2><p>Se deixar o tópico em automático, a IA tentará colocá-lo na estrutura do projeto.</p><form onSubmit={async (event) => { event.preventDefault(); setSaving(true); try { const result = await post<{ classification: string }>(`/api/projects/${projectId}/items`, form); close(); await onDone(result.classification === "needs_confirmation" ? "Assunto registrado. Confirme o tópico no relatório vivo." : "Assunto registrado no tópico"); } catch (cause) { setError(cause instanceof Error ? cause.message : "Falha ao registrar assunto"); } finally { setSaving(false); } }}><label>Assunto<input required value={form.title} onChange={(event) => change("title", event.target.value)} /></label><label>Resumo<textarea required rows={3} value={form.summary} onChange={(event) => change("summary", event.target.value)} /></label><div className="form-grid"><label>Tópico<select value={form.nodeId} onChange={(event) => change("nodeId", event.target.value)}><option value="">Classificar automaticamente</option>{categoryOptions(nodes).map((node) => <option key={node.id} value={node.id}>{node.label}</option>)}</select></label><label>Estado<select value={form.status} onChange={(event) => change("status", event.target.value)}>{Object.entries(statusName).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></label><label>Local<input value={form.location} onChange={(event) => change("location", event.target.value)} /></label><label>Disciplina<input value={form.discipline} onChange={(event) => change("discipline", event.target.value)} /></label><label>Fornecedor<input value={form.supplier} onChange={(event) => change("supplier", event.target.value)} /></label><label>Responsável<input value={form.responsible} onChange={(event) => change("responsible", event.target.value)} /></label><label>Prazo<input type="date" value={form.dueDate} onChange={(event) => change("dueDate", event.target.value)} /></label></div><label className="check-row"><input type="checkbox" checked={form.attention} onChange={(event) => change("attention", event.target.checked)} />Marcar como ponto de atenção</label><div className="modal-actions"><button type="button" className="button ghost" onClick={close}>Cancelar</button><button className="button primary" disabled={saving}>{saving ? "Classificando..." : "Salvar assunto"}</button></div></form></div></div>;
}

function ItemDrawer({ item, nodes, updates, projectId, close, onDone, setError }: { item: Item; nodes: Node[]; updates: Update[]; projectId: string; close: () => void; onDone: () => Promise<void>; setError: (value: string) => void }) {
  const [status, setStatus] = useState(item.status); const [nodeId, setNodeId] = useState(nodes.some((node) => node.id === item.node_id && !node.archived) ? item.node_id || "" : ""); const [responsible, setResponsible] = useState(item.responsible); const [supplier, setSupplier] = useState(item.supplier); const [dueDate, setDueDate] = useState(item.due_date); const [note, setNote] = useState(""); const [attention, setAttention] = useState(Boolean(item.attention)); const [busy, setBusy] = useState(false);
  return <div className="drawer-backdrop" onMouseDown={close}><aside className="drawer" onMouseDown={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-label={item.title}><button className="close" onClick={close}>×</button><div className="eyebrow">ASSUNTO DO PROJETO</div><h2>{item.title}</h2><Status item={item} /><p className="drawer-summary">{item.summary}</p><section className="latest-update-card"><small>ÚLTIMA ATUALIZAÇÃO · {date(item.latest_update_at || item.updated_at)}</small><p>{item.latest_update || item.summary || "Sem atualização resumida"}</p><span>{item.update_count || 0} registro(s) no histórico{item.latest_update_author ? ` · ${item.latest_update_author}` : ""}</span></section><div className="detail-grid"><div><small>LOCAL</small><strong>{item.location || "Não identificado"}</strong></div><div><small>DISCIPLINA</small><strong>{item.discipline || "Não identificada"}</strong></div><div><small>FONTE MAIS RECENTE</small><strong>{item.source_title || "Registro manual"}</strong></div><div><small>ATUALIZAÇÃO</small><strong>{date(item.latest_update_at || item.updated_at)}</strong></div></div><form className="drawer-form" onSubmit={async (event) => { event.preventDefault(); setBusy(true); try { await post(`/api/projects/${projectId}/items/${item.id}`, { nodeId, status, responsible, supplier, dueDate, note, attention }, "PATCH"); await onDone(); } catch (cause) { setError(cause instanceof Error ? cause.message : "Falha ao atualizar"); } finally { setBusy(false); } }}><h3>Atualizar acompanhamento</h3><div className="form-grid"><label>Tópico<select value={nodeId} onChange={(event) => setNodeId(event.target.value)}><option value="">Aguardando confirmação</option>{categoryOptions(nodes).map((node) => <option key={node.id} value={node.id}>{node.label}</option>)}</select></label><label>Estado<select value={status} onChange={(event) => setStatus(event.target.value)}>{Object.entries(statusName).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></label><label>Prazo<input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} /></label><label>Responsável<input value={responsible} onChange={(event) => setResponsible(event.target.value)} /></label><label>Fornecedor<input value={supplier} onChange={(event) => setSupplier(event.target.value)} /></label></div><label>Nota da atualização<textarea rows={2} value={note} onChange={(event) => setNote(event.target.value)} placeholder="O que mudou?" /></label><label className="check-row"><input type="checkbox" checked={attention} onChange={(event) => setAttention(event.target.checked)} />Ponto de atenção</label><button className="button primary" disabled={busy}>{busy ? "Salvando..." : "Salvar atualização"}</button></form><section className="timeline"><h3>Histórico e evidências</h3>{updates.map((update) => <div className="timeline-entry" key={update.id}><span className="timeline-dot" /><small>{date(update.created_at)} · {update.author_email || "Análise automática"}</small><p>{update.summary}</p>{update.evidence && <blockquote>“{update.evidence}”</blockquote>}{update.source_title && <small>Fonte: {update.source_title}</small>}</div>)}{!updates.length && <p className="muted-text">Nenhuma atualização registrada.</p>}</section></aside></div>;
}

type KnowledgeSource = { number: number; kind: string; id: string; item_id?: string; node_id?: string; title: string; text: string; created_at: string; part: number };
type KnowledgeBlock = { type: "paragraph" | "list" | "table"; title: string; text: string; items: string[]; columns: string[]; rows: string[][]; source_numbers: number[] };
type KnowledgeAnswer = { generatedAt?: string; coverage?: Coverage; comparisons?: Comparison[]; status: "answered" | "unavailable" | "no_evidence"; blocks?: KnowledgeBlock[]; paragraphs: { text: string; source_numbers: number[] }[]; sources: KnowledgeSource[]; warnings: string[]; message?: string };
type KnowledgeTurn = { local?:boolean;generatedAt: string; question: string; answer: KnowledgeAnswer };
const knowledgeText = (answer: KnowledgeAnswer, includeReferences = true) => answer.blocks?.length ? answer.blocks.map(b=>[b.title,b.text,...b.items.map(x=>`• ${x}`),...(b.columns.length ? [b.columns.join(" | "),...b.rows.map(r=>r.join(" | "))] : []),includeReferences ? `Fontes: ${b.source_numbers.map(n=>`[${n}]`).join(" ")}` : ""].filter(Boolean).join("\n")).join("\n\n") : answer.paragraphs.map(p=>p.text).join("\n\n");
export function SecondBrainView({ projectId, onOpenSource,items=[],paths=[],onRefresh }: { items?:Item[];paths?:{id:string;label:string}[];onRefresh?:()=>Promise<void>;projectId: string; onOpenSource?: (source: KnowledgeSource) => void }) {
  const [question,setQuestion] = useState("");
  const [turns,setTurns] = useState<KnowledgeTurn[]>([]);
  const [error,setError] = useState("");
  const [asking,setAsking] = useState(false);
  const [deep,setDeep] = useState(false);
  const [originals,setOriginals] = useState(false);
  const composer = useRef<HTMLTextAreaElement>(null);
  const analysis=useProjectAnalysis<KnowledgeAnswer>(projectId,(prompt,result)=>{setTurns(old=>[...old,{question:prompt,answer:result,generatedAt:result.generatedAt || new Date().toISOString()}]);setQuestion(old=>old.trim()===prompt?"":old);});
  const assistant=useAssistant(projectId,items,paths,post,async()=>{setQuestion("");await onRefresh?.();});
  const busy=assistant.working || assistant.pending || asking || (deep && (analysis.busy || analysis.pending));
  const ask = async (event: React.FormEvent) => {
    event.preventDefault();if(busy)return;setError("");
    const prompt=question.trim();
    if(prompt.length<3){setError("Escreva uma instrução com pelo menos três caracteres.");return;}
    const route=intent(prompt);
    if(route==="write"){assistant.begin(prompt);return;}
    if(!deep&&!originals&&(route==="late"||route==="changes")){
      setAsking(true);
      try{
        const answer:KnowledgeAnswer={status:"answered",sources:[],paragraphs:[],warnings:[]};
        const add=(id:string,title:string,text:string,created_at:string)=>{
          const number=answer.sources.length+1;
          answer.sources.push({number,kind:route==="late"?"assunto":"historico",id,item_id:id,title,text,created_at,part:1});
          answer.paragraphs.push({text:title+" · "+text,source_numbers:[number]});
        };
        const tree=new Map(paths.map(p=>[p.id,p.label]));
        if(route==="late"){
          const equipmentOnly=/equipamentos/i.test(prompt);
          const late=items.filter(i=>i.node_id&&tree.has(i.node_id)&&openItem(i)&&isOverdue(i)
            &&(!equipmentOnly||i.equipment||/\b[a-z]{2,5}[-_]?\d+|transformador|trafo|equipamento|disjuntor|reator|painel|painéis|cub[ií]culo|seccionadora|bomba|gerador|inversor|capacitor|rel[eé]s?\b|motor/i.test(i.title+" "+tree.get(i.node_id)))).sort((a,b)=>a.due_date.localeCompare(b.due_date));
          answer.message=late.length+" assunto(s) em aberto com prazo vencido.";
          if(equipmentOnly)answer.warnings.push("Inclui equipamentos identificados e candidatos pelo título ou caminho da estrutura. Confira cada etapa.");
          for(const i of late)add(i.id,i.equipment?i.equipment+" · "+i.title:i.title,[tree.get(i.node_id!),date(i.due_date+"T12:00:00"),i.responsible].filter(Boolean).join(" · "),i.updated_at);
        }else{
          const result=await api<MeetingChanges>("/api/projects/"+projectId+"/assistant/changes");
          answer.message=result.meeting?"Desde o registro de "+result.meeting.title+" em "+dateTime(result.meeting.created_at)+" · "+(result.limited?"50 alterações mais recentes":result.rows.length+" alterações"):"Não encontrei um registro com reunião no título. Informe a data em uma nova pergunta.";
          for(const row of result.rows)add(row.id,row.title,dateTime(row.created_at)+" · "+row.summary,row.created_at);
        }
        answer.paragraphs.unshift({text:answer.message||"",source_numbers:[]});delete answer.message;
        setTurns(old=>[...old,{question:prompt,answer,local:true,generatedAt:new Date().toISOString()}]);setQuestion("");
      }catch(e){setError((e as Error).message);}finally{setAsking(false);}
      return;
    }
    let chars=0;
    const history=turns.filter(t=>!t.local&&t.answer.status==='answered').slice(-4).map(t=>({question:t.question,answer:knowledgeText(t.answer,false).slice(0,3000)})).reverse().filter(t=>{chars+=t.question.length+t.answer.length;return chars<=8000;}).reverse();
    if(deep || originals){await analysis.start({question:prompt,history,originals});return;}
    setAsking(true);
    try {
      const answer=await post<KnowledgeAnswer>(`/api/projects/${projectId}/knowledge/ask`,{question:prompt,history});
      setTurns(old=>[...old,{question:prompt,answer,generatedAt:answer.generatedAt || new Date().toISOString()}]);setQuestion("");
    } catch(cause){setError(cause instanceof Error?cause.message:"Não foi possível responder agora.");}
    finally{setAsking(false);}
  };
  const kindName: Record<string,string> = {assunto:"Assunto",historico:"Histórico",fonte:"Documento ou registro",contexto:"Contexto",sintese:"Síntese do Relatório vivo",resumo:"Resumo executivo",estrutura:"Estrutura do projeto",projeto:"Projeto",tarefa:"Tarefa da sala"};
  const prompts=["O transformador chegou hoje.","Corrija o prazo para sexta-feira.","Quais equipamentos estão atrasados?","O que mudou desde a última reunião?","Prepare um resumo para a diretoria.","Quais ações e responsáveis aparecem nas sínteses do Relatório vivo?","Resuma as principais pendências do projeto.","Me fale tudo sobre o cubículo de Ceará-Mirim."];
  return <div className="knowledge-view conversation-view">
    <header className="knowledge-heading"><div><span className="eyebrow">SEGUNDO CÉREBRO</span><h1>Converse com o projeto</h1><p>Pergunte sobre o projeto, peça um relatório ou atualize um assunto. Confira a área e as mudanças antes de confirmar.</p></div><button className="button secondary" disabled={busy} onClick={()=>{assistant.reset();setTurns([]);setQuestion("");setError("");composer.current?.focus();}}>Nova conversa</button></header>
    {!turns.length && !busy && <section className="panel knowledge-welcome"><h2>O que vamos organizar?</h2><p>Escreva o que precisa e como quer receber a resposta. Depois, você pode pedir ajustes na mesma conversa.</p><div className="knowledge-suggestions">{prompts.map(p=><button key={p} onClick={()=>{setQuestion(p);composer.current?.focus();}}>{p}</button>)}</div></section>}
    <div className="knowledge-conversation" aria-label="Conversa com o projeto">
      {turns.map(({question:prompt,answer,generatedAt},turnIndex)=>{
        const reportText = answer.status === "answered" ? knowledgeText(answer)+"\n\n"+comparisonText(answer.comparisons || [])+"\n\n"+answer.sources.map(s=>`[${s.number}] ${s.title} — ${kindName[s.kind] || s.kind}`).join("\n") : "";
        const sourceId=(n:number)=>turnIndex ? `knowledge-source-${turnIndex}-${n}` : `knowledge-source-${n}`;
        const citations=(numbers:number[])=><span className="knowledge-citations">{numbers.map(n=><a key={n} href={`#${sourceId(n)}`} aria-label={`Conferir fonte ${n}`} onClick={()=>{const element=document.getElementById(sourceId(n));if(element){element.setAttribute("open","");element.closest(".knowledge-evidence")?.setAttribute("open","");}}}>[{n}]</a>)}</span>;
        return <article className="knowledge-turn" key={turnIndex}>
          <div className="knowledge-user"><small>VOCÊ</small><p>{prompt}</p></div>
          <section className="panel knowledge-answer" aria-label="Resposta do projeto">
            <div className="knowledge-answer-heading">
              <span className="eyebrow">ASSISTENTE DO PROJETO</span>
              {answer.status==='answered' && <>
                <button className="chat-link" type="button" onClick={()=>downloadReport(reportText,generatedAt)}>Baixar relatório (.txt)</button>
                <CopyTextButton label="Copiar resposta" text={reportText} />
              </>}
            </div>
            {answer.message && <p role="status">{answer.message}</p>}
            {answer.blocks?.length ? answer.blocks.map((b,i)=><div className="knowledge-block" key={i}>
              {b.title && <h2>{b.title}</h2>}{b.text && <p className="knowledge-paragraph">{b.text}</p>}
              {b.type==='list' && <ul>{b.items.map((item,j)=><li key={j}>{item}</li>)}</ul>}
              {b.type==='table' && <div className="knowledge-table" tabIndex={0} role="region" aria-label={b.title || "Tabela da resposta"}><table><thead><tr>{b.columns.map((c,j)=><th key={j} scope="col">{c}</th>)}</tr></thead><tbody>{b.rows.map((row,j)=><tr key={j}>{row.map((cell,k)=><td key={k}>{cell}</td>)}</tr>)}</tbody></table></div>}
              {citations(b.source_numbers)}
            </div>) : answer.paragraphs.map((paragraph,i)=><p className="knowledge-paragraph" key={i}>{paragraph.text} {citations(paragraph.source_numbers)}</p>)}
            {answer.comparisons && <AnalysisComparisons rows={answer.comparisons} citations={citations} />}
            {answer.coverage && <AnalysisCoverage coverage={answer.coverage} />}
            {answer.warnings.map(w=><p key={w} className="knowledge-note" role="status">{w}</p>)}
            {!!answer.sources.length && <details className="knowledge-evidence"><summary>Fontes e trechos consultados ({answer.sources.length})</summary><p className="muted-text">As datas indicam o registro ou a geração da síntese. Confira as evidências antes de decidir.</p>
              {answer.sources.map(source=><details id={sourceId(source.number)} className="knowledge-source" key={source.number}><summary><strong>[{source.number}] {source.title}</strong><span>{kindName[source.kind] || source.kind} · {source.created_at ? dateTime(source.created_at) : "Data não informada"} · trecho {source.part}</span></summary><p>{source.text}</p>{onOpenSource && <button className="button secondary" onClick={()=>onOpenSource(source)}>{source.item_id?"Abrir assunto e histórico":source.node_id?"Abrir Relatório vivo":source.kind==="contexto"?"Abrir contexto":"Abrir registros do projeto"}</button>}</details>)}
            </details>}
          </section>
        </article>;
      })}
      {analysis.pending && analysis.job && <div className="knowledge-turn"><div className="knowledge-user"><small>VOCÊ</small><p>{analysis.job.question}</p></div><AnalysisProgress progress={analysis.job.progress} paused={analysis.job.state==='paused'} onResume={()=>void analysis.resume()} onStaged={()=>void analysis.resume('staged')} onCancel={()=>void analysis.cancel()}/></div>}
      {asking && <p role="status">Consultando o Relatório vivo…</p>}
      {analysis.loading && <p role="status">Preparando a consulta…</p>}
    </div>
    {assistant.panel}
    <section hidden={assistant.pending} className="panel knowledge-question knowledge-composer">
      <form onSubmit={ask}><label htmlFor="knowledge-question">{turns.length?"Continue a conversa":"O que você quer fazer?"}</label><textarea ref={composer} id="knowledge-question" maxLength={4000} rows={3} value={question} onChange={e=>setQuestion(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();e.currentTarget.form?.requestSubmit();}}} placeholder={turns.length?"Agora organize por responsável e destaque o que está sem prazo…":"Ex.: crie uma tabela de tarefas com base nas sínteses, com responsáveis e prazos."} disabled={busy}/><label className="check-row analysis-originals"><input type="checkbox" checked={deep} onChange={e=>{setDeep(e.target.checked);if(!e.target.checked)setOriginals(false);}} disabled={asking || analysis.busy}/>Análise detalhada de todo o Relatório vivo ou comparação com tarefas da sala</label>{deep && <label className="check-row analysis-originals"><input type="checkbox" checked={originals} onChange={e=>setOriginals(e.target.checked)} disabled={busy}/>Incluir também os documentos originais nesta análise</label>}<div className="knowledge-send"><small>Enter envia · Shift+Enter quebra linha. Tarefas propostas exigem revisão.</small><button className="button primary" disabled={busy} type="submit">{analysis.job?.state==='paused'?"Análise pausada":assistant.pending?"Aguardando revisão":busy?"Preparando resposta…":"Enviar mensagem"}</button></div></form>
      {(error || analysis.error) && <p className="form-error" role="alert">{error || analysis.error}</p>}
      <p className="knowledge-session-note">A conversa usa trechos relevantes das sínteses e dos resumos salvos. Para percorrer todo o relatório, consultar históricos ou comparar tarefas já cadastradas, selecione a análise detalhada. A conversa considera até quatro respostas anteriores.</p>
    </section>
  </div>;
}

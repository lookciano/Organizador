import {contextCheck} from './structural-memory.mjs';
import {buildStationRegistry,canonicalStation} from './stations.mjs';
import { stateConflict, differentEquipment, similarSubject, verifiedDate } from './ingestion-policy.mjs';
export const presentationRules = {
  concise:'Escreva de forma concisa, com uma frase por situação ou ação. Retire repetições e detalhes superados; preserve pendências, decisões relevantes e responsáveis.',
  by_location:'Agrupe os fatos por subestação/local, deixando informações sem local em Informações gerais. Não misture fatos de locais diferentes.',
  actions_first:'Em cada assunto e local, apresente primeiro as ações pendentes e responsáveis, depois a situação atual e o contexto indispensável.',
  default:'Organize a situação atual por assunto e local, preservando pendências e contexto indispensável.',
};
export function scopedNodes(nodes,nodeId){
  const ids=new Set([nodeId]);let changed=true;
  while(changed){changed=false;for(const n of nodes)if(ids.has(n.parent_id)&&!ids.has(n.id)){ids.add(n.id);changed=true;}}
  return nodes.filter(n=>ids.has(n.id));
}
export function inheritedPresentation(nodeId,nodes,preferences){
  const byId=new Map(nodes.map(n=>[n.id,n])),seen=new Set();let id=nodeId;
  while(id&&!seen.has(id)){seen.add(id);if(preferences.has(id)&&preferences.get(id)!=='inherit')return preferences.get(id);id=byId.get(id)?.parent_id;}
  return '';
}
export function presentationChangedSince(nodeId,nodes,preferences,since){
  const byId=new Map(nodes.map(n=>[n.id,n])),seen=new Set();let id=nodeId;
  while(id&&!seen.has(id)){seen.add(id);if((preferences.get(id)?.updated_at||'')>since)return true;id=byId.get(id)?.parent_id;}
  return false;
}
function clarify(plan,question) {
  return {...plan,intent:'clarify',message:'Preciso confirmar antes de atualizar.',question,patches:[],style:'unchanged'};
}

export function validateTopicPlan(plan,items,nodes,message='',registry=buildStationRegistry(nodes)){
  const fail=()=>{throw new Error('A interpretação não foi concluída com segurança. Reescreva indicando o assunto e a mudança desejada.');};
  if(!plan||!['add','correct','organize','mixed','clarify','no_change'].includes(plan.intent)||typeof plan.confidence!=='number'||plan.confidence<0||plan.confidence>1||typeof plan.message!=='string'||plan.message.length>1500||typeof plan.question!=='string'||plan.question.length>1500||!['unchanged',...Object.keys(presentationRules)].includes(plan.style)||!Array.isArray(plan.patches)||plan.patches.length>60)fail();
  if(plan.intent==='clarify'||plan.question||plan.confidence<0.9)return {...plan,intent:'clarify',patches:[],style:'unchanged',question:plan.question||'Qual assunto deve mudar e qual informação deve valer agora?'};
  const byId=new Map(items.map(i=>[i.id,i])),nodeIds=new Set(nodes.map(n=>n.id)),seen=new Set();
  for(const patch of plan.patches){
    if(typeof patch.item_id!=='string'||(patch.item_id&&!byId.has(patch.item_id))||!nodeIds.has(patch.node_id))fail();
    if(patch.item_id){if(seen.has(patch.item_id)||patch.node_id!==byId.get(patch.item_id).node_id)fail();seen.add(patch.item_id);}
    for(const [k,max] of [['title',255],['summary',8000],['location',160],['discipline',160],['supplier',160],['responsible',160],['due_date',10]])if(typeof patch[k]!=='string'||patch[k].length>max)fail();
    if(!patch.title.trim()||!patch.summary.trim()||!['pendente','em_andamento','bloqueado','concluido','informativo'].includes(patch.status)||typeof patch.attention!=='boolean')fail();
    if(patch.due_date){const d=new Date(patch.due_date+'T00:00:00Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(patch.due_date)||!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==patch.due_date)fail();}
  }
  if(plan.intent==='organize'&&plan.patches.length)fail();
  if(plan.intent==='no_change'&&(plan.patches.length||plan.style!=='unchanged'))fail();
  if(['add','correct','mixed'].includes(plan.intent)&&!plan.patches.length&&plan.style==='unchanged')fail();
  const additions=[];
  const patches=[];
  for(const original of plan.patches){
    const patch={...original};
    const current=byId.get(patch.item_id);
    const scope=contextCheck(nodes.find(n=>n.id===patch.node_id),registry,patch,current,plan.patches.length===1?message:'');
    if(scope.warning)return clarify(plan,scope.warning);
    if(!patch.location&&!current?.location&&!patch.clear_fields?.includes('location'))patch.location=scope.location;
    const conflict=stateConflict(current,patch);
    if(conflict)return clarify(plan,conflict);
    if(!current){
      const comparable=item=>({...item,location:canonicalStation(item.location,registry)||item.location});
      if([...items,...additions].some(item=>similarSubject(comparable(patch),comparable(item)))){
        return clarify(plan,`Já existe um assunto parecido com “${patch.title}”. Qual assunto devo atualizar ou qual código distingue o novo equipamento?`);
      }
      additions.push(patch);
    }
    if(patch.due_date&&patch.due_date!==current?.due_date&&!verifiedDate(patch.due_date,message,message)
        &&!/(segunda|terça|terca|quarta|quinta|sexta|sábado|sabado|domingo|amanhã|amanha|hoje)/i.test(message)){
      return clarify(plan,'Qual é o prazo completo, com dia, mês e ano?');
    }
    const date=verifiedDate(patch.fact_date,patch.date_evidence,message);
    if(patch.fact_date && !date)return clarify(plan,'Qual é a data do acontecimento, separada do prazo previsto?');
    if(date && current?.previous_fact_date && date<current.previous_fact_date){
      return clarify(plan,`Já há uma informação de ${current.previous_fact_date}. O fato de ${date} é histórico ou corrige a situação atual?`);
    }
    if(current && differentEquipment(current.title,patch.title)){
      return clarify(plan,`O código de “${patch.title}” difere de “${current.title}”. Qual equipamento devo atualizar?`);
    }
    if(current){
      const clear=Array.isArray(patch.clear_fields)?patch.clear_fields:[];
      for(const field of ['location','discipline','responsible','supplier','due_date']){
        if(!patch[field].trim() && !clear.includes(field))patch[field]=current[field]||'';
      }
      if(current.attention && !clear.includes('attention'))patch.attention=true;
    }
    patch.fact_date=date;
    patches.push(patch);
  }
  return {...plan,patches};
}

// Corrected memory replaces pre-correction evidence in future synthesis inputs.
// Raw history is retained in the database for audit and undo.
export function applyMemoryBoundaries(items,updates,priorState,priorSummaries,boundaries,generatedAt=''){
  const map=new Map(boundaries.map(b=>[b.item_id,b]));
  const reset=items.filter(i=>map.has(i.id));
  const state=priorState?.map(b=>{
    const boundary=map.get(b.item_id);
    return boundary&&generatedAt<=boundary.cutoff_at?{item_id:b.item_id,text:boundary.canonical_text,locations:[]}:b;
  })||null;
  return {items:items.map(i=>map.has(i.id)&&i.updated_at===map.get(i.id).cutoff_at?{...i,summary:map.get(i.id).canonical_text}:i),
    updates:updates.filter(u=>!map.has(u.item_id)||u.created_at>=map.get(u.item_id).cutoff_at),priorState:state,
    priorSummaries:reset.length?priorSummaries.filter(s=>reset.every(i=>s.generated_at>map.get(i.id).cutoff_at)):priorSummaries};
}

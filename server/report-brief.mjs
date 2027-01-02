// A read-only view. A row may have several sources only after confirmation.
// Never use an abbreviated sentence to update an item or its model memory.
import {reportLocations,reportStation,mentionsStation} from './report-stations.mjs';

import {parseLegacySummary} from './summary-state.mjs';

const clean=value=>String(value||'').replace(/\s+/g,' ').trim();
const key=value=>clean(value).toLocaleLowerCase('pt-BR').replace(/[. ]+$/,'');
const boilerplate=/^(?:acompanhamento por local|atualização por local|dados do assunto sem subestação definida|sem descrição adicional|local citado[;,].*|(?:prazo|responsável|fornecedor) (?:não informad[oa]|indefinido))\.?$/i;
const action=/\b(?:falta|aguard|pend|depende|deve|confirmar|verificar|solicitar|enviar|cobrar|definir|revisar|providenciar|liberar|validar|necess|conferir|mobilizar|programar|formalizar|regularizar|obter|resta)/i;
const caveat=/\b(?:mas|porém|contudo|entretanto|diverg|não\b|sem (?:confirmação|resposta|retorno|previsão)|parcial|exceto|cancel|superad|reprov|descart|substitu|bloque|imped|suspens|abandon)/i;
const sentences=value=>clean(value).split(/(?<=[.!?])\s+(?=[A-ZÀ-Ý0-9])/u).filter(s=>!boilerplate.test(s));
export function commonDetail(text,locations){
  const local=new Set(locations.flatMap(l=>sentences(l.text).map(key)));
  return sentences(text).filter(s=>!local.has(key(s))).join(' ');
}

export function shortSituation(value){
  const parts=sentences(value).filter(s=>! /^última informação\s*:/i.test(s)&&
    !/^(?:fornecedor|responsável|prazo|não há responsável).*(?:não informad[oa]s?|não identificad[oa]s?|informados)\.?$/i.test(s)&&
    !/^situação (?:registrada como )?(?:pendente|em andamento|bloqueado|concluída)\.?$/i.test(s));
  if(!parts.length)return clean(value);
  // Keep a qualification together with its assertion. Never cut a sentence at
  // a word count or transform a proposal, test or forecast into delivery.
  // A second action can have a different owner or a different deadline.
  const chosen=parts.filter((s,i)=>i===0 || parts.length===2 || caveat.test(s) || action.test(s)
    || /^(?:próxim[oa]|prazo:|responsável:|fornecedor:)/i.test(s));
  const seen=new Set();
  return chosen.filter(s=>{
    const id=key(s);
    if(seen.has(id))return false;
    seen.add(id);
    return true;
  }).join(' ');
}

export function readBullets(row,records,main){
  if(row?.analysis_status!=='completed'||!row.summary)return [];
  let data;
  try{data=JSON.parse(row.state_json||'null');}catch{/* legacy text below */}
  if(Array.isArray(data)&&data.every(b=>typeof b?.item_id==='string'&&typeof b.text==='string'&&
    Array.isArray(b.locations)&&b.locations.every(l=>typeof l?.name==='string'&&typeof l.text==='string')))return data;
  return parseLegacySummary(row.summary,records,main,row.generated_at)||[];
}

function rank(item,detail){
  if(item.status==='bloqueado')return 0;
  if(item.status==='concluido')return 5;
  if(item.attention)return 1;
  if(item.status==='pendente'||action.test(detail)||caveat.test(detail))return 2;
  return item.status==='em_andamento'?3:4;
}
export function buildBrief(records,bullets,decisions,registry,paths){
  const byId=new Map(records.map(i=>[i.id,i]));
  const memory=new Map(bullets.map(b=>[b.item_id,b]));
  const reviewed=new Map();
  for(const d of decisions){
    if(d.sources.every(s=>byId.has(s.id)))for(const s of d.sources)reviewed.set(s.id,d);
  }
  const groups=new Map();
  for(const item of records){
    const d=reviewed.get(item.id);
    if(d&&item.id!==d.sources[0].id)continue;
    const scope=item.report_station||reportStation({node_path:paths.get(item.node_id),location:item.location},registry);
    const original=!d&&memory.get(item.id);
    const bullet=original?reportLocations(original,scope,registry):{text:d?.summary||item.summary,locations:[]};
    const title=clean(d?.title||item.title);
    const names=scope.names;
    const warnings=scope.warning||(/Conferir local ·/.test(bullet.text)?'Local da síntese diverge da caixa.':'');
    function add(name,text,shared=false){
      let detail=d?clean(text):shortSituation(text);
      if(!detail||boilerplate.test(detail))detail='Conferir o registro original.';
      const base=name.replace(/ \(GST\)$| \(TAESA\)$/,'');
      const conflicts=value=>name&&!mentionsStation(value,base,registry)&&
        registry.some(e=>e.canonical!==base&&mentionsStation(value,e.canonical,registry));
      // A title referring to another site is not evidence about this site.
      const conflict=conflicts(title)||conflicts(text)||conflicts(detail);
      const warning=warnings||(conflict?'Confirmar origem, destino ou subestação.':'');
      const group=warning?'Local a conferir':name||'Contexto comum';
      if(!groups.has(group))groups.set(group,[]);
      const row={ids:d?d.sources.map(s=>s.id):[item.id],title,detail,priority:rank(item,detail),
        reviewed:Boolean(d),warning:warning?[warning,name].filter(Boolean).join(' · '):(!d&&item.scope_warning||'')};
      if(!shared){
        if(item.due_date&&item.status!=='concluido')row.due=item.due_date;
        if(item.fact_date&&!d)row.fact=item.fact_date;
        if(item.responsible&&!key(detail).includes(key(item.responsible)))row.owner=item.responsible;
      }
      groups.get(group).push(row);
    }
    const locations=bullet.locations.filter(l=>clean(l.text)&&!boilerplate.test(clean(l.text)));
    const common=d?d.summary:commonDetail(bullet.text,locations);
    // Don't silently remove a row whose stored synthesis contains only a placeholder.
    const fallback=clean(item.summary)&&!boilerplate.test(clean(item.summary))?item.summary:title;
    if(warnings){
      add('',[common,...locations.map(l=>l.name+' — '+l.text)].filter(Boolean).join(' ')||fallback);
    }else if(locations.length){
      for(const l of locations)add(l.name,l.text,locations.length>1||names.length>1);
      if(common){
        // A unique common action remains visible even when the same asset has local details.
        if(locations.length===1&&names.length===1){
          const last=groups.get(locations[0].name)?.at(-1);
          if(last?.ids.includes(item.id)){
            last.detail=shortSituation(last.detail+' '+common);
            last.priority=rank(item,last.detail);
          }
          else add('',common);
        }else add('',common);
      }
    }else{
      const main=names.length===1?names[0]:'';
      add(main,common||fallback,names.length>1);
    }
  }
  return [...groups].map(([name,rows])=>{
    rows.sort((a,b)=>a.priority-b.priority||(b.fact||'').localeCompare(a.fact||'')||a.title.localeCompare(b.title,'pt-BR'));
    return {name,rows};
  }).sort((a,b)=>Number(a.name==='Contexto comum')-Number(b.name==='Contexto comum')||
    a.rows[0].priority-b.rows[0].priority||a.name.localeCompare(b.name,'pt-BR'));
}

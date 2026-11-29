export const normalized = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const terms = value => new Set(normalized(value).split(' ').filter(t=>t.length>2));
export function selectItemCandidates(items, passage, limit=40) {
  const words=terms(passage);
  return items.map(item=>({item,score:[...terms(`${item.title} ${item.location} ${item.discipline} ${item.supplier}`)].reduce((n,t)=>n+(words.has(t)?1:0),0)}))
    .filter(row=>row.score>0).sort((a,b)=>b.score-a.score||a.item.id.localeCompare(b.item.id)).slice(0,limit).map(row=>row.item);
}
export function verifiedDate(date, evidence, passage) {
  if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!evidence||!String(passage).includes(evidence))return '';
  const parsed=new Date(`${date}T00:00:00Z`);
  if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date)return '';
  const [y,m,d]=date.split('-');
  return evidence.includes(date)||new RegExp(`\\b0?${Number(d)}[/.\\-]0?${Number(m)}[/.\\-]${y}\\b`).test(evidence)?date:'';
}
export function sameLocation(a,b) { return !a||!b||normalized(a)===normalized(b); }
export function exactItemKey(item) {return [item.nodeId??item.node_id??'',normalized(item.title),normalized(item.location),normalized(item.discipline)].join('|');}
export function observationDecision(old, entry, chronology=null) {
  if(!old)return {decision:'applied',reason:'Novo assunto.'};
  if(entry.relation==='conflict')return {decision:'review',reason:'O documento contradiz uma correção registrada pelo usuário. Confirme qual informação deve valer.'};
  const differing=['location','discipline','supplier','responsible'].some(k=>entry[k]&&normalized(entry[k])!==normalized(old[k]))
    ||Boolean(entry.dueDate&&entry.dueDate!==old.due_date)
    ||Boolean(entry.status!=='informativo'&&entry.status!==old.status)
    ||Boolean(entry.attention&&!old.attention);
  // A semantic repeat is accepted only against the exact version the model saw.
  const repeat=normalized(entry.summary)===normalized(old.summary)
    ||(entry.relation==='repeat'&&entry.confidence>=0.9&&entry.basedOnUpdatedAt===old.updated_at);
  if(repeat&&!differing)return {decision:'repeat',reason:'Reafirma a informação já consolidada; fonte adicional preservada.'};
  if(entry.basedOnUpdatedAt&&entry.basedOnUpdatedAt!==old.updated_at)return {decision:'review',reason:'O assunto mudou durante a análise deste envio. Confira a versão atual antes de substituir.'};
  const priorDate=chronology?.item_updated_at===old.updated_at?chronology.fact_date:'';
  if(entry.factDate&&priorDate&&entry.factDate<priorDate)return {decision:'historical',reason:`Informação de ${entry.factDate}, anterior à situação de ${priorDate}.`};
  if(entry.factDate&&!priorDate&&entry.factDate<old.updated_at.slice(0,10))return {decision:'review',reason:'A informação tem data anterior ao registro atual, cuja data do fato ainda não foi confirmada.'};
  if(priorDate&&!entry.factDate)return {decision:'review',reason:'O assunto tem uma data de referência confirmada; a nova informação não tem data comprovada.'};
  if((!entry.factDate||!priorDate||entry.factDate===priorDate)&&differing&&(
    old.status!=='informativo'&&entry.status!=='informativo'&&entry.status!==old.status
    ||entry.dueDate&&old.due_date&&entry.dueDate!==old.due_date
    ||['responsible','supplier','location','discipline'].some(k=>entry[k]&&old[k]&&normalized(entry[k])!==normalized(old[k]))
  ))return {decision:'review',reason:'Mudança de situação, prazo ou identificação do assunto sem cronologia suficiente para substituir o estado atual.'};
  return {decision:'applied',reason:'Atualização incorporada ao assunto.'};
}

import {relatedSubject,stages,withdrawn} from './subject-identity.mjs';
export const normalized = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
// Aliases retrieve candidates only. They never authorize a database update.
const aliases = new Map([
  ['painel','cubiculo'], ['paineis','cubiculo'], ['cubiculos','cubiculo'],
  ['trafo','transformador'], ['trafos','transformador'], ['transformadores','transformador'],
  ['disjuntores','disjuntor'], ['entregue','entrega'], ['entregues','entrega'],
  ['recebimento','entrega'], ['chegaram','entrega'], ['chegou','entrega'],
]);
const ignored = new Set(['com','dos','das','para','que','uma','por','sem','foi','esta','hoje']);
const terms = value => new Set(normalized(value).split(' ').filter(t=>t.length>2 && !ignored.has(t)).map(t=>aliases.get(t)||t));
function codes(value) {
  return new Set([...String(value || '').matchAll(/\b([a-z]{1,6})[-_ ]?(\d{1,8}[a-z]?)\b/gi)]
    .filter(([,prefix])=>!['de','em','dia','ate','por','para','com','lote','item','parte','etapa','fase','se'].includes(prefix.toLowerCase()))
    .map(([,prefix,number])=>prefix.toLowerCase()+number.toLowerCase()));
}
const overlap = (a,b) => [...a].filter(term=>b.has(term)).length;
export function differentEquipment(a,b) {
  const left=codes(a),right=codes(b);
  return left.size>0 && right.size>0 && !overlap(left,right);
}
export function selectItemCandidates(items, passage, limit=40) {
  const words=terms(passage), ids=codes(passage);
  return items.map(item=>{
    const identifiers=codes([item.title,item.summary].join('\n'));
    const score=100*overlap(ids,identifiers) + 5*overlap(terms(item.title),words)
      + 3*overlap(terms([item.location,item.discipline,item.supplier,item.responsible].join(' ')),words)
      + Math.min(6,overlap(terms(item.summary),words));
    return {item,score};
  }).filter(row=>row.score>0).sort((a,b)=>b.score-a.score||a.item.id.localeCompare(b.item.id)).slice(0,limit).map(row=>row.item);
}

// A probable duplicate warrants clarification, never an automatic merge.
export function similarSubject(a,b) {
  if((a.nodeId ?? a.node_id ?? null)!==(b.nodeId ?? b.node_id ?? null) || !sameLocation(a.location,b.location)
      || !sameLocation(a.discipline,b.discipline))return false;
  const left=codes(a.title), right=codes(b.title);
  const numbers = title => normalized(title).match(/\d+/g)?.join(' ') || '';
  if(numbers(a.title) && numbers(b.title) && numbers(a.title)!==numbers(b.title))return false;
  if(left.size && right.size && !overlap(left,right))return false;
  if(normalized(a.title)===normalized(b.title)||relatedSubject(a,b))return true;
  const x=terms(a.title), y=terms(b.title);
  if(x.size && x.size===y.size && overlap(x,y)===x.size)return true;
  return Boolean(overlap(left,codes([b.title,b.summary].join('\n'))) || overlap(right,codes(a.summary)));
}
export function verifiedDate(date, evidence, passage) {
  if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||typeof evidence!=='string'||!evidence||!String(passage).includes(evidence))return '';
  const parsed=new Date(`${date}T00:00:00Z`);
  if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date)return '';
  const [y,m,d]=date.split('-');
  const month='janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro'.split(' ')[Number(m)-1];
  const written=new RegExp(`\\b0?${Number(d)} (?:de )?${normalized(month)} (?:de )?${y}\\b`).test(normalized(evidence));
  return written||evidence.includes(date)||new RegExp(`\\b0?${Number(d)}[/.\\-]0?${Number(m)}[/.\\-]${y}\\b`).test(evidence)?date:'';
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
  if(repeat&&!differing&&!stateConflict(old,entry))return {decision:'repeat',reason:'Reafirma a informação já consolidada; fonte adicional preservada.'};
  if(entry.basedOnUpdatedAt&&entry.basedOnUpdatedAt!==old.updated_at)return {decision:'review',reason:'O assunto mudou durante a análise deste envio. Confira a versão atual antes de substituir.'};
  const priorDate=chronology?.item_updated_at===old.updated_at?chronology.fact_date:'';
  if(entry.factDate&&priorDate&&entry.factDate<priorDate)return {decision:'historical',reason:`Informação de ${entry.factDate}, anterior à situação de ${priorDate}.`};
  const conflict=stateConflict(old,entry);
  if(conflict)return {decision:'review',reason:conflict};
  if(entry.factDate&&!priorDate&&entry.factDate<old.updated_at.slice(0,10))return {decision:'review',reason:'A informação tem data anterior ao registro atual, cuja data do fato ainda não foi confirmada.'};
  if(priorDate&&!entry.factDate)return {decision:'review',reason:'O assunto tem uma data de referência confirmada; a nova informação não tem data comprovada.'};
  if((!entry.factDate||!priorDate||entry.factDate===priorDate)&&differing&&(
    old.status!=='informativo'&&entry.status!=='informativo'&&entry.status!==old.status
    ||entry.dueDate&&old.due_date&&entry.dueDate!==old.due_date
    ||['responsible','supplier','location','discipline'].some(k=>entry[k]&&old[k]&&normalized(entry[k])!==normalized(old[k]))
  ))return {decision:'review',reason:'Mudança de situação, prazo ou identificação do assunto sem cronologia suficiente para substituir o estado atual.'};
  return {decision:'applied',reason:'Atualização incorporada ao assunto.'};
}

// Stages can coexist: a delivered asset may still await installation.
export function stateConflict(old,entry){
  if(!old)return '';
  const before=normalized(old.summary);
  const after=normalized(entry.summary);
  const delivered=text=>stages(text).includes('Entrega informada');
  if(before===after&&old.status===entry.status)return '';
  if(withdrawn(before)&&!withdrawn(after)&&/\b(aguarda aprovacao|aguardando aprovacao|pendente de aprovacao|comprar|deve adquirir|aguarda cotacao|aprovar)\b/.test(after))
    return 'A solução anterior foi descartada. Confirme se foi retomada ou se a compra pertence a outro escopo.';
  if(delivered(before)&&!delivered(after)&&/\b(em transporte|em fabricacao|entrega prevista|previsao de entrega|aguarda entrega|nao entregue|falta entregar)\b/.test(after))
    return 'Há entrega registrada para este assunto. A previsão é de outro lote ou corrige o recebimento?';
  if(entry.status==='concluido'&&/\b(aguardando|falta|pendente|depende de|ainda nao)\b/.test(after)&&!/\b(sem pendencias|nao falta|nada pendente)\b/.test(after))
    return 'O texto ainda indica uma dependência. Qual etapa foi concluída e qual continua aberta?';
  if(/\b(aprovado|aprovada)\b/.test(before)&&!before.includes('nao aprovad')&&/pendente de analise|aguarda aprovacao|aguardando aprovacao/.test(after))
    return 'Existe uma aprovação registrada. A análise se refere a outra revisão?';
  if(old.status==='concluido'&&entry.status==='informativo'&&after!==before)
    return 'O assunto está concluído. Esta informação altera a conclusão?';
  return '';
}

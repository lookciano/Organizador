type RecordItem = {
  equipment?: string;
  id: string;
  node_id: string | null;
  title: string;
  status: string;
  summary: string;
  location: string;
  discipline: string;
  due_date: string;
  updated_at: string;
  latest_update_at: string | null;
};

const normalize = (text: string) => (text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// Compare calendar days in the same local timezone as the report, ignoring DST.
function calendarDay(time: Date) {
  return Date.UTC(time.getFullYear(), time.getMonth(), time.getDate()) / 86400000;
}

function dueDay(value: string) {
  if (!/^\d{4}-\d\d-\d\d$/.test(value)) return NaN;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time / 86400000 : NaN;
}

function lastChange(item: RecordItem) {
  return Math.max(Date.parse(item.updated_at) || 0, Date.parse(item.latest_update_at || "") || 0);
}

const display = (value: string) => value.split("-").reverse().join("/");
const days = (count: number) => count === 1 ? "1 dia" : count + " dias";

// Only link explicit equipment codes at the same known site. Never infer completion.
function equipment(item: RecordItem) {
  if(item.equipment)return "confirmed|"+item.equipment;
  const site = normalize(item.location);
  if (!site || /[,;]/.test(item.location)) return "";
  const codes = new Set([...item.title.matchAll(/\b([a-z]{2,5})[-_ ]?(\d{1,6}[a-z]?)\b/gi)]
    .filter(([, prefix]) => !/^(de|em|ate|dia|com|para|lote|fase|item|etapa|parte|se)$/i.test(prefix))
    .map(([, prefix, number]) => prefix.toUpperCase() + number.toUpperCase()));
  return codes.size === 1 ? site + "|" + [...codes][0] : "";
}

type Reference={origin_id:string;target_id:string;kind:string;shared_at:string|null;shared_version:string|null};
export function followUp<T extends RecordItem>(items: T[], today = new Date(), links:Reference[]=[]) {
  const byId=new Map(items.map(i=>[i.id,i]));
  const incoming=new Map<string,Reference[]>();
  for(const edge of links) {
    if(!edge.shared_at||byId.get(edge.origin_id)?.updated_at!==edge.shared_version)continue;
    const group=incoming.get(edge.target_id)||[];
    group.push(edge);
    incoming.set(edge.target_id,group);
  }
  const now = calendarDay(today);
  const alerts: { item: T; reasons: string[]; related: T[]; priority: number }[] = [];
  const schedules = new Map<string, T[]>();
  const deliveries = new Map<string, T[]>();
  const open = items.filter(item => ["pendente", "em_andamento", "bloqueado"].includes(item.status));
  for (const item of items) {
    if (item.status !== "concluido" || !/\b(entrega|recebimento|fornecimento)\b/.test(normalize(item.title))) continue;
    const key = equipment(item);
    if (key) deliveries.set(key, [...(deliveries.get(key) || []), item]);
  }
  for (const item of open) {
    if (!item.node_id || !Number.isFinite(dueDay(item.due_date))) continue;
    const key = JSON.stringify([item.node_id, normalize(item.title), normalize(item.location), normalize(item.discipline)]);
    const group = schedules.get(key) || [];
    group.push(item);
    schedules.set(key, group);
  }
  const conflicts = new Map<string, T[]>();
  for (const group of schedules.values()) {
    if (new Set(group.map(item => item.due_date)).size < 2) continue;
    group.sort((a,b) => a.due_date.localeCompare(b.due_date));
    conflicts.set(group[0].id, group.slice(1));
  }
  for (const item of open) {
    const reasons: string[] = [], related: T[] = [];
    let priority = 5;
    const late = now - dueDay(item.due_date);
    const stamp = lastChange(item);
    for(const edge of incoming.get(item.id)||[]){
      const origin=byId.get(edge.origin_id);
      if(!origin||!edge.shared_at||Date.parse(edge.shared_at)<=stamp)continue;
      const type=edge.kind==="dependency"?"Pré-requisito":"Assunto relacionado";
      reasons.push(type+" com atualização compartilhada. Confira o impacto nesta etapa.");
      related.push(origin);
      priority=Math.min(priority,2);
    }
    const idle = stamp ? now - calendarDay(new Date(stamp)) : 0;
    if (late > 0) {
      reasons.push(`Prazo de ${display(item.due_date)} vencido há ${days(late)}. Confirme a conclusão ou revise a previsão.`);
      priority = 0;
    }
    const others = conflicts.get(item.id);
    if (others) {
      const dates = new Set([item,...others].map(row => display(row.due_date)));
      reasons.push(`Prazos diferentes na mesma caixa (${[...dates].join(", ")}). Confira se os registros tratam do mesmo compromisso.`);
      related.push(...others);
      priority = Math.min(priority, 1);
    }
    const matches = deliveries.get(equipment(item));
    const waiting = normalize(item.summary);
    if (matches?.length === 1 && item.node_id && matches[0].node_id && matches[0].node_id !== item.node_id
        && stamp && lastChange(matches[0]) > stamp
        && /\b(aguarda|aguardando|depende de|depende da)\b.{0,32}\b(entrega|recebimento|chegada)\b/.test(waiting)
        && !/\b(nao|outra|parcial|restante)\b/.test(waiting)) {
      reasons.push("Há uma entrega concluída depois deste registro. Confira se a espera ainda se aplica.");
      related.push(matches[0]);
      priority = Math.min(priority, 2);
    }
    if (late <= 0 && late >= -3) {
      reasons.push(late === 0 ? "Vence hoje. Confirme o andamento." : `Vence em ${days(-late)}. Confirme o andamento.`);
      priority = Math.min(priority, 3);
    }
    if (idle >= 30) reasons.push(`Sem atualização há ${days(idle)}. Verifique a situação atual.`);
    if (reasons.length) alerts.push({item, reasons:[...new Set(reasons)], related:[...new Set(related)], priority});
  }
  return alerts.sort((a,b) => a.priority - b.priority || a.item.due_date.localeCompare(b.item.due_date)
    || lastChange(a.item) - lastChange(b.item));
}

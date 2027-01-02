// Only a suggestion. Never use lexical similarity as authorization to merge.
const fold=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const stop=new Set('para por com dos das uma esta este falta pendente pendentes previsao previsto prevista entrega entregue entregues transporte fabricacao montagem obra civil conclusao aguardando aprovado aprovada nao analise pela pelo andamento inicio finalizado situacao status'.split(' '));
const cache=new WeakMap();
function subject(item){
  const cached=cache.get(item);
  if(cached?.original===item.title&&cached)return cached;

  const input=fold(item.title);
  const spec=input.match(/\b(\d+|tres|quatro|cinco|seis) enrolamentos?\b/)?.[1];
  const windings=({tres:'3',quatro:'4',cinco:'5',seis:'6'})[spec]||spec;
  const module=/\bdios?\b|\bmodulos? (?:de )?i ?o\b/.test(input);
  const commercial=/\b(compras?|cotac(?:ao|oes)|aquisicao|orcamento|pedidos?|contratacao)\b/.test(input);
  const title=input.replace(/\btrafos?\b/g,'transformador')
    .replace(/\b(?:cubiculos?|curriculos?)\b/g,'cubiculo')
    .replace(/\b([a-z]{1,4}) (\d+)\b/g,'$1$2');
  const tokens=new Set(title.split(' ').filter(w=>w.length>2&&!stop.has(w)));
  const ids=title.match(/\b[a-z]{1,8}\d+[a-z]?\b/g)||[];
  const result={tokens,ids,title,original:item.title,windings,module,commercial};
  cache.set(item,result);
  return result;
}
export function relatedSubject(a,b){
  const x=subject(a),y=subject(b);
  if(!x.title||!y.title)return false;
  if(a.equipment&&b.equipment&&a.equipment!==b.equipment)return false;
  if(x.ids.length&&y.ids.length&&!x.ids.some(id=>y.ids.includes(id)))return false;
  if(x.windings&&y.windings&&x.windings!==y.windings)return false;
  if(x.module&&y.module&&x.commercial!==y.commercial)return false;
  if(/\btcs?\b/.test(x.title)&&/\btcs?\b/.test(y.title)&&
      /\bneutro\b/.test(x.title)!==/\bneutro\b/.test(y.title))return false;
  if(x.title===y.title)return true;
  const shared=[...x.tokens].filter(w=>y.tokens.has(w));
  const sameBox=(a.node_id??a.nodeId)===(b.node_id??b.nodeId);
  if(shared.length>=3&&shared.length>=0.7*Math.min(x.tokens.size,y.tokens.size))return true;
  if(!sameBox)return false;
  if(x.module&&y.module)return true;
  if(shared.includes('cubiculo')&&/\b(entrega|entregue|transporte|fabricacao|montagem)\b/.test(x.title)
      &&/\b(entrega|entregue|transporte|fabricacao|montagem)\b/.test(y.title))return true;
  return shared.length>=2&&shared.length===Math.min(x.tokens.size,y.tokens.size);
}

export function withdrawn(value){
  return /\b(?:abandonad[oa]s?|descartad[oa]s?|superad[oa]s?|nao (?:sera|serao) (?:mais )?(?:usad|utilizad|necessari)[oa]s?|outra solucao (?:foi )?adotada)\b/.test(fold(value));
}
export function stages(text){
  const s=fold(text),result=[];
  if(/\b(entregues?|recebid[oa]s?|chegou|chegaram|entrega confirmada)\b/.test(s)&&
    !/\b(?:nao|nunca|sera|serao|seria|seriam|ser|devem|deve|seja|sejam|quando|sem) (?:foram |foi |esta |ser |estao |havia sido )?(?:entregue|recebid|chegou|chegaram|entrega confirmada)/.test(s))result.push('Entrega informada');
  if(/\b(em transporte|em fabricacao|entrega prevista|previsao de entrega)\b/.test(s))result.push('Previsão ou transporte');
  if(/\b(montagem|montado|montar)\b/.test(s))result.push('Montagem');
  if(/\b(obra civil|obras civis|a civil)\b/.test(s))result.push('Obra civil');
  if(/\b(testes?|comissionamento|taf)\b/.test(s))result.push('Testes');
  if(/\b(aprovad[oa]s?|aceite confirmado)\b/.test(s)&&!/(nao|sem|ser|seja|sera) (foi |esta |foram )?(aprovad|aceite)/.test(s))result.push('Aprovação informada');
  if(withdrawn(s))result.push('Solução superada');
  if(/\b(compra|cotacao|pedido de compra|aquisicao)\b/.test(s))result.push('Comercial');
  return result;
}
export function auditFacts(item,history=[]){
  const flags=[];
  const s=fold(item.summary),title=fold(item.title);
  const current=stages(s);
  if(withdrawn(s)&&(/aprovacao|aprovado|aprovada|compra|cotacao|ausencia/.test(title)||item.status==='bloqueado'))
    flags.push('A solução mudou. Confira a pendência técnica e trate eventuais compras separadamente.');
  if(item.status==='concluido'&&/aguarda|ainda falta|pendente de|depende de/.test(s))
    flags.push('Há uma dependência no texto de uma ficha concluída. Confira a etapa em aberto.');
  if(/pendente|em analise|nao aprovad/.test(title)&&current.includes('Aprovação informada'))
    flags.push('Título indica análise ou recusa e o texto menciona aprovação. Confira a revisão.');
  if(/^(esse|este) topico (fala|trata|serve)|^orientacao para/.test(s+' '+title)||/^(esse|este) topico /.test(title))
    flags.push('Possível orientação da caixa. Confira se existe um fato a acompanhar.');
  if(item.due_date&&(/nao ha prazo|sem prazo/.test(s)||!([item.summary,...history.map(h=>h.evidence||h.summary)].some(t=>t?.includes(item.due_date.slice(0,4))))))
    flags.push('Prazo sem ano correspondente nos trechos ou em conflito com o texto. Verifique a fonte.');
  if(current.includes('Previsão ou transporte')&&history.some(h=>stages(h.summary).includes('Entrega informada')))
    flags.push('O histórico registra entrega. Verifique o lote antes de manter a previsão.');
  if(current.includes('Entrega informada')&&current.includes('Obra civil')&&/aguarda|depende|pendente|falta/.test(s))
    flags.push('Verifique a liberação civil antes de concluir a montagem.');
  return flags;
}

export function stableTitle(title){
  const clean=title.replace(/^currículo(?= de | )/i,'Cubículo')
    .replace(/\s+(?:pendente de análise|não aprovado|entregue|em fabricação|em transporte)\b.*$/i,'')
    .replace(/:\s*(?:fabricação|entrega|montagem).*$/i,'').trim();
  return clean.length>=8?clean:title;
}

// An abandoned technical option can put procurement in doubt. It does not
// authorize merging the commercial record, cancelling it or reopening a task.
export function dependencyWarnings(records,place){
  const groups=new Map(),warnings=new Map();
  for(const item of records){
    const identity=subject(item);
    if(!identity.module)continue;
    const station=place(item);
    if(!station)continue;
    if(!groups.has(station))groups.set(station,{withdrawn:[],orders:[]});
    const group=groups.get(station);
    if(identity.commercial){
      if(!['concluido','informativo'].includes(item.status))group.orders.push(item);
    }else if(withdrawn(item.summary))group.withdrawn.push(item);
  }
  for(const group of groups.values())for(const order of group.orders){
    if(group.withdrawn.some(other=>!other.equipment||!order.equipment||other.equipment===order.equipment)){
      warnings.set(order.id,'Há uma solução técnica descartada neste local. Confirmar se a compra é do mesmo escopo antes de prosseguir.');
    }
  }
  return warnings;
}

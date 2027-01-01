import { similarities } from './embeddings.mjs';
import { knowledgeTerms, loadKnowledge, normalizeKnowledge } from './knowledge.mjs';
import { selectItemCandidates, similarSubject } from './ingestion-policy.mjs';

const compact = value => normalizeKnowledge(value).replaceAll(' ','');
// Engineering vocabulary supplements the encoder for short queries and site jargon.
const concepts=[
  'trafo trafos transformador transformadores',
  'cubiculo cubiculos painel paineis',
  'avaria avarias defeito defeitos danos danificado danificados danificada danificadas quebrado quebrados',
  'embarque expedicao transporte despacho envio remessa transportar',
  'entrega entregas entregue entregues recebimento chegaram chegou',
  'pendente pendencia pendencias aguarda aguardando espera',
  'fundacao fundacoes base bases',
  'instalacao montagem instalar montar',
  'prazo prazos previsao previsto prevista',
].map(group=>group.split(' '));
const technicalTerms=text=>new Set(normalizeKnowledge(text).replace(/\b([a-z]{2,5}) (\d+[a-z]?)\b/g,'$1$2').split(' '));
const priority = {assunto:0,sintese:1,resumo:2,contexto:3,fonte:4,historico:5};

export async function searchMemory(projectId,query,database,relatedId) {
  const {documents,warnings}=await loadKnowledge(projectId,database);
  const [nodes]=await database.execute('SELECT id,parent_id,title FROM structure_nodes WHERE project_id=? AND archived=0',[projectId]);
  const tree=new Map(nodes.map(n=>[n.id,n]));
  const records=[];
  for(const doc of documents) {
    if(doc.node_id && !tree.has(doc.node_id))continue;
    const names=[],seen=new Set();
    let node=tree.get(doc.node_id);
    while(node&&!seen.has(node.id)) {
      names.unshift(node.title); seen.add(node.id); node=tree.get(node.parent_id);
    }
    records.push({...doc,path:names.join(' › ')});
  }
  const result=await rankMemory(projectId,query,records,warnings);
  if(relatedId){
    const [items]=await database.execute('SELECT id,node_id,title,summary,location,discipline FROM items WHERE project_id=?',[projectId]);
    const byId=new Map(items.map(item=>[item.id,item]));
    const current=byId.get(relatedId);
    result.results=result.results.filter(r=>r.item_id!==relatedId);
    for(const row of result.results) {
      const candidate=byId.get(row.item_id);
      if(current && candidate && row.kind==='assunto' && similarSubject(current,candidate))row.possibleDuplicate=true;
    }
  }
  return result;
}

export async function rankMemory(projectId,query,documents,warnings=[]) {
  const words=knowledgeTerms(query), needle=compact(query), terms=technicalTerms(query);
  const groups=concepts.filter(group=>group.some(word=>terms.has(word)));
  const codes=[...terms].filter(term=>/^[a-z]{2,5}\d+[a-z]?$/.test(term)&&!/^(em|dia|de|para|com|ate|por)\d/.test(term));
  const rows=[];
  // Scan all passages lexically, including deep inside attachments, before the
  // bounded neural pass. Avoid filling the shortlist with one long document.
  for(const doc of documents) {
    const header=[doc.title,doc.path].filter(Boolean).join(' ');
    const text=doc.text || '';
    for(let start=0;start<Math.max(1,text.length);start+=390) {
      const excerpt=text.slice(start,start+480);
      const hay=normalizeKnowledge(header+' '+excerpt);
      const exact=needle && hay.replaceAll(' ','').includes(needle);
      const tokens=technicalTerms(hay);
      if(codes.length&&!codes.some(code=>tokens.has(code)))continue;
      const hits=words.filter(word=>tokens.has(word)).length;
      const concept=groups.filter(group=>group.some(word=>tokens.has(word))).length/Math.max(1,groups.length);
      rows.push({doc,excerpt,part:1+start/390,header,concept,lex:exact?1:hits/Math.max(1,words.length)});
    }
  }
  rows.sort((a,b)=>b.lex-a.lex || b.concept-a.concept || a.part-b.part || priority[a.doc.kind]-priority[b.doc.kind]);
  const shortlist=rows.slice(0,100);
  // Reserve capacity for original records even when there are many subjects.
  for(const kind of Object.keys(priority)){
    for(const row of rows.filter(r=>r.doc.kind===kind).slice(0,8)) if(!shortlist.includes(row))shortlist.push(row);
  }
  if(shortlist.length<rows.length)warnings.push('Busca vetorial aplicada a uma seleção. Todos os trechos carregados foram pesquisados por texto.');
  let scores=[];
  try {
    scores=await similarities(projectId,query,shortlist.map(row=>row.header.slice(0,200)+' — '+row.excerpt));
  } catch {
    warnings.push('Modelo local indisponível. Resultados por texto.');
  }
  const best=Math.max(...scores,0);
  const conceptFound=shortlist.some(r=>r.concept);
  const threshold=conceptFound?0.895:0.871;
  const hits=shortlist.map(({doc,excerpt,part,lex,concept},i)=>{
    const cosine=scores[i]||0;
    const rank=lex*0.55+concept*0.34+Math.max(0,cosine-0.8)*4+(doc.kind==='assunto'?0.04:0);
    return {doc,excerpt,part,lex,concept,cosine,rank};
  }).filter(r=>r.lex>0 || r.concept>=0.5 || r.cosine>=Math.max(threshold,best-0.018))
    .sort((a,b)=>b.rank-a.rank || priority[a.doc.kind]-priority[b.doc.kind]);
  const seen=new Set(),results=[];
  for(const hit of hits) {
    const {doc,part,excerpt,lex}=hit;
    const key=doc.kind+':'+doc.id;
    if(seen.has(key))continue;
    seen.add(key);
    const {text,...meta}=doc;
    results.push({...meta,part,excerpt,match:lex?'texto':'significado'});
    if(results.length===16)break;
  }
  return {results,warnings,semantic:scores.length>0};
}

// Suggestions are context only. A vector never supplies a write authorization.
export async function memoryCandidates(projectId,items,text,paths) {
  const literal=selectItemCandidates(items,text);
  if(!projectId || !items.length)return literal;
  const remaining=items.filter(item=>!literal.includes(item)).slice(0,64);
  try {
    const scores=await similarities(projectId,text,remaining.map(i=>[i.title,paths.get(i.node_id),i.location,i.summary].join(' ')));
    const related=remaining.map((item,i)=>({item,score:scores[i]}))
      .filter(r=>r.score>=0.86).sort((a,b)=>b.score-a.score).slice(0,5);
    return [...literal.slice(0,40-related.length),...related.map(r=>r.item)];
  } catch {return literal;}
}

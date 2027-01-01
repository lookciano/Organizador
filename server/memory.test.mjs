import test from 'node:test';
import assert from 'node:assert/strict';
import { similarities } from './embeddings.mjs';
import { rankMemory,searchMemory } from './memory.mjs';

const documents=['Duas unidades com avarias','Equipe civil liberou as fundações ontem','Material retido na fábrica à espera da autorização de expedição'].map((text,i)=>({id:String(i),kind:'assunto',title:['Cubículos','Base','Logística'][i],text}));
test('local E5 distinguishes related phrases without an exact token match and refreshes changed text',async()=>{
  const scores=await similarities('p','Itens com defeito',documents.map(d=>d.title+' — '+d.text));
  assert.ok(scores[0]>scores[1] && scores[0]>scores[2]);
  const changed=await similarities('p','Itens com defeito',['Base — Equipe civil liberou as fundações ontem']);
  assert.equal(changed[0],scores[1]);
  assert.deepEqual(await similarities('other','Itens com defeito',['Base — Equipe civil liberou as fundações ontem']),changed);
});
test('semantic retrieval supplements names, handles synonyms and distinguishes similar codes',async()=>{
  for(const [query,id] of [['Há problemas nos painéis?','0'],['Qual equipamento está danificado?','0'],['Pendências de embarque','2']]){
    const result=await rankMemory('p',query,documents);
    assert.equal(result.semantic,true);
    assert.equal(result.results[0].id,id);
  }
  const codes=['QD-17','QD-170'].map(id=>({kind:'assunto',id,title:'Painel '+id,text:'Inspeção'}));
  assert.deepEqual((await rankMemory('p','QD17',codes)).results.map(i=>i.id),['QD-17']);
  assert.deepEqual((await rankMemory('p','Telescópio orbital plutoniano',documents)).results,[]);
});
test('original passages retain identity, path and date without mutating or returning the full attachment',async()=>{
  const doc=Object.freeze({kind:'fonte',id:'src',title:'Relatório',path:'Aurora › Suprimentos',created_at:'2026-01-01',text:'Detalhes. '.repeat(200)+'Código ZQ-84 confirmado.'});
  const {results:[hit]}=await rankMemory('p','ZQ84',[doc]);
  assert.equal(hit.id,doc.id);assert.ok(hit.part>1);assert.equal(hit.path,doc.path);
  assert.equal(hit.created_at,doc.created_at);assert.match(hit.excerpt,/ZQ-84/);assert.ok(!('text' in hit));
});
test('similar records are labelled for human review inside the same active branch only',async()=>{
  const items=['a','b','c','d'].map((id,i)=>({id,node_id:['n','n','other','archived'][i],title:'Painel QD-17',summary:'Inspeção',updated_at:'2026-01-01'}));
  const database={execute:async(sql,args)=>{
    assert.equal(args[0],'p');assert.match(sql,/^SELECT/);
    if(sql.includes('FROM items WHERE'))return [items];
    if(sql.includes('FROM structure_nodes'))return [[{id:'n',title:'Caixa',parent_id:'other'},{id:'other',title:'Projeto'}]];
    return [[]];
  }};
  const {results}=await searchMemory('p','QD17',database,'a');
  assert.deepEqual(results.map(r=>r.id).sort(),['b','c']);
  assert.equal(results.find(r=>r.id==='b').path,'Projeto › Caixa');
  assert.deepEqual(results.filter(r=>r.possibleDuplicate).map(r=>r.id),['b']);
});

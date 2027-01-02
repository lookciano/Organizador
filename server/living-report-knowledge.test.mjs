import test from 'node:test';
import assert from 'node:assert/strict';
import { loadLivingReportKnowledge, livingReportQuery, selectKnowledge } from './knowledge.mjs';

test('conversa consulta apenas sínteses e resumos ativos do projeto', async () => {
  const queries = [];
  const database = {execute:async (sql,args) => {
    queries.push(sql);
    assert.deepEqual(args,['project-1']);
    if(sql.includes('FROM structure_nodes WHERE')) return [[
      {id:'root',parent_id:null,title:'Comissionamento'},
      {id:'station',parent_id:'root',title:'SE Ourolândia'},
    ]];
    if(sql.includes('FROM topic_summaries')) return [[{node_id:'station',summary:'Reator em testes.',important_change:'Teste retomado.',analysis_status:'completed',generated_at:'2026-11-20'}]];
    if(sql.includes('FROM topic_executive_summaries')) return [[{node_id:'station',summary:'Comissionamento em andamento.',analysis_status:'completed',generated_at:'2026-11-21'}]];
    throw new Error('Consulta inesperada');
  }};
  const {documents,warnings}=await loadLivingReportKnowledge('project-1',database);
  assert.deepEqual(documents.map(doc=>doc.kind),['sintese','resumo']);
  assert.equal(documents[0].title,'Comissionamento › SE Ourolândia');
  assert.match(documents[0].text,/Teste retomado/);
  assert.deepEqual(warnings,[]);
  assert.equal(queries.length,3);
  assert.ok(queries.every(sql=>!/(?:\bFROM\s+sources\b|\bFROM\s+items\b|\bfile_data\b|\bitem_updates\b)/i.test(sql)));
});

test('pergunta geral cobre o relatório e continuação mantém o tópico', () => {
  const broad=livingReportQuery('Crie uma tabela de tarefas com base nas sínteses');
  assert.equal(broad.scope,'project');
  const focused=livingReportQuery('Agora em tabela',[{question:'Qual a situação do reator de Ourolândia?',answer:'Em testes.'}]);
  assert.equal(focused.scope,'focused');
  assert.ok(focused.search_terms.includes('reator'));
  const docs=[{kind:'sintese',id:'one',title:'SE Ourolândia › Reator',text:'Reator em testes.',created_at:'2026-11-20'},
    {kind:'resumo',id:'two',title:'SE Ceará-Mirim › Disjuntor',text:'Disjuntor entregue.',created_at:'2026-11-20'}];
  const selected=selectKnowledge(docs,focused.search_terms.join(' '),focused);
  assert.equal(selected.sources[0].id,'one');
});

test('active confirmed report overrides suppress superseded executive text without reading raw evidence',async()=>{
  const {fingerprint}=await import('./reconciliation.mjs');
  const item={id:'i',node_id:'n',title:'Painel',location:'Aurora',updated_at:'1'};
  const data={title:'Painel auxiliar',summary:'Aguardar teste.',sources:[{id:'i',version:fingerprint(item,'Implantação')}]};
  const sql={execute:async(q,args)=>{
    assert.deepEqual(args,['p']);
    if(q.includes('FROM structure_nodes WHERE'))return [[{id:'n',title:'Implantação',has_reviews:1}]];
    if(q.includes('FROM items i')){
      assert.doesNotMatch(q,/i\.summary|SELECT \*/);
      return [[item,{...item,id:'j',title:'TC'}]];
    }
    if(q.includes('FROM report_decisions'))return [[{id:'d',payload:JSON.stringify(data)}]];
    if(q.includes('FROM topic_summaries'))return [[{node_id:'n',analysis_status:'completed',summary:'Obsoleto.',state_json:JSON.stringify([{item_id:'i',text:'Obsoleto.',locations:[]},{item_id:'j',text:'TC entregue.',locations:[]}])}]];
    if(q.includes('FROM topic_executive'))return [[{node_id:'n',summary:'Obsoleto.'}]];
    assert.fail('Unexpected data source');
  }};
  const {documents}=await loadLivingReportKnowledge('p',sql);
  assert.equal(documents.length,1);
  assert.match(documents[0].text,/Aguardar teste/);
  assert.match(documents[0].text,/TC entregue/);
  assert.doesNotMatch(documents[0].text,/Obsoleto/);
});

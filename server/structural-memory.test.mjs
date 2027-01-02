import test from 'node:test';
import assert from 'node:assert/strict';
import {buildStationRegistry} from './stations.mjs';
import {contextCheck,describePath,reviewMemory} from './structural-memory.mjs';
import {validateTopicPlan} from './topic-conversation-policy.mjs';
import {observationDecision} from './ingestion-policy.mjs';

const registry=buildStationRegistry();
const node={id:'n',path:'Equipamentos > Cubículos > Ourolândia II'};
const patch={node_id:'n',item_id:'',title:'Cubículo QD-17',summary:'Entregue. Montagem aguardando obra civil.',location:'',supplier:'',status:'em_andamento',attention:false,responsible:'',discipline:'',due_date:''};
const plan={intent:'add',confidence:1,message:'Atualização',question:'',style:'unchanged',patches:[patch]};
test('inherits a leaf station and preserves the open civil dependency',()=>{
 const result=validateTopicPlan(plan,[],[node],'Chegou, mas falta a civil.');
 assert.equal(result.patches[0].location,'Ourolândia II');
 assert.equal(result.patches[0].status,'em_andamento');
 assert.equal(patch.location,'');
});
test('explicit conflicts pause a whole conversation, even if the model omitted the site',()=>{
 for(const message of ['Chegou em Ceará Mirim II','O cubículo de Ibicoara chegou']){
   assert.equal(validateTopicPlan(plan,[],[node],message).intent,'clarify');
 }
 assert.ok(contextCheck(node,registry,{...patch,title:'Reator'}).warning);
 assert.ok(contextCheck(node,registry,patch,patch,'QD-18 recebido').warning);
});
test('contract and company are context, never an inferred supplier',()=>{
 const path='Equipamentos > Jussiape > TAESA > Contrato 123';
 const scope=describePath(path,registry);
 assert.deepEqual(scope.stations,['Jussiape (TAESA)']);
 assert.ok(contextCheck({path},registry,patch,null,'Contrato 321').warning);
 assert.ok(contextCheck({path},registry,patch,null,'GST').warning);
 assert.equal(contextCheck({path},registry,patch).location,'Jussiape (TAESA)');
});
test('remote line terminal and transfer origin do not move a record',()=>{
 for(const text of ['Estudo de LT Sapeaçu','Transferência de Jussiape para Ibicoara']){
   assert.equal(contextCheck({path:'Estudos > Ibicoara'},registry,{title:text}).location,'Ibicoara');
 }
});
test('a newer forecast cannot silently replace a receipt with unchanged status',()=>{
 const current={...patch,updated_at:'2026-01-03'};
 const entry={...patch,summary:'Em transporte. Entrega prevista para fevereiro.',factDate:'2026-01-05'};
 assert.equal(observationDecision(current,entry,{fact_date:'2026-01-02',item_updated_at:current.updated_at}).decision,'review');
 assert.equal(validateTopicPlan({...plan,patches:[{...patch,item_id:'i',status:'concluido'}]},[{...current,id:'i'}],[node]).intent,'clarify');
});
test('existing cross-branch duplicates are only suggested, never rewritten',()=>{
 const paths=new Map([['a','CFTV > Ourolândia II'],['b','Sistemas > Ourolândia II'],['c','Sistemas > Ibicoara']]);
 const items=['a','b','c','archived'].map(id=>Object.freeze({id,node_id:id,title:'Projeto de encaminhamento de cabos'}));
 assert.deepEqual([...reviewMemory(items,paths,registry).keys()],['a','b']);
});
test('undated forecasts, ambiguous lots and duplicated aliases require confirmation',()=>{
  const existing={...patch,id:'p',location:'Ourolândia'};
  assert.equal(validateTopicPlan(plan,[existing],[node]).intent,'clarify');
  assert.ok(contextCheck(node,registry,patch,{...existing,title:'Cubículo lote 1'},'Chegou o lote 2').warning);
  const deadline={...plan,patches:[{...patch,due_date:'2027-02-01'}]};
  assert.equal(validateTopicPlan(deadline,[],[node],'Entrega em fevereiro de 2027').intent,'clarify');
  assert.equal(validateTopicPlan(deadline,[],[node],'Entrega em 1 de fevereiro de 2027').intent,'add');
});

test('deployment preserves completed legacy summaries until inputs change',async()=>{
  const {summaryRevision}=await import('./topic-summaries.mjs');
  const {createHash}=await import('node:crypto');
  const item={...patch,id:'i',updated_at:'2026-01-02'};
  for(const main of [true,false]){
    const inputs=[node.path,[item],main,new Map([['n',node.path]]),'',''];
    const record=['i','n',...(main?[node.path]:[]),item.title,item.summary,item.status,'','','',false,item.updated_at,0];
    const revision=createHash('sha256').update(JSON.stringify([main?10:8,node.path,[record]])).digest('hex');
    const old={analysis_status:'completed',summary:'Situação registrada',revision};
    assert.equal(summaryRevision(old,inputs),revision);
    const changed=[...inputs];
    changed[1]=[{...item,updated_at:'2026-01-03'}];
    assert.notEqual(summaryRevision(old,changed),revision);
    assert.equal(summaryRevision(old,changed),summaryRevision(null,changed));
  }
});

test('the report finds the transport/receipt pair and CFTV across branches without moving them',async()=>{
 const {relatedSubject,stableTitle,auditFacts}=await import('./subject-identity.mjs');
 const a={title:'Cubículo de Ourolândia: fabricação e entregas pendentes',node_id:'n',location:'Ourolândia'};
 const b={...a,title:'Currículo de Ourolândia entregue, montagem pendente da conclusão da obra civil'};
 assert.ok(relatedSubject(a,b));
 assert.equal(stableTitle(b.title),'Cubículo de Ourolândia');
 const title='Projeto de CFTV de encaminhamento de cabos em Ourolândia II não aprovado pela ARGO';
 const paths=new Map([['a','Sistemas > CFTV — TAESA'],['b','Sistemas > CFTV — Grande Sertão']]);
 const items=[{...a,id:'a',node_id:'a',title},{...a,id:'b',node_id:'b',title:title.replace(' em ',' de ')}];
 const hints=reviewMemory(items,paths,registry);
 for(const id of ['a','b'])assert.match(hints.get(id),/Possível duplicidade/);
 assert.equal(relatedSubject({...a,title:'Painel QD-17'}, {...b,title:'Painel QD-18'}),false);
 assert.equal(auditFacts({title:'Diagrama pendente de análise',summary:'Diagrama aprovado pela ARGO.'}).length,1);
 assert.equal(auditFacts({title:'Cubículo',summary:'Em transporte.'},[{summary:'Entregue.'}]).length,1);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {selectItemCandidates,verifiedDate,observationDecision} from './ingestion-policy.mjs';
const old={id:'old',title:'Reator',summary:'Equipamento entregue.',location:'Ourolândia',discipline:'Elétrica',supplier:'ABC',responsible:'Maria',status:'concluido',due_date:'2026-11-10',attention:0,updated_at:'2026-11-20T00:00:00.000Z'};
const entry={title:old.title,summary:old.summary,location:old.location,discipline:old.discipline,supplier:old.supplier,responsible:old.responsible,status:old.status,dueDate:old.due_date,attention:false,confidence:0.98,relation:'update',factDate:''};
const chronology={fact_date:'2026-11-19',item_updated_at:old.updated_at};
test('candidate retrieval finds an old subject beyond the former 100-item window',()=>{
 const items=Array.from({length:160},(_,i)=>({id:String(i),title:'Fundação civil',location:'Pilões'}));items.push(old);
 assert.equal(selectItemCandidates(items,'Reator de Ourolândia entregue.')[0].id,'old');
});
test('date validation needs literal evidence, valid calendar and explicit year',()=>{
 assert.equal(verifiedDate('2026-11-19','Reunião de 19/11/2026','Reunião de 19/11/2026: concluído.'),'2026-11-19');
 for(const [d,e,p] of [['2026-02-30','30/02/2026','30/02/2026'],['2026-11-19','19/11','19/11'],['2026-11-19','19/11/2026','Sem data']])assert.equal(verifiedDate(d,e,p),'');
});
test('repeat does not depend on arrival date and a new attribute is not suppressed',()=>{
 assert.equal(observationDecision(old,entry,chronology).decision,'repeat');
 assert.equal(observationDecision(old,{...entry,dueDate:'2026-12-01'},chronology).decision,'review');
 assert.equal(observationDecision(old,{...entry,summary:'Recebimento confirmado.',relation:'repeat',basedOnUpdatedAt:old.updated_at},chronology).decision,'repeat');
 assert.notEqual(observationDecision(old,{...entry,summary:'Recebimento confirmado.',relation:'repeat',basedOnUpdatedAt:'stale'},chronology).decision,'repeat');
});
test('dated historical content cannot reopen a completed subject; later evidence can',()=>{
 assert.equal(observationDecision(old,{...entry,summary:'Falta entregar.',status:'pendente',factDate:'2026-11-01'},chronology).decision,'historical');
 assert.equal(observationDecision(old,{...entry,summary:'Devolvido ao fabricante.',status:'pendente',factDate:'2026-11-21'},chronology).decision,'applied');
 assert.equal(observationDecision(old,{...entry,summary:'Falta entregar.',status:'pendente'},chronology).decision,'review');
});
test('legacy records and manually edited chronology require confirmation',()=>{
 assert.equal(observationDecision(old,{...entry,summary:'Falta entregar.',factDate:'2026-11-01'}).decision,'review');
 assert.equal(observationDecision(old,{...entry,summary:'Mudou.',factDate:'2026-11-01'},{...chronology,item_updated_at:'old-version'}).decision,'review');
});

test('candidate ranking recognizes equipment codes, alternate names and responsible teams',()=>{
  const target={...old,title:'Cubículos',summary:'Painel QD-17 em inspeção',responsible:'Equipe Alfa'};
  const other={...target,id:'a',summary:'Painel QD-18 em inspeção',responsible:'Equipe Beta'};
  for(const phrase of ['QD17 chegou','QD 17 entregue','Alfa confirmou']){
    assert.equal(selectItemCandidates([other,target],phrase,1)[0].id,target.id);
  }
  assert.equal(selectItemCandidates([{...target,summary:''}],'Painéis')[0].id,target.id);
});

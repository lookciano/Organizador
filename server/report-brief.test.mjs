import test from 'node:test';
import assert from 'node:assert/strict';
import {buildStationRegistry} from './stations.mjs';
import {buildBrief,commonDetail,readBullets,shortSituation} from './report-brief.mjs';
import {stages,relatedSubject,auditFacts} from './subject-identity.mjs';
import {stateConflict} from './ingestion-policy.mjs';
const registry=buildStationRegistry([]);
const paths=new Map([['station','Projeto > Ibicoara'],['general','Projeto']]);
const item={id:'a',node_id:'station',title:'Painel QD-12',summary:'Montagem em curso.',status:'pendente',fact_date:'2026-07-10',due_date:'2026-07-25'};
const brief=(records,bullets=[],decisions=[])=>buildBrief(records,bullets,decisions,registry,paths);

test('distinguishes event dates, deadlines and receipt from installation',()=>{
  const [group]=brief([item]);
  assert.equal(group.name,'Ibicoara');
  assert.equal(group.rows[0].fact,'2026-07-10');
  assert.equal(group.rows[0].due,'2026-07-25');
  assert.ok(!brief([{...item,fact_date:null,updated_at:'2026-01-01'}])[0].rows[0].fact);
  assert.equal(stages('Os TCs serão entregues amanhã.').includes('Entrega informada'),false);
  assert.equal(stages('Os TCs ainda não foram entregues.').includes('Entrega informada'),false);
  assert.equal(stages('Aguarda aceite.').includes('Aprovação informada'),false);
  assert.ok(stages('TC entregue. Montagem pendente.').includes('Entrega informada'));
  assert.match(stateConflict({summary:'O painel foi entregue.'},{summary:'Em fabricação.'}),/lote/);
});

test('one local fact, no general copy, unique common actions survive',()=>{
  const locations=[{name:'Ibicoara',text:'Teste pendente.'},{name:'Ourolândia',text:'Em instalação.'}];
  assert.equal(commonDetail('Teste pendente. Em instalação. Falta o contrato.',locations),'Falta o contrato.');
  const records=[{...item,node_id:'general',location:'Ibicoara, Ourolândia'}];
  const view=brief(records,[{item_id:'a',text:'Teste pendente. Em instalação.',locations}]);
  assert.equal(view.length,2);
  assert.equal(view[0].rows[0].due,undefined);
  assert.equal(view[1].rows[0].fact,undefined);
  const single=brief([item],[{item_id:'a',text:'Teste pendente. Falta o contrato.',locations:locations.slice(0,1)}]);
  assert.equal(single.length,1);
  assert.equal(single[0].rows[0].detail,'Teste pendente. Falta o contrato.');
});

test('conflicting title and location prompt review without changing the original',()=>{
  const records=[{...item,title:'Pórtico de Pilões III'}];
  const result=brief(records);
  assert.equal(result[0].name,'Local a conferir');
  assert.equal(records[0].node_id,'station');
  assert.equal(brief([{...item,location:'Ourolândia'}])[0].name,'Local a conferir');
  assert.equal(brief([item],[{item_id:'a',text:'',locations:[{name:'Pau Ferro',text:'Aguardando inspeção.'}]}])[0].name,'Local a conferir');
});

test('reviewed state keeps traceability and does not collapse identical titles on its own',()=>{
  const records=[item,{...item,id:'b'}, {...item,id:'c'}];
  const d={title:'Painel',summary:'Instalado. Falta o laudo.',sources:[{id:'c'},{id:'b'},{id:'a'}]};
  assert.equal(brief(records)[0].rows.length,3);
  assert.equal(brief([item],[],[d])[0].rows[0].detail,item.summary);
  const reviewed=brief(records,[],[d])[0].rows;
  assert.equal(reviewed.length,1);
  assert.deepEqual(reviewed[0].ids,['c','b','a']);
  assert.equal(reviewed[0].detail,d.summary);
  assert.equal(reviewed[0].fact,undefined);
});

test('legacy parsing falls back safely and outdated text cannot supersede the active item',()=>{
  const row={analysis_status:'completed',summary:'• Painel QD-12: Validar laudo.',state_json:'{'};
  assert.equal(readBullets(row,[item],false)[0].text,'Validar laudo.');
  assert.deepEqual(readBullets({...row,analysis_status:'pending'},[item],false),[]);
  assert.equal(shortSituation('Envio previsto. Contato anterior. A previsão não se confirmou. Falta o novo prazo.'),'Envio previsto. A previsão não se confirmou. Falta o novo prazo.');
});

test('module, purchasing, neutral CTs and distinct windings require different decisions',()=>{
  const a={...item,title:'Aprovação do módulo I/O',summary:'O módulo não será utilizado.'};
  assert.ok(relatedSubject(a,{...item,title:'Solução do DIO'}));
  assert.ok(!relatedSubject(a,{...item,title:'Compra de DIOs'}));
  assert.match(auditFacts(a)[0],/compra/);
  assert.match(stateConflict(a,{summary:'Aguarda aprovação.'}),/retomada/);
  const same=(title,other)=>relatedSubject({...item,title},{...item,title:other});
  assert.ok(!same('Laudo dos TCs de quatro enrolamentos','Laudo dos TCs de 6 enrolamentos'));
  assert.ok(!same('Entrega de TCs da unidade','Entrega de TCs de neutro da unidade'));
});

test('attention on completed deliveries does not displace open work, manual text stays intact',()=>{
  const reviewed='Chegou. Falta o ensaio. Conferir montagem. Aguardar a liberação do pátio.';
  const view=brief([{...item,attention:1,status:'concluido'},{...item,id:'b'}],[],[
    {title:'Painel',summary:reviewed,sources:[{id:'b'}]}]);
  assert.equal(view[0].rows[0].detail,reviewed);
  assert.equal(view[0].rows[1].ids[0],'a');
  assert.equal(brief([{...item,summary:'Sem descrição adicional.'}])[0].rows.length,1);
});

test('technical decisions raise a scoped procurement question, without cancelling purchase',async()=>{
  const {dependencyWarnings}=await import('./subject-identity.mjs');
  const rows=[{...item,title:'Módulo I/O',summary:'Outra solução foi adotada.'},
    {...item,id:'b',title:'Compra dos DIOs',location:'Um'},
    {...item,id:'c',title:'Compra dos DIOs',location:'Dois'},
    {...item,id:'d',title:'Compra dos DIOs',status:'concluido'}];
  const result=dependencyWarnings(rows,i=>i.location||'Um');
  assert.deepEqual([...result.keys()],['b']);
  assert.equal(rows[1].status,'pendente');
  assert.match(result.get('b'),/mesmo escopo/);
});

test('a compact situation keeps independent actions, partial scope and missing confirmation',()=>{
  const text='Painel recebido. Registro anterior. Falta o laudo. Confirmar o lote. Conferir montagem. Sem retorno da equipe. Falta o laudo.';
  assert.equal(shortSituation(text),'Painel recebido. Falta o laudo. Confirmar o lote. Conferir montagem. Sem retorno da equipe.');
  assert.match(shortSituation('Serviço contratado. Testes não incluídos. Verificar o escopo.'),/Testes não incluídos/);
});

test('a shared pending action raises the priority of the local situation',()=>{
  const local=[{name:'Ibicoara',text:'Equipamento recebido.'}];
  const [group]=brief([{...item,status:'em_andamento'}],[{item_id:'a',text:'Falta a liberação civil. Confirmar a montagem.',locations:local}]);
  assert.equal(group.rows[0].priority,2);
  assert.match(group.rows[0].detail,/Falta a liberação civil. Confirmar a montagem/);
});

test('the short view retains a dated deadline and named owner even without separate fields',()=>{
  const text='Inspeção agendada. Prazo: 08/01/2027. Responsável: Engenharia. Falta liberar o acesso.';
  assert.equal(shortSituation(text),text);
});

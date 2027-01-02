import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { build } from 'esbuild';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/' });
globalThis.window = dom.window; globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement; globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { createElement, act } = await import('react');
const { createRoot } = await import('react-dom/client');
await mkdir('node_modules/.cache', { recursive: true });
const temporary = await mkdtemp(resolve('node_modules/.cache/brain-test-'));
await build({ entryPoints: ['src/App.tsx'], outfile: `${temporary}/app.mjs`, bundle: true, packages: 'external', platform: 'node', format: 'esm', jsx: 'automatic', logLevel: 'silent' });
const { followUp, ReportsView, LivingReportView, StructureEditor, TopicQuickUpdate, OrganizeView, SecondBrainView, TasksView, CreateProject, TopicSynthesis, ExecutiveSummaryView } = await import(pathToFileURL(`${temporary}/app.mjs`));
test.after(() => rm(temporary, { recursive: true, force: true }));
const reply = data => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
async function input(element, value) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(element, value);
    element.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
}
async function mount(t, fetchMock, Component=SecondBrainView, props={}) {
  const originalFetch = globalThis.fetch; globalThis.fetch = Component===SecondBrainView ? async(url,options)=>{
    if(url.endsWith('/latest'))return reply({analysis:null});
    const response=await fetchMock(url,options);
    if(!response.ok)return response;
    if(url.endsWith('/knowledge/ask')||url.includes('/assistant/'))return response;
    const data=await response.json();
    if(data.state)return reply(data);
    return reply({id:JSON.parse(options?.body || '{}').id || 'job',question:JSON.parse(options?.body || '{}').question,state:'complete',progress:{phase:'complete'},result:data});
  } : fetchMock;
  const root = createRoot(document.getElementById('root'));
  t.after(async () => { await act(() => root.unmount()); globalThis.fetch = originalFetch; });
  await act(() => root.render(createElement(Component, { projectId:'a',items:[],key:'a',...props })));
  return root;
}
async function submit() {await act(()=>document.querySelector('form').dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true})));}
async function ask(value) {
 await act(()=>{const element=document.querySelector('textarea');Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype,'value').set.call(element,value);element.dispatchEvent(new dom.window.Event('input',{bubbles:true}));});
 await submit();
}
async function enableDeep() {await act(()=>document.querySelector('.analysis-originals input').click());}
test('natural-language question uses the AI endpoint, shows citations and has no task form',async t=>{
 let called;
 await mount(t,async(url,options)=>{called={url,body:JSON.parse(options.body)};return reply({status:'answered',paragraphs:[{text:'O cubículo foi entregue.',source_numbers:[1]}],sources:[{number:1,id:'a',kind:'assunto',title:'Cubículo Ceará-Mirim',text:'Entregue.',created_at:'2026-11-01',part:1}],warnings:[]});});
 await ask('me fala tudo sobre o cubículo de Ceara Mirim');
 assert.equal(called.url,'/api/projects/a/knowledge/ask');assert.match(called.body.question,/Ceara Mirim/);
 assert.match(document.body.textContent,/O cubículo foi entregue/);assert.equal(document.querySelector('a').getAttribute('href'),'#knowledge-source-1');
 assert.equal(document.querySelector('[aria-label="Nova tarefa"]'),null);
});
test('an ongoing AI question prevents duplicate requests and is reset on project change',async t=>{
 const pending=deferred();let count=0;
 const root=await mount(t,async()=>{count++;return pending.promise;});
 await ask('Cubículo Ceará Mirim');await submit();assert.equal(count,1);assert.equal(document.querySelector('button').disabled,true);
 await act(()=>root.render(createElement(SecondBrainView,{projectId:'b',key:'b'})));
 await act(()=>pending.resolve(reply({status:'answered',paragraphs:[{text:'Resposta do projeto A',source_numbers:[1]}],sources:[],warnings:[]})));
 assert.doesNotMatch(document.body.textContent,/Resposta do projeto A/);assert.equal(document.querySelector('textarea').value,'');
});
test('unavailable AI is clearly distinguished from no evidence and short questions are rejected',async t=>{
 let calls=0;
 await mount(t,async()=>{calls++;return reply({status:'unavailable',paragraphs:[],sources:[],warnings:['Não foi possível gerar a resposta agora.']});});
 await ask('a');assert.equal(calls,0);assert.match(document.body.textContent,/pelo menos três/);
 await ask('Cubículo');assert.equal(calls,1);assert.match(document.body.textContent,/Não foi possível gerar a resposta/);assert.doesNotMatch(document.body.textContent,/Nenhum resultado encontrado/);
});
const connectedReply=(url)=>url==='/api/chatask/connection'?{connected:true,name:'Conta de teste'}:url==='/api/chatask/rooms'?{rooms:[{id:11,name:'Grande Sertão'},{id:12,name:'Guaporé'}]}:url.endsWith('/chatask')?{room:{id:11,name:'Grande Sertão'},legacyCount:0}:{room:{id:11,name:'Grande Sertão'},tasks:[]};
test('one task workspace reads only linked room tasks, never local or personal tasks',async t=>{
 const calls=[];
 await mount(t,async url=>{calls.push(url);return reply(connectedReply(url));},TasksView);
 assert.ok(calls.includes('/api/projects/a/chatask/tasks'));assert.ok(calls.every(url=>!url.includes('personalTasks')&&!url.endsWith('/a/tasks')));
 assert.match(document.body.textContent,/mesma lista do Chatask/);assert.match(document.body.textContent,/Minhas tarefas/);
});
test('Chatask task creation prevents duplicates and uses the linked room',async t=>{
 const pending=deferred();let posts=0,body;
 await mount(t,async(url,options)=>{if(options?.method==='POST'){posts++;body=JSON.parse(options.body);return pending.promise;}return reply(connectedReply(url));},TasksView);
 await ask('Maria deve revisar o projeto até 15/11/2026');await submit();assert.equal(posts,1);assert.equal(body.roomId,11);assert.ok(body.operationId);
 await act(()=>pending.resolve(reply({created:true})));
 assert.match(document.body.textContent,/Tarefa criada no Chatask/);
});
test('project switch ignores old tasks and discards the creation draft',async t=>{
 const pending=deferred();
 const root=await mount(t,async url=>url==='/api/projects/a/chatask/tasks'?pending.promise:reply(connectedReply(url)),TasksView);
 await act(()=>root.render(createElement(TasksView,{projectId:'b',key:'b'})));
 await act(()=>pending.resolve(reply({tasks:[{id:1,description:'Tarefa antiga'}]})));
 assert.doesNotMatch(document.body.textContent,/Tarefa antiga/);assert.equal(document.querySelector('textarea').value,'');
});
test('disconnected tasks show explicit account connection and no independent task creation',async t=>{
 await mount(t,async url=>reply(url==='/api/chatask/connection'?{connected:false}:{room:null,legacyCount:0}),TasksView,{owner:true});
 assert.match(document.body.textContent,/Conectar minha conta/);assert.equal(document.querySelector('textarea'),null);
 assert.equal(document.querySelector('input[type="password"]').value,'');
});
test('failed creation retains attempt lock until the user checks the list',async t=>{
 await mount(t,async(url,options)=>options?.method==='POST'?new Response(JSON.stringify({error:'Criação não confirmada; confira a lista'}),{status:502}):reply(connectedReply(url)),TasksView);
 await ask('Criar tarefa sintética');assert.match(document.body.textContent,/Criação não confirmada/);
 const refresh=[...document.querySelectorAll('button')].find(b=>b.textContent==='Atualizar');await act(()=>refresh.click());
 assert.equal([...document.querySelectorAll('button')].find(b=>b.textContent==='Criar tarefa no Chatask').disabled,true);
});
test('new project sends the chosen existing structure and blocks repeated submits',async t=>{
 const pending=deferred();let count=0,body;
 await mount(t,async(url,options)=>{assert.equal(url,'/api/projects');count++;body=JSON.parse(options.body);return pending.promise;},CreateProject,{projects:[{id:'a',name:'Grande Sertão'}],currentProjectId:'a',busy:false,setBusy:()=>{},setError:()=>{},onCreated:()=>{}});
 await input(document.querySelector('input'),'Guaporé');await submit();await submit();assert.equal(count,1);assert.equal(body.structureProjectId,'a');assert.equal(body.withTemplate,false);assert.equal(body.name,'Guaporé');
 await act(()=>pending.resolve(reply({id:'new'})));
});
test('copy controls copy the complete synthesis and executive summary with feedback',async t=>{
 const originalNavigator=Object.getOwnPropertyDescriptor(globalThis,'navigator');let copied='';
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:async text=>{copied=text;}}}});
 t.after(()=>{if(originalNavigator)Object.defineProperty(globalThis,'navigator',originalNavigator);else delete globalThis.navigator;});
 const value={summary:'• Ceará-Mirim: entregue.\n◦ Falta colocar na base.',important_change:'Entrega confirmada.',analysis_status:'done'};
 const root=await mount(t,async()=>reply({}),TopicSynthesis,{value,onRetry:async()=>{}});
 await act(async()=>{document.querySelector('[aria-label="Copiar síntese"]').click();await Promise.resolve();});
 assert.equal(copied,value.summary+'\n\nMudança relevante\nEntrega confirmada.');assert.match(document.body.textContent,/Copiado/);
 await act(()=>root.render(createElement(ExecutiveSummaryView,{value:{summary:'Resumo completo.',analysis_status:'done'},onRetry:async()=>{}})));
 await act(async()=>{document.querySelector('[aria-label="Copiar resumo executivo"]').click();await Promise.resolve();});assert.equal(copied,'Resumo completo.');
});
test('copy failure gives honest feedback and no button appears without a summary',async t=>{
 const previous=Object.getOwnPropertyDescriptor(globalThis,'navigator');Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:async()=>{throw Error('denied');}}}});
 t.after(()=>{if(previous)Object.defineProperty(globalThis,'navigator',previous);else delete globalThis.navigator;});
 const root=await mount(t,async()=>reply({}),ExecutiveSummaryView,{value:{summary:'Texto',analysis_status:'done'},onRetry:async()=>{}});
 await act(async()=>{document.querySelector('[aria-label="Copiar resumo executivo"]').click();await Promise.resolve();});assert.match(document.body.textContent,/Não foi possível copiar/);
 await act(()=>root.render(createElement(ExecutiveSummaryView,{onRetry:async()=>{}})));assert.equal(document.querySelector('[aria-label="Copiar resumo executivo"]'),null);
});

test('conversation renders a table and sends a bounded follow-up without losing the first answer',async t=>{
 const calls=[];const block={type:'table',title:'Tarefas propostas',text:'',items:[],columns:['Ação','Responsável','Prazo'],rows:[['Revisar cubículo','Maria','Não informado']],source_numbers:[1]};
 const response={status:'answered',blocks:[block],paragraphs:[],sources:[{number:1,id:'s',kind:'sintese',title:'Síntese salva',text:'Maria deve revisar.',created_at:'2026-11-01',part:1}],warnings:[]};
 await mount(t,async(url,options)=>{calls.push({url,body:JSON.parse(options.body)});return reply(response);});
 await ask('Crie uma tabela de tarefas com base nas sínteses');
 assert.equal(document.querySelectorAll('table').length,1);assert.match(document.querySelector('tbody').textContent,/Maria/);assert.ok(document.querySelector('[aria-label="Copiar resposta"]'));
 await act(()=>document.querySelector('a').click());assert.equal(document.querySelector('.knowledge-evidence').open,true);assert.equal(document.querySelector('.knowledge-source').open,true);
 await ask('Agora organize por responsável');assert.equal(calls[1].body.history.length,1);assert.match(calls[1].body.history[0].answer,/Maria/);assert.doesNotMatch(calls[1].body.history[0].answer,/Fontes:|\[1\]/);assert.equal(document.querySelectorAll('table').length,2);
 assert.equal(document.querySelectorAll('#knowledge-source-1').length,1);assert.ok(document.querySelector('#knowledge-source-1-1'));
 assert.ok(calls.every(c=>c.url==='/api/projects/a/knowledge/ask'));
 await act(()=>[...document.querySelectorAll('button')].find(b=>b.textContent==='Nova conversa').click());
 assert.equal(document.querySelectorAll('table').length,0);await ask('Outra pergunta');assert.deepEqual(calls[2].body.history,[]);
});
test('failed follow-up keeps previous answers and the unsent instruction for retry',async t=>{
 let count=0;await mount(t,async()=>++count===1?reply({status:'answered',paragraphs:[{text:'Primeira resposta',source_numbers:[1]}],sources:[],warnings:[]}):new Response(JSON.stringify({error:'Serviço temporariamente indisponível'}),{status:503}));
 await ask('Resuma a obra');await ask('Agora em lista');assert.match(document.body.textContent,/Primeira resposta/);assert.match(document.body.textContent,/temporariamente/);assert.equal(document.querySelector('textarea').value,'Agora em lista');
});
test('model content is rendered as text and cannot inject HTML or executable links',async t=>{
 await mount(t,async()=>reply({status:'answered',blocks:[{type:'list',title:'<script>alert(1)</script>',text:'',items:['<img src=x onerror=alert(1)>'],columns:[],rows:[],source_numbers:[1]}],paragraphs:[],sources:[],warnings:[]}));
 await ask('Liste as pendências');assert.equal(document.querySelector('script'),null);assert.equal(document.querySelector('img'),null);assert.match(document.body.textContent,/<script>/);
});
test('paused analysis shows saved progress and resumes without creating a second job',async t=>{
 const calls=[];
 await mount(t,async(url,options)=>{
   calls.push(url);
   if(url.endsWith('/advance'))return reply({id:'saved',question:'Compare todas as sínteses',state:'complete',progress:{phase:'complete'},result:{status:'answered',paragraphs:[{text:'Comparação retomada.',source_numbers:[1]}],sources:[],warnings:[]}});
   return reply({id:'saved',question:'Compare todas as sínteses',state:'paused',progress:{phase:'review',completed:22,total:80,error:'Progresso salvo.'},result:null});
 });
 await enableDeep();
 await ask('Compare todas as sínteses');assert.match(document.body.textContent,/22 de 80/);assert.match(document.body.textContent,/Análise pausada/);
 await act(()=>[...document.querySelectorAll('button')].find(b=>b.textContent==='Retomar análise').click());
 assert.match(document.body.textContent,/Comparação retomada/);assert.equal(calls.filter(u=>u.endsWith('/analyses')).length,1);
});
test('a paused direct answer offers the staged reading instead of only repeating the slow attempt',async t=>{
 const bodies=[];
 await mount(t,async(url,options)=>{
   if(url.endsWith('/advance')){bodies.push(JSON.parse(options.body||'{}'));return reply({id:'direct',question:'Liste as tarefas da sala',state:'working',progress:{phase:'review',completed:0,total:64},result:null});}
   return reply({id:'direct',question:'Liste as tarefas da sala',state:'paused',progress:{phase:'answer_direct',completed:0,total:64,error:'A IA não concluiu a resposta nesta tentativa.'},result:null});
 });
 await enableDeep();
 await ask('Liste as tarefas da sala');
 assert.match(document.body.textContent,/Continuar em etapas/);
 assert.match(document.body.textContent,/Tentar resposta direta de novo/);
 await act(()=>[...document.querySelectorAll('button')].find(b=>b.textContent==='Continuar em etapas').click());
 assert.deepEqual(bodies.at(-1),{mode:'staged'});
});
test('coverage and every candidate remain available beyond the first visible page',async t=>{
 const comparisons=Array.from({length:25},(_,i)=>({id:i+1,action:`Proposta ${i+1}`,location:'Ceará-Mirim',equipment:'Cubículo',responsible:'',due_date:'',source_numbers:[1],classification:'not_compared',matches:[]}));
 await mount(t,async()=>reply({status:'answered',paragraphs:[],sources:[],warnings:[],comparisons,coverage:{snapshot_at:'2026-11-01T12:00:00Z',counts:{sintese:305},issues:[{id:'a',kind:'fonte',title:'Ata pendente',message:'Ainda não organizada.'}],task_status:'unavailable',task_count:null,task_room:'',tasks_read_at:'',task_message:'Conecte sua conta.',originals_included:false,chunks_read:500,chunks_total:500,comparison_requested:true,comparison_complete:false}}));
 await enableDeep();
 await ask('Compare todas as sínteses');assert.equal(document.querySelectorAll('.analysis-candidate').length,20);assert.match(document.body.textContent,/Comparação incompleta/);assert.match(document.body.textContent,/500 de 500/);assert.match(document.body.textContent,/Sínteses: 305/);
 await act(()=>[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Mostrar mais propostas')).click());assert.equal(document.querySelectorAll('.analysis-candidate').length,25);assert.match(document.body.textContent,/Proposta 25/);assert.doesNotMatch(document.body.textContent,/Possível nova tarefa/);
});

test('report-only coverage explains the scope without claiming a Chatask failure',async t=>{
 await mount(t,async()=>reply({status:'answered',paragraphs:[],sources:[],warnings:[],coverage:{scope:'living_report',snapshot_at:'2026-11-01T12:00:00Z',counts:{sintese:20,resumo:5,contexto:2},issues:[],task_status:'not_requested',task_count:null,task_room:'',tasks_read_at:'',history_included:false,originals_included:false,chunks_read:30,chunks_total:30}}));
 await enableDeep();
 await ask('Faça uma lista baseada nas sínteses');assert.match(document.body.textContent,/todas as sínteses e resumos ativos salvos/);assert.match(document.body.textContent,/considerando a estrutura e o contexto/);assert.match(document.body.textContent,/tarefas da sala não foram necessárias/);assert.doesNotMatch(document.body.textContent,/Tarefas da sala indisponíveis|Conecte sua conta/);
});


test('review shows preserved incoming information and confirms it against the displayed version',async t=>{
 let resolved=false,body;
 const observation={id:'obs',item_id:'item',decision:'review',reason:'Data não confirmada.',fact_date:'',created_at:'2026-11-22T12:00:00Z',title:'Reator',summary:'Entrega pendente.',evidence:'Ainda não foi entregue.',current_summary:'Equipamento entregue.',expected_updated_at:'version-1'};
 await mount(t,async(url,options)=>{
  if(options?.method==='POST'){body=JSON.parse(options.body);resolved=true;return reply({ok:true});}
  return reply({entries:[],observations:[{...observation,decision:resolved?'confirmed':'review'}]});
 },OrganizeView,{nodes:[],sources:[{id:'source',title:'Ata',created_at:'2026-11-22'}],sourceId:'source',onSourceChange:()=>{},onDirtyChange:()=>{},onRefresh:async()=>{},onOpen:()=>{},setError:()=>{}});
 assert.match(document.body.textContent,/Entrega pendente/);assert.match(document.body.textContent,/Equipamento entregue/);assert.match(document.body.textContent,/Não comprovada/);
 await act(()=>[...document.querySelectorAll('button')].find(b=>b.textContent==='Confirmar como atualização atual').click());
 assert.deepEqual(body,{action:'accept',expectedUpdatedAt:'version-1'});assert.match(document.body.textContent,/Confirmado/);
 assert.ok(![...document.querySelectorAll('button')].some(b=>b.textContent==='Confirmar como atualização atual'));
});


test('topic field infers intent automatically, shows the result and offers undo',async t=>{
 const calls=[];let state='empty';let refreshes=0;
 const result=()=>({messages:state==='empty'?[]:[{source_id:'message-1',state,body:'Já chegou, falta comissionar.',message:'Situação atualizada.',question:'',can_undo:state==='applied',author:'Usuário',created_at:'2026-11-29T12:00:00Z',changes:[{title:'Reator',before:'Entrega pendente.',after:'Entregue. Falta comissionar.'}]}]});
 await mount(t,async(url,options)=>{
  calls.push({url,body:options?.body&&JSON.parse(options.body)});
  if(url.endsWith('/updates')){state='applied';return reply({id:'message-1',status:'processing'});}
  if(url.endsWith('/undo')){state='undone';return reply({ok:true});}
  return reply(result());
 },TopicQuickUpdate,{node:{id:'node',title:'Comissionamento'},onRefresh:async()=>{refreshes++;}});
 assert.equal(document.querySelector('select'),null);assert.equal(document.querySelector('input[type=radio]'),null);
 await ask('Já chegou, falta comissionar.');
 assert.deepEqual(calls.find(c=>c.url.endsWith('/updates')).body,{body:'Já chegou, falta comissionar.'});
 assert.match(document.body.textContent,/Aplicado/);assert.match(document.body.textContent,/Entregue. Falta comissionar/);
 await act(()=>[...document.querySelectorAll('button')].find(b=>b.textContent==='Desfazer alteração').click());
 assert.match(document.body.textContent,/memória anterior foi restaurada/);assert.ok(refreshes>0);
});

const structureFixture=[{id:'root',parent_id:null,title:'Equipamentos',sort_order:0,archived:0},{id:'child',parent_id:'root',title:'Reator',sort_order:0,archived:0},{id:'other',parent_id:null,title:'Comissionamento',sort_order:1,archived:0}];
const clickText=async(text,scope=document)=>{const b=[...scope.querySelectorAll('button')].find(b=>b.textContent===text);assert.ok(b,text);await act(()=>b.click());};
test('structure supports inline creation and editing, keyboard movement and recoverable removal',async t=>{
 const writes=[];let refreshes=0;
 await mount(t,async(url,options)=>{if(options?.method==='POST')writes.push(JSON.parse(options.body));return reply({nodes:structureFixture,revision:'v1'});},StructureEditor,{nodes:structureFixture,owner:true,onRefresh:async()=>{refreshes++;}});
 await clickText('＋ Novo item');await input(document.querySelector('[aria-label="Nome do item"]'),'Proteção');await submit();assert.equal(writes[0].action,'create');assert.equal(writes[0].title,'Proteção');assert.equal(writes[0].revision,'v1');
 await clickText('Editar',document.querySelector('[data-node-id="child"]'));await input(document.querySelector('[aria-label="Nome do item"]'),'Reator atualizado');await submit();assert.equal(writes[1].action,'rename');assert.equal(writes[1].nodeId,'child');
 await clickText('Mover',document.querySelector('[data-node-id="root"]'));assert.equal([...document.querySelector('[aria-label="Item superior"]').options].some(o=>o.value==='child'),false);
 await act(()=>{const select=document.querySelector('[aria-label="Item superior"]');select.value='other';select.dispatchEvent(new dom.window.Event('change',{bubbles:true}));});await submit();assert.equal(writes[2].parentId,'other');
 await clickText('Excluir',document.querySelector('[data-node-id="root"]'));assert.match(document.body.textContent,/histórico permanecerão salvos/);await clickText('Cancelar');assert.equal(writes.length,3);
 await clickText('Excluir',document.querySelector('[data-node-id="root"]'));await submit();assert.equal(writes[3].action,'remove');assert.equal(refreshes,4);
});
test('structure drag and drop nests a branch and rejects a descendant as destination',async t=>{
 const writes=[];
 await mount(t,async(url,options)=>{if(options?.method==='POST')writes.push(JSON.parse(options.body));return reply({nodes:structureFixture,revision:'v1'});},StructureEditor,{nodes:structureFixture,owner:true,onRefresh:async()=>{}});
 const dispatch=async(element,name,y=50)=>{const e=new dom.window.Event(name,{bubbles:true,cancelable:true});Object.defineProperty(e,'dataTransfer',{value:{setData(){},effectAllowed:'',dropEffect:''}});Object.defineProperty(e,'clientY',{value:y});await act(()=>element.dispatchEvent(e));};
 const dest=document.querySelector('[data-node-id="other"]');dest.getBoundingClientRect=()=>({top:0,height:100});
 await dispatch(document.querySelector('[aria-label="Arrastar Equipamentos"]'),'dragstart');await dispatch(document.querySelector('[data-node-id="child"]'),'drop');assert.equal(writes.length,0);
 await dispatch(dest,'dragover');assert.ok(dest.classList.contains('drop-inside'));await dispatch(dest,'drop');assert.equal(writes[0].nodeId,'root');assert.equal(writes[0].parentId,'other');assert.equal(writes[0].beforeId,null);
});
test('structure is read-only for members and reloads on concurrent edits without losing input',async t=>{
 let reads=0;
 const root=await mount(t,async(url,options)=>{if(options?.method==='POST')return new Response(JSON.stringify({error:'A estrutura foi alterada por outra pessoa.'}),{status:409});reads++;return reply({nodes:structureFixture,revision:'v'+reads});},StructureEditor,{nodes:structureFixture,owner:false,onRefresh:async()=>{}});
 assert.equal(document.querySelector('[draggable="true"]'),null);assert.ok(![...document.querySelectorAll('button')].some(b=>b.textContent==='Excluir'));
 await act(()=>root.render(createElement(StructureEditor,{nodes:structureFixture,projectId:'a',owner:true,onRefresh:async()=>{}})));
 await clickText('＋ Novo item');await input(document.querySelector('[aria-label="Nome do item"]'),'Proteção');await submit();assert.match(document.querySelector('[role="alert"]').textContent,/outra pessoa/);assert.equal(document.querySelector('[aria-label="Nome do item"]').value,'Proteção');assert.ok(reads>=2);
});

test('incomplete subitem synthesis keeps the previous text and offers a clear retry',async t=>{
 let retries=0;
 await mount(t,async()=>reply({}),TopicSynthesis,{value:{node_id:'pau',summary:'• Cubículo: testes pendentes com Ana.',analysis_status:'failed',analysis_error:'A IA retornou uma síntese incompleta. A versão anterior foi preservada.',important_change:'',generated_at:'2026-11-29T12:00:00Z'},onRetry:async()=>{retries++;}});
 assert.match(document.body.textContent,/testes pendentes com Ana/);assert.match(document.body.textContent,/resposta incompleta/);assert.match(document.body.textContent,/anterior foi preservada/);await clickText('Tentar novamente');assert.equal(retries,1);
});

test('living report opens concise, separates risks, and preserves full synthesis and history',async t=>{
 const stamp=new Date().toISOString();
 const item={node_id:'child',title:'Cubículos',status:'bloqueado',id:'i',summary:'Entrega atrasada.',updated_at:stamp};
 const props={project:{id:'p',name:'Exemplo'},nodes:[{id:'root',title:'Aurora',parent_id:null},{id:'child',title:'Suprimentos',parent_id:'root'}],
   items:[{...item,id:'j',title:'Reator',status:'concluido'},item],syncedAt:stamp,
   topicSummaries:[{node_id:'child',analysis_status:'completed',summary:'Síntese integral.',important_change:'Prazo mudou.',generated_at:stamp}],executiveSummaries:[]};
 let historyRequests=0;
 await mount(t,async url=>{if(String(url).endsWith('/history'))historyRequests++;return reply({updates:[]});},LivingReportView,props);
 assert.equal(historyRequests,0);
 const find=s=>document.querySelector(s);
 assert.equal(find('.living-report').dataset.mode,'Por caixa');
 assert.equal(find('#topico-child .live-section-number').textContent,'1.1');
 assert.equal(find('#topico-child > .structure-digest').textContent,'Síntese integral.');
 assert.equal(find('#topico-child details').open,false);
 await act(()=>[...document.querySelectorAll('.mode-selector button')].find(b=>b.textContent==='Executiva').click());
 assert.match(find('.brief-change').textContent,/Prazo mudou/);
 assert.match(find('#topico-child > .brief-row').textContent,/Cubículos/);
 assert.equal(find('#topico-root > .brief-row'),null);
 assert.equal(find('#topico-child details').open,false);
 assert.match(find('#topico-child details').textContent,/Reator/);
 const tab=label=>[...document.querySelectorAll('.brief-tabs button')].find(b=>b.textContent===label);
 await act(()=>tab('Riscos').click());
 assert.doesNotMatch(find('.brief-overview ul').textContent,/Reator/);
 await act(()=>tab('Concluídos').click());
 assert.match(find('.brief-overview ul').textContent,/Reator/);
 await act(()=>find('.brief-switch').click());
 assert.equal(find('#topico-child details').open,true);
 assert.match(find('#topico-child details').textContent,/Síntese integral/);
 await act(()=>find('#topico-child .live-history-toggle').click());
 assert.equal(historyRequests,1);
 assert.match(find('#topico-child .live-topic').textContent,/histórico completo/);
});

const followItem={id:'m',node_id:'mount',title:'Montagem QD-17',location:'Aurora',discipline:'Elétrica',
  status:'pendente',updated_at:'2026-05-01T12:00:00',due_date:'',summary:'Aguardando a entrega do equipamento.'};
const asOf=new Date('2026-05-31T15:00:00');

test('follow-up compares local calendar days and ignores resolved or informational records',()=>{
 const check=changes=>followUp([{...followItem,...changes}],asOf);
 assert.match(check({})[0].reasons[0],/30 dias/);
 assert.equal(check({latest_update_at:'2026-05-02T12:00:00'}).length,0);
 assert.equal(check({status:'informativo',due_date:'2026-04-01'}).length,0);
 assert.equal(check({status:'concluido',due_date:'2026-04-01'}).length,0);
 assert.match(check({due_date:'2026-05-26'})[0].reasons[0],/vencido há 5 dias/);
 assert.match(check({due_date:'2026-05-31'})[0].reasons[0],/Vence hoje/);
 assert.match(check({due_date:'2026-06-03'})[0].reasons[0],/Vence em 3 dias/);
 for(const due_date of ['2026-06-04','2026-02-31',''])assert.equal(check({due_date,updated_at:'2026-05-30T12:00:00'}).length,0);
});

test('follow-up compares only concurrent open forecasts in the same scope',()=>{
 const a={...followItem,updated_at:'2026-05-30T12:00:00',due_date:'2026-07-01'};
 const b={...a,id:'b',due_date:'2026-07-10'};
 const [notice]=followUp([a,b],asOf);
 assert.match(notice.reasons[0],/01\/07\/2026, 10\/07\/2026/);
 assert.deepEqual(notice.related,[b]);
 for(const change of [{node_id:'other'},{location:'Horizonte'},{status:'concluido'},{due_date:a.due_date}]){
   assert.equal(followUp([a,{...b,...change}],asOf).length,0);
 }
});

test('follow-up flags a later matching delivery without changing the waiting item',()=>{
 const delivery={...followItem,id:'d',node_id:'supply',title:'Entrega QD17',updated_at:'2026-05-30T12:00:00',status:'concluido'};
 const matches=items=>followUp([followItem,...items],asOf)[0].related;
 assert.deepEqual(matches([delivery]),[delivery]);
 assert.equal(followItem.status,'pendente');
 for(const change of [{location:'Horizonte'},{title:'Entrega QD-19'},{updated_at:'2026-04-30T12:00:00'},{status:'pendente'}]){
   assert.deepEqual(matches([{...delivery,...change}]),[]);
 }
 assert.deepEqual(matches([delivery,{...delivery,id:'extra'}]),[]);
});

test('follow-up panel prioritizes deadlines, opens records and clears after refresh',async t=>{
 const items=Array.from({length:4},(_,i)=>({...followItem,id:String(i),title:'Montagem '+i,due_date:'2020-01-0'+(4-i)}));
 const props={project:{id:'p',name:'Teste'},items,nodes:[{id:'mount',title:'Montagem',parent_id:null}],
   topicSummaries:[],executiveSummaries:[],syncedAt:new Date().toISOString(),key:'a'};
 let selected;
 const root=await mount(t,async()=>reply({updates:[]}),LivingReportView,{...props,onOpen:async item=>{selected=item.id;}});
 const panel=document.querySelector('.follow-up');
 assert.equal(panel.querySelectorAll(':scope > ul > li').length,3);
 assert.equal(panel.querySelector('details').open,false);
 await act(()=>panel.querySelector('button').click());
 assert.equal(selected,'3');
 await act(()=>root.render(createElement(LivingReportView,{...props,items:items.map(item=>({...item,status:'concluido'}))})));
 assert.equal(document.querySelector('.follow-up'),null);
});

test('download uses the answer date in Brasilia even when downloaded later', async t=>{
 let name;
 t.mock.method(window.HTMLAnchorElement.prototype,'click',function(){name=this.download;});
 t.mock.method(window,'setTimeout',fn=>fn());
 await mount(t,async()=>reply({status:'answered',generatedAt:'2026-04-01T01:45:00Z',paragraphs:[{text:'Situação atual',source_numbers:[]}],sources:[],warnings:[]}));
 await ask('Faça um relatório');
 document.querySelector('.knowledge-answer-heading .chat-link').click();
 assert.equal(name,'Relatório do Segundo Cérebro - 2026-03-31.txt');
});

test('PDF title includes the report type, safe project name and date, then resets',async t=>{
 const original=document.title;
 let name;
 t.mock.method(window,'print',()=>{name=document.title; window.dispatchEvent(new window.Event('afterprint'));});
 await mount(t,async()=>reply({updates:[]}),ReportsView,{project:{id:'p',name:'Alfa/Beta'},nodes:[],contextCount:0});
 document.querySelector('.page-heading button').click();
 assert.match(name,/^Acompanhamento geral - Alfa-Beta - \d{4}-\d{2}-\d{2}$/);
 assert.equal(document.title,original);
});

test('project workspace navigates the original hierarchy, finds related subjects and opens the source history',async t=>{
 const project={id:'a',name:'Projeto Aurora',role:'owner'};
 const state={projects:[project],project,user:{email:'tester@example.invalid'},
   items:[{id:'i1',node_id:'c',title:'Painel QD17',location:'Aurora',status:'pendente',summary:'Reposição em análise',updated_at:new Date().toISOString()}],
   nodes:[{id:'r',title:'Suprimentos',parent_id:null},{id:'c',title:'Cubículos',parent_id:'r'}]};
 const App=(await import(pathToFileURL(`${temporary}/app.mjs`))).default;
 const dialog=window.HTMLDialogElement.prototype;
 const oldStorage=globalThis.localStorage,scroll=window.scrollTo;
 globalThis.localStorage=window.localStorage;localStorage.setItem('organizador_project','a');
 window.scrollTo=()=>{};
 const oldShow=dialog.showModal,oldClose=dialog.close;
 dialog.showModal=function(){this.open=true;};dialog.close=function(){this.open=false;};
 t.after(()=>{globalThis.localStorage=oldStorage;window.scrollTo=scroll;dialog.showModal=oldShow;dialog.close=oldClose;});
 const calls=[];
 await mount(t,async(url,options)=>{
   calls.push(url);
   if(url.includes('/api/state'))return reply(state);
   if(url.endsWith('/memory/search')){
     assert.deepEqual(JSON.parse(options.body),{query:'Painel QD17 Aurora',relatedId:'i1'});
     return reply({warnings:[],results:[{id:'h',item_id:'i1',kind:'historico',title:'Documento',excerpt:'Evidência sintética',created_at:new Date().toISOString()}]});
   }
   return reply({updates:[]});
 },App);
 const click=async selector=>act(()=>document.querySelector(selector).click());
 await click('[aria-label="Expandir Suprimentos"]');
 await click('[title="Cubículos"]');
 assert.equal(document.querySelector('.topic-space .studio-kicker').textContent,'Suprimentos › Cubículos');
 assert.match(document.querySelector('.current-subject').textContent,/Reposição em análise/);
 await click('.current-subject button:last-child');
 await act(async()=>{await new Promise(resolve=>setTimeout(resolve,100));});
 assert.match(document.querySelector('dialog').textContent,/Evidência sintética/);
 await click('dialog article button');
 assert.ok(calls.includes('/api/projects/a/items/i1/updates'));
 assert.equal(state.items.length,1);
});

test('one composer routes statements, follow-up deadlines, delays, meeting changes and executive requests',async t=>{
 const calls=[];
 const items=[{id:'i',title:'Transformador TR-02',status:'pendente',node_id:'n',due_date:'2020-02-01',updated_at:'2020-01-01'},
  {id:'j',title:'Painel',status:'concluido',node_id:'n',due_date:'2020-01-01'}];
 await mount(t,async(url,options)=>{
  calls.push([url,JSON.parse(options?.body||'{}')]);
  if(url.endsWith('/preview'))return reply({token:'preview',changes:[{field:'summary',before:'Previsto',after:'Recebido'}],title:'Transformador',path:'Compras'});
  if(url.endsWith('/confirm'))return reply({id:'new'});
  if(url.endsWith('/changes'))return reply({meeting:null,rows:[]});
  return reply({status:'answered',paragraphs:[],sources:[],warnings:[]});
 },SecondBrainView,{items,paths:[{id:'n',label:'Compras'}]});
 const click=async label=>act(()=>[...document.querySelectorAll('button')].find(b=>b.textContent===label).click());
 await ask('O transformador chegou hoje.');
 assert.equal(calls.length,0);
 await click('Ver prévia');
 assert.equal(calls[0][1].itemId,'i');
 assert.match(document.body.textContent,/Recebido/);
 await click('Confirmar alteração');
 assert.deepEqual(calls[1][1],{token:'preview'});
 await ask('Corrija o prazo para sexta-feira.');
 assert.equal(document.querySelector('.assistant-plan select').value,'i');
 await click('Cancelar');
 await ask('Quais equipamentos estão atrasados?');
 assert.match(document.body.textContent,/1 assunto\(s\) em aberto/);
 await ask('O que mudou desde a última reunião?');
 assert.match(document.body.textContent,/Não encontrei um registro/);
 await ask('Prepare um resumo para a diretoria.');
 assert.ok(calls.at(-1)[0].endsWith('/knowledge/ask'));
});

test('shared milestones notify only open destinations and expire after a new source version',()=>{
 const origin={id:'one',node_id:'a',status:'concluido',title:'Recebimento',summary:'OK',updated_at:'2027-01-04',location:''};
 const target={...origin,id:'two',node_id:'b',status:'pendente',title:'Instalação'};
 const link={origin_id:'one',target_id:'two',kind:'dependency',shared_version:origin.updated_at,shared_at:'2027-01-05'};
 const review=(a,b)=>followUp([a,b],new Date('2027-01-06'),[link]);
 assert.equal(review(origin,target)[0].related[0].id,origin.id);
 assert.equal(review({...origin,updated_at:'2027-01-06'},target).length,0);
 assert.equal(review(origin,{...target,updated_at:'2027-01-06'}).length,0);
});

test('relatório identifica a caixa em conflito e separa os grupos do resumo executivo',async t=>{
 let opened;
 const stamp=new Date().toISOString();
 const item={node_id:'r',title:'Painel',status:'pendente',id:'i',summary:'Em análise.',updated_at:stamp,report_station:{warning:'Conferir local · Pilões II',names:[]}};
 await mount(t,async()=>reply({updates:[]}),LivingReportView,{project:{id:'a',name:'Teste'},nodes:[{id:'r',title:'Equipamentos',parent_id:null}],items:[item],syncedAt:stamp,topicSummaries:[],executiveSummaries:[{node_id:'r',summary:'• Ibicoara\nAguarda laudo.\n\n• Pau Ferro\nConcluído.',analysis_status:'completed',generated_at:stamp}],onOpen:async i=>{opened=i.id;}});
 const button=document.querySelector('.station-checks button');
 assert.match(button.textContent,/Equipamentos.*Painel.*Pilões II/);
 await act(()=>button.click());
 assert.equal(opened,'i');
 assert.equal(document.querySelectorAll('.station-executive section').length,2);
});

test('executive prioritizes blockers, excludes internal fields and allows reviewing two records', async t=>{
 const stamp=new Date().toISOString();
 const items=Array.from({length:6},(_,i)=>({id:String(i),node_id:'n',title:'Painel '+i,location:i<4?'Aurora':'Horizonte',summary:'Aguardando montagem.',attention:1,status:i===5?'bloqueado':'pendente',updated_at:stamp}));
 const reviews=items.slice(0,2).map((item,i)=>({id:item.id,path:'Caixa',version:String(i),count:1,reasons:[],stages:[],related:[String(1-i)]}));
 let confirmed;
 await mount(t,async(url,options)=>{
   assert.match(String(url),/reconciliation/);
   if(url.endsWith('/preview'))return reply({title:'Painel revisado',summary:'Aguardar a montagem.',quotes:['Aguardando','montagem']});
   if(options.body)confirmed=JSON.parse(options.body);
   return reply({total:6,checked:6,reviews});
 },LivingReportView,{project:{id:'p',name:'Teste'},nodes:[{id:'n',title:'Caixa'}],items,topicSummaries:[{node_id:'n',summary:'Resumo',analysis_status:'completed',important_change:'changed_item_id: abc'}],executiveSummaries:[],syncedAt:stamp,onRefresh:async()=>{}});
 const button=label=>[...document.querySelectorAll('button')].find(b=>b.textContent===label);
 assert.doesNotMatch(document.body.textContent,/changed_item_id/);
 await act(()=>[...document.querySelectorAll('.mode-selector button')].find(b=>b.textContent==='Executiva').click());
 assert.match(document.querySelector('.brief-overview li').textContent,/Painel 5/);
 await act(()=>button('Gerencial').click());
 assert.equal(document.querySelectorAll('.brief-overview h3').length,2);
 await act(async()=>button('Analisar registros').click());
 await act(()=>button('Comparar com Painel 1').click());
 assert.equal(confirmed,undefined);
 await act(()=>button('Usar a segunda ficha como principal').click());
 await act(async()=>button('Sugerir síntese com IA').click());
 assert.equal(confirmed,undefined);
 await act(()=>button('Usar no rascunho').click());
 assert.equal(confirmed,undefined);
 assert.equal(document.querySelector('.report-review textarea').value,'Aguardar a montagem.');
 await act(async()=>button('Confirmar consolidação').click());
 assert.equal(confirmed.sources[0].id,'1');
 assert.equal(confirmed.title,'Painel revisado');
});

test('direct link resolves the active project and opens the right box before navigation',async t=>{
 const App=(await import(pathToFileURL(`${temporary}/app.mjs`))).default;
 const project={id:'b',name:'Projeto sintético',role:'owner'};
 const state={projects:[project],project,user:{email:'fixture@example.invalid'},items:[],nodes:[{id:'n',title:'Instalação local',parent_id:null}]};
 const saved=globalThis.localStorage;
 globalThis.localStorage=window.localStorage;
 localStorage.setItem('organizador_project','outro');
 window.history.replaceState(null,'','/#topico-n');
 t.after(()=>{window.history.replaceState(null,'','/');globalThis.localStorage=saved;});
 const calls=[];
 await mount(t,async url=>{calls.push(url);return reply(state);},App);
 assert.deepEqual(calls.filter(url=>url.startsWith('/api/state')),['/api/state?topicId=n']);
 assert.equal(localStorage.getItem('organizador_project'),'b');
 assert.equal(document.querySelector('.living-report').dataset.mode,'Por caixa');
 assert.match(document.querySelector('#topico-n').textContent,/Instalação local/);
});

test('current brief filters by site, keeps all blockers and exposes original separately',async t=>{
 const row={ids:['i'],title:'Painel',detail:'Rever contrato.',priority:0,reviewed:true};
 const groups=[{name:'Alfa',rows:[row,row,row,{...row,priority:3,detail:'Aguardar teste.'}]},{name:'Beta',rows:[{...row,title:'Reator'}]}];
 let opened;
 await mount(t,async()=>reply({}),TopicSynthesis,{value:{node_id:'c',analysis_status:'completed',summary:'Histórico preservado.',brief:groups},open:id=>{opened=id;}});
 assert.equal(document.querySelectorAll('.current-blocked').length,4);
 assert.doesNotMatch(document.body.textContent,/Histórico preservado|Aguardar teste/);
 const filter=document.querySelector('.current-brief select');
 await act(()=>{filter.value='Alfa';filter.dispatchEvent(new window.Event('change',{bubbles:true}));});
 assert.doesNotMatch(document.body.textContent,/Reator/);
 await act(()=>document.querySelector('.current-brief > button').click());
 assert.match(document.body.textContent,/Aguardar teste/);
 await act(()=>document.querySelector('.current-site button').click());
 assert.equal(opened,'i');
 await act(()=>document.querySelector('.brief-original').click());
 assert.match(document.body.textContent,/Histórico preservado/);
});

test('report search combines equipment aliases, accent-free locations and complete equipment codes',async t=>{
 const items=['QD-17','QD-170'].map((code,i)=>({...followItem,id:String(i),title:'Transformador '+code,location:'Ourolândia II',status:'concluido'}));
 await mount(t,async()=>reply({updates:[]}),LivingReportView,{project:{id:'p',name:'Teste'},nodes:[{id:'mount',title:'Equipamentos'}],items,topicSummaries:[],executiveSummaries:[],syncedAt:new Date().toISOString()});
 await act(()=>[...document.querySelectorAll('.mode-selector button')].find(b=>b.textContent==='Executiva').click());
 const query=document.querySelector('input[aria-label="Buscar nos assuntos"]');
 await input(query,'trafo QD17 ourolandia');
 const list=document.querySelector('.brief-overview ul');
 assert.match(list.textContent,/QD-17/);
 assert.doesNotMatch(list.textContent,/QD-170/);
 await input(query,'QD 170');
 assert.match(document.querySelector('.brief-overview ul').textContent,/QD-170/);
 await act(()=>document.querySelector('.brief-tools button').click());
 assert.equal(query.value,'');
});

test('structure respects custom order, empty topics and confirmed revisions without fetching history',async t=>{
 const stamp=new Date().toISOString();
 const nodes=[{id:'empty',title:'Cabos',sort_order:3},{id:'main',title:'Reatores',sort_order:1},
  {id:'site',title:'Pau Ferro',parent_id:'main'},{id:'other',title:'Cubículos',sort_order:2}];
 const items=['site','other'].map(id=>({...followItem,id,node_id:id,updated_at:stamp}));
 const saved={analysis_status:'completed',generated_at:stamp,summary:'Texto anterior'};
 const brief=[{name:'Ourolândia',rows:[{ids:['other'],title:'Entrega',detail:'Recebida',priority:2,reviewed:true}]}];
 let calls=0;
 await mount(t,async()=>{calls++;return reply({updates:[]})},LivingReportView,{
  project:{id:'p',name:'Teste'},nodes,items,syncedAt:stamp,
  topicSummaries:[{...saved,node_id:'other',brief},{...saved,node_id:'site',summary:'Testes concluídos'}],
  executiveSummaries:[{...saved,node_id:'main',summary:'Pau Ferro em operação'},{...saved,node_id:'other'}]});
 const find=s=>document.querySelector(s);
 assert.deepEqual([...document.querySelectorAll('.living-document .live-node')].map(n=>n.id),['topico-main','topico-site','topico-other','topico-empty']);
 assert.equal(find('#topico-main > .structure-digest').textContent,'Pau Ferro em operação');
 assert.equal(find('#topico-site > .structure-digest').textContent,'Testes concluídos');
 assert.match(find('#topico-other > .structure-digest').textContent,/Ourolândia.*Recebida/);
 assert.doesNotMatch(find('#topico-other > .structure-digest').textContent,/Texto anterior/);
 assert.ok(find('#topico-empty .live-empty-topic'));
 assert.equal(find('#topico-main time').dateTime,stamp);
 assert.equal(calls,0);
});

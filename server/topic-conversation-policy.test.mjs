import test from 'node:test';
import assert from 'node:assert/strict';
import {scopedNodes,validateTopicPlan,applyMemoryBoundaries,inheritedPresentation,presentationChangedSince} from './topic-conversation-policy.mjs';
const nodes=[{id:'root',parent_id:null},{id:'child',parent_id:'root'},{id:'elsewhere',parent_id:null}];
const items=[{id:'item',node_id:'child',summary:'Reator entregue.',updated_at:'2026-11-29T10:00:00Z'}];
const patch={item_id:'item',node_id:'child',title:'Reator',summary:'Entregue. Falta comissionar.',location:'Ourolândia',discipline:'',supplier:'',responsible:'',status:'em_andamento',due_date:'',attention:false};
const plan={intent:'correct',confidence:0.98,message:'Entrega atualizada.',question:'',style:'unchanged',patches:[patch]};
test('topic conversation validates scope and never treats an unclear request as a write',()=>{
 assert.deepEqual(scopedNodes(nodes,'root').map(n=>n.id),['root','child']);
 assert.equal(validateTopicPlan(plan,items,scopedNodes(nodes,'root')).patches.length,1);
 assert.throws(()=>validateTopicPlan({...plan,patches:[{...patch,item_id:'foreign'}]},items,nodes));
 assert.throws(()=>validateTopicPlan({...plan,patches:[{...patch,node_id:'elsewhere'}]},items,nodes));
 const unclear=validateTopicPlan({...plan,confidence:0.7,style:'concise'},items,nodes);assert.equal(unclear.intent,'clarify');assert.deepEqual(unclear.patches,[]);assert.equal(unclear.style,'unchanged');
 assert.throws(()=>validateTopicPlan({...plan,intent:'organize'},items,nodes));
});
test('corrected facts replace old memory and old evidence in every later synthesis',()=>{
 const before=[{item_id:'item',text:'ERRADO: aguardando entrega',locations:[{name:'Ourolândia',text:'ERRADO'}]},{item_id:'other',text:'Conservar pendência de proteção.',locations:[]}];
 const boundary=[{item_id:'item',cutoff_at:'2026-11-29T10:00:00Z',canonical_text:'Entregue; falta comissionar.'}];
 const updates=[{item_id:'item',created_at:'2026-11-01',summary:'ERRADO'},{item_id:'item',created_at:'2026-11-29T10:00:00Z',summary:'Entregue'},{item_id:'other',created_at:'2026-11-01',summary:'Proteção pendente'}];
 const result=applyMemoryBoundaries(items,updates,before,[{generated_at:'2026-11-01',summary:'ERRADO'}],boundary,'2026-11-28');
 assert.doesNotMatch(JSON.stringify(result),/ERRADO/);assert.match(JSON.stringify(result),/Proteção pendente/);assert.match(JSON.stringify(result),/Conservar pendência/);
 const later=applyMemoryBoundaries(items,updates,[{item_id:'item',text:'Comissionado posteriormente.',locations:[]}],[],boundary,'2026-11-30');assert.match(later.priorState[0].text,/Comissionado/);
});
test('presentation preferences apply to descendants without changing another branch',()=>{
 const prefs=new Map([['root','concise']]);assert.equal(inheritedPresentation('child',nodes,prefs),'concise');assert.equal(inheritedPresentation('elsewhere',nodes,prefs),'');
 prefs.set('child','actions_first');assert.equal(inheritedPresentation('child',nodes,prefs),'actions_first');
});

test('reorganizing applies once to the entire branch, including undo to inherited style',()=>{
 const prefs=new Map([['root',{style:'concise',updated_at:'2026-11-29T10:00:00Z'}],['child',{style:'inherit',updated_at:'2026-11-29T11:00:00Z'}]]);
 assert.equal(inheritedPresentation('child',nodes,new Map([...prefs].map(([id,p])=>[id,p.style]))),'concise');
 assert.equal(presentationChangedSince('child',nodes,prefs,'2026-11-29T10:30:00Z'),true);
 assert.equal(presentationChangedSince('child',nodes,prefs,'2026-11-29T12:00:00Z'),false);
 assert.equal(presentationChangedSince('elsewhere',nodes,prefs,''),false);
});

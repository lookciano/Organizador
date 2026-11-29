import test from 'node:test';
import assert from 'node:assert/strict';
import {planStructureEdit,branchIds} from './structure-editor.mjs';
const nodes=[{id:'a',parent_id:null,title:'Equipamentos',sort_order:0,archived:0},{id:'b',parent_id:null,title:'Comissionamento',sort_order:1,archived:0},{id:'c',parent_id:'a',title:'Reatores',sort_order:0,archived:0},{id:'d',parent_id:'c',title:'Ourolândia',sort_order:0,archived:0}];
test('move reorders siblings and preserves the entire branch and its identifiers',()=>{
 const result=planStructureEdit(nodes,{action:'move',nodeId:'a',parentId:null,beforeId:'b'});
 assert.deepEqual(result.nodes,nodes);
 const nested=planStructureEdit(nodes,{action:'move',nodeId:'c',parentId:'b'}).nodes;
 assert.equal(nested.find(n=>n.id==='c').parent_id,'b');assert.deepEqual(nested.find(n=>n.id==='d'),nodes[3]);
 assert.equal(nodes[2].parent_id,'a');
 const reordered=planStructureEdit(nodes,{action:'move',nodeId:'b',parentId:null,beforeId:'a'}).nodes;
 assert.equal(reordered.find(n=>n.id==='b').sort_order,0);assert.equal(reordered.find(n=>n.id==='a').sort_order,1);
});
test('move rejects cycles, foreign targets, invalid sibling positions and archived parents',()=>{
 for(const parentId of ['a','c','d','foreign'])assert.throws(()=>planStructureEdit(nodes,{action:'move',nodeId:'a',parentId}),{status:400});
 assert.throws(()=>planStructureEdit(nodes,{action:'move',nodeId:'c',parentId:'b',beforeId:'d'}),{status:400});
 assert.throws(()=>planStructureEdit(nodes,{action:'rename',nodeId:'foreign',title:'No'}),{status:404});
 const removed=planStructureEdit(nodes,{action:'remove',nodeId:'a'}).nodes;
 assert.throws(()=>planStructureEdit(removed,{action:'create',parentId:'c',title:'No'}),{status:400});
});
test('removal and restoration preserve all rows and restore the full branch',()=>{
 const removed=planStructureEdit(nodes,{action:'remove',nodeId:'a'}).nodes;
 assert.equal(removed.length,4);assert.ok(removed.filter(n=>branchIds(nodes,'a').has(n.id)).every(n=>n.archived===1));assert.equal(removed[1].archived,0);
 assert.throws(()=>planStructureEdit(removed,{action:'restore',nodeId:'c'}),{status:400});
 assert.deepEqual(planStructureEdit(removed,{action:'restore',nodeId:'a'}).nodes,nodes);
});
test('create and rename validate names; a supplied existing ID cannot turn create into a move',()=>{
 const created=planStructureEdit(nodes,{action:'create',nodeId:'a',title:'  Proteção  ',parentId:'b'},'new');
 assert.equal(created.nodeId,'new');assert.equal(created.nodes.length,5);assert.equal(created.nodes[4].title,'Proteção');assert.deepEqual(created.nodes[0],nodes[0]);
 for(const title of ['',null,' '.repeat(2),'a'.repeat(256)])assert.throws(()=>planStructureEdit(nodes,{action:'rename',nodeId:'c',title}),{status:400});
 assert.equal(planStructureEdit(nodes,{action:'rename',nodeId:'c',title:'Reatores atualizados'}).nodes[2].title,'Reatores atualizados');
});

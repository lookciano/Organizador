import test from 'node:test';
import assert from 'node:assert/strict';
import {reaches,equipmentKey} from './connections.mjs';
import {weekdayDeadline} from './assistant.mjs';

test('equipment identity normalizes tags and preserves site boundaries',()=>{
  assert.equal(equipmentKey('SE Ceará','TR-02'),equipmentKey('se ceara','TR 02'));
  assert.notEqual(equipmentKey('SE Ceará','TR02'),equipmentKey('SE Aurora','TR02'));
  assert.throws(()=>equipmentKey('','TR02'));
});
test('dependency traversal checks indirect cycles without merging siblings',()=>{
  const edges=[{origin_id:'A',target_id:'B'},{origin_id:'B',target_id:'C'}];
  assert.ok(reaches(edges,'A','C'));
  assert.ok(!reaches(edges,'C','A'));
});
test('weekday deadlines use the next occurrence and do not capture compound requests',()=>{
  assert.equal(weekdayDeadline('Corrija o prazo para sexta-feira.','2026-12-31'),'2027-01-01');
  assert.equal(weekdayDeadline('Corrija o prazo para sexta-feira.','2027-01-01'),'2027-01-08');
  assert.equal(weekdayDeadline('Corrija o prazo para sexta e altere o responsável','2027-01-01'),'');
});

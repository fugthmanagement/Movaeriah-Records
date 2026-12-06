import test from 'node:test';
import assert from 'node:assert/strict';
import {focusCatalog,focusRoots,getFocusRoot,playFocusPreset} from '../focused-catalog.mjs';
import {writeArrangementSheet,readArrangementSheet} from '../arrangement-sheet.mjs';
import {approveArrangement,composeFromRoot} from '../genesis-engine.mjs';
const signature=p=>JSON.stringify(p.tracks.map(t=>[t.id,t.steps.slice(48,112).map(Boolean),t.notes?.slice(48,112)]));
test('exactly three approved and internally distinct takes per focus root',()=>{
  const scores=focusCatalog.map(playFocusPreset);
  assert.equal(scores.length,9);
  assert.equal(new Set(scores.map(signature)).size,9);
  for(const root of focusRoots){
    const group=focusCatalog.filter(p=>p.rootId===root.id);
    assert.equal(group.length,3);
    assert.equal(new Set(group.map(x=>x.direction)).size,3);
  }
  for(const p of scores){
    assert.ok(p.qa.approved, p.title+': '+JSON.stringify(p.qa.issues));
    assert.ok(p.tracks.find(t=>t.id==='piano')?.steps.some(Boolean),p.title+' has piano');
    assert.ok(p.tracks.some(t=>['pluck','pad'].includes(t.id)&&t.steps.some(Boolean)));
  }
});
test('unchecked instruments do not survive playback track selection or arrangement sheet round trip',()=>{
  const preset=focusCatalog[0],root=getFocusRoot(preset.rootId), original=playFocusPreset(preset);
  const filtered=composeFromRoot(root,{style:preset.style,direction:preset.direction,seed:original.seed,targetSeconds:preset.length,instruments:preset.instruments.filter(x=>x!=='piano')});
  const restored=readArrangementSheet(JSON.stringify(writeArrangementSheet(filtered)));
  assert.ok(!restored.tracks.some(t=>t.id==='piano'));
  assert.equal(restored.tracks.length,filtered.tracks.length);
  assert.deepEqual(restored.tracks.find(t=>t.id==='pad').gates,filtered.tracks.find(t=>t.id==='pad').gates);
  assert.ok(approveArrangement(restored).approved);
  const merge=composeFromRoot([{type:'pattern',id:'private:imported',data:restored},focusRoots[1]],{style:'fusion',instruments:['snare','piano','pad']});
  assert.deepEqual(merge.checkedInstruments,['snare','piano','pad']);
  assert.ok(merge.qa.approved);
});
test('sheets reject unknown lanes and malformed or oversized tempo',()=>{
  const obj=writeArrangementSheet(playFocusPreset(focusCatalog[0]));
  assert.throws(()=>readArrangementSheet({...obj,pattern:{...obj.pattern,bpm:300}}),/tempo/);
  const track={...obj.pattern.tracks[0],id:'noise'};
  assert.throws(()=>readArrangementSheet({...obj,pattern:{...obj.pattern,tracks:[track]}}),/lane/);
});

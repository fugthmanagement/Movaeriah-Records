import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeScore} from '../rebuild-logic.mjs';
import {importNoteFile} from '../rebuild-import.mjs';
import {recordedInstruments,resolveLanePatch} from '../sample-instruments.mjs';

test('every recorded patch survives download and reopen on a generic melody lane',async()=>{
  for(const patch of recordedInstruments){
    const score=makeScore('Fixture',[{start:0,end:5,lanes:[{id:'melody',instrument:patch.id,notes:[
      {start:1,duration:.38,pitch:60,velocity:.75}
    ]}]}]);
    const {scores:[opened]}=await importNoteFile(new Blob([JSON.stringify(score)],{type:'text/plain'}));
    const lane=opened.segments[0].lanes[0];
    assert.equal(resolveLanePatch(lane),patch.id);
  }
});
test('a valid saved or legacy patch wins before the lane default',()=>{
  assert.equal(resolveLanePatch({id:'melody',instrument:'strings'}),'pad');
  assert.equal(resolveLanePatch({id:'other',instrument:'keys'}),'piano');
  assert.equal(resolveLanePatch({id:'bass',instrument:'bass-deep'}),'bass-deep');
  assert.equal(resolveLanePatch({id:'snare',instrument:'snare-room'}),'snare-room');
  assert.equal(resolveLanePatch({id:'closedhat',instrument:'not-a-patch'}),'hat');
  assert.equal(resolveLanePatch({id:'melody',instrument:'__proto__'}),'piano');
});

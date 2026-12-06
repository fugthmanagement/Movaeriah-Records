import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exportGenesisMidi } from '../rebuild-midi.mjs';
import { parseMidi } from '../score-import.mjs';
import { makeScore } from '../rebuild-logic.mjs';

const lane=(id,notes,instrument=id,hidden=false)=>({id,label:id,instrument,hidden,notes});
const note=(start,duration,pitch=60,velocity=.7)=>({start,duration,pitch,velocity});
const approx=(a,b)=>assert.ok(Math.abs(a-b)<=.001,`${a} ≠ ${b}`);
test('type 1 exports absolute timing, a tempo track, separate named patch tracks and GM drums',()=>{
  const score=makeScore('Recorded layers',[
    {start:10,end:15,lanes:[
      lane('melody',[note(10.137,.417,62),note(10.137,.52,67)],'guitar'),
      lane('kit',[note(10.87,.17,62,.5)],'snare-rim'),
      lane('bass',[note(11.38,.38,29)],'bass-deep'),
      lane('vocals',[note(12.1,.4)],'voice'),
      lane('muted',[note(12.8,.5)],'pad',true)
    ]},
    {start:20,end:25,lanes:[lane('melody',[note(21.237,.343,77)],'guitar')]}
  ],83.02);
  const bytes=exportGenesisMidi(score);
  assert.equal(String.fromCharCode(...bytes.subarray(0,4)),'MThd');
  assert.equal(new DataView(bytes.buffer).getUint16(8),1);
  assert.equal(new DataView(bytes.buffer).getUint16(10),4);
  const parsed=parseMidi(bytes);
  approx(parsed.bpm,83.02);
  approx(parsed.duration,25);
  assert.equal(parsed.notes.length,5);
  const guitar=parsed.notes.filter(n=>n.program===24);
  assert.equal(new Set(guitar.map(n=>n.track)).size,1);
  assert.deepEqual(guitar.map(n=>n.pitch),[62,67,77]);
  approx(guitar[0].start,10.137);
  approx(guitar[0].duration,.417);
  approx(guitar[2].start,21.237);
  approx(guitar[2].duration,.343);
  const drum=parsed.notes.find(n=>n.drum);
  assert.equal(drum.channel,9);assert.equal(drum.pitch,37);assert.equal(drum.velocity,64);
  assert.ok(parsed.notes.some(n=>!n.drum&&n.program===38&&n.pitch===29));
});
test('keeps same-pitch retriggers playable and samples silent zero-velocity events out',()=>{
  const score=makeScore('Overlap',[{start:0,end:5,lanes:[
    lane('melody',[note(.123,.8,60,.62),note(.123,.7,60,.5),note(.321,.8,60,.82),note(4,.2,64,0)],'piano')
  ]}]);
  const {bpm,notes}=parseMidi(exportGenesisMidi(score));
  approx(bpm,120);
  assert.equal(notes.length,2);
  approx(notes[0].start,.123);approx(notes[0].duration,.198);
  approx(notes[1].start,.321);approx(notes[1].duration,.8);
});
test('avoids producing a file containing only hidden instruments or vocal audio',()=>{
  const score=makeScore('Hidden',[{start:0,end:5,lanes:[
    lane('vocals',[note(.1,.3)],'voice'),lane('muted',[note(.9,.4)],'piano',true)
  ]}]);
  assert.throws(()=>exportGenesisMidi(score),/no enabled instrument/i);
});

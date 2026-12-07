import test from 'node:test';
import assert from 'node:assert/strict';
import {makeScore,readScore,remixSegments,variationSourcePlan} from '../rebuild-logic.mjs';
const notes=[{start:0.2,pitch:60,duration:.35,velocity:.6},{start:.21,pitch:64,duration:.34,velocity:.62},{start:1.21,pitch:67,duration:.2,velocity:.4},{start:2.13,pitch:64,duration:.15,velocity:.49},{start:3.11,pitch:60,duration:.7,velocity:.68}];
const s={start:0,end:5,lanes:[{id:'melody',label:'Pitched layer',instrument:'piano',notes}]};
test('note sheet roundtrip keeps selected timing and pitch but no audio',()=>{
 const out=makeScore('demo',[{...s,source:'SECRET-ORIGINAL',kept:true}],90);
 const rel=readScore(JSON.stringify(out));
 assert.equal(rel.segments[0].lanes[0].notes.length,5);
 assert.ok(rel.segments[0].kept);
 assert.ok(!JSON.stringify(rel).includes('SECRET-ORIGINAL'));
});
test('variation groups chords, preserves source pitches, times inside each window and leaves the original untouched',()=>{
 const prior=JSON.stringify(s), a=remixSegments([s],{seed:34,bpm:145,strength:'strong'}), b=remixSegments([s],{seed:51,bpm:145,previous:a.segments});
 assert.equal(prior,JSON.stringify(s));
 assert.ok(a.moved>0&&b.moved>0);
 const out=a.segments[0].lanes[0].notes;
 assert.deepEqual(out.map(n=>n.pitch),notes.map(n=>n.pitch));
 assert.ok(out.every(n=>n.start+n.duration<=5.001));
 assert.equal(out[0].start,out[1].start);
 assert.notDeepEqual(a.segments,b.segments);
});
test('malformed note bounds, duplicate lanes and overlapping windows reject',()=>{
 assert.throws(()=>makeScore('bad',[{...s,end:6}],100),/window/);
 assert.throws(()=>makeScore('bad',[{...s,lanes:[...s.lanes,...s.lanes]}],100),/lane/);
 assert.throws(()=>makeScore('bad',[s,s],100),/window/);
});

test('a hidden vocals lane survives a note-sheet round trip',async()=>{
  const {makeScore,readScore}=await import('../rebuild-logic.mjs');
  const lane=(id,hidden)=>({id,label:id,instrument:'piano',...(hidden?{hidden:true}:{}),notes:[{start:.5,duration:.4,pitch:60,velocity:.7}]});
  const score=makeScore('t',[{start:0,end:5,lanes:[lane('melody'),lane('vocals',true)]}],90);
  const back=readScore(JSON.parse(JSON.stringify(score)));
  assert.equal(back.segments[0].lanes.find(l=>l.id==='vocals').hidden,true);
  assert.equal('hidden' in back.segments[0].lanes.find(l=>l.id==='melody'),false);
});

test('remixed held notes can overlap without being cut by the next attack',()=>{
 const solo={start:0,end:5,lanes:[{id:'melody-sustained',label:'Held',instrument:'pad',notes:[
  {start:.8,duration:1.5,pitch:72,velocity:.7},{start:1.1,duration:.5,pitch:76,velocity:.6}]}]};
 const out=remixSegments([solo],{seed:45}).segments[0].lanes[0].notes;
 assert.equal(out[0].duration,1.5);assert.ok(out[0].start+out[0].duration>out[1].start);
});
test('source phrase plan keeps contiguous accompaniment uninterrupted but not deleted windows',()=>{
 const at=x=>({...s,start:x,end:x+5,origin:{offset:15,span:30},lanes:[{...s.lanes[0],notes:notes.map(n=>({...n,start:n.start+x}))}]});
 const result=remixSegments([at(15),at(20),at(30)],{seed:45,strength:'strong',preserveAccompaniment:true});
 const plan=variationSourcePlan(result.segments);
 assert.deepEqual(plan,[{offset:15,span:30,at:0,pos:0,duration:10},{offset:15,span:30,at:10,pos:15,duration:5}]);
 assert.deepEqual(result.segments[1].lanes[0].notes.map(n=>n.duration),notes.map(n=>n.duration));
 assert.ok(Math.abs(result.segments[1].lanes[0].notes[1].start-(5+notes[1].start))<1e-8);
 const score=makeScore('demo',result.segments,83);
 assert.ok(!score.segments[0].source);
});

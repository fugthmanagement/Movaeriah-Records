import {test} from 'node:test';
import assert from 'node:assert/strict';
import {diagnosticPacket,profilePcm,drumEvidence,onsetComparison} from '../rebuild-diagnostics.mjs';
const unsafe='user@private.example TEMP_KEY_123';
const segment={id:unsafe,start:10,end:15,label:unsafe,origin:{privateToken:unsafe},lanes:[
 {id:'melody',role:'other',label:unsafe,instrument:'piano',uncertain:true,notes:[{start:10.5,duration:.22,pitch:69,velocity:.7,rawToken:unsafe}]},
 {id:'vocals',label:unsafe,notes:[{start:11,duration:1,pitch:92,lyric:unsafe}]}
]};
test('only allowlisted fields leave a project and voice notes are excluded',()=>{
 const input={source:{duration:20,title:unsafe,key:unsafe,profiles:{other:{peakDbfs:-2,name:unsafe},private:unsafe}},
  settings:{drumProfile:unsafe},commit:unsafe,windows:[{segment,fit:{score:42,summary:unsafe,confidence:65,metrics:{timing:60}}}],variation:[{segment}]};
 const data=diagnosticPacket(input),serialized=JSON.stringify(data);
 assert.ok(!serialized.includes(unsafe));assert.equal(data.project.commit,null);
 assert.equal(data.rebuild[0].lanes[0].notes[0].hz,440);
 assert.equal(data.rebuild[0].lanes[0].notes[0].at,.5);
 assert.equal(data.rebuild[0].lanes[1].notes.length,0);
 assert.equal(data.newBeat[0].fit,undefined);
 assert.equal(data.rebuild[0].fit.timing,60);
 const without=diagnosticPacket({...input,includeNotes:false});
 assert.ok(without.rebuild[0].lanes.every(l=>l.notes.length===0));
});
test('reports measured timing offsets without matching a transient twice',()=>{
 const a=onsetComparison([.4,.9,1.8],[.43,.93,.934,1.83]);
 assert.equal(a.matched,3); assert.equal(a.coveragePct,100); assert.equal(a.medianOffsetMs,30);
 assert.equal(onsetComparison([],[]).coveragePct,null);
});
test('an isolated click receives measured evidence; silence does not produce a score',()=>{
 const rate=8000,samples=new Float32Array(rate*2);
 for(let t of [.5,1,1.5])for(let i=0;i<100;i++)samples[t*rate+i]=.8*Math.sin(2*Math.PI*90*i/rate);
 const pcm={duration:2,length:samples.length,numberOfChannels:1,sampleRate:rate,getChannelData:()=>samples};
 assert.ok(profilePcm(pcm).peakDbfs<0);
 const band=drumEvidence(pcm,0,2,[.53,1.03,1.53].map(at=>({at,instrument:'kick'}))).low;
 assert.equal(band.matched,3);assert.ok(band.medianOffsetMs>=10);
 samples.fill(0);
 assert.equal(drumEvidence(pcm,0,2,[]).low.coveragePct,null);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {estimateTempo} from '../rebuild-tempo.mjs';

function fixture(bpm,phase=.242){
 const beat=60/bpm,hits=[];
 for(let i=0;i<32;i++){
  const t=phase+i*beat+Math.sin(i*2.3)*.009;
  if(i%4!==3)hits.push({start:t,lane:i%2?'snare':'kick',velocity:.85,confidence:.9});
  if(i%3)hits.push({start:t+beat*.5,lane:'hat',velocity:.45});
  if(i%6===2)hits.push({start:t+beat*.25,lane:'kick',velocity:.42,confidence:.6});
 }
 return hits;
}
for(const bpm of [78,83,89])test('estimates '+bpm+' BPM and phase without moving attacks',()=>{
 const hits=fixture(bpm),saved=JSON.stringify(hits);
 const found=estimateTempo(hits,{duration:30});
 assert.ok(found&&Math.abs(found.bpm-bpm)<.15,JSON.stringify(found));
 assert.ok(Math.abs(found.beatOffset-.242)<.025);
 assert.ok(Math.abs(found.alternateBpm-2*bpm)<1);
 assert.equal(JSON.stringify(hits),saved);
});
test('fast pulse with strong off-half-time anchors stays fast',()=>{
 assert.ok(Math.abs(estimateTempo(fixture(160)).bpm-160)<.25);
});
test('does not assign a tempo to silence, a short burst or irregular timing',()=>{
 assert.equal(estimateTempo([]),null);
 assert.equal(estimateTempo([0,.1,.2,.3,.4,.5,.6]),null);
 assert.equal(estimateTempo([.01,.08,.6,1.54,1.64,2.34,3.45,5.07,5.98,6.0,7.29,8.13,9.76,11.45,14.9]),null);
});

test('syncopated mixture retains a steady accent grid without claiming a certain pulse',()=>{
 let state=12345;
 const rand=()=>((state=Math.imul(state,1664525)+1013904223|0)>>>0)/4294967296;
 const beat=60/83;
 const hits=Array.from({length:34},(_,i)=>({lane:'snare',start:.25+i*beat+Math.sin(i)*.012,velocity:.9,confidence:.92}));
 for(let i=0;i<145;i++)hits.push({lane:i%2?'kick':'hat',start:rand()*24,velocity:.72,confidence:.77});
 const found=estimateTempo(hits);
 assert.ok(found&&Math.abs(found.bpm-83)<.15,JSON.stringify(found));
 assert.equal(found.method,'accent-grid');
 assert.ok(found.confidence<.75);
});
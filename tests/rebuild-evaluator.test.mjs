import test from 'node:test';import assert from 'node:assert/strict';import {acceptReferenceRetry,chooseRetry,learnRetry,referenceFit} from '../rebuild-evaluator.mjs';
const buffer=()=>{const rate=8000,samples=new Float32Array(rate*5);for(let i=0;i<samples.length;i++){const t=i/rate;samples[i]=.18*Math.sin(2*Math.PI*110*t)+(i%(rate/2)<40?.5:0);}return {sampleRate:rate,length:samples.length,numberOfChannels:1,getChannelData:()=>samples};};
const segment={start:0,end:5,lanes:[{id:'kick',notes:[{start:0,duration:.12,pitch:36},{start:.5,duration:.12,pitch:36},{start:1,duration:.12,pitch:36}]},{id:'bass',notes:[{start:0,duration:.45,pitch:45},{start:1,duration:.45,pitch:45}]},{id:'melody',notes:[{start:.25,duration:.3,pitch:57},{start:1.25,duration:.3,pitch:60}]}]};
test('reference fit is bounded and reports reference metrics',()=>{const fit=referenceFit(buffer(),segment);assert.ok(fit.score>=0&&fit.score<=100);assert.ok(fit.confidence>=0&&fit.confidence<=100);assert.deepEqual(Object.keys(fit.metrics),['timing','density','energy','register']);assert.equal(fit.observed.notes,7);});
test('retry policy learns observed improvement by reference state',()=>{const before={score:38,metrics:{timing:24,density:42,energy:50,register:40}},plan=chooseRetry({},before,0),learned=learnRetry({},plan,before,{...before,score:67});assert.equal(plan.state,'timing');assert.ok(learned.timing[plan.id].q>0);assert.equal(chooseRetry(learned,before,0).state,'timing');});
test('hidden vocals cannot alter the instrumental fit and silence cannot reward a retry',()=>{
 const normal=referenceFit(buffer(),segment);
 const voice={id:'vocals',notes:[{start:.2,duration:.15,pitch:95}]};
 assert.deepEqual(referenceFit(buffer(),{...segment,lanes:[...segment.lanes,voice]}),normal);
 const silent=buffer();silent.getChannelData().fill(0);
 const fit=referenceFit(silent,segment);
 assert.equal(fit.confidence,0);
 assert.deepEqual(learnRetry({},chooseRetry({},fit),fit,normal),{});
});
test('a new onset problem chooses the drum-focused retry first',()=>{
 const fit={score:25,metrics:{timing:28,density:50,register:70}};
 assert.equal(chooseRetry({},fit).id,'drums');
});

test('guide keeps the old notes for a tiny or low-confidence improvement',()=>{
 const before={score:52,confidence:83};
 assert.equal(acceptReferenceRetry(before,{score:53,confidence:86}),false);
 assert.equal(acceptReferenceRetry(before,{score:59,confidence:25}),false);
 assert.equal(acceptReferenceRetry(before,{score:55,confidence:80}),true);
});

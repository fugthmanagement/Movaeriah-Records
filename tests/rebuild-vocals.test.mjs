import {test} from 'node:test';
import assert from 'node:assert/strict';
import {vocalActivity,reduceAlignedVocalBleed} from '../rebuild-vocals.mjs';
import {transcribePCM} from '../rebuild-transcription.mjs';
import {makeScore,readScore} from '../rebuild-logic.mjs';
const rate=11025;
const rm=(x,f)=>Math.sqrt(x.reduce((n,s,i)=>n+(s-f(i))**2,0)/x.length);
test('subtracts correlated weak voice bleed while preserving independent pitched accompaniment',()=>{
 const n=rate*2;
 const voice=Float32Array.from({length:n},(_,i)=>.24*Math.sin(i/rate*2*Math.PI*445));
 const independent=i=>.11*Math.sin(i/rate*2*Math.PI*300);
 const contaminated=Float32Array.from(voice,(x,i)=>independent(i)+x*.42);
 const clean=reduceAlignedVocalBleed(contaminated,voice,rate);
 assert.ok(rm(clean,independent)<.18*rm(contaminated,independent));
 const only=Float32Array.from(voice,(_,i)=>independent(i));
 assert.equal(reduceAlignedVocalBleed(only,voice,rate),only);
});
test('voice activity gets markers even if no musical notes, not on quiet bleed; survives hidden export',()=>{
 let x=123;
 const voice=new Float32Array(rate*3);
 for(let i=rate;i<rate*2;i++){x=(x*1664525+1013904223)>>>0;voice[i]=.065*(x/2**31-1);}
 const src={sampleRate:rate,duration:3,vocals:voice};
 const ranges=vocalActivity(src,rate,0,3);
 assert.equal(ranges.length,1);
 assert.ok(Math.abs(ranges[0].start-1)<.06);
 assert.deepEqual(vocalActivity({...src,vocals:voice.map(n=>n*.03)},rate,0,3),[]);
 const estimates=transcribePCM(src);
 const score=makeScore('Voice activity',estimates.segments);
 const lane=readScore(JSON.stringify(score)).segments[0].lanes.find(l=>l.id==='vocals');
 assert.deepEqual(lane.activity,ranges);
 assert.equal(lane.instrument,'voice');
 assert.equal(lane.hidden,true);
 assert.equal(readScore({...score,segments:score.segments.map(s=>({...s,lanes:s.lanes.map(l=>l.id==='vocals'?{...l,hidden:false}:l)}))}).segments[0].lanes.find(l=>l.id==='vocals').hidden,false);
});

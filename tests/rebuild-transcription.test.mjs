import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  transcribePCM, transcribeStems, redoTranscription, releaseTranscription, TRANSCRIPTION_SAMPLE_RATE as rate
} from '../rebuild-transcription.mjs';

function fixture() {
  const duration=10.5, size=Math.round(rate*duration);
  const bass=new Float32Array(size),other=new Float32Array(size),drums=new Float32Array(size);
  const tone=(dest,pitch,start,length,vol)=>{
    const f=440*2**((pitch-69)/12);
    for (let i=Math.ceil(start*rate);i<(start+length)*rate;i++) {
      const t=i/rate-start, a=Math.min(1,t/.018,(length-t)/.026);
      dest[i]+=vol*a*(Math.sin(2*Math.PI*f*t)+.14*Math.sin(4*Math.PI*f*t));
    }
  };
  tone(bass,33,.48,1.10,.4);tone(bass,29,2.02,.8,.4);tone(bass,31,5.22,1,.4);
  tone(other,60,.75,1.28,.22);tone(other,64,.75,1.28,.18);tone(other,67,2.75,1,.2);tone(other,72,5.45,1.1,.18);
  const drum=(type,start)=>{
    let rng=17;
    for(let i=Math.ceil(start*rate);i<(start+.18)*rate;i++){
      const t=i/rate-start,n=(rng=(rng*1664525+1013904223)>>>0)/2147483648-1;
      drums[i]+=type==='kick'?.65*Math.sin(2*Math.PI*(50*t+1.1*(1-Math.exp(-t*58))))*Math.exp(-18*t):
        type==='snare'?.36*(Math.sin(2*Math.PI*260*t)+n)*Math.exp(-35*t):
        .52*(Math.sin(2*Math.PI*4060*t)+n*.37)*Math.exp(-73*t);
    }
  };
  drum('kick',.5);drum('snare',1.32);drum('hat',1.73);drum('kick',2.5);drum('hat',2.83);drum('snare',5.8);
  return {duration,sampleRate:rate,bass,other,drums};
}
const noteLane=(segment,id)=>segment.lanes.find(l=>l.id===id);
const near=(notes,pitch,start,tolerance=.08)=>notes.some(n=>n.pitch===pitch&&Math.abs(n.start-start)<tolerance);

test('actual signal extracts bass fundamentals, upper chord voices and timing without cross-labeling isolated hits',()=>{
  const chunks=[];
  const p=transcribePCM(fixture(),{onProgress:e=>chunks.push(e.segmentIndex)});
  assert.deepEqual(p.segments.map(s=>[s.start,s.end]),[[0,5],[5,10],[10,10.5]]);
  assert.deepEqual(chunks,[0,1,2]);
  const s=p.segments[0], t=p.segments[1];
  assert.deepEqual(noteLane(s,'bass').notes.map(n=>n.pitch),[33,29]);
  assert.ok(near(noteLane(t,'bass').notes,31,5.22));
  assert.ok(near(noteLane(s,'melody').notes,60,.75));
  assert.ok(near(noteLane(s,'melody').notes,64,.75));
  assert.ok(near(noteLane(s,'melody').notes,67,2.75));
  assert.ok(near(noteLane(s,'kick').notes,36,.5));
  assert.ok(near(noteLane(s,'kick').notes,36,2.5));
  assert.ok(near(noteLane(s,'snare').notes,38,1.32));
  assert.ok(near(noteLane(s,'hat').notes,42,1.73));
  assert.ok(!near(noteLane(s,'snare').notes,38,1.73));
  assert.ok(!near(noteLane(t,'kick').notes,36,5.8));
  assert.ok(p.segments[2].lanes.every(l=>l.notes.length===0));
  for(const seg of p.segments) for(const l of seg.lanes) for(const n of l.notes) {
    assert.ok(n.start>=seg.start);
    assert.ok(n.start+n.duration<=seg.end+1e-7);
    assert.ok(n.duration>0);
    assert.ok(n.velocity>=0&&n.velocity<=1);
    assert.ok(n.confidence>=0&&n.confidence<=1);
  }
});

test('redo updates only the selected segment, retains source on spread, and fails clearly after release',async()=>{
  const origin=fixture();
  const original=globalThis.OfflineAudioContext;
  class FixtureDecoder {
    async decodeAudioData(buffer){
      const id=new Uint8Array(buffer)[0];
      const data=[origin.drums,origin.bass,origin.other][id];
      return {duration:origin.duration,numberOfChannels:1,getChannelData:()=>data};
    }
  }
  globalThis.OfflineAudioContext=FixtureDecoder;
  try {
    const create=()=>['drums','bass','other'].map((name,id)=>({name,blob:new Blob([Uint8Array.of(id)],{type:'audio/wav'})}));
    const phases=[];
    const before=await transcribeStems(create(),{onProgress:e=>phases.push(e.phase)});
    const s0=before.segments[0],s1=before.segments[1],s2=before.segments[2];
    const after=await redoTranscription({...before},1,{melodyMinMidi:74,melodyInstrument:'organ'});
    assert.equal(after.segments[0],s0);
    assert.equal(after.segments[2],s2);
    assert.notEqual(after.segments[1],s1);
    assert.equal(after.segments[1].start,s1.start);
    assert.equal(noteLane(after.segments[1],'melody').instrument,'organ');
    assert.equal(noteLane(after.segments[1],'melody').notes.length,0);
    assert.ok(noteLane(s1,'melody').notes.some(n=>n.pitch===72));
    assert.ok(phases.includes('decode')&&phases.includes('transcribe'));
    releaseTranscription(after);
    await assert.rejects(redoTranscription(after,1),/does not contain the stem audio/i);
    const ac=new AbortController();
    await assert.rejects(transcribeStems(create(),{signal:ac.signal,onProgress:()=>ac.abort()}),{name:'AbortError'});
  } finally {globalThis.OfflineAudioContext=original;}
});

test('gently rejects invalid or oversized source duration',()=>{
  assert.throws(()=>transcribePCM({duration:0}),/up to 60/);
  assert.throws(()=>transcribePCM({duration:100}),/up to 60/);
});

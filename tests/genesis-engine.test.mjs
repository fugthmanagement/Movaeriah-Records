import test from 'node:test';
import assert from 'node:assert/strict';
import { genres, instruments, generatePattern, analyzeAudio, schedulePattern, renderPattern, updatePreference } from '../genesis-engine.mjs';

test('four original genres generate reproducible 16-step bars with different grooves', () => {
  const family = genres.map(({id})=>generatePattern({genre:id,seed:'test',variant:'pocket'}));
  assert.equal(family.length,4);
  for (const p of family) {
    assert.deepEqual(p,generatePattern({genre:p.genre,seed:p.seed,variant:'pocket'}));
    assert.deepEqual(p.tracks.map(t=>t.id),instruments.map(i=>i.id));
    assert.ok(p.tracks.every(t=>t.steps.length===64 && t.steps.every(v=>v>=0&&v<=1)));
    assert.ok(p.tracks.find(t=>t.id==='kick').steps.some(Boolean));
    assert.ok(p.tracks.find(t=>t.id==='snare').steps.some(Boolean));
  }
  assert.equal(new Set(family.map(p=>p.tracks.find(t=>t.id==='kick').steps.map(Boolean).join())).size,4);
  assert.ok(family[2].tracks.find(t=>t.id==='sax').steps.some(Boolean));
  assert.ok(family[3].tracks.find(t=>t.id==='guitar').steps.some(Boolean));
  assert.equal(generatePattern({genre:'invalid',bpm:999,bars:0}).bpm,200);
});

test('rating improves the odds of a preferred action and does not mutate input', () => {
  const preferred=generatePattern({genre:'gospel',variant:'fills'});
  const p={gospel:{pocket:.2}};
  const rated=updatePreference(p,preferred,1);
  assert.deepEqual(p,{gospel:{pocket:.2}});
  assert.equal(rated.gospel.fills,.35);
  assert.ok(updatePreference(rated,preferred,-1).gospel.fills < rated.gospel.fills);
  const seeds=Array.from({length:50},(_,i)=>String(i));
  assert.ok(seeds.filter(seed=>generatePattern({genre:'gospel',seed,preferences:rated}).variant==='fills').length>30);
});

test('pulse train yields plausible tempo; vocal pauses create original fill hits', () => {
  const sampleRate=8000;
  const data=new Float32Array(sampleRate*6);
  for(let hit=0;hit<12;hit++) data.fill(.45,hit*sampleRate/2,hit*sampleRate/2+sampleRate/12);
  const a=analyzeAudio({sampleRate,numberOfChannels:1,getChannelData:()=>data});
  assert.ok(a.confidence>.7 && Math.abs(a.bpm-120)<=3);
  assert.ok(a.onsets.length>=10 && a.pauses.length>=10);
  const p=generatePattern({analysis:{bpm:120,confidence:.9,pauses:[{start:.75,end:1.1}]},variant:'pocket'});
  assert.equal(p.bpm,120);
  assert.equal(p.tracks.find(t=>t.id==='snare').steps[6],.94);
  assert.equal(p.tracks.find(t=>t.id==='hat').steps[7],.55);
  assert.equal(analyzeAudio({sampleRate,getChannelData:()=>new Float32Array(100)}).bpm,null);
});

function fakeContext() {
  const param=()=>({setValueAtTime(){},exponentialRampToValueAtTime(){}});
  const scheduled=[];
  const node=()=>({connect(n){return n;},disconnect(){},gain:param(),frequency:param(),
    start(at){scheduled.push(at);},stop(){}});
  return {currentTime:0,destination:node(),createGain:node,createOscillator:node,
    createBufferSource:node,createBiquadFilter:node,
    createBuffer(channels,len){const data=new Float32Array(len);return {getChannelData:()=>data};},
    sampleRate:8000,scheduled};
}
test('scheduler plays only audible steps with swing and supports explicit stop', () => {
  const ctx=fakeContext();
  const p={bars:1,bpm:120,swing:.2,tracks:[
    {id:'kick',steps:[1,1]},
    {id:'hat',mute:true,steps:[1,1]},
    {id:'snare',volume:0,steps:[1,1]},
  ]};
  const x=schedulePattern(ctx,p,{at:1});
  assert.equal(x.duration,2);
  assert.deepEqual(ctx.scheduled,[1,1.15]);
  x.stop();
});
test('offline render schedules actual synthesis in suitable contexts', async () => {
  const previous=globalThis.OfflineAudioContext;
  globalThis.OfflineAudioContext=class {
    constructor(channels,length,sr){Object.assign(this,fakeContext(),{channels,length,sampleRate:sr});}
    startRendering(){return {hits:this.scheduled,frames:this.length};}
  };
  try {
    const p=generatePattern({bars:1,bpm:120});
    const result=await renderPattern(p,{sampleRate:8000});
    assert.equal(result.frames,20000);
    assert.ok(result.hits.length>15);
  } finally {globalThis.OfflineAudioContext=previous;}
});

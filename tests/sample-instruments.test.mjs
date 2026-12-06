import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { assets } from '../samples/catalog.mjs';
import { hasInstrumentSample, loadInstrumentSamples, recordedInstruments, recordedSamplerCredits, scheduleSampleHit } from '../sample-instruments.mjs';

function fakeAudio(){
  const trace={started:[],stopped:[],rates:[],gains:[],oscillators:0};
  const param=(bucket)=>({setValueAtTime:(v,t)=>bucket.push([v,t]),linearRampToValueAtTime:(v,t)=>bucket.push([v,t]),exponentialRampToValueAtTime:(v,t)=>bucket.push([v,t])});
  return {sampleRate:32000,currentTime:0,destination:{},trace,
    decodeAudioData:async data=>({duration:Math.max(1,data.byteLength/10000+.1),numberOfChannels:1}),
    createOscillator(){trace.oscillators++;throw Error('A recording must not need an oscillator.');},
    createBufferSource(){return {playbackRate:param(trace.rates),start:(...x)=>trace.started.push(x),stop:(...x)=>trace.stopped.push(x),connect(){},disconnect(){}};},
    createGain(){return {gain:param(trace.gains),connect(){},disconnect(){}};}
  };
}
const fromDisk=async url=>{
  const buf=await readFile(url);
  return {ok:true,arrayBuffer:async()=>buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength)};
};

test('pinned public-domain source metadata maps every recorded voice to bounded local MP3 assets',async()=>{
  assert.equal(recordedSamplerCredits.length,4);
  assert.ok(recordedSamplerCredits.every(x=>x.license==='CC0-1.0'));
  const files=new Set();
  for(const a of Object.values(assets)){
    assert.ok(a.offset>=.08&&a.duration>=.2&&a.duration<=2.2);
    assert.match(a.sourceUrl,/^https:\/\/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/[0-9a-f]{40}\//);
    assert.match(a.rawSha256,/^[a-f0-9]{64}$/);
    files.add(a.file);
  }
  assert.equal(files.size,3);
  for(const f of files){
    const b=await readFile(new URL('../samples/'+f,import.meta.url));
    assert.ok(b.length>25000&&b.length<240*1024);
    assert.ok(b.toString('latin1',0,3)==='ID3'||(b[0]===255&&(b[1]&224)===224));
  }
});

test('only three atlas loads serve the actual voices, with backward-compatible aliases',async()=>{
  const ctx=fakeAudio();
  let reads=0, decodes=0;
  const decode=ctx.decodeAudioData;
  ctx.decodeAudioData=async ab=>{decodes++;return decode(ab);};
  const bank=await loadInstrumentSamples(ctx,{fetch:async url=>{reads++;return fromDisk(url);}});
  assert.equal(reads,3); assert.equal(decodes,3);
  assert.ok(recordedInstruments.every(i=>hasInstrumentSample(bank,i.id)));
  assert.ok(hasInstrumentSample(bank,'keys'));
  assert.ok(hasInstrumentSample(bank,'strings'));
  assert.notEqual(bank.patches.hat.samples[0].offset,bank.patches.openhat.samples[0].offset);
  assert.equal(bank.source,'recorded');
});

test('sampled chords, pitches, rolls, and a tuned 808 glide use buffers without an oscillator',async()=>{
  const ctx=fakeAudio();
  const bank=await loadInstrumentSamples(ctx,{ids:['piano','openhat','bass'],fetch:fromDisk});
  assert.equal(scheduleSampleHit(ctx,bank,'keys',{at:1,chord:[60,64,67],velocity:.8,gate:.2}).length,3);
  assert.deepEqual(ctx.trace.started.map(x=>x[0]),[1,1,1]);
  assert.ok(ctx.trace.started[0][1]>=.08);
  assert.ok(ctx.trace.stopped.every(x=>x[0]<=1.203));
  assert.ok(ctx.trace.rates.some(([v])=>Math.abs(v-1.002)<.01));
  assert.equal(scheduleSampleHit(ctx,bank,'openhat',{at:2,roll:2,step:.3}).length,3);
  assert.deepEqual(ctx.trace.started.slice(3).map(x=>x[0]),[2,2.1,2.2]);
  assert.equal(scheduleSampleHit(ctx,bank,'bass',{at:4,note:36,slide:-5,gate:.26}).length,1);
  assert.ok(ctx.trace.rates.at(-1)[0]<ctx.trace.rates.at(-2)[0]);
  assert.equal(ctx.trace.oscillators,0);
});

test('a failed or canceled load is explicit and never substitutes a synthetic voice',async()=>{
  const ctx=fakeAudio();
  await assert.rejects(loadInstrumentSamples(ctx,{ids:['piano'],fetch:async()=>({ok:false,status:404})}),/Could not load the Recorded Kawai grand piano/);
  await assert.rejects(loadInstrumentSamples(ctx,{ids:['unknown'],fetch:fromDisk}),/No recorded sample/);
  const controller=new AbortController();controller.abort();
  await assert.rejects(loadInstrumentSamples(ctx,{ids:['bass'],fetch:fromDisk,signal:controller.signal}),e=>e.name==='AbortError');
  assert.throws(()=>scheduleSampleHit(ctx,{patches:{}},'piano',{}),/No recording was loaded/);
  assert.equal(ctx.trace.oscillators,0);
});

test('separate recorded rim, room snare, and 808 voices have selectable and distinct recordings',async()=>{
 const ctx=fakeAudio();
 const ids=['snare','snare-rim','snare-room','bass-deep','bass-bright','bells'];
 const bank=await loadInstrumentSamples(ctx,{ids,fetch:fromDisk});
 assert.equal(new Set(ids.map(id=>bank.patches[id].samples[0].offset)).size,ids.length);
 scheduleSampleHit(ctx,bank,'snare-room',{at:1,gate:.07});
 assert.ok(ctx.trace.stopped.at(-1)[0] >= 1.20);
 scheduleSampleHit(ctx,bank,'snare-rim',{at:2,gate:.07});
 assert.ok(ctx.trace.stopped.at(-1)[0] < 2.08);
});

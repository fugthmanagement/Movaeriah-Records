import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  transcribePCM, transcribeStems, restoreTranscription, redoTranscription, releaseTranscription, TRANSCRIPTION_SAMPLE_RATE as rate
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
    const saved=JSON.parse(JSON.stringify(before));
    const restorePhases=[];
    const recovered=await restoreTranscription(saved,create(),{onProgress:e=>restorePhases.push(e.phase)});
    assert.deepEqual(restorePhases,['decode','decode','decode']);
    assert.equal(recovered.segments,saved.segments);
    const redone=await redoTranscription(recovered,1,{drumProfile:'strict'});
    assert.equal(redone.segments[0],saved.segments[0]);
    assert.equal(redone.segments[1].settings.drumProfile,'strict');
    assert.equal(redone.segments[2],saved.segments[2]);
    releaseTranscription(redone);
    const ac=new AbortController();
    await assert.rejects(transcribeStems(create(),{signal:ac.signal,onProgress:()=>ac.abort()}),{name:'AbortError'});
  } finally {globalThis.OfflineAudioContext=original;}
});

test('gently rejects invalid or oversized source duration',()=>{
  assert.throws(()=>transcribePCM({duration:0}),/up to 60/);
  assert.throws(()=>transcribePCM({duration:100}),/up to 60/);
});

const sampleRate=rate;
const hz=m=>440*2**((m-69)/12);
function forInterval(x,start,dur,fn){
 for(let i=Math.ceil(start*sampleRate);i<Math.min(x.length,(start+dur)*sampleRate);i++)x[i]+=fn(i/sampleRate-start);
}
const total=5;
function qualityFixture(){
 const len=Math.round(sampleRate*total);
 const drums=new Float32Array(len),bass=new Float32Array(len),other=new Float32Array(len);
 let rng=101,prev=0, smooth=0;
 const rand=()=> (rng=(Math.imul(rng,1664525)+1013904223)>>>0)/2147483648-1;
 const patterns=[
  {lane:'kick',start:.30}, {lane:'snare',start:.6}, {lane:'hat',start:.81}, {lane:'snare',start:1.13},
  {lane:'kick',start:1.38}, {lane:'hat',start:1.38}, {lane:'kick',start:1.82},
  {lane:'snare',start:1.82},{lane:'hat',start:2.03}, {lane:'snare',start:2.29},
  {lane:'hat',start:2.74}, {lane:'hat',start:2.849}, {lane:'kick',start:3.11},
  {lane:'snare',start:3.35},{lane:'hat',start:3.65},{lane:'kick',start:3.95},
  {lane:'snare',start:4.19},{lane:'snare',start:4.31},{lane:'hat',start:4.48}
 ];
 const expected=patterns.map(e=>({...e,pitch:{kick:36,snare:38,hat:42}[e.lane]}));
 patterns.forEach(({lane,start},idx)=>{
  const quiet=idx===11?.58:idx===16?.51:1;
  if(lane==='kick'){
   const body=idx%3===0?45:idx%3===1?62:76;
   forInterval(drums,start,.22,t=>{
    const click=rand()*.18*Math.exp(-430*t);
    return quiet*(Math.sin(2*Math.PI*(body*t+1.1*(1-Math.exp(-t*55))))*.63*Math.exp(-t*25)+click);
   });
  }else if(lane==='snare'){
   smooth=0;prev=0;
   const body=idx%4===0?160:idx%4===1?220:idx%4===2?188:282;
   const strength=idx%4===0?.10:.20;
   forInterval(drums,start,.18,t=>{
    const n=rand(),mid=(smooth=.7*smooth+.3*n),hi=n-prev;prev=n;
    const b=Math.sin(2*Math.PI*body*t)*Math.exp(-51*t)*strength;
    return quiet*(b+((idx%3===0?mid:n)*.29+hi*.06)*Math.exp(-t*(idx%3===0?39:27)));
   });
  }else {
   prev=0;
   forInterval(drums,start,.145,t=>{
    const v=rand(),hi=v-prev;prev=v;
    return (hi*.3+Math.sin(2*Math.PI*(3200+idx*31)*t)*.16)*quiet*Math.exp(-t*(idx%2===0?71:48));
   });
  }
 });
 function tone(dest,pitch,start,dur,amp,partials,detune=0){
  expected.push({lane:dest===bass?'bass':'melody',pitch,start,duration:dur});
  const f=hz(pitch)*2**(detune/1200);
  forInterval(dest,start,dur,t=>amp*Math.max(0,Math.min(1,t/.014,(dur-t)/.032))*partials.reduce((sum,p,i)=>sum+Math.sin(2*Math.PI*f*t*(i+1))*p,0));
 }
 tone(bass,31,.37,.79,.4,[.10,1,.82],9);
 tone(bass,29,1.34,.59,.38,[.08,.65,.90],-6);
 tone(bass,36,2.05,.48,.37,[1,.50,.27],7);
 tone(bass,33,2.83,.95,.4,[.13,.83,.71],-2);
 tone(bass,31,3.99,.60,.4,[1,.15,.03],4);
 // Repeated notes rearticulate over a shorter release than the FFT window.
 tone(other,60,.31,.32,.31,[1,.22,.13,.04]);
 tone(other,64,.31,.32,.19,[1,.20,.17,.03]);
 tone(other,60,.65,.30,.27,[1,.23,.12,.03]);
 tone(other,64,.65,.30,.17,[1,.25,.11,.04]);
 tone(other,64,1.13,.79,.21,[1,.30,.13]);
 tone(other,67,1.13,.79,.22,[1,.31,.05]);
 tone(other,62,2.18,.32,.24,[1,.31,.10]);
 tone(other,65,2.18,.32,.19,[1,.21,.13]);
 tone(other,67,2.68,.38,.26,[1,.14,.20]);
 tone(other,72,3.24,.57,.33,[1,.33,.24]);
 tone(other,69,3.91,.50,.23,[1,.12,.15]);
 for(let i=0;i<len;i++){drums[i]+=.001*rand();bass[i]+=.002*rand();other[i]+=.002*rand();}
 return {source:{sampleRate,duration:total,drums,bass,other},expected};
}
function grade(sheet,expected){
 const report={};
 for(const id of ['kick','snare','hat','bass','melody']){
  const det=sheet.segments.flatMap(s=>s.lanes.find(l=>l.id===id)?.notes||[]);
  const want=expected.filter(e=>e.lane===id);
  const matched=new Set(), errors=[];
  for(const e of want){
   let i=-1,dt=id==='bass'||id==='melody'?.12:.055;
   for(let j=0;j<det.length;j++) if(!matched.has(j)&&det[j].pitch===e.pitch&&Math.abs(det[j].start-e.start)<dt){i=j;dt=Math.abs(det[j].start-e.start);}
   if(i>=0){matched.add(i);errors.push(dt);}
  }
  report[id]={matched:matched.size,expected:want.length,detected:det.length,precision:det.length?matched.size/det.length:0,
    recall:want.length?matched.size/want.length:0,medianMs:errors.length?Math.round(errors.sort((a,b)=>a-b)[Math.floor(errors.length/2)]*1000):null,
    correctConfidence:matched.size?[...matched].reduce((a,j)=>a+det[j].confidence,0)/matched.size:null,
    missed:want.filter(e=>!det.some(d=>d.pitch===e.pitch&&Math.abs(d.start-e.start)<(id==='bass'||id==='melody'?.12:.055))).map(e=>e.start)};
 }
 return report;
}

test('stress fixture preserves drum classes, weak fundamentals and repeated polyphonic attacks',()=>{
  const {source,expected}=qualityFixture();
  const report=grade(transcribePCM(source),expected);
  for(const [name,detail] of Object.entries(report)) {
    assert.equal(detail.matched,detail.expected,name+' misses known events');
    assert.equal(detail.detected,detail.expected,name+' generates duplicate or spurious notes');
    assert.ok(detail.medianMs<30,name+' median timing error');
    assert.ok(detail.correctConfidence<.98,name+' confidence must leave headroom');
  }
});

test('timbre suggestions are alternatives and disputed notes remain editable when softened',()=>{
  const {source}=qualityFixture();
  const defaults=transcribePCM(source), softer=transcribePCM(source,{settings:{uncertainNotes:'soften',confidenceFloor:.72}});
  const balanced=defaults.segments[0], quieter=softer.segments[0];
  assert.equal(noteLane(balanced,'melody').instrument,'piano');
  assert.ok(noteLane(balanced,'melody').suggestions.some(s=>s.instrument==='piano' && s.reason));
  assert.ok(noteLane(balanced,'snare').suggestions.some(s=>s.instrument==='snare-rim'));
  let changed=0;
  for(const lane of balanced.lanes){
    const after=noteLane(quieter,lane.id);
    assert.equal(lane.notes.length,after.notes.length);
    for(const [i,n] of lane.notes.entries()){
      const newNote=after.notes[i];
      assert.equal(n.start,newNote.start);
      assert.equal(n.pitch,newNote.pitch);
      assert.equal(n.confidence,newNote.confidence);
      assert.ok(newNote.velocity<=n.velocity);
      if(newNote.velocity<n.velocity)changed++;
    }
  }
  assert.ok(changed>0);
});

test('a vocal stem becomes its own Vocals lane, and a near-silent vocal stem adds no notes',()=>{
  const base=fixture(), size=base.other.length;
  const vocals=new Float32Array(size);
  const f=440*2**((69-69)/12);
  for(let i=Math.ceil(.8*rate);i<2.2*rate;i++){const t=i/rate-.8,a=Math.min(1,t/.02,(1.4-t)/.03);vocals[i]+=.3*a*Math.sin(2*Math.PI*f*t);}
  const withVoice=transcribePCM({...base,vocals});
  const lane=noteLane(withVoice.segments[0],'vocals');
  assert.ok(lane&&lane.notes.length>0,'vocal stem should produce notes');
  assert.ok(near(lane.notes,69,.8,.12));
  assert.equal(lane.role,'vocals');
  assert.ok(!noteLane(withVoice.segments[0],'melody').notes.some(n=>n.pitch===69&&Math.abs(n.start-.8)<.1),'vocal pitch must not leak into the instrument melody lane');
  const quiet=new Float32Array(size);
  for(let i=0;i<size;i++)quiet[i]=.002*Math.sin(i*.3);
  assert.equal(noteLane(transcribePCM({...base,vocals:quiet}).segments[0],'vocals').notes.length,0);
  assert.equal(noteLane(transcribePCM(base).segments[0],'vocals').notes.length,0);
});

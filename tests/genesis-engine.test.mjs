import test from 'node:test';
import assert from 'node:assert/strict';
import { genres, instruments, generatePattern, analyzeAudio, schedulePattern, renderPattern, updatePreference } from '../genesis-engine.mjs';

test('original genres generate reproducible 16-step bars with different grooves', () => {
  const family = genres.map(({id})=>generatePattern({genre:id,seed:'test',variant:'pocket'}));
  assert.equal(family.length,genres.length);
  for (const p of family) {
    assert.deepEqual(p,generatePattern({genre:p.genre,seed:p.seed,variant:'pocket'}));
    assert.deepEqual(p.tracks.map(t=>t.id),instruments.map(i=>i.id));
    assert.ok(p.tracks.every(t=>t.steps.length===64 && t.steps.every(v=>v>=0&&v<=1)));
    assert.ok(p.tracks.find(t=>t.id==='kick').steps.some(Boolean));
    assert.ok(p.tracks.find(t=>t.id==='snare').steps.some(Boolean));
  }
  assert.equal(new Set(family.map(p=>p.tracks.find(t=>t.id==='kick').steps.map(Boolean).join())).size,genres.length);
  assert.ok(family.find(p=>p.genre==='rnb').tracks.find(t=>t.id==='sax').steps.some(Boolean));
  assert.ok(family.find(p=>p.genre==='country').tracks.find(t=>t.id==='guitar').steps.some(Boolean));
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

import { generateArrangement, blendPatterns, retryPattern, patternDuration, resynthesizePercussion } from '../genesis-engine.mjs';
const structure = p => p.tracks.map(t=>t.steps.map(Boolean));
test('arrangements span two to three minutes, keep separate rows, and vary density by section', () => {
  for(const tempo of [55, 120, 200]) for(const targetSeconds of [120,150,180]) {
    const p=generateArrangement({genre:'gospel',bpm:tempo,targetSeconds,seed:'form'});
    assert.ok(p.duration>=120 && p.duration<=180);
    assert.equal(p.duration,patternDuration(p));
    assert.equal(p.sections.reduce((acc,s)=>acc+s.bars,0),p.bars);
    assert.deepEqual(p.sections.map(s=>s.name),['Intro','Verse 1','Hook 1','Verse 2','Bridge','Hook 2','Outro']);
    assert.deepEqual(p.tracks.map(x=>x.steps.length),Array(9).fill(p.bars*16));
    const kick=p.tracks.find(t=>t.id==='kick').steps;
    assert.equal(kick.slice(0,16).some(Boolean),false);
    const hook=p.sections.find(s=>s.name==='Hook 1').startBar*16;
    assert.equal(kick.slice(hook,hook+16).some(Boolean),true);
  }
});
test('retry learns an alternate groove and guarantees a new rhythmic output', () => {
  const p=generateArrangement({seed:'same',bpm:102,variant:'pocket'});
  const preferences=updatePreference({},p,-1);
  const q=retryPattern(p,{seed:'same',preferences});
  assert.notEqual(p.variant,q.variant);
  assert.notDeepEqual(structure(p),structure(q));
  assert.equal(p.bpm,q.bpm);
  assert.equal(p.duration,q.duration);
  assert.equal(q.retryCount,1);
});
test('blend tracks contributions from every selected source and new attempts honor negative feedback', () => {
  const patterns=genres.map(({id})=>generatePattern({genre:id,seed:id,variant:'pocket'}));
  const p=blendPatterns(patterns,{seed:'same'});
  assert.equal(p.sourceCount,patterns.length);
  assert.deepEqual([...new Set(p.sections.flatMap(s=>s.sources))].sort(),patterns.map((_,i)=>i));
  assert.equal(p.minorByBar.length,p.bars);
  assert.ok(p.tracks.find(t=>t.id==='guitar').steps.some(Boolean));
  const preferences=updatePreference({},p,-1);
  assert.ok(preferences.blend[p.blendVariant]<0);
  const q=retryPattern(p,{seed:'same',preferences,patterns});
  assert.equal(q.sourceCount,patterns.length);
  assert.notEqual(p.blendVariant,q.blendVariant);
  assert.notDeepEqual(structure(p),structure(q));
});
test('percussion fingerprint re-synthesizes onset hints without exposing the reference samples', () => {
  const sampleRate=8000,data=new Float32Array(sampleRate);
  for(let i=800;i<1280;i++) data[i]=.75*Math.sin(2*Math.PI*70*(i-800)/sampleRate);
  for(let i=4000;i<4380;i++) data[i]=.4*(i%2 ? 1 : -1);
  const a=analyzeAudio({sampleRate,numberOfChannels:1,getChannelData:()=>data});
  assert.ok(a.percussion.some(p=>p.kind==='kick'));
  assert.ok(a.percussion.some(p=>p.kind==='hat' || p.kind==='openhat'));
  const p=resynthesizePercussion(a,{bpm:120,bars:1});
  assert.ok(p.tracks.find(t=>t.id==='kick').steps.some(Boolean));
  assert.equal(p.tracks.some(t=>t.id==='keys'),false);
  assert.equal(Object.hasOwn(a,'audio'),false);
});
test('long playback does not schedule all Web Audio nodes up front and can start at a specific bar', () => {
  const p=generateArrangement({seed:'chunked'});
  const ctx=fakeContext();
  const concise=schedulePattern(ctx,p,{at:0,startBar:10,endBar:12});
  assert.equal(concise.duration,2*240/p.bpm);
  assert.ok(ctx.scheduled.every(at=>at<concise.duration+.1));
  concise.stop();
  const longCtx=fakeContext();
  const long=schedulePattern(longCtx,p,{at:0});
  assert.equal(long.duration,patternDuration(p));
  assert.ok(longCtx.scheduled.length<150 && longCtx.scheduled.every(at=>at<=1.025));
  long.stop();
});
test('long mono export uses multiple bounded offline chunks', async () => {
  const previousOffline=globalThis.OfflineAudioContext, previousBuffer=globalThis.AudioBuffer;
  const lengths=[];
  const makeBuffer=(channels,length)=>{
    const data=Array.from({length:channels},()=>new Float32Array(length));
    return {numberOfChannels:channels,length,getChannelData:i=>data[i]};
  };
  globalThis.AudioBuffer=function({numberOfChannels,length}){return makeBuffer(numberOfChannels,length);};
  globalThis.OfflineAudioContext=class {
    constructor(channels,length,sampleRate){Object.assign(this,fakeContext(),{channels,length,sampleRate});lengths.push(length);}
    startRendering(){const b=makeBuffer(this.channels,this.length);b.getChannelData(0).fill(.01);return b;}
  };
  try {
    const p=generateArrangement({targetSeconds:120,bpm:160});
    const rendered=await renderPattern(p,{sampleRate:8000,channels:1});
    assert.equal(rendered.numberOfChannels,1);
    assert.equal(rendered.length,Math.ceil((p.duration+.5)*8000));
    assert.ok(lengths.length>=8);
    assert.ok(Math.max(...lengths)<104000);
    assert.ok(rendered.getChannelData(0)[100000]>.009);
  } finally {globalThis.OfflineAudioContext=previousOffline;globalThis.AudioBuffer=previousBuffer;}
});
test('pitch hints describe a steady note and stay quiet for silence', () => {
  const sampleRate=16000,data=new Float32Array(sampleRate);
  for(let i=0;i<data.length;i++) data[i]=.6*Math.sin(2*Math.PI*220*i/sampleRate);
  const signal=x=>({sampleRate,numberOfChannels:1,getChannelData:()=>x});
  const hints=analyzeAudio(signal(data)).pitchHints;
  assert.ok(hints.length>2);
  assert.ok(hints.every(x=>x.midi===57&&Math.abs(x.frequency-220)<2&&x.confidence>.8));
  assert.deepEqual(analyzeAudio(signal(new Float32Array(sampleRate))).pitchHints,[]);
});
test('one source makes a long variation and selections larger than the bar count all contribute', () => {
  const p=generatePattern({genre:'gospel',bpm:80});
  const solo=blendPatterns([p],{targetSeconds:120,blendVariant:'fills'});
  assert.equal(solo.sourceCount,1);
  assert.ok(solo.duration>=120 && solo.sections.length>1);
  const patterns=Array.from({length:85},(_,i)=>generatePattern({genre:i%2?'gospel':'country',seed:i,bpm:80,bars:1}));
  const many=blendPatterns(patterns,{targetSeconds:120});
  assert.ok(many.bars<patterns.length);
  assert.equal(many.sourceCount,patterns.length);
  assert.equal(new Set(many.sections.flatMap(x=>x.sources)).size,patterns.length);
  const silenced=structuredClone(patterns);
  silenced[0].tracks.find(t=>t.id==='kick').steps.fill(0);
  const alternate=blendPatterns(silenced,{targetSeconds:120});
  assert.notDeepEqual(many.tracks.find(t=>t.id==='kick').steps,alternate.tracks.find(t=>t.id==='kick').steps);
});
test('reference remake uses a strong nearby low-note hint on a synthesized bass hit', () => {
  const options={genre:'hiphop',bpm:140,seed:'coarse-bass',targetSeconds:120,variant:'pocket'};
  const original=generateArrangement(options);
  const bass=original.tracks.find(t=>t.id==='bass');
  const step=bass.steps.findIndex(value=>value>.1);
  const pitch=((bass.notes[step]+2)%12+12)%12;
  const guided=generateArrangement({...options,referencePercussion:true,analysis:{pitchHints:[{at:step*15/140,midi:36+pitch,confidence:.94}]}});
  assert.equal(guided.tracks.find(t=>t.id==='bass').notes[step]%12,pitch);
  assert.equal(guided.bars,original.bars);
});

test('Chicago drill and bounce trap make different full songs with their own drum and bass pockets',()=>{
  const build=genre=>generateArrangement({genre,seed:'street',variant:'pocket',targetSeconds:150});
  const drill=build('drill'), bounce=build('bounce'), stock=build('hiphop');
  for(const p of [drill,bounce]) {
    assert.ok(patternDuration(p)>=120 && patternDuration(p)<=180);
    const snare=p.tracks.find(t=>t.id==='snare').steps;
    const kick=p.tracks.find(t=>t.id==='kick').steps;
    const bass=p.tracks.find(t=>t.id==='bass');
    assert.notDeepEqual(kick,stock.tracks.find(t=>t.id==='kick').steps);
    assert.ok(snare.some(Boolean));
    assert.ok(new Set(bass.notes.filter(Number.isFinite)).size>3);
    assert.ok(updatePreference({},p,1)[p.genre].pocket>0);
    assert.deepEqual(p,build(p.genre));
  }
  assert.notDeepEqual(drill.tracks.find(t=>t.id==='hat').steps,bounce.tracks.find(t=>t.id==='hat').steps);
});

import {extractPatternFeatures} from '../genesis-engine.mjs';

function audibleNotes(p,id,bar=0){
  const row=p.tracks.find(t=>t.id===id);
  return row.notes.slice(bar*16,(bar+1)*16).map((n,i)=>row.steps[bar*16+i]>0?n:null);
}
test('Random changes opening hits, motif pitches and scheduled notes even for fixed preferences', () => {
  const opts={genre:'drill',bpm:142,preferences:{drill:{pocket:1,sparse:-1}}};
  const takes=Array.from({length:12},(_,i)=>generateArrangement({...opts,seed:'random-'+i,variant:'pocket'}));
  assert.ok(new Set(takes.map(p=>JSON.stringify(audibleNotes(p,p.profile.lead)))).size>=10);
  assert.ok(new Set(takes.map(p=>p.tracks.find(t=>t.id==='hat').steps.slice(0,16).map(Boolean).join())).size>=3);
  const old=generateArrangement({...opts,seed:'duplicate',variant:'pocket'});
  const next=generateArrangement({...opts,seed:'duplicate',variant:'pocket',previous:old});
  assert.notDeepEqual(old.tracks.find(t=>t.id==='hat').steps.slice(0,16).map(Boolean),next.tracks.find(t=>t.id==='hat').steps.slice(0,16).map(Boolean));
  assert.notDeepEqual(audibleNotes(old,old.profile.lead),audibleNotes(next,next.profile.lead));
  const frequencies=(pattern)=>{
    const ctx=fakeContext();
    const recorded=[], actual=ctx.createOscillator;
    ctx.createOscillator=()=>{const osc=actual();osc.frequency.setValueAtTime=(hz)=>recorded.push(hz);return osc;};
    schedulePattern(ctx,pattern,{at:0,startBar:0,endBar:1}).stop();
    return recorded;
  };
  assert.notDeepEqual(frequencies(old),frequencies(next));
});

test('the same melodic phrase returns after a contrasting bridge, and scheduler plays chords', () => {
  const p=generateArrangement({genre:'gospel',seed:'song-form'});
  const hook=p.sections.find(x=>x.name==='Hook 1'), bridge=p.sections.find(x=>x.name==='Bridge'), returnHook=p.sections.find(x=>x.name==='Hook 2');
  assert.deepEqual([hook.motif,bridge.motif,returnHook.motif],['A','B','A′']);
  assert.deepEqual(audibleNotes(p,p.profile.lead,hook.startBar),audibleNotes(p,p.profile.lead,returnHook.startBar));
  assert.notDeepEqual(audibleNotes(p,p.profile.lead,bridge.startBar),audibleNotes(p,p.profile.lead,hook.startBar));
  const keys=p.tracks.find(x=>x.id==='keys'), chord=keys.chords[hook.startBar*16];
  assert.ok(chord.length>=3);
  const ctx=fakeContext(), recorded=[], actual=ctx.createOscillator;
  ctx.createOscillator=()=>{const osc=actual();osc.frequency.setValueAtTime=(hz,at)=>recorded.push([hz,at]);return osc;};
  schedulePattern(ctx,{...p,tracks:[keys]},{at:0,startBar:hook.startBar,endBar:hook.startBar+1}).stop();
  const first=recorded.filter(([,t])=>t===0).map(([hz])=>hz);
  assert.deepEqual(first,chord.map(n=>440*2**((n-69)/12)));
});

test('a blend retains different source fingerprints on the same bar and changes roles', () => {
  const drums=generateArrangement({genre:'drill',seed:'dirty-drums'});
  const strings=generateArrangement({genre:'country',seed:'clean-strings'});
  const f=extractPatternFeatures(drums);
  assert.ok(f.rhythms.kick.some(x=>x.probability>.5));
  assert.ok(f.contours.keys.some(x=>x.points.every(pt=>Number.isFinite(pt.interval))));
  const out=blendPatterns([drums,strings],{seed:'hybrid-voice'});
  assert.ok(out.sourceFeatures.every(x=>x.drumHits>0 && x.melodyHits>0));
  assert.ok(out.sourceRoles.some(x=>x.drum===0&&x.melody===1));
  assert.ok(out.sourceRoles.some(x=>x.drum===1&&x.melody===0));
  const kick=out.tracks.find(x=>x.id==='kick'), guitar=out.tracks.find(x=>x.id==='guitar');
  assert.ok(Array.from({length:out.bars},(_,i)=>i).some(bar=>
    kick.steps.slice(bar*16,(bar+1)*16).some((v,j)=>v>0&&kick.styles[bar*16+j]==='drill') &&
    guitar.steps.slice(bar*16,(bar+1)*16).some((v,j)=>v>0&&guitar.styles[bar*16+j]==='country')));
  const original=blendPatterns([drums],{seed:'hybrid-voice'});
  assert.notDeepEqual(out.tracks.find(x=>x.id==='guitar').steps,original.tracks.find(x=>x.id==='guitar').steps);
});

import { drumBlueprints, blueprintFamilies, generateDrumBlueprint, generateFromRhythmSheet, readRhythmSheet, rhythmFingerprint } from '../genesis-engine.mjs';
const sparseSheet={
  format:'movaeriah-rhythm-sheet',version:1,title:'Synthetic test only',bpm:89.25,bars:2,meter:[4,4],
  sections:[{name:'Call',startBar:0,bars:1},{name:'Answer',startBar:1,bars:1}],
  stops:[{startStep:12,steps:4},{startStep:28,steps:3}],
  events:[{track:'kick',step:0,velocity:.86},{track:'snare',step:5,velocity:.72,roll:2},
    {track:'hat',step:9,velocity:.53},{track:'kick',step:16,velocity:.69},{track:'snare',step:25,velocity:.91},
    {track:'openHat',step:26,velocity:.57},{track:'clap',step:31,velocity:.45}]
};

test('50 public blueprints all have unique audible opening grooves, snare fills, and stops with no pitched rows',()=>{
  assert.equal(drumBlueprints.length,50);
  assert.equal(blueprintFamilies.length,10);
  const masks=new Set();
  for(const item of drumBlueprints){
    const p=generateDrumBlueprint({id:item.id,seed:'same'});
    assert.equal(p.blueprintId,item.id);
    assert.equal(p.bpm,item.bpm);
    assert.deepEqual(p.tracks.map(t=>t.id),['kick','snare','clap','hat','openhat']);
    masks.add(p.tracks.map(t=>t.steps.slice(0,16).map(Boolean).join('')).join('/'));
    assert.ok(p.stops.length>=2);
    for(const {startStep,steps} of p.stops) assert.ok(p.tracks.every(t=>t.steps.slice(startStep,startStep+steps).every(x=>x===0)));
    const snare=p.tracks.find(t=>t.id==='snare');
    assert.ok(p.sections.some(s=>snare.steps.slice((s.startBar+s.bars-1)*16+12,(s.startBar+s.bars)*16).filter(Boolean).length>=3));
  }
  assert.equal(masks.size,50);
});
test('catalog Random switches blueprint and keeps requested tempo family',()=>{
  const p=generateDrumBlueprint({family:'half',seed:'repeat'});
  const q=generateDrumBlueprint({family:'half',seed:'repeat',previous:p});
  assert.equal(p.blueprint.family,'half');
  assert.equal(q.blueprint.family,'half');
  assert.notEqual(p.blueprintId,q.blueprintId);
  assert.notDeepEqual(structure(p),structure(q));
});
test('private sheet serializes, exact retains notes/grid/tempo/sections, and variant preserves landmarks',()=>{
  const sheet=readRhythmSheet(JSON.stringify(sparseSheet));
  assert.deepEqual(readRhythmSheet(JSON.stringify(sheet)),sheet);
  const exact=generateFromRhythmSheet(sheet,{mode:'exact',bpm:166,targetSeconds:180});
  assert.equal(exact.bpm,89.25);
  assert.equal(exact.bars,2);
  assert.deepEqual(exact.sections,sparseSheet.sections);
  assert.deepEqual(exact.stops,sparseSheet.stops);
  for(const row of exact.tracks){
    const expected=sheet.events.filter(e=>e.track===row.id).map(e=>[e.step,e.velocity,e.roll]);
    assert.deepEqual(row.steps.flatMap((v,i)=>v?[[i,v,row.rolls[i]]]:[]),expected);
  }
  assert.deepEqual(rhythmFingerprint(sheet).stopBars,[0,1]);
  const variant=generateFromRhythmSheet(sheet,{mode:'variant',seed:'variant'});
  assert.notDeepEqual(structure(exact),structure(variant));
  for(const step of [5,25]) assert.ok(variant.tracks.find(t=>t.id==='snare').steps[step]>0);
  assert.deepEqual(variant.stops,exact.stops);
  const other=generateFromRhythmSheet(sheet,{mode:'variant',seed:'variant',previous:variant});
  assert.notDeepEqual(structure(other),structure(variant));
});
test('literal replay schedules snare roll subdivisions and suppresses notes inside stops',()=>{
  const p=generateFromRhythmSheet(sparseSheet,{mode:'exact'});
  const snare=p.tracks.find(t=>t.id==='snare'), ctx=fakeContext();
  snare.steps[13]=.92;
  schedulePattern(ctx,{...p,tracks:[snare]},{at:0,startBar:0,endBar:1}).stop();
  assert.equal(ctx.scheduled.length,6);
  const step=15/p.bpm;
  for(let i=0;i<3;i++) assert.ok(Math.abs(ctx.scheduled[i*2]-(5+i/3)*step)<1e-8);
});
test('dense-grid input works, but invalid version, length, event ranges and oversized meters fail',()=>{
  const lane=Array(16).fill(0);lane[4]=.5;
  const dense={format:'movaeriah-rhythm-sheet',version:1,bpm:83,barCount:2,bars:[
    {index:0,section:'Phrase',snare:lane},{index:1,section:'Stop',stop:true}
  ]};
  const sheet=readRhythmSheet(dense);
  assert.deepEqual(sheet.events,[{track:'snare',step:4,velocity:.5,roll:0}]);
  assert.deepEqual(sheet.stops,[{startStep:16,steps:16}]);
  assert.throws(()=>readRhythmSheet({...sparseSheet,version:2}),/version/);
  assert.throws(()=>readRhythmSheet({...sparseSheet,bars:161}),/between/);
  assert.throws(()=>readRhythmSheet({...sparseSheet,meter:[3,4]}),/4\/4/);
  assert.throws(()=>readRhythmSheet({...sparseSheet,events:[{track:'snare',step:32,velocity:.8}]}),/invalid/);
});

test('drum blueprint feedback tracks the specific opening blueprint', async () => {
  const {generateDrumBlueprint}=await import('../genesis-engine.mjs');
  const p=generateDrumBlueprint({seed:'ui-feedback'});
  const q=updatePreference({},p,-1);
  assert.ok(q['Drum blueprints'][p.blueprintId]<0);
});

import { composeFromRoot, describeRoot, rootComposerStyles, rhythmSheetFromAnalysis } from '../genesis-engine.mjs';
test('root score uses original tempo, snare attacks and stops across a full A/B/return arrangement',()=>{
  const ref={type:'sheet',id:'anchor-A',title:'Private A',data:sparseSheet};
  const score=describeRoot(ref);
  assert.equal(score.kind,'sheet');
  assert.equal(score.id,'anchor-A');
  assert.equal(score.tempo,89.25);
  assert.deepEqual(score.features.strongSteps,[5,9]);
  assert.equal(score.features.stops.length,2);
  const p=composeFromRoot(ref,{style:'drill',seed:'same',targetSeconds:150,include808:false});
  assert.ok(p.duration>=120&&p.duration<=180);
  assert.equal(p.bpm,89.25);
  assert.equal(p.root.signature,score.signature);
  assert.equal(p.root.id,'anchor-A');
  assert.deepEqual(p.sections.filter(s=>s.name.includes('Hook')).map(s=>s.motif),['A','B','A′']);
  assert.equal(p.tracks.some(t=>['keys','guitar','sax','bass'].includes(t.id)),false);
  const snare=p.tracks.find(t=>t.id==='snare');
  const rootSnares=bar=>snare.steps.slice(bar*16,bar*16+16).flatMap((v,i)=>v>0&&snare.sourceIndices[bar*16+i]===0?[i]:[]);
  const hook=p.sections.find(s=>s.name==='Hook 1');
  const returned=p.sections.find(s=>s.name==='Hook Return');
  assert.deepEqual(rootSnares(0),[5]);
  assert.deepEqual(rootSnares(hook.startBar),rootSnares(returned.startBar));
  assert.ok(p.stops.some(s=>s.startStep===12&&s.steps===4));
  assert.ok(p.preservedAnchors>10&&p.preservedStops>10);
  const alt=composeFromRoot(ref,{style:'drill',seed:'same',targetSeconds:150,include808:false,previous:p});
  assert.notDeepEqual(structure(p),structure(alt));
  assert.deepEqual(p.stops,alt.stops);
});
test('Chicago, Trap and combined score palettes move different masks and produce different scheduled drum events',()=>{
  assert.deepEqual(rootComposerStyles.map(s=>s.id),['drill','trap','fusion']);
  const variants=rootComposerStyles.map(({id})=>composeFromRoot(sparseSheet,{style:id,seed:'same',targetSeconds:150}));
  assert.equal(new Set(variants.map(p=>JSON.stringify(structure(p)))).size,3);
  const hits=variants.map(p=>{
    const section=p.sections.find(s=>s.name==='Hook 1'), ctx=fakeContext();
    schedulePattern(ctx,p,{at:0,startBar:section.startBar,endBar:section.startBar+1}).stop();
    return JSON.stringify(ctx.scheduled);
  });
  assert.equal(new Set(hits).size,3);
  assert.ok(variants[0].tracks.find(t=>t.id==='bass').slides.some(Boolean));
  assert.ok(variants[2].tracks.some(t=>t.styles.includes('drill')&&t.styles.includes('hiphop')));
});
test('multiple roots all audibly contribute and saved root retains private ancestry',()=>{
  const donorA={...sparseSheet,title:'Donor A',bpm:83,events:[{track:'kick',step:2,velocity:.95},{track:'snare',step:6,velocity:.91},{track:'hat',step:21,velocity:.76}]};
  const donorB={...sparseSheet,title:'Donor B',bpm:127,events:[{track:'clap',step:3,velocity:.93},{track:'hat',step:18,velocity:.93},{track:'kick',step:22,velocity:.88}]};
  const roots=[sparseSheet,donorA,donorB].map((data,i)=>({type:'sheet',id:`source-${i}`,title:data.title,data}));
  const p=composeFromRoot(roots,{style:'fusion',seed:'all'});
  assert.equal(p.bpm,89.25);
  assert.deepEqual(p.roots.map(r=>r.id),['source-0','source-1','source-2']);
  assert.ok(p.roots.every(r=>r.contributedHits>0));
  assert.ok(p.sections.some(s=>s.motif==='B'&&s.sourceRootIds.length===3));
  assert.ok(p.tracks.some(t=>t.steps.some((v,i)=>v>0&&t.sourceIndices[i]===1)));
  assert.ok(p.tracks.some(t=>t.steps.some((v,i)=>v>0&&t.sourceIndices[i]===2)));
  const chained=composeFromRoot({type:'pattern',id:'take-3',title:'My third take',data:p},{style:'trap',seed:'again'});
  assert.deepEqual(chained.root.ancestry.map(r=>r.id),['source-0','source-1','source-2']);
  assert.equal(chained.root.id,'take-3');
  assert.equal(chained.root.kind,'pattern');
  assert.equal(chained.root.tempo,89.25);
});
test('browser percussion hypotheses can become a round-trippable private rhythm sheet',()=>{
  const result=rhythmSheetFromAnalysis({bpm:120,confidence:.62,duration:2,
    percussion:[{at:0,kind:'kick',strength:.9},{at:.50,kind:'snare',strength:.8},{at:.76,kind:'hat',strength:.63}],
    pauses:[{start:1,end:1.65}]},{title:'Local sketch'});
  assert.equal(result.title,'Local sketch');
  assert.deepEqual(result.events.map(x=>[x.track,x.step]),[['kick',0],['snare',4],['hat',6]]);
  assert.deepEqual(result.stops,[{startStep:8,steps:5}]);
  assert.deepEqual(readRhythmSheet(JSON.stringify(result)),result);
  assert.equal(composeFromRoot(result).root.id,describeRoot(result).id);
});

import { composerDirections, composerInstruments, approveArrangement } from '../genesis-engine.mjs';
const enabled=composerInstruments.map(x=>x.id);
test('three roots times three directions produce nine distinguishable harmonized scores',()=>{
  const roots=[{bpm:89,tonic:6,snare:5},{bpm:83,tonic:2,snare:7},{bpm:78,tonic:1,snare:9}].map(({bpm,tonic,snare},i)=>({
    type:'sheet',tonic,id:`test-root-${i}`,data:{...sparseSheet,bpm,title:`Synthetic guide ${i}`,events:[
      {track:'kick',step:0,velocity:.8},{track:'snare',step:snare,velocity:.9},
      {track:'hat',step:10,velocity:.51},{track:'snare',step:16+snare,velocity:.79}
    ]}
  }));
  const candidates=roots.flatMap(root=>composerDirections.map(({id})=>composeFromRoot(root,{direction:id,seed:'shared seed',instruments:enabled})));
  assert.equal(candidates.length,9);
  const masks=new Set();
  for(const p of candidates){
    assert.ok(p.qa.approved,p.qa.issues.join(' '));
    assert.deepEqual(p.checkedInstruments,enabled);
    assert.equal(p.harmony.key.tonic,roots.find(x=>x.id===p.root.id).tonic);
    assert.deepEqual(approveArrangement(p),p.qa);
    const midi=p.tracks.flatMap(t=>t.notes.slice(0,32).flatMap((n,i)=>t.steps[i]>0?[`${t.id}:${i}:${n}`]:[]));
    masks.add(midi.join('|'));
  }
  assert.equal(masks.size,9);
  for(let i=0;i<3;i++) {
    const siblings=candidates.slice(i*3,i*3+3);
    assert.equal(new Set(siblings.map(t=>t.sections.map(s=>s.bars).join())).size,3);
    assert.equal(new Set(siblings.map(t=>t.harmony.key.mode)).size,3);
    assert.equal(new Set(siblings.map(t=>t.tracks.find(t=>t.id==='hat').steps.map(Boolean).join())).size,3);
  }
});
test('selected-only tracks produce synth calls, including a pedal-tone pad and piano-only re-root',()=>{
  const root={type:'sheet',tonic:6,data:sparseSheet};
  const p=composeFromRoot(root,{instruments:['piano','pluck','pad'],direction:'cinematic',seed:'same'});
  assert.deepEqual(p.tracks.map(t=>t.id),['piano','pluck','pad']);
  assert.equal(p.qa.approved,true);
  const realPitches=track=>{
    const ctx=fakeContext(), touched=[], osc=ctx.createOscillator;
    ctx.createOscillator=()=>{const node=osc();node.frequency.setValueAtTime=hz=>touched.push(hz);return node;};
    const hook=p.sections.find(s=>s.name==='Hook 1').startBar;
    schedulePattern(ctx,{...p,tracks:[track]},{at:0,startBar:hook,endBar:hook+2}).stop();
    return touched;
  };
  for(const row of p.tracks)assert.ok(realPitches(row).filter(Boolean).length>3);
  const solo=composeFromRoot(root,{instruments:['piano'],direction:'melodic',seed:'same'});
  assert.deepEqual(solo.tracks.map(t=>t.id),['piano']);
  assert.equal(solo.qa.approved,true);
  const reroot=composeFromRoot({type:'pattern',id:'my piano',data:solo},{instruments:['pad'],direction:'pocket'});
  assert.equal(reroot.root.features.rhythmFromMelody,true);
  assert.deepEqual(reroot.tracks.map(t=>t.id),['pad']);
  assert.equal(reroot.qa.approved,true);
  assert.throws(()=>composeFromRoot(root,{instruments:[]}),/Select at least one instrument/);
});
test('quality pass checks wrong notes and prevents accidental overlapping lead voices',()=>{
  const p=composeFromRoot(sparseSheet,{direction:'melodic',instruments:['sax','guitar','pluck','pad','piano']});
  assert.equal(p.qa.approved,true);
  const [first,second]=p.tracks.filter(t=>['sax','pluck'].includes(t.id));
  const index=first.steps.findIndex(Boolean);
  const offKey=Array.from({length:12},(_,i)=>i).find(i=>!p.harmony.key.allowed.includes(i));
  second.notes[index]=offKey+72;second.steps[index]=.8;second.roles[index]='lead';
  const qa=approveArrangement(p);
  assert.equal(qa.approved,false);
  assert.ok(!qa.checks.find(x=>x.id==='shared-key').pass);
  assert.ok(!qa.checks.find(x=>x.id==='melody-space').pass);
});
test('removing a channel does not change the main percussion recipe or leave a muted placeholder',()=>{
  const opts={direction:'pocket',seed:'same'};
  const band=composeFromRoot(sparseSheet,{...opts,instruments:['kick','snare','piano','pad']});
  const smaller=composeFromRoot(sparseSheet,{...opts,instruments:['kick','snare','pad']});
  assert.equal(smaller.tracks.some(t=>t.id==='piano'),false);
  assert.deepEqual(band.tracks.find(t=>t.id==='kick'),smaller.tracks.find(t=>t.id==='kick'));
  assert.deepEqual(band.tracks.find(t=>t.id==='snare'),smaller.tracks.find(t=>t.id==='snare'));
  assert.equal(smaller.qa.approved,true);
});

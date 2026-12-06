export const genres = [
  {id:'hiphop',label:'Hip-Hop / Trap',bpm:142},
  {id:'drill',label:'Chicago Drill',bpm:144},
  {id:'bounce',label:'Bounce Trap',bpm:152},
  {id:'gospel',label:'Gospel Trap',bpm:132},
  {id:'rnb',label:'R&B',bpm:94},
  {id:'country',label:'Country',bpm:108}
];
export const instruments = [
  {id:'kick',label:'Kick'}, {id:'snare',label:'Snare'}, {id:'clap',label:'Clap'},
  {id:'hat',label:'Closed Hi-Hat'}, {id:'openhat',label:'Open Hi-Hat'},
  {id:'bass',label:'808 / Bass'}, {id:'keys',label:'Keys'}, {id:'sax',label:'Sax'},
  {id:'guitar',label:'Plucked Guitar'}
];

const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
const finite = (x, fallback) => Number.isFinite(Number(x)) ? Number(x) : fallback;
function randomFrom(seed) {
  let v = 2166136261;
  for (const c of String(seed)) v = Math.imul(v ^ c.charCodeAt(0), 16777619);
  return () => {
    v |= 0; v = v + 0x6d2b79f5 | 0;
    let t = Math.imul(v ^ v >>> 15, 1 | v);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

const grooves = {
  hiphop: {kick:[0,6,10,14], snare:[8], clap:[8], hat:[0,2,4,6,8,10,12,14], openhat:[7], bass:[0,6,10,14], keys:[0,8], sax:[11,14], roots:[36,36,44,43], minor:true},
  drill: {kick:[0,5,11,14], snare:[8], clap:[15], hat:[0,2,6,7,10,13,15], openhat:[11], bass:[0,5,11,14], keys:[0,6,12], roots:[37,37,40,38], minor:true},
  bounce: {kick:[0,3,7,10,13], snare:[8,12], clap:[4,12], hat:[0,2,4,6,8,9,12,14,15], openhat:[3,11], bass:[0,3,7,10,13], keys:[0,3,10,14], guitar:[7,12], roots:[41,41,44,46], minor:true},
  gospel: {kick:[0,5,10,13], snare:[8], clap:[8,15], hat:[0,2,4,6,8,10,12,14], openhat:[7,15], bass:[0,5,10,13], keys:[0,4,8,12], sax:[6,14], roots:[36,41,45,43]},
  rnb: {kick:[0,7,10], snare:[4,12], clap:[12], hat:[0,2,5,8,10,13], openhat:[15], bass:[0,7,10], keys:[0,6,11], sax:[11,14], roots:[33,38,43,40], minor:true},
  country: {kick:[0,8], snare:[4,12], hat:[0,2,4,6,8,10,12,14], bass:[0,8], keys:[0,8], guitar:[0,2,4,6,8,10,12,14], roots:[43,48,43,50]}
};
const variants = ['pocket','busy','sparse','fills'];
function validVariant(x) { return variants.includes(x); }
export function updatePreference(preferences, pattern, reward) {
  const action=pattern?.variant==='blend'?pattern.blendVariant:pattern?.variant;
  const key=pattern?.variant==='blend'?'blend':pattern?.genre;
  if (!(key==='blend'||Object.hasOwn(grooves,key)) || !validVariant(action)) return {...preferences};
  const state = {...(preferences?.[key] || {})};
  const current = clamp(finite(state[action],0),-1,1);
  // Every rating ends the state: Q(s,a) <- Q(s,a) + alpha * (reward - Q(s,a)).
  state[action] = current + 0.35*(clamp(finite(reward,0),-1,1)-current);
  return {...preferences,[key]:state};
}
export function generatePattern({genre='hiphop', bpm, seed='genesis-01', analysis, preferences, bars=4, variant} = {}) {
  if (!Object.hasOwn(grooves,genre)) genre = 'hiphop';
  const info = genres.find(x=>x.id===genre);
  const g = grooves[genre];
  const rng = randomFrom(seed);
  const learned = preferences?.[genre] || {};
  const best = variants.slice().sort((a,b)=>finite(learned[b],0)-finite(learned[a],0))[0];
  variant = validVariant(variant) ? variant : Object.keys(learned).length && rng() < .72 ? best : variants[Math.floor(rng()*variants.length)];
  bpm = Math.round(clamp(finite(bpm ?? (analysis?.confidence >= .28 ? analysis.bpm : undefined),info.bpm),55,200));
  bars = Math.round(clamp(finite(bars,4),1,8));
  const stepSeconds = 15/bpm;
  const swing = genre === 'rnb' ? .19 : genre === 'country' ? .07 : genre==='bounce' ? .10 : genre==='drill' ? .02 : .03;
  const street = genre==='drill' || genre==='bounce';
  const rootShift = street ? [-2,0,2,3][Math.floor(randomFrom(String(seed).split('/')[0]+':root')()*4)] : 0;
  const pauseFractions = new Set((Array.isArray(analysis?.pauses) ? analysis.pauses : [])
    .filter(p=>Number.isFinite(p?.start) && p.end-p.start>=.16)
    .map(p=>Math.round(p.start/stepSeconds)).filter(i=>i>=0 && i<bars*16));
  const tracks = instruments.map(({id,label})=>{
    const steps = Array(bars*16).fill(0), notes = Array(bars*16).fill(null);
    for (let bar=0;bar<bars;bar++) {
      let hits = [...(g[id] || [])];
      if (variant==='busy') {
        if (id==='hat') hits.push(3,11,15);
        if (id==='kick' && genre!=='country') hits.push(12);
      }
      if (variant==='sparse' && ['hat','sax','clap'].includes(id)) hits=hits.filter((_,i)=>i%2===0);
      if (variant==='fills' && bar%2===1) {
        if (id==='hat') hits.push(13,15);
        if (id==='snare') hits.push(13,15);
      }
      if (street && bar%2) {
        if (id==='kick' || id==='bass') hits=hits.map(x=>x===g.kick[1] ? x+1 : x);
        if (id==='snare' && genre==='drill' && variant!=='sparse') hits.push(15);
        if (id==='hat' && genre==='bounce' && variant==='pocket') hits.push(11,13);
      }
      for (const hit of new Set(hits)) {
        const index=bar*16+hit;
        steps[index]=.47+.41*rng();
        const root=g.roots[bar%g.roots.length]+rootShift;
        if (id==='bass') notes[index]=root + (genre==='drill' ? (hit===14 ? -5 : hit===11 ? 7 : 0) : genre==='bounce' && hit===13 ? 12 : hit===14 && variant==='busy' ? 12 : 0);
        if (id==='keys' || id==='guitar') notes[index]=root+12+(genre==='drill' ? (hit===12 ? 12 : hit===6 ? 3 : 0) : genre==='bounce' ? (hit===14 ? 15 : hit===10 ? 7 : 0) : hit%3===1 ? 7 : 0);
        if (id==='sax') notes[index]=root+24+[0,g.minor?3:4,7,12][Math.floor(rng()*4)];
      }
    }
    for (const index of pauseFractions) {
      if (id==='snare' || id==='hat') {
        for (const d of id==='snare' ? [0,2] : [0,1,2,3]) {
          if (index+d<steps.length) steps[index+d]=d===0?.94:.55;
        }
      }
      if ((id==='bass' || id==='keys') && index+1<steps.length) steps[index+1]=0;
    }
    return {id,label,steps,notes};
  });
  return {genre,bpm,bars,seed,variant,swing,minor:Boolean(g.minor),tracks};
}

// A finished beat is stored as an editable arrangement, not an audio loop repeated at export.
export const MAX_ARRANGEMENT_BARS=160;
const sectionForm=[
  {name:'Intro',weight:4,variant:'sparse'},
  {name:'Verse 1',weight:12},
  {name:'Hook 1',weight:8,variant:'busy'},
  {name:'Verse 2',weight:12},
  {name:'Bridge',weight:6,variant:'sparse'},
  {name:'Hook 2',weight:10,variant:'busy'},
  {name:'Outro',weight:4,variant:'sparse'},
];
export const patternDuration = pattern => {
  const {bpm,bars} = checkPattern(pattern);
  return bars*240/bpm;
};
function sectionLayout(bars) {
  const total=sectionForm.reduce((sum,x)=>sum+x.weight,0);
  let offset=0, weight=0;
  return sectionForm.map((section,index)=>{
    weight+=section.weight;
    const end=index===sectionForm.length-1?bars:Math.round(weight*bars/total);
    const item={...section,startBar:offset,bars:end-offset};
    offset=end;
    return item;
  }).filter(x=>x.bars>0);
}
function timeBars(bpm,targetSeconds) {
  return clamp(Math.round(clamp(finite(targetSeconds,150),120,180)*bpm/240),
    Math.ceil(120*bpm/240), Math.floor(180*bpm/240));
}
function arrangementFrom(base,bars,sections,tracks,extra={}) {
  return {...base,bars,sections,tracks,duration:bars*240/base.bpm,...extra};
}
function emptyTracks(bars, rows=instruments) {
  return rows.map(({id,label})=>({id,label,steps:Array(bars*16).fill(0),notes:Array(bars*16).fill(null)}));
}
function phraseTiming(analysis, offset, windowSeconds) {
  if(!analysis) return undefined;
  const local = { ...analysis, pauses: [] };
  for(const p of analysis.pauses||[]) {
    if(Number.isFinite(p.start) && p.start>=offset && p.start<offset+windowSeconds) local.pauses.push({start:p.start-offset,end:p.end-offset});
  }
  return local;
}
function sectionDynamics(id,name,localBar,sectionBars,step,velocity) {
  if(!velocity) return 0;
  if (name==='Intro') {
    if (localBar<sectionBars*.5 && ['bass','kick','snare','clap','openhat'].includes(id)) return 0;
    return velocity*(localBar<sectionBars*.5?.60:.81);
  }
  if (name==='Bridge') {
    if (['kick','snare','clap','bass'].includes(id) && (localBar<2 || step%8!==0)) return 0;
    return velocity*.72;
  }
  if (name==='Outro') {
    if (localBar>=sectionBars*.5 && ['bass','kick','snare','clap'].includes(id)) return 0;
    return velocity*(.78-.43*localBar/Math.max(1,sectionBars));
  }
  if (name.startsWith('Verse')) {
    if (['sax','clap','openhat'].includes(id) && localBar%4!==3) return 0;
    return velocity*.90;
  }
  return velocity;
}
function copyStep(target,from,sourceIndex,toIndex,velocity) {
  target.steps[toIndex]=velocity;
  target.notes[toIndex]=from.notes?.[sourceIndex] ?? null;
}
function normalizeChoice(previous, genre, seed, preferences) {
  const learned=preferences?.[genre]||{};
  const options=variants.filter(x=>x!==previous?.variant);
  const random=randomFrom(seed+':choice');
  if(Object.keys(learned).length && random()<.8) {
    return options.reduce((best,x)=>finite(learned[x],0)>finite(learned[best],0)?x:best);
  }
  return options[Math.floor(random()*options.length)];
}
function applyReferencePercussion(output, analysis, offset, range, {avoidMainMelody=false}={}) {
  if(!analysis?.percussion?.length) return;
  const {bpm,bars,tracks}=output, step=15/bpm;
  for(const marker of analysis.percussion) {
    const elapsed=marker.at-offset;
    if(elapsed<0 || elapsed>=range) continue;
    const i=Math.round(elapsed/step)+Math.round(offset/step);
    if(i<0 || i>=bars*16 || (avoidMainMelody && i%4===0)) continue;
    const track=tracks.find(t=>t.id===marker.kind);
    if(track) track.steps[i]=Math.max(track.steps[i],clamp(finite(marker.strength,.5)*.65,.21,.66));
  }
}
// Lay a few strong low-note hints onto the synthesized bass line. This is a
// coarse reference guide, not a pitch track from any isolated instrument.
function applyReferenceBass(output, analysis) {
  const bass=output.tracks.find(track=>track.id==='bass');
  if(!bass || !analysis?.pitchHints?.length) return;
  const stepSeconds=15/output.bpm;
  const chosen=new Map();
  for(const hint of analysis.pitchHints) {
    if(!Number.isFinite(hint.at) || hint.at<0 || !Number.isFinite(hint.midi) || hint.midi>59 || hint.confidence<.86) continue;
    const raw=Math.round(hint.at/stepSeconds);
    let step=-1;
    for(const i of [raw,raw-1,raw+1]) if(bass.steps[i]>.1) { step=i; break; }
    if(step<0)continue;
    const beat=Math.floor(step/4);
    if(!chosen.has(beat) || hint.confidence>chosen.get(beat).confidence) chosen.set(beat,{...hint,step});
  }
  for(const {step,midi} of chosen.values()) {
    const current=bass.notes[step] ?? 36;
    const nearest=midi+12*Math.round((current-midi)/12);
    bass.notes[step]=clamp(nearest,26,55);
  }
}
export function generateArrangement({genre='hiphop',bpm,seed='genesis-arrangement',analysis,preferences,targetSeconds=150,variant,previous,referencePercussion=false}={}) {
  if(!Object.hasOwn(grooves,genre)) genre='hiphop';
  if(previous && (!validVariant(variant)||variant===previous.variant)) variant=normalizeChoice(previous,genre,seed,preferences);
  const base=generatePattern({genre,bpm,seed,analysis,preferences,variant});
  const bars=timeBars(base.bpm,targetSeconds);
  const sections=sectionLayout(bars);
  const tracks=emptyTracks(bars);
  const output=arrangementFrom(base,bars,sections,tracks,{referenceGuided:Boolean(analysis),referencePercussion:Boolean(referencePercussion)});
  const barSeconds=240/base.bpm;
  for(const section of sections) {
    for(let progress=0;progress<section.bars;progress+=4) {
      const absolute=section.startBar+progress;
      const chunkBars=Math.min(4,section.bars-progress);
      const chosenVariant=section.variant || base.variant;
      const phrase=generatePattern({genre,bpm:base.bpm,seed:`${seed}/${section.name}/${Math.floor(progress/4)}`,analysis:phraseTiming(analysis,absolute*barSeconds,chunkBars*barSeconds),bars:chunkBars,variant:chosenVariant});
      for(let j=0;j<tracks.length;j++) {
        const target=tracks[j], from=phrase.tracks[j];
        for(let i=0;i<from.steps.length;i++) {
          const localBar=progress+Math.floor(i/16);
          let level=sectionDynamics(target.id,section.name,localBar,section.bars,i%16,from.steps[i]);
          if(localBar===section.bars-1 && (target.id==='snare'||target.id==='hat') && [13,15].includes(i%16) && section.name!=='Outro') level=Math.max(level,.59);
          copyStep(target,from,i,absolute*16+i,level);
        }
      }
      if(referencePercussion) applyReferencePercussion(output,analysis,absolute*barSeconds,chunkBars*barSeconds,{avoidMainMelody:true});
    }
  }
  if(referencePercussion) applyReferenceBass(output,analysis);
  if(previous) makeDistinct(output,previous);
  return output;
}
function makeDistinct(output, previous) {
  const sameShape=output.bpm===previous?.bpm && output.bars===previous?.bars &&
    output.tracks.every(t=>{
      const before=previous.tracks?.find(x=>x.id===t.id);
      return !before || t.steps.every((v,i)=>Boolean(v)===Boolean(before.steps[i]) && (!v || t.notes?.[i]===before.notes?.[i]));
    });
  if(sameShape) {
    const hat=output.tracks.find(t=>t.id==='hat');
    if(hat) {
      const i=Math.min(hat.steps.length-1,output.sections?.[1]?.startBar*16+3 || 3);
      hat.steps[i]=hat.steps[i]?0:.76;
    }
  }
}
export function retryPattern(previous,options={}) {
  if(!previous?.tracks?.length) throw new TypeError('A prior pattern is required for a retry.');
  const seed=options.seed ?? `${previous.seed}/retry/${(previous.retryCount||0)+1}`;
  const genre=options.genre ?? previous.genre;
  const variant=normalizeChoice(previous, genre, seed, options.preferences);
  const hints={...options,genre,seed,variant,previous,bpm:options.bpm ?? ((options.analysis?.confidence >= .28 && options.analysis.bpm != null) ? undefined : previous.bpm)};
  let next;
  if(previous.variant==='blend' && Array.isArray(options.patterns) && options.patterns.length) {
    next=blendPatterns(options.patterns,{...options,seed,previous,targetSeconds:options.targetSeconds??patternDuration(previous)});
  } else if(previous.sections?.length || options.targetSeconds) {
    next=generateArrangement({...hints,targetSeconds:options.targetSeconds??patternDuration(previous)});
  } else {
    next=generatePattern({...hints,bars: options.bars ?? previous.bars});
    makeDistinct(next,previous);
  }
  return {...next,retryCount:(previous.retryCount||0)+1};
}
export function blendPatterns(patterns,{seed='genesis-blend',bpm,targetSeconds=150,previous,preferences,blendVariant}={}) {
  if(!Array.isArray(patterns)||!patterns.length) throw new TypeError('Select at least one pattern to arrange.');
  const valid=patterns.map(p=>({pattern:p,...checkPattern(p)}));
  const first=valid[0].pattern;
  bpm=Math.round(clamp(finite(bpm ?? valid.reduce((sum,p)=>sum+p.bpm,0)/valid.length,first.bpm),55,200));
  const bars=timeBars(bpm,targetSeconds);
  const tracks=emptyTracks(bars);
  const rng=randomFrom(seed);
  const phase=Math.floor(rng()*valid.length);
  if(!validVariant(blendVariant)||blendVariant===previous?.blendVariant) blendVariant=normalizeChoice({variant:previous?.blendVariant},'blend',seed,preferences);
  const sections=sectionLayout(bars).map(x=>({...x,sources:[]}));
  const added=new Set(), minorByBar=[];
  // When the queue is larger than the arrangement, group by bar and combine
  // every member's rhythmic votes. Harmonic notes remain from one source per
  // bar, so samples in unrelated keys don't play on top of one another.
  const overflow=valid.length>bars ? Array.from({length:bars},()=>[]) : null;
  if(overflow) for(let i=0;i<valid.length;i++) overflow[i%bars].push((i+phase)%valid.length);
  for(let bar=0;bar<bars;bar++) {
    const section=sections.find(x=>bar>=x.startBar && bar<x.startBar+x.bars);
    const primaryGroup=overflow?.[bar];
    const mainIndex=primaryGroup?.[0] ?? (bar+phase)%valid.length;
    const secondaryIndex=primaryGroup?.[1] ?? (mainIndex+1+(section.startBar%Math.max(1,valid.length-1)))%valid.length;
    const primary=valid[mainIndex], secondary=valid[secondaryIndex];
    const parentBar=Math.floor(bar/valid.length)%primary.bars;
    minorByBar.push(primary.pattern.minorByBar?.[parentBar] ?? Boolean(primary.pattern.minor));
    // Each bar gets a single harmonic source; alternating drum sources avoids stacking unrelated keys.
    for(const id of (primaryGroup||[mainIndex,secondaryIndex])) {
      if (!section.sources.includes(id)) section.sources.push(id);
      added.add(id);
    }
    for(const target of tracks) {
      const harmonic=['bass','keys','sax','guitar'].includes(target.id);
      const main=primary.pattern.tracks.find(x=>x.id===target.id);
      const alt=secondary.pattern.tracks.find(x=>x.id===target.id);
      const sourceBar=(p, t)=>Math.floor(bar/valid.length)%Math.max(1,Math.min(p.bars,Math.floor((t?.steps?.length || 0)/16)));
      const mainBase=sourceBar(primary,main)*16, altBase=sourceBar(secondary,alt)*16;
      const votes=primaryGroup?.map(p=>{
        const item=valid[p], row=item.pattern.tracks.find(x=>x.id===target.id);
        return {row,base:sourceBar(item,row)*16};
      });
      const rowLevel=(row,index)=>row?.mute?0:clamp(finite(row?.steps?.[index],0)*clamp(finite(row?.volume??1,1),0,1),0,1);
      for(let i=0;i<16;i++) {
        const density={pocket:3,busy:2,sparse:5,fills:4}[blendVariant];
        const useFill=blendVariant==='fills' && i>=12;
        const layerSecondary=useFill || (bar+i)%density===0 || (blendVariant!=='sparse' && !main?.steps?.[mainBase+i]);
        const takeAlt=(!harmonic && layerSecondary && alt?.steps?.[altBase+i]>0);
        const from=takeAlt?alt:main, idx=(takeAlt?altBase:mainBase)+i;
        let vol=rowLevel(from,idx)*(takeAlt?.84:1);
        if(votes) {
          const vote=votes.reduce((sum,{row,base})=>sum+rowLevel(row,base+i),0)/votes.length;
          if(harmonic) vol*=.65+vote*.35;
          else vol=.55*vol + .45*vote;
        }
        if(valid.length===1 && !harmonic && !from?.mute && (target.id==='hat'||target.id==='snare')) {
          const fill=section.name!=='Outro' && (bar===section.startBar+section.bars-1 || (blendVariant==='fills' && bar%4===3));
          const extra=(blendVariant==='busy' && i%4===3 && target.id==='hat') || (fill && (i===13||i===15));
          if(extra) vol=Math.max(vol,.34+rng()*.23);
          if(blendVariant==='sparse' && !fill && i%2!==0) vol*=.35;
        }
        const level=sectionDynamics(target.id,section.name,bar-section.startBar,section.bars,i,vol);
        copyStep(target,from??{},idx,bar*16+i,level);
      }
    }
  }
  const output=arrangementFrom({genre:first.genre??'hiphop',minor:first.minor,variant:'blend',seed,bpm,swing:.05},bars,sections,tracks,{sourceCount:added.size,minorByBar,blendVariant});
  if(previous) makeDistinct(output,previous);
  return output;
}
// Local timing analysis only; it never isolates stems or learns a reference melody.
export function analyzeAudio(buffer) {
  if (!buffer || typeof buffer.getChannelData!=='function' || !(buffer.sampleRate>0)) throw new TypeError('An AudioBuffer is required.');
  const {sampleRate} = buffer;
  const channels=Array.from({length:Math.min(buffer.numberOfChannels||1,2)},(_,channel)=>buffer.getChannelData(channel));
  const sampleLength=Math.min(channels[0].length,Math.floor(sampleRate*180));
  const frame=Math.max(1,Math.round(sampleRate*.015));
  const envelope=[];
  for(let start=0;start<sampleLength;start+=frame) {
    let sum=0,count=0;
    for(let i=start;i<Math.min(start+frame,sampleLength);i+=4) {
      let power=0;
      for (const data of channels) power+=(data[i]||0)**2;
      sum+=power/channels.length; count++;
    }
    envelope.push(Math.sqrt(sum/count));
  }
  const duration=sampleLength/sampleRate, step=frame/sampleRate;
  const peak=Math.max(0,...envelope);
  const gate=Math.max(.002,peak*.1);
  const onsets=[], pauses=[];
  let start=-1, previous=-1;
  for(let i=0;i<envelope.length;i++){
    const now=i*step;
    if(envelope[i]<gate) {
      if(start<0) start=i;
    } else {
      if(start>=0 && (i-start)*step>=.20) pauses.push({start:start*step,end:now});
      start=-1;
      const prior=envelope[i-2]||0;
      if(envelope[i]>Math.max(prior*1.7,prior+peak*.08) && (previous<0 || now-previous>=.10)) {onsets.push(now);previous=now;}
    }
  }
  if(start>=0 && duration-start*step>=.2 && peak>=gate) pauses.push({start:start*step,end:duration});
  let bpm=null, confidence=0;
  const hist=new Map();
  for(let i=0;i<onsets.length-1;i++){
    let interval=onsets[i+1]-onsets[i];
    if (interval<.16 || interval>1.5) continue;
    let tempo=60/interval;
    while(tempo<68) tempo*=2;
    while(tempo>168) tempo/=2;
    const bin=Math.round(tempo/3)*3;
    hist.set(bin,(hist.get(bin)||0)+1);
  }
  if(onsets.length>=4 && hist.size) {
    const [bin,count]=[...hist].sort((a,b)=>b[1]-a[1])[0];
    confidence=clamp(count/Math.max(1,onsets.length-1),0,1);
    if (confidence>=.28) bpm=bin;
  }
  const percussion=percussionDescriptors(channels,sampleRate,sampleLength,onsets,peak);
  const pitchHints=estimatePitchHints(channels[0],sampleRate,sampleLength,peak);
  return {bpm,confidence,onsets,pauses,duration,percussion,pitchHints};
}

// For reasonably periodic input only: estimate dominant pitch, never chords or stems.
function estimatePitchHints(source,sampleRate,sampleLength,peak) {
  if(peak<.006) return [];
  const stride=Math.max(1,Math.floor(sampleRate/4000));
  const rate=sampleRate/stride, frame=Math.round(rate*.085);
  const lagMin=Math.max(2,Math.floor(rate/620)), lagMax=Math.min(frame/2|0,Math.ceil(rate/65));
  const hop=Math.round(sampleRate*.20);
  const hints=[];
  for(let start=0;start+frame*stride<=sampleLength;start+=hop){
    const signal=new Float32Array(frame), corr=new Float32Array(lagMax+1);
    let avg=0;
    for(let i=0;i<frame;i++){
      let sub=0;
      for(let j=0;j<stride;j++) sub+=source[start+i*stride+j]||0;
      signal[i]=sub/stride; avg+=signal[i];
    }
    avg/=frame;
    let energy=0;
    for(let i=0;i<frame;i++){signal[i]-=avg;energy+=signal[i]**2;}
    if(Math.sqrt(energy/frame)<Math.max(.004,peak*.11)) continue;
    let highest=0;
    for(let lag=lagMin;lag<=lagMax;lag++){
      let dot=0,left=0,right=0;
      for(let i=0;i<frame-lag;i++){
        dot+=signal[i]*signal[i+lag];left+=signal[i]**2;right+=signal[i+lag]**2;
      }
      corr[lag]=dot/(Math.sqrt(left*right)||1);
      highest=Math.max(highest,corr[lag]);
    }
    let period=0;
    for(let lag=lagMin+1;lag<lagMax;lag++){
      if(corr[lag]>=Math.max(.81,highest*.88) && corr[lag]>corr[lag-1] && corr[lag]>=corr[lag+1]){
        const a=corr[lag-1], b=corr[lag], c=corr[lag+1], curve=2*(a-2*b+c);
        period=lag+(curve?clamp((a-c)/curve,-.5,.5):0);
        const frequency=rate/period;
        const midi=Math.round(69+12*Math.log2(frequency/440));
        const at=(start+frame*stride/2)/sampleRate;
        if(frequency>=65 && frequency<=620) hints.push({at,frequency,midi,confidence:corr[lag]});
        break;
      }
    }
  }
  return hints;
}

// Estimate broad transient bands near onset markers. These are hypotheses for
// synthesis, not separated tracks, and no source samples are retained.
function percussionDescriptors(channels, sampleRate, sampleLength, onsets, peak) {
  if(peak<.004) return [];
  const source=channels[0];
  const lowA=1-Math.exp(-2*Math.PI*180/sampleRate);
  const midA=1-Math.exp(-2*Math.PI*2600/sampleRate);
  return onsets.slice(0,1024).flatMap(at=>{
    const start=Math.max(0,Math.floor((at-.003)*sampleRate));
    const stop=Math.min(sampleLength,start+Math.floor(sampleRate*.058));
    let lo=0, hiSplit=0, low=0, middle=0, high=0, early=0, late=0, crossings=0, lastActive=0, active=0;
    const attackLimit=start+sampleRate*.021;
    for(let i=start;i<stop;i++) {
      const sample=source[i]||0;
      if(Math.abs(sample)>peak*.02) {if(lastActive*sample<0) crossings++; lastActive=sample; active++;}
      lo+=lowA*(sample-lo);
      hiSplit+=midA*(sample-hiSplit);
      low+=lo*lo;
      middle+=(hiSplit-lo)**2;
      high+=(sample-hiSplit)**2;
      if (i<attackLimit) early+=sample*sample;
      else late+=sample*sample;
    }
    const sum=low+middle+high;
    if(sum<1e-6 || stop-start<sampleRate*.022) return [];
    const strength=clamp(Math.sqrt((early+late)/(stop-start))/peak,.12,1);
    const tail=late/Math.max(early,1e-8);
    let kind;
    const zcr=crossings/Math.max(1,active);
    if(low/sum>.58 && zcr<.2) kind='kick';
    else if(high/sum>.43 || zcr>.36) kind=tail>.7?'openhat':'hat';
    else if(middle/sum>.46) kind='snare';
    if(!kind) return [];
    return [{at,kind,strength,brightness:Math.max(high/sum,zcr)}];
  });
}
export function resynthesizePercussion(analysis,{bpm,bars,seed='genesis-reference-drums'}={}) {
  if(!Array.isArray(analysis?.percussion)) throw new TypeError('Analyze a reference first.');
  bpm=Math.round(clamp(finite(bpm ?? analysis.bpm ?? 120,120),55,200));
  bars=Math.round(clamp(finite(bars??Math.ceil(finite(analysis.duration,12)*bpm/240),4),1,MAX_ARRANGEMENT_BARS));
  const tracks=emptyTracks(bars,instruments.filter(t=>['kick','snare','hat','openhat','clap'].includes(t.id)));
  const output=arrangementFrom({genre:'hiphop',variant:'reference-drums',seed,bpm,minor:false,swing:0},bars,
    [{name:'Reference Drums',startBar:0,bars}],tracks,{referenceGuided:true});
  applyReferencePercussion(output,analysis,0,bars*240/bpm);
  return output;
}

const frequency = note=>440 * 2**((note-69)/12);
const noiseCache=new WeakMap();
function noiseBuffer(ctx) {
  if(noiseCache.has(ctx)) return noiseCache.get(ctx);
  const buffer=ctx.createBuffer(1,Math.ceil(ctx.sampleRate*.45),ctx.sampleRate);
  const data=buffer.getChannelData(0), rng=randomFrom('genesis percussion');
  for(let i=0;i<data.length;i++) data[i]=rng()*2-1;
  noiseCache.set(ctx,buffer); return buffer;
}
function oscillator(ctx, dest, at, {type='sine',hz,end=hz,level,attack=.004,decay=.22}, sources) {
  const osc=ctx.createOscillator(), gain=ctx.createGain();
  osc.type=type;
  osc.frequency.setValueAtTime(hz,at);
  if(end!==hz) osc.frequency.exponentialRampToValueAtTime(end,at+Math.min(.09,decay*.7));
  gain.gain.setValueAtTime(.0001,at);
  gain.gain.exponentialRampToValueAtTime(Math.max(.0002,level),at+attack);
  gain.gain.exponentialRampToValueAtTime(.0001,at+decay);
  osc.connect(gain).connect(dest);
  osc.start(at);osc.stop(at+decay+.01);sources.add(osc); osc.onended=()=>sources.delete(osc);
}
function noise(ctx,dest,at,{type='highpass',hz=1500,level,decay=.12},sources) {
  const src=ctx.createBufferSource(), gain=ctx.createGain(), filter=ctx.createBiquadFilter();
  src.buffer=noiseBuffer(ctx);filter.type=type;filter.frequency.value=hz;
  gain.gain.setValueAtTime(Math.max(.0002,level),at);
  gain.gain.exponentialRampToValueAtTime(.0001,at+decay);
  src.connect(filter).connect(gain).connect(dest);
  src.start(at);src.stop(at+decay+.01);sources.add(src); src.onended=()=>sources.delete(src);
}
function playHit(ctx,dest,id,at,v,n,minor,sources,{style,slide=0,roll=0,step=.104}={}) {
  switch(id){
    case 'kick': oscillator(ctx,dest,at,{hz:145,end:46,level:v*.58,decay:.30},sources); break;
    case 'snare':
      noise(ctx,dest,at,{hz:1500,level:v*.27,decay:.15},sources);
      oscillator(ctx,dest,at,{type:'triangle',hz:191,end:112,level:v*.12,decay:.11},sources);break;
    case 'clap': for(const offset of [0,.012,.024]) noise(ctx,dest,at+offset,{type:'bandpass',hz:2050,level:v*.16,decay:offset?.10:.042},sources);break;
    case 'hat':
      noise(ctx,dest,at,{hz:6700,level:v*.13,decay:.05},sources);
      for(let i=1;i<=roll;i++) noise(ctx,dest,at+step*i/(roll+1),{hz:7000,level:v*.09/(1+i*.22),decay:.032},sources);
      break;
    case 'openhat': noise(ctx,dest,at,{hz:5800,level:v*.12,decay:.29},sources);break;
    case 'bass': {
      const hz=frequency(n??36);
      oscillator(ctx,dest,at,{hz:hz*1.04,end:hz*2**(slide/12),level:v*.30,attack:.01,decay:slide?.25:.33},sources);
      if(style==='drill'||style==='bounce') oscillator(ctx,dest,at,{type:'triangle',hz:hz*2,end:hz*2*2**(slide/12),level:v*.041,attack:.014,decay:.19},sources);
      break;
    }
    case 'keys':
      if(style==='drill'||style==='bounce') {
        const hz=frequency((n??48)+12);
        oscillator(ctx,dest,at,{type:'triangle',hz,level:v*.086,attack:.009,decay:style==='drill'?.60:.26},sources);
        oscillator(ctx,dest,at,{hz:hz*(style==='drill'?2.011:2),level:v*.026,attack:.007,decay:style==='drill'?.29:.13},sources);
        if(style==='drill') oscillator(ctx,dest,at+.018,{hz:hz*1.5006,level:v*.034,attack:.028,decay:.48},sources);
      } else for(const interval of [0,minor?3:4,7]) oscillator(ctx,dest,at,{type:'triangle',hz:frequency((n??48)+interval),level:v*.055,attack:.02,decay:.44},sources);
      break;
    case 'guitar':
      oscillator(ctx,dest,at,{type:'triangle',hz:frequency(n??55),level:v*.10,decay:.22},sources);
      oscillator(ctx,dest,at,{type:'sine',hz:2*frequency(n??55),level:v*.045,decay:.12},sources);break;
    case 'sax':
      for(const [harmonic,level] of [[1,.08],[2,.034],[3,.023],[5,.010]]) oscillator(ctx,dest,at,{hz:frequency(n??60)*harmonic,level:v*level,attack:.034,decay:.27},sources);break;
  }
}
function checkPattern(pattern){
  if(!pattern || !Array.isArray(pattern.tracks)) throw new TypeError('A generated beat pattern is required.');
  return {bpm:clamp(finite(pattern.bpm,120),55,200), bars:Math.round(clamp(finite(pattern.bars,4),1,MAX_ARRANGEMENT_BARS))};
}
export function schedulePattern(ctx, pattern, {at=ctx.currentTime+.035,destination=ctx.destination,startBar=0,endBar,lookahead}={}) {
  const {bpm,bars}=checkPattern(pattern);
  startBar=Math.round(clamp(finite(startBar,0),0,bars-1));
  endBar=Math.round(clamp(finite(endBar,bars),startBar+1,bars));
  const step=15/bpm, duration=(endBar-startBar)*16*step;
  const sources=new Set(), group=ctx.createGain(), lastIndex=endBar*16;
  group.gain.value=.80;group.connect(destination);
  at=Math.max(ctx.currentTime,finite(at,ctx.currentTime));
  const tracks=pattern.tracks.slice(0,24).filter(track=>track && !track.mute && Array.isArray(track.steps));
  let timer, stopped=false, next=startBar*16;
  const initial=next;
  // Live playback only keeps nearby Web Audio nodes active; offline rendering feeds one short chunk.
  const realtime=lookahead ?? (endBar-startBar>8 && typeof ctx.startRendering!=='function');
  const scheduleUntil=limit=>{
    if(stopped) return;
    for(;next<lastIndex;next++) {
      const offset=next%2 ? clamp(finite(pattern.swing,0),0,.4)*step : 0;
      const when=at+(next-initial)*step+offset;
      if(when>limit) break;
      if(realtime && when<ctx.currentTime-.025) continue; // avoid a burst if a tab was suspended.
      for(const track of tracks) {
        const velocity=clamp(finite(track.steps[next],0),0,1)*clamp(finite(track.volume??1,1),0,1);
        if(velocity<=0) continue;
        const n=track.notes?.[next], note=Number.isFinite(n)?clamp(n,24,96):undefined;
        const minor=Array.isArray(pattern.minorByBar)?pattern.minorByBar[Math.floor(next/16)]:pattern.minor;
        const style=pattern.genre, local=next%16, bar=Math.floor(next/16);
        const roll=track.id==='hat' ? (style==='drill' && [7,15].includes(local) ? (bar%2 ? 2 : 1) : style==='bounce' && [6,15].includes(local) ? 2 : 0) : 0;
        const slide=track.id==='bass' ? (style==='drill' && local===14 ? (bar%2?7:-5) : style==='bounce' && local===13 ? -7 : 0) : 0;
        playHit(ctx,group,track.id,Math.max(ctx.currentTime,when),velocity,note,Boolean(minor),sources,{style,roll,slide,step});
      }
    }
  };
  if(realtime) {
    const schedule=()=>{scheduleUntil(ctx.currentTime+1);if(next<lastIndex&&!stopped) timer=setTimeout(schedule,120);};
    schedule();
  } else scheduleUntil(Infinity);
  return {duration,stop(){
    if(stopped) return;
    stopped=true; clearTimeout(timer);
    for(const source of sources){try{source.stop();}catch{}}
    sources.clear(); group.disconnect();
  }};
}
export async function renderPattern(pattern, {sampleRate=44100,channels=2}={}) {
  const {bpm,bars}=checkPattern(pattern);
  sampleRate=Math.round(clamp(finite(sampleRate,44100),8000,96000));
  channels=Math.round(clamp(finite(channels,2),1,2));
  const Offline=globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  if(!Offline) throw new Error('WAV rendering is not available in this browser.');
  const duration=bars*240/bpm + .5;
  const length=Math.ceil(duration*sampleRate);
  if(bars<=8) {
    const ctx=new Offline(channels,length,sampleRate);
    schedulePattern(ctx,pattern,{at:0});
    return ctx.startRendering();
  }
  // Render 8 bars at once; tail overlap is mixed at the precise global sample boundary.
  const output=typeof globalThis.AudioBuffer==='function'
    ? new globalThis.AudioBuffer({numberOfChannels:channels,length,sampleRate})
    : new Offline(channels,1,sampleRate).createBuffer(channels,length,sampleRate);
  for(let startBar=0;startBar<bars;startBar+=8) {
    const endBar=Math.min(startBar+8,bars);
    const offset=Math.round(startBar*240/bpm*sampleRate);
    const available=Math.min(length-offset,Math.ceil(((endBar-startBar)*240/bpm+.5)*sampleRate));
    const ctx=new Offline(channels,available,sampleRate);
    schedulePattern(ctx,pattern,{at:0,startBar,endBar});
    const rendered=await ctx.startRendering();
    for(let channel=0;channel<channels;channel++) {
      const finalChannel=output.getChannelData(channel), data=rendered.getChannelData(channel);
      for(let i=0;i<data.length;i++) finalChannel[offset+i]+=data[i];
    }
  }
  return output;
}
export const genesisTools=Object.freeze({generatePattern,generateArrangement,blendPatterns,retryPattern,patternDuration,analyzeAudio,resynthesizePercussion,updatePreference,schedulePattern,renderPattern});

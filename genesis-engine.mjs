import { blueprintFamilies, drumBlueprints, generateDrumBlueprint, generateFromRhythmSheet, readRhythmSheet, rhythmFingerprint, rhythmSheetFromAnalysis, RHYTHM_SHEET_FORMAT, RHYTHM_SHEET_VERSION } from './rhythm-blueprints.mjs';
export { blueprintFamilies, drumBlueprints, generateDrumBlueprint, generateFromRhythmSheet, readRhythmSheet, rhythmFingerprint, rhythmSheetFromAnalysis, RHYTHM_SHEET_FORMAT, RHYTHM_SHEET_VERSION };
import { composeFromRoot, describeRoot, rootComposerStyles, approveArrangement, composerDirections, composerInstruments } from './root-composer.mjs';
export { composeFromRoot, describeRoot, rootComposerStyles, approveArrangement, composerDirections, composerInstruments };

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
  const blueprint=pattern?.variant==='drum-blueprint' && drumBlueprints.some(b=>b.id===pattern.blueprintId);
  const action=blueprint?pattern.blueprintId:pattern?.variant==='blend'?pattern.blendVariant:pattern?.variant;
  const key=blueprint?'Drum blueprints':pattern?.variant==='blend'?'blend':pattern?.genre;
  if (!blueprint && (!(key==='blend'||Object.hasOwn(grooves,key)) || !validVariant(action))) return {...preferences};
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
  target.notes[toIndex]=velocity ? from.notes?.[sourceIndex] ?? null : null;
  if(from.chords?.[sourceIndex]) {
    target.chords??=Array(target.steps.length).fill(null);
    target.chords[toIndex]=velocity?from.chords[sourceIndex].slice():null;
  }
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
const rhythmPalettes = {
  drill: [[0,5,11,14],[0,3,6,14],[0,6,10,15],[0,2,9,13],[0,4,11,15]],
  bounce: [[0,3,7,11,13],[0,2,6,10,13],[0,4,7,10,15],[0,3,5,8,12],[0,2,7,11,14]],
  hiphop: [[0,3,7,10],[0,6,9,14],[1,4,8,13],[0,2,8,15],[0,5,11,14]],
  gospel: [[0,4,7,11],[0,3,10,14],[0,6,9,13],[0,5,8,12],[0,2,10,15]],
  rnb: [[0,5,9,14],[0,3,8,11],[1,6,10,15],[0,7,12],[0,4,10,13]],
  country: [[0,3,8,11],[0,4,7,12],[0,2,8,14],[0,5,9,13],[0,6,8,12]]
};
const melodyScales = {
  minor:[0,2,3,5,7,8,10], dorian:[0,2,3,5,7,9,10], major:[0,2,4,5,7,9,11],
  mixolydian:[0,2,4,5,7,9,10], blues:[0,3,5,6,7,10,12]
};
const toneProfiles = {
  drill:{scales:['minor','dorian','blues'],lead:'sax',roots:[35,37,38,40,42],color:'bell harmony and sliding 808s'},
  bounce:{scales:['minor','dorian','mixolydian'],lead:'guitar',roots:[36,39,41,44,46],color:'offbeat claps and plucked leads'},
  hiphop: {scales:['minor','dorian','blues'],lead:'sax',roots:[36,38,41,43,46],color:'sub and staggered drums'},
  gospel: {scales:['major','mixolydian','dorian'],lead:'sax',roots:[36,41,43,45,46],color:'keys and rolling claps'},
  rnb: {scales:['dorian','minor','major'],lead:'sax',roots:[36,38,41,45,46],color:'swing and sax response'},
  country: {scales:['major','mixolydian','blues'],lead:'guitar',roots:[38,40,43,45,47],color:'guitar accents and backbeat'}
};
function draw(rng, choices) { return choices[Math.floor(rng()*choices.length)]; }
const rhythmMasks = {
  drill:{hat:[[0,2,6,7,10,13,15],[0,3,6,7,9,12,15],[1,4,6,7,11,13,15]],snare:[[8],[8,14],[7,8,15]],clap:[[15],[4,15],[8]]},
  bounce:{hat:[[0,2,5,6,9,12,15],[1,4,6,9,11,14,15],[0,3,6,8,10,13,15]],snare:[[8,12],[4,11,15],[6,12]],clap:[[4,12],[5,12],[4,11,14]]},
  hiphop:{hat:[[0,2,4,6,8,11,12,14],[1,3,4,7,8,10,12,15],[0,2,5,6,9,10,13,15]],snare:[[8],[4,12],[8,15]],clap:[[8],[8,14],[4,12]]},
  gospel:{hat:[[0,2,4,7,8,10,12,15],[0,3,5,6,8,11,12,14],[1,2,4,6,9,10,12,14]],snare:[[8,14],[4,12],[8,15]],clap:[[4,12],[8,15],[4,8,12]]},
  rnb:{hat:[[0,3,5,8,11,14],[1,3,6,8,10,13],[0,2,5,7,10,14]],snare:[[4,12],[4,11],[5,12]],clap:[[12],[4,12],[4]]},
  country:{hat:[[0,2,4,7,8,10,12,15],[0,3,4,6,8,11,12,14],[1,2,4,6,9,10,12,14]],snare:[[4,12],[4,12,15],[3,4,12]],clap:[[],[12],[]]}
};
function profileFor(genre,seed) {
  const rng=randomFrom(`${genre}/${seed}/motif-map`);
  const style=toneProfiles[genre];
  const scale=draw(rng,style.scales), tonic=draw(rng,style.roots);
  const aRhythm=draw(rng,[[0,5,9,13],[0,3,7,11],[0,6,10,14],[1,4,8,12],[0,4,11,15]]);
  const aDegrees=[draw(rng,[0,2,4]),draw(rng,[1,3,5]),draw(rng,[2,4,6]),draw(rng,[0,2,4])];
  const bRhythm=draw(rng,[[0,4,6,12],[2,5,10,15],[1,7,9,14],[0,2,8,13]]);
  const bDegrees=[aDegrees[0]+4,aDegrees[2]+2,aDegrees[1]+3,aDegrees[3]+5];
  const kickA=draw(rng,rhythmPalettes[genre]), drumMask=rhythmMasks[genre];
  const drumA={kick:kickA.slice(),snare:draw(rng,drumMask.snare),clap:draw(rng,drumMask.clap),hat:draw(rng,drumMask.hat)};
  const kickB=draw(rng,rhythmPalettes[genre].filter(x=>x!==kickA));
  const drumB={kick:kickB,snare:draw(rng,drumMask.snare.filter(x=>x!==drumA.snare)),clap:draw(rng,drumMask.clap),hat:draw(rng,drumMask.hat.filter(x=>x!==drumA.hat))};
  return {
    tonic,scale,lead:style.lead,color:style.color,drumA,drumB,
    motifA:{rhythm:aRhythm,degrees:aDegrees},motifB:{rhythm:bRhythm,degrees:bDegrees},
    harmonyA:draw(rng,[[0,5,2,4],[0,3,5,4],[0,2,5,3],[0,4,5,2]]),
    harmonyB:draw(rng,[[3,1,4,5],[4,2,3,6],[5,3,1,4],[2,6,4,1]]),
    voicing:draw(rng,['wide','close','seventh']),swing:draw(rng,genre==='rnb'?[.10,.17,.23,.29]:genre==='drill'?[.01,.03,.055]:genre==='bounce'?[.07,.11,.15]:[.02,.05,.09,.13])
  };
}
function degreeNote(profile,degree,register=0) {
  const notes=melodyScales[profile.scale];
  return profile.tonic+notes[((degree%7)+7)%7]+12*Math.floor(degree/7)+register;
}
function applyProfileBar(tracks,bar,profile,motif,{variant='pocket',progress=0}={}) {
  const offset=bar*16, a=motif!=='B';
  const motifMap=a?profile.motifA:profile.motifB;
  const harmony=a?profile.harmonyA:profile.harmonyB;
  const local=progress%4;
  const rootDegree=harmony[local], root=degreeNote(profile,rootDegree);
  const drums=a?profile.drumA:profile.drumB;
  const recipe=randomFrom(`${profile.tonic}/${profile.scale}/${motif}/${progress}`);
  for(const [id,hits] of Object.entries(drums)) {
    const track=tracks.find(t=>t.id===id);
    if(!track) continue;
    const map=new Set(hits);
    if(variant==='busy' && id==='hat') {map.add(3); map.add(15);}
    if(variant==='fills' && id==='snare' && local===3) {map.add(13); map.add(15);}
    if(variant==='sparse' && id==='hat') for(const j of [...map].slice(1,-1).filter((_,i)=>i%2===1)) map.delete(j);
    for(let i=0;i<16;i++) track.steps[offset+i]=map.has(i) ? .51+recipe()*.38 : 0;
  }
  const bass=tracks.find(t=>t.id==='bass'), keys=tracks.find(t=>t.id==='keys'), lead=tracks.find(t=>t.id===profile.lead);
  if(bass) for(let i=0;i<16;i++){
    const hit=drums.kick.includes(i) || (i===14 && variant==='busy');
    bass.steps[offset+i]=hit?(i===0?.84:.58):0;
    bass.notes[offset+i]=hit?root+(i===14&&variant==='busy'?12:0):null;
  }
  if(keys) {
    keys.chords??=Array(keys.steps.length).fill(null);
    const chord=[
      root+12,
      degreeNote(profile,rootDegree+2,profile.voicing==='wide'?24:12),
      degreeNote(profile,rootDegree+4,12)
    ];
    if(profile.voicing==='seventh') chord.push(degreeNote(profile,rootDegree+6,12));
    const attacks=a?[0,8]:[2,7,12];
    if(variant==='busy') attacks.push(14);
    for(let i=0;i<16;i++){
      keys.steps[offset+i]=attacks.includes(i)?(i===attacks[0]?.76:.56):0;
      keys.notes[offset+i]=keys.steps[offset+i]?chord[0]:null;
      keys.chords[offset+i]=keys.steps[offset+i]?chord:null;
    }
  }
  if(lead) {
    const shift=local===2?1:local===3?-1:0;
    // First return bar recalls the same exact contour and rhythm as the opening.
    for(let i=0;i<16;i++){
      const point=motifMap.rhythm.indexOf(i);
      lead.steps[offset+i]=point<0?0:.65+(point===0?.16:0);
      lead.notes[offset+i]=point<0?null:degreeNote(profile,motifMap.degrees[point]+shift,24);
    }
  }
}
function ensureOpeningContrast(output,previous) {
  if(!previous) return;
  const drumRows=['kick','snare','hat'];
  const sameGroove=drumRows.every(id=>{
    const a=output.tracks.find(t=>t.id===id)?.steps||[];
    const b=previous.tracks?.find(t=>t.id===id)?.steps||[];
    return a.slice(0,16).every((step,i)=>Boolean(step)===Boolean(b[i]));
  });
  if(sameGroove) {
    const hat=output.tracks.find(t=>t.id==='hat');
    if(hat) {hat.steps[1]=hat.steps[1]?0:.78;hat.steps[7]=hat.steps[7]?0:.64;}
  }
  const lead=output.tracks.find(t=>t.id===output.profile?.lead);
  const prior=previous.tracks?.find(t=>t.id===output.profile?.lead);
  // A pitch collision after randomization still gets an audible, not just numeric, change.
  if(lead && prior && lead.notes.slice(0,16).every((n,i)=>n===prior.notes?.[i])){
    const motif=output.profile.motifA;
    motif.degrees=motif.degrees.map((n,i)=>n+(i===1?-1:2));
    for(const section of output.sections??[{motif:'A',startBar:0,bars:output.bars}]) {
      if(section.motif==='B') continue;
      for(let local=0;local<section.bars;local++){
        const shift=local%4===2?1:local%4===3?-1:0;
        motif.rhythm.forEach((i,k)=>{
          const abs=(section.startBar+local)*16+i;
          if(lead.steps[abs]) lead.notes[abs]=degreeNote(output.profile,motif.degrees[k]+shift,24);
        });
      }
    }
  }
}

export function generateArrangement({genre='hiphop',bpm,seed='genesis-arrangement',analysis,preferences,targetSeconds=150,variant,previous,referencePercussion=false}={}) {
  if(!Object.hasOwn(grooves,genre)) genre='hiphop';
  if(previous && (!validVariant(variant)||variant===previous.variant)) variant=normalizeChoice(previous,genre,seed,preferences);
  const base=generatePattern({genre,bpm,seed,analysis,preferences,variant});
  const profile=profileFor(genre,seed);
  const bars=timeBars(base.bpm,targetSeconds), barSeconds=240/base.bpm;
  const sections=sectionLayout(bars).map(x=>({...x,
    motif:['Verse 2','Bridge'].includes(x.name)?'B':x.name==='Hook 2'||x.name==='Outro'?'A′':'A',
    harmonicColor:['Verse 2','Bridge'].includes(x.name)?`${profile.scale}, contrasting progression`:`${profile.scale}, home progression`
  }));
  const tracks=emptyTracks(bars);
  const output=arrangementFrom({...base,swing:profile.swing},bars,sections,tracks,{profile,referenceGuided:Boolean(analysis),referencePercussion:Boolean(referencePercussion)});
  for(const section of sections) {
    for(let progress=0;progress<section.bars;progress+=4) {
      const absolute=section.startBar+progress, chunkBars=Math.min(4,section.bars-progress);
      const chosenVariant=section.variant || base.variant;
      const phrase=generatePattern({genre,bpm:base.bpm,seed:`${seed}/${section.name}/${Math.floor(progress/4)}`,bars:chunkBars,variant:chosenVariant});
      for(let local=0;local<chunkBars;local++) {
        applyProfileBar(phrase.tracks,local,profile,section.motif,{variant:chosenVariant,progress:progress+local});
      }
      for(let j=0;j<tracks.length;j++) {
        const target=tracks[j], from=phrase.tracks[j];
        for(let i=0;i<from.steps.length;i++) {
          const localBar=progress+Math.floor(i/16);
          const melody=target.id===profile.lead && section.name.startsWith('Verse');
          let level=melody?from.steps[i]*.70:sectionDynamics(target.id,section.name,localBar,section.bars,i%16,from.steps[i]);
          if(localBar===section.bars-1 && (target.id==='snare'||target.id==='hat') && [13,15].includes(i%16) && section.name!=='Outro') level=Math.max(level,.59);
          copyStep(target,from,i,absolute*16+i,level);
        }
      }
      if(referencePercussion) applyReferencePercussion(output,analysis,absolute*barSeconds,chunkBars*barSeconds,{avoidMainMelody:true});
    }
  }
  for(const pause of analysis?.pauses||[]) {
    const step=Math.round(pause.start/(15/output.bpm));
    if(!Number.isFinite(step)||step<0||step>=output.bars*16||pause.end-pause.start<.16) continue;
    for(const id of ['snare','hat']) {
      const t=tracks.find(track=>track.id===id);
      for(const delta of id==='snare'?[0,2]:[0,1,2,3]) if(step+delta<t.steps.length) t.steps[step+delta]=Math.max(t.steps[step+delta],delta===0?.94:.55);
    }
  }
  if(referencePercussion) applyReferenceBass(output,analysis);
  ensureOpeningContrast(output,previous);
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
const pitchedRows=new Set(['bass','keys','piano','pluck','pad','sax','guitar']);
function sourceStep(row,index) {
  return row?.mute?0:clamp(finite(row?.steps?.[index],0)*clamp(finite(row?.volume??1,1),0,1),0,1);
}
export function extractPatternFeatures(pattern) {
  const {bpm,bars}=checkPattern(pattern);
  const rhythms={}, contours={}, profiles={};
  for(const track of pattern.tracks) {
    if(!track || !Array.isArray(track.steps) || !instruments.some(x=>x.id===track.id)&&!composerInstruments.some(x=>x.id===track.id)) continue;
    const quality=Array(bars).fill(0);
    const hits=Array(16).fill(0), energy=Array(16).fill(0);
    const phrases=[];
    for(let bar=0;bar<bars;bar++) {
      const points=[];
      for(let i=0;i<16;i++) {
        const step=bar*16+i, level=sourceStep(track,step);
        if(level<=0) continue;
        hits[i]++; energy[i]+=level; quality[bar]+=level;
        const midi=track.notes?.[step];
        if(pitchedRows.has(track.id)) points.push({step:i,level,midi:Number.isFinite(midi)?clamp(midi,24,96):undefined,chord:track.chords?.[step]});
      }
      if(points.length){
        const tonic=points.find(x=>Number.isFinite(x.midi))?.midi;
        phrases.push({bar,tonic,points:points.map(p=>({...p,interval:Number.isFinite(p.midi)&&Number.isFinite(tonic)?p.midi-tonic:undefined})),energy:quality[bar]});
      }
    }
    rhythms[track.id]=hits.map((count,i)=>({probability:count/bars,accent:count?energy[i]/count:0}));
    if(phrases.length) {
      const strongest=phrases.slice().sort((a,b)=>b.points.length-a.points.length||b.energy-a.energy);
      const distinct=new Set();
      contours[track.id]=strongest.filter(p=>{
        const signature=p.points.map(x=>`${x.step}:${x.interval}`).join(',');
        if(distinct.has(signature)) return false;
        distinct.add(signature); return true;
      }).slice(0,8);
    }
    if(quality.some(Boolean)) profiles[track.id]={density:hits.reduce((a,b)=>a+b,0)/(16*bars),strongestBar:quality.indexOf(Math.max(...quality))};
  }
  const featured=Object.keys(profiles).sort((a,b)=>profiles[b].density-profiles[a].density);
  const melodic=featured.filter(id=>pitchedRows.has(id));
  return {genre:pattern.genre,bpm,bars,rhythms,contours,profiles,featured,melodic,
    swing:clamp(finite(pattern.swing,0),0,.4),minor:Boolean(pattern.minor)};
}
function rhythmFrom(feature,id,step) {
  return feature.rhythms[id]?.[step] ?? {probability:0,accent:0};
}
function shiftPitch(note,delta) {
  if(!Number.isFinite(note)) return note;
  let out=note+delta;
  while(out<30) out+=12;
  while(out>86) out-=12;
  return out;
}
export function blendPatterns(patterns,{seed='genesis-blend',bpm,targetSeconds=150,previous,preferences,blendVariant}={}) {
  if(!Array.isArray(patterns)||!patterns.length) throw new TypeError('Select at least one pattern to arrange.');
  const features=patterns.map(extractPatternFeatures), first=features[0];
  const valid=features.length;
  bpm=Math.round(clamp(finite(bpm ?? features.reduce((sum,p)=>sum+p.bpm,0)/valid,first.bpm),55,200));
  const bars=timeBars(bpm,targetSeconds);
  const extraRoles=composerInstruments.filter(i=>['piano','pluck','pad'].includes(i.id)&&patterns.some(p=>p.tracks.some(t=>t.id===i.id)));
  const tracks=emptyTracks(bars,[...instruments,...extraRoles]);
  const rng=randomFrom(seed), phase=Math.floor(rng()*valid);
  if(!validVariant(blendVariant)||blendVariant===previous?.blendVariant) blendVariant=normalizeChoice({variant:previous?.blendVariant},'blend',seed,preferences);
  const sections=sectionLayout(bars).map(x=>({...x,sources:[],
    motif:['Verse 2','Bridge'].includes(x.name)?'B':x.name==='Hook 2'||x.name==='Outro'?'A′':'A',
    harmonicColor:['Verse 2','Bridge'].includes(x.name)?'Contrasting source voicing':'Recurring blend theme'
  }));
  const sourceFeatures=features.map((f,index)=>({index,genre:f.genre,bpm:f.bpm,tracks:f.featured,notes:f.melodic,drumHits:0,melodyHits:0}));
  const profile=profileFor(Object.hasOwn(grooves,first.genre)?first.genre:'hiphop',seed);
  profile.lead=['guitar','sax','pluck','piano','pad'].find(id=>features.some(f=>f.melodic.includes(id)))??'keys';
  const minorByBar=[], preferredMelody=features.map((f,index)=>({index,rank:f.melodic.some(x=>x==='sax'||x==='guitar'||x==='pluck')?2:f.melodic.length?1:0}));
  const restarts=[];
  const allRhythms=Object.fromEntries(instruments.map(({id})=>[id,Array.from({length:16},(_,step)=>{
    const probabilities=features.map(f=>rhythmFrom(f,id,step));
    return {probability:probabilities.reduce((sum,r)=>sum+r.probability,0)/valid,
      accent:probabilities.reduce((sum,r)=>sum+r.accent,0)/valid};
  })]));
  const sectionShift=new Map();
  for(const section of sections) sectionShift.set(section.name,section.motif==='B'?draw(rng,[1,3,4,5]):0);
  const rolesFor=(section,local)=>{
    // Opening and returning hook reuse the same source roles and motif baseline;
    // contrasting sections reverse roles and favor a source's alternate contour.
    const b=section.motif==='B';
    const drum=(phase+local+(b?1:0))%valid;
    const bestMelody=preferredMelody[(drum+1)%valid];
    let melody=bestMelody.index;
    if(bestMelody.rank===0) melody=(preferredMelody.find(x=>x.rank>0)?.index)??drum;
    return {drum,melody};
  };
  for(let bar=0;bar<bars;bar++){
    const section=sections.find(x=>bar>=x.startBar&&bar<x.startBar+x.bars);
    const local=bar-section.startBar, b=section.motif==='B', offset=bar*16;
    const {drum,melody}=rolesFor(section,local);
    const sectionIds=new Set([drum,melody]);
    // An aggregate accent vote includes every selected source even for more
    // sources than linearly available bars. Credit each source on its mapped bar.
    for(let j=bar;j<valid;j+=bars) sectionIds.add((j+phase)%valid);
    for(const id of sectionIds) if(!section.sources.includes(id)) section.sources.push(id);
    minorByBar.push(features[melody].minor);
    const density={pocket:.50,busy:.39,sparse:.62,fills:.49}[blendVariant];
    for(const target of tracks){
      const id=target.id;
      target.styles??=Array(target.steps.length).fill(null);
      if(!pitchedRows.has(id)){
        const f=features[drum], partner=features[melody];
        for(let i=0;i<16;i++){
          const source=rhythmFrom(f,id,i), response=rhythmFrom(partner,id,i);
          const aggregate=allRhythms[id][i], ref=source.probability > 0 ? source : response;
          const call=source.probability>=density;
          const responseHit=response.probability>=.48&&(i%4===3 || (id==='clap'&&i%4===0) || (b&&i%4===2))&&rng()>(blendVariant==='sparse'?.65:.22);
          const accentFill=id==='hat' && i>=12 && i%2===1 && section.name!=='Outro' && local%4===3 && rng()>.27;
          if(!call && !responseHit && !accentFill) continue;
          const level=sectionDynamics(id,section.name,local,section.bars,i,
            clamp((ref.accent||.66)*(.73+aggregate.accent*.32)+(responseHit?.10:0),.25,.91));
          if(!level) continue;
          const donor=call?drum:melody;
          target.steps[offset+i]=level; target.styles[offset+i]=features[donor].genre;
          sourceFeatures[donor].drumHits++;
        }
        continue;
      }
      // One tonal center per bar. Source contours retain interval shapes,
      // articulation, chords and instrument character on the new root.
      const candidates=features[melody].contours[id]?.length ? [melody] : (id==='bass'||id==='keys'||id==='piano'||id==='pad')
        ? [drum,...sectionIds].filter(i=>features[i].contours[id]?.length) : [];
      if(!candidates.length) continue;
      const donor=candidates[0], f=features[donor], variants=f.contours[id];
      const phraseIndex=variants.length===1?0:(b?1+Math.floor(local/4)%Math.max(1,variants.length-1):Math.floor(local/4)%variants.length);
      const contour=variants[phraseIndex]??variants[0];
      const barRoot=features[melody].contours.bass?.[0]?.tonic ?? features[melody].contours.keys?.[0]?.tonic;
      const donorRoot=f.contours.bass?.[0]?.tonic ?? f.contours.keys?.[0]?.tonic;
      const tune=donor!==melody && Number.isFinite(barRoot) && Number.isFinite(donorRoot)?((barRoot-donorRoot+66)%12)-6:0;
      const shift=tune+sectionShift.get(section.name)+(local%4===2?(b?2:0):local%4===3?-2:0);
      for(const point of contour.points){
        // B changes phrase timing even if the source supplied only one bar.
        const i=b&&point.step%4!==0?(point.step+1)%16:point.step;
        const to=offset+i;
        let level=sectionDynamics(id,section.name,local,section.bars,i,point.level*.91);
        if((id==='guitar'||id==='sax'||id==='pluck') && point.level>0) level=Math.max(level,point.level*(section.name==='Intro'?.56:.69));
        if(!level) continue;
        const defaultNote=id==='bass'?profile.tonic:profile.tonic+12;
        const note=Number.isFinite(point.midi)?shiftPitch(point.midi,shift):defaultNote;
        target.steps[to]=level; target.notes[to]=note; target.styles[to]=f.genre;
        if(Array.isArray(point.chord)) {
          target.chords??=Array(target.steps.length).fill(null);
          target.chords[to]=point.chord.map(n=>shiftPitch(n,shift)).filter(Number.isFinite);
        }
        sourceFeatures[donor].melodyHits++;
      }
    }
    if(local===0) restarts.push({section:section.name,drum,melody});
  }
  const swing=clamp(features.reduce((sum,f)=>sum+f.swing,0)/valid,.025,.3);
  const output=arrangementFrom({genre:first.genre??'hiphop',minor:first.minor,variant:'blend',seed,bpm,swing},bars,sections,tracks,
    {sourceCount:valid,sourceFeatures,sourceRoles:restarts,minorByBar,blendVariant,profile});
  // Distinct retries differ in the generated source phrasing even for one take.
  if(previous) {
    const hats=output.tracks.find(t=>t.id==='hat'), oldHats=previous.tracks?.find(t=>t.id==='hat');
    if(hats && oldHats && hats.steps.slice(0,16).every((v,i)=>Boolean(v)===Boolean(oldHats.steps[i]))) {
      const i=blendVariant==='busy'?3:blendVariant==='fills'?15:7;
      hats.steps[i]=hats.steps[i]?0:.69;
      hats.styles[i]=features[phase].genre;
    }
    const lead=output.tracks.find(t=>t.id===profile.lead), prior=previous.tracks?.find(t=>t.id===profile.lead);
    if(lead&&prior&&lead.notes.slice(0,16).every((n,i)=>n===prior.notes?.[i])) {
      // Octave displacement preserves each source contour and avoids accidental dissonance.
      for(let i=0;i<lead.notes.length;i++) if(Number.isFinite(lead.notes[i])) {
        const old=lead.notes[i];
        lead.notes[i]=old>=72?old-12:old+12;
        if(lead.chords?.[i]) lead.chords[i]=lead.chords[i].map(n=>n+lead.notes[i]-old);
      }
    }
    makeDistinct(output,previous);
  }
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
const drumVoicings={
  dusty:{kick:43,snare:163,hz:1260,tail:.12,hat:6100},
  dry:{kick:49,snare:189,hz:1670,tail:.10,hat:6900},
  tight:{kick:46,snare:215,hz:1680,tail:.09,hat:7300},
  snap:{kick:51,snare:222,hz:1980,tail:.13,hat:7200},
  room:{kick:45,snare:179,hz:1400,tail:.24,hat:6300},
  soft:{kick:42,snare:162,hz:1740,tail:.11,hat:5800},
  grain:{kick:48,snare:203,hz:1730,tail:.14,hat:6150},
  brush:{kick:54,snare:205,hz:1250,tail:.19,hat:5850},
  heavy:{kick:44,snare:159,hz:1280,tail:.24,hat:6400},
  bright:{kick:49,snare:222,hz:2160,tail:.15,hat:7400}
};
function playHit(ctx,dest,id,at,v,n,minor,sources,{style,slide=0,roll=0,step=.104,chord,kit,gate}={}) {
  const voice=drumVoicings[kit]??{};
  const held=(base,offset=0)=>Number.isFinite(gate)&&gate>0?Math.max(.023,Math.min(base,gate-offset)):base;
  switch(id){
    case 'kick': oscillator(ctx,dest,at,{hz:kit?150:145,end:voice.kick??46,level:v*.58,decay:.30},sources); break;
    case 'snare': {
      const sn=voice.snare??191;
      for(let hit=0;hit<=roll;hit++){
        const when=at+step*hit/(roll+1), level=hit===0?v:v*(.64+hit*.06);
        noise(ctx,dest,when,{hz:voice.hz??1500,level:level*.29,decay:hit===0?(voice.tail??.15):.07},sources);
        oscillator(ctx,dest,when,{type:'triangle',hz:sn,end:sn*.59,level:level*.14,decay:hit===0?.11:.055},sources);
      }
      break;
    }
    case 'clap': for(const offset of [0,.012,.024]) noise(ctx,dest,at+offset,{type:'bandpass',hz:2050,level:v*.16,decay:offset?.10:.042},sources);break;
    case 'hat':
      noise(ctx,dest,at,{hz:voice.hat??6700,level:v*.13,decay:.05},sources);
      for(let i=1;i<=roll;i++) noise(ctx,dest,at+step*i/(roll+1),{hz:7000,level:v*.09/(1+i*.22),decay:.032},sources);
      break;
    case 'openhat': noise(ctx,dest,at,{hz:5800,level:v*.12,decay:.29},sources);break;
    case 'bass': {
      const hz=frequency(n??36);
      oscillator(ctx,dest,at,{hz:hz*1.04,end:hz*2**(slide/12),level:v*.30,attack:.01,decay:slide?.25:.33},sources);
      if(style==='drill'||style==='bounce') oscillator(ctx,dest,at,{type:'triangle',hz:hz*2,end:hz*2*2**(slide/12),level:v*.041,attack:.014,decay:.19},sources);
      break;
    }
    case 'keys': {
      const explicit=Array.isArray(chord)?chord.filter(x=>Number.isFinite(x)).slice(0,5):[];
      if(explicit.length) {
        const bell=style==='drill'||style==='bounce';
        for(const [i,pitch] of explicit.entries()) {
          const hz=frequency(clamp(pitch,24,96));
          oscillator(ctx,dest,at+(bell?.012*i:0),{type:'triangle',hz,level:v*(bell?.062:.053),attack:bell?.01:.02,decay:style==='drill'?.60:style==='bounce'?.28:.44},sources);
          if(bell&&i===0) oscillator(ctx,dest,at,{hz:hz*(style==='drill'?2.011:2),level:v*.023,attack:.008,decay:style==='drill'?.29:.14},sources);
        }
      } else if(style==='drill'||style==='bounce') {
        const hz=frequency((n??48)+12);
        oscillator(ctx,dest,at,{type:'triangle',hz,level:v*.086,attack:.009,decay:style==='drill'?.60:.26},sources);
        oscillator(ctx,dest,at,{hz:hz*(style==='drill'?2.011:2),level:v*.026,attack:.007,decay:style==='drill'?.29:.13},sources);
        if(style==='drill') oscillator(ctx,dest,at+.018,{hz:hz*1.5006,level:v*.034,attack:.028,decay:.48},sources);
      } else for(const interval of [0,minor?3:4,7]) oscillator(ctx,dest,at,{type:'triangle',hz:frequency((n??48)+interval),level:v*.055,attack:.02,decay:.44},sources);
      break;
    }
    case 'piano': {
      const notes=Array.isArray(chord)&&chord.length?chord.filter(Number.isFinite).slice(0,5):[n??60];
      for(const [i,pitch] of notes.entries()){
        const hz=frequency(clamp(pitch,24,96)), spread=i*.010;
        oscillator(ctx,dest,at+spread,{type:'triangle',hz,level:v*.095,attack:.009,decay:held(.54,spread)},sources);
        oscillator(ctx,dest,at+spread,{hz:hz*2.003,level:v*.031,attack:.004,decay:held(.23,spread)},sources);
        oscillator(ctx,dest,at+spread,{hz:hz*3.001,level:v*.014,attack:.006,decay:held(.14,spread)},sources);
      }
      break;
    }
    case 'pluck': {
      const hz=frequency(n??72);
      oscillator(ctx,dest,at,{type:'triangle',hz,level:v*.12,attack:.004,decay:held(.32)},sources);
      oscillator(ctx,dest,at,{hz:hz*2.007,level:v*.046,attack:.004,decay:held(.17)},sources);
      oscillator(ctx,dest,at+.009,{hz:hz*3.01,level:v*.025,attack:.005,decay:held(.091,.009)},sources);
      break;
    }
    case 'pad': {
      const notes=Array.isArray(chord)&&chord.length?chord.filter(Number.isFinite).slice(0,5):[n??60];
      for(const pitch of notes){
        const hz=frequency(clamp(pitch,24,96));
        oscillator(ctx,dest,at,{type:'triangle',hz:hz*.997,level:v*.056,attack:Math.min(.104,held(.66)*.32),decay:held(.66)},sources);
        oscillator(ctx,dest,at+.013,{type:'triangle',hz:hz*1.003,level:v*.054,attack:Math.min(.118,held(.67,.013)*.32),decay:held(.67,.013)},sources);
        oscillator(ctx,dest,at+.018,{hz:hz*2,level:v*.020,attack:Math.min(.13,held(.48,.018)*.32),decay:held(.48,.018)},sources);
      }
      break;
    }
    case 'guitar':
      oscillator(ctx,dest,at,{type:'triangle',hz:frequency(n??55),level:v*.10,decay:held(.22)},sources);
      oscillator(ctx,dest,at,{type:'sine',hz:2*frequency(n??55),level:v*.045,decay:held(.12)},sources);break;
    case 'sax':
      for(const [harmonic,level] of [[1,.08],[2,.034],[3,.023],[5,.010]]) oscillator(ctx,dest,at,{hz:frequency(n??60)*harmonic,level:v*level,attack:Math.min(.034,held(.27)*.31),decay:held(.27)},sources);break;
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
  // Stops are part of the arrangement. Gate existing tails as well as new
  // hits so a short cut sounds like a stop, including when seeking into it.
  const stops=(Array.isArray(pattern.stops)?pattern.stops:[]).filter(x=>Number.isInteger(x?.startStep)&&Number.isInteger(x?.steps)&&x.steps>0&&x.startStep<lastIndex&&x.startStep+x.steps>initial)
    .map(x=>({from:Math.max(initial,x.startStep),to:Math.min(lastIndex,x.startStep+x.steps)}))
    .sort((a,b)=>a.from-b.from);
  const boundaries=[];
  for(const cut of stops){
    const prior=boundaries.at(-1);
    if(prior && cut.from<=prior.to)prior.to=Math.max(prior.to,cut.to);
    else boundaries.push(cut);
  }
  for(const {from,to} of boundaries){
    const begins=at+(from-initial)*step, ends=at+(to-initial)*step;
    if(from===initial)group.gain.setValueAtTime(0,begins);
    else if(typeof group.gain.linearRampToValueAtTime==='function'){
      group.gain.setValueAtTime(.80,Math.max(at,begins-.007));
      group.gain.linearRampToValueAtTime(0,begins);
    }else group.gain.setValueAtTime(0,begins);
    if(to<lastIndex)group.gain.setValueAtTime(.80,ends);
  }
  let cutIndex=0;
  // Live playback only keeps nearby Web Audio nodes active; offline rendering feeds one short chunk.
  const realtime=lookahead ?? (endBar-startBar>8 && typeof ctx.startRendering!=='function');
  const scheduleUntil=limit=>{
    if(stopped) return;
    for(;next<lastIndex;next++) {
      const offset=next%2 ? clamp(finite(pattern.swing,0),0,.4)*step : 0;
      const when=at+(next-initial)*step+offset;
      if(when>limit) break;
      if(realtime && when<ctx.currentTime-.025) continue; // avoid a burst if a tab was suspended.
      while(cutIndex<boundaries.length && boundaries[cutIndex].to<=next)cutIndex++;
      if(boundaries[cutIndex] && boundaries[cutIndex].from<=next && next<boundaries[cutIndex].to)continue;
      for(const track of tracks) {
        const velocity=clamp(finite(track.steps[next],0),0,1)*clamp(finite(track.volume??1,1),0,1);
        if(velocity<=0) continue;
        const n=track.notes?.[next], note=Number.isFinite(n)?clamp(n,24,96):undefined;
        const minor=Array.isArray(pattern.minorByBar)?pattern.minorByBar[Math.floor(next/16)]:pattern.minor;
        const local=next%16, bar=Math.floor(next/16), style=track.styles?.[next] ?? pattern.genre;
        const explicitRoll=track.rolls?.[next];
        const roll=Number.isFinite(explicitRoll)?Math.round(clamp(explicitRoll,0,4)):pattern.literalRhythm?0:
          track.id==='hat' ? (style==='drill' && [7,15].includes(local) ? (bar%2 ? 2 : 1) : style==='bounce' && [6,15].includes(local) ? 2 : 0) : 0;
        const slide=track.id==='bass' ? (Number.isFinite(track.slides?.[next])?clamp(track.slides[next],-12,12):
          style==='drill' && local===14 ? (bar%2?7:-5) : style==='bounce' && local===13 ? -7 : 0) : 0;
        playHit(ctx,group,track.id,Math.max(ctx.currentTime,when),velocity,note,Boolean(minor),sources,{style,roll,slide,step,chord:track.chords?.[next],kit:track.kits?.[next]??pattern.kit,gate:track.gates?.[next]});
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
    const available=Math.min(length-offset,Math.ceil(((endBar-startBar)*240/bpm+.72)*sampleRate));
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
export const genesisTools=Object.freeze({generatePattern,generateArrangement,blendPatterns,extractPatternFeatures,retryPattern,patternDuration,analyzeAudio,resynthesizePercussion,updatePreference,schedulePattern,renderPattern,generateDrumBlueprint,generateFromRhythmSheet,readRhythmSheet,rhythmFingerprint,rhythmSheetFromAnalysis,composeFromRoot,describeRoot,approveArrangement});

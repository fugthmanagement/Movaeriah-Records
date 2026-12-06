export const genres = [
  {id:'hiphop',label:'Hip-Hop / Trap',bpm:142},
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
  gospel: {kick:[0,5,10,13], snare:[8], clap:[8,15], hat:[0,2,4,6,8,10,12,14], openhat:[7,15], bass:[0,5,10,13], keys:[0,4,8,12], sax:[6,14], roots:[36,41,45,43]},
  rnb: {kick:[0,7,10], snare:[4,12], clap:[12], hat:[0,2,5,8,10,13], openhat:[15], bass:[0,7,10], keys:[0,6,11], sax:[11,14], roots:[33,38,43,40], minor:true},
  country: {kick:[0,8], snare:[4,12], hat:[0,2,4,6,8,10,12,14], bass:[0,8], keys:[0,8], guitar:[0,2,4,6,8,10,12,14], roots:[43,48,43,50]}
};
const variants = ['pocket','busy','sparse','fills'];
function validVariant(x) { return variants.includes(x); }
export function updatePreference(preferences, pattern, reward) {
  if (!Object.hasOwn(grooves,pattern?.genre) || !validVariant(pattern.variant)) return {...preferences};
  const state = {...(preferences?.[pattern.genre] || {})};
  const current = clamp(finite(state[pattern.variant],0),-1,1);
  // Every rating ends the state: Q(s,a) <- Q(s,a) + alpha * (reward - Q(s,a)).
  state[pattern.variant] = current + 0.35*(clamp(finite(reward,0),-1,1)-current);
  return {...preferences,[pattern.genre]:state};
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
  const swing = genre === 'rnb' ? .19 : genre === 'country' ? .07 : .03;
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
      for (const hit of hits) {
        const index=bar*16+hit;
        steps[index]=.47+.41*rng();
        const root=g.roots[bar%g.roots.length];
        if (id==='bass') notes[index]=root + (hit===14 && variant==='busy' ? 12 : 0);
        if (id==='keys' || id==='guitar') notes[index]=root+12+(hit%3===1 ? 7 : 0);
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
  return {bpm,confidence,onsets,pauses,duration};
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
  osc.start(at);osc.stop(at+decay+.01);sources.push(osc);
}
function noise(ctx,dest,at,{type='highpass',hz=1500,level,decay=.12},sources) {
  const src=ctx.createBufferSource(), gain=ctx.createGain(), filter=ctx.createBiquadFilter();
  src.buffer=noiseBuffer(ctx);filter.type=type;filter.frequency.value=hz;
  gain.gain.setValueAtTime(Math.max(.0002,level),at);
  gain.gain.exponentialRampToValueAtTime(.0001,at+decay);
  src.connect(filter).connect(gain).connect(dest);
  src.start(at);src.stop(at+decay+.01);sources.push(src);
}
function playHit(ctx,dest,id,at,v,n,minor,sources) {
  switch(id){
    case 'kick': oscillator(ctx,dest,at,{hz:145,end:46,level:v*.58,decay:.30},sources); break;
    case 'snare':
      noise(ctx,dest,at,{hz:1500,level:v*.27,decay:.15},sources);
      oscillator(ctx,dest,at,{type:'triangle',hz:191,end:112,level:v*.12,decay:.11},sources);break;
    case 'clap': for(const offset of [0,.012,.024]) noise(ctx,dest,at+offset,{type:'bandpass',hz:2050,level:v*.16,decay:offset?.10:.042},sources);break;
    case 'hat': noise(ctx,dest,at,{hz:6700,level:v*.13,decay:.05},sources);break;
    case 'openhat': noise(ctx,dest,at,{hz:5800,level:v*.12,decay:.29},sources);break;
    case 'bass': oscillator(ctx,dest,at,{hz:frequency(n??36)*1.04,end:frequency(n??36),level:v*.30,attack:.01,decay:.33},sources);break;
    case 'keys': for(const interval of [0,minor?3:4,7]) oscillator(ctx,dest,at,{type:'triangle',hz:frequency((n??48)+interval),level:v*.055,attack:.02,decay:.44},sources);break;
    case 'guitar':
      oscillator(ctx,dest,at,{type:'triangle',hz:frequency(n??55),level:v*.10,decay:.22},sources);
      oscillator(ctx,dest,at,{type:'sine',hz:2*frequency(n??55),level:v*.045,decay:.12},sources);break;
    case 'sax':
      for(const [harmonic,level] of [[1,.08],[2,.034],[3,.023],[5,.010]]) oscillator(ctx,dest,at,{hz:frequency(n??60)*harmonic,level:v*level,attack:.034,decay:.27},sources);break;
  }
}
function checkPattern(pattern){
  if(!pattern || !Array.isArray(pattern.tracks)) throw new TypeError('A generated beat pattern is required.');
  return {bpm:clamp(finite(pattern.bpm,120),55,200), bars:Math.round(clamp(finite(pattern.bars,4),1,8))};
}
export function schedulePattern(ctx, pattern, {at=ctx.currentTime+.035,destination=ctx.destination}={}) {
  const {bpm,bars}=checkPattern(pattern);
  const step=15/bpm, duration=bars*16*step;
  const sources=[], group=ctx.createGain();
  group.gain.value=.80;group.connect(destination);
  at=Math.max(ctx.currentTime,finite(at,ctx.currentTime));
  for(const track of pattern.tracks.slice(0,24)) {
    if(!track || track.mute || !Array.isArray(track.steps)) continue;
    for(let i=0;i<Math.min(track.steps.length,bars*16);i++){
      const velocity=clamp(finite(track.steps[i],0),0,1)*clamp(finite(track.volume??1,1),0,1);
      if(velocity<=0) continue;
      const offset=i%2 ? clamp(finite(pattern.swing,0),0,.4)*step : 0;
      const n=track.notes?.[i], note=Number.isFinite(n)?clamp(n,24,96):undefined;
      playHit(ctx,group,track.id,at+i*step+offset,velocity,note,Boolean(pattern.minor),sources);
    }
  }
  return {duration, stop(){ for (const source of sources){try{source.stop();}catch{}} group.disconnect(); }};
}
export function renderPattern(pattern, {sampleRate=44100}={}) {
  const {bpm,bars}=checkPattern(pattern);
  sampleRate=Math.round(clamp(finite(sampleRate,44100),8000,96000));
  const Offline=globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  if(!Offline) throw new Error('WAV rendering is not available in this browser.');
  const duration=bars*16*15/bpm + .5;
  const ctx=new Offline(2,Math.ceil(duration*sampleRate),sampleRate);
  schedulePattern(ctx,pattern,{at:0});
  return ctx.startRendering();
}
export const genesisTools=Object.freeze({generatePattern, analyzeAudio, updatePreference, schedulePattern, renderPattern});


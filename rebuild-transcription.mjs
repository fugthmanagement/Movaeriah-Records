// Local note/onset estimation from already separated stems, with no external runtime.
export const TRANSCRIPTION_SAMPLE_RATE = 11025;
export const TRANSCRIPTION_SEGMENT_SECONDS = 5;
export const TRANSCRIPTION_LANES = Object.freeze([
  Object.freeze({ id:'kick', label:'Kick', instrument:'kick', role:'drums' }),
  Object.freeze({ id:'snare', label:'Snare', instrument:'snare', role:'drums' }),
  Object.freeze({ id:'hat', label:'Hi-hat', instrument:'hat', role:'drums' }),
  Object.freeze({ id:'bass', label:'Bass', instrument:'bass', role:'bass' }),
  Object.freeze({ id:'melody', label:'Pitched layer', instrument:'piano', role:'other' })
]);
const limit = (n, a, b) => Math.min(b, Math.max(a, n));
const num = (x, def) => typeof x === 'number' && Number.isFinite(x) ? x : def;
const ms = x => Math.round(x * 1000) / 1000;
const q = (array, p) => array.length ? [...array].sort((a,b)=>a-b)[Math.floor((array.length - 1)*p)] : 0;
const mean = x => x.reduce((a,b)=>a+b,0) / Math.max(1,x.length);
const hz = m => 440 * 2 ** ((m - 69) / 12);
const midi = f => 69 + 12 * Math.log2(f / 440);
const sourceLink = Symbol("rebuild-private-stems");
const liveSources = new WeakMap();
let nextId = 0;
const abort = signal => signal?.reason ?? new DOMException('Cancelled.', 'AbortError');
const check = signal => { if (signal?.aborted) throw abort(signal); };

function normalizeSettings(input = {}) {
  const bassMinHz = limit(num(input.bassMinHz, 26), 20, 180);
  const melodyMinMidi = Math.round(limit(num(input.melodyMinMidi, 48), 35, 87));
  const timbres = ['piano','epiano','strings','organ','bell','flute','sax','brass','guitar','pad','pluck'];
  return {
    sensitivity: limit(num(input.sensitivity, .55), 0, 1),
    bassMinHz, bassMaxHz: limit(num(input.bassMaxHz, 230), bassMinHz + 10, 325),
    melodyMinMidi, melodyMaxMidi: Math.round(limit(num(input.melodyMaxMidi, 91), melodyMinMidi + 3, 105)),
    maxVoices: Math.round(limit(num(input.maxVoices, 2), 1, 3)),
    melodyInstrument: timbres.includes(input.melodyInstrument) ? input.melodyInstrument : 'piano'
  };
}

function spectrum(samples, frame, windowSize, fftSize) {
  const real = new Float64Array(fftSize);
  const imag = new Float64Array(fftSize);
  const begin = frame - Math.floor(windowSize / 2);
  let power = 0;
  for (let i = 0; i < windowSize; i++) {
    const val = (samples[begin + i] || 0) * (.5 - .5 * Math.cos(2 * Math.PI * i / (windowSize - 1)));
    real[i] = val;
    power += val * val;
  }
  for (let i = 1, j = 0; i < fftSize; i++) {
    let bit = fftSize >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [real[i], real[j]] = [real[j], real[i]];
  }
  for (let len = 2; len <= fftSize; len *= 2) {
    const ang = -2 * Math.PI / len, cs = Math.cos(ang), sn = Math.sin(ang);
    for (let i = 0; i < fftSize; i += len) {
      let wr = 1, wi = 0;
      for (let j = 0; j < len / 2; j++) {
        const k=i+j, z=k+len/2;
        const vr=real[z]*wr-imag[z]*wi, vi=real[z]*wi+imag[z]*wr;
        real[z]=real[k]-vr; imag[z]=imag[k]-vi;
        real[k]+=vr; imag[k]+=vi;
        const old=wr; wr=wr*cs-wi*sn; wi=old*sn+wi*cs;
      }
    }
  }
  const bins = real.subarray(0, fftSize / 2 + 1);
  for (let i = 0; i < bins.length; i++) bins[i] = Math.hypot(real[i], imag[i]);
  return { bins, rms: Math.sqrt(power / windowSize) };
}
function interp(bins,index) {
  if (index < 0 || index >= bins.length-1) return 0;
  const i=Math.floor(index), a=index-i;
  return bins[i]*(1-a)+bins[i+1]*a;
}
function peakList(bins, binHz, min, max) {
  const peaks=[];
  for(let i=Math.max(1,Math.floor(min/binHz));i<Math.min(bins.length-1,Math.ceil(max/binHz));i++) {
    if(bins[i]<bins[i-1] || bins[i]<=bins[i+1]) continue;
    const a=Math.log(bins[i-1]+1e-10), b=Math.log(bins[i]+1e-10), c=Math.log(bins[i+1]+1e-10);
    const frac=limit(.5*(a-c)/Math.min(-1e-9,a-2*b+c),-.5,.5);
    const frequency=(i+frac)*binHz;
    if(frequency>=min && frequency<=max) peaks.push({frequency,amp:bins[i],bin:i});
  }
  return peaks.sort((a,b)=>b.amp-a.amp);
}

function framePitchs(spec, rate, setting, bass) {
  const { bins } = spec;
  const binHz=rate/(2*(bins.length-1));
  const min=bass ? setting.bassMinHz : hz(setting.melodyMinMidi-.55);
  const max=bass ? setting.bassMaxHz : hz(setting.melodyMaxMidi+.55);
  let bandPower=0;
  for(let i=Math.floor(min/binHz);i<Math.min(bins.length,Math.ceil(max/binHz));i++) bandPower+=bins[i]**2;
  const peaks=peakList(bins,binHz,min,max).slice(0,bass?9:15);
  const top=peaks[0]?.amp ?? 0;
  if (top < .008) return [];
  const evidence=peaks.filter(p=>p.amp>=top*(bass?.19:.40-.22*setting.sensitivity))
    .map(p=>{
      const notes=midi(p.frequency);
      const amp=interp(bins,p.frequency/binHz);
      const supports=[2,3,4].map(h=>interp(bins,p.frequency*h/binHz));
      const fold=(supports[0]*.26+supports[1]*.13+supports[2]*.08);
      return {...p,pitch:Math.round(notes),score:amp+(bass?fold*.88:fold),rawRms:spec.rms,
          tuning:Math.abs(notes-Math.round(notes)),powerShare:amp**2/Math.max(1e-12,bandPower)};
    })
    .sort((a,b)=>b.score-a.score);
  if (bass) {
    const selected=evidence[0];
    if (!selected || selected.powerShare<.045) return [];
    return [{...selected,confidence:limit(.46+.51*selected.powerShare+.10*(1-selected.tuning/.5),.35,.96)}];
  }
  const out=[];
  const lowerFundamentals=peakList(bins,binHz,Math.min(hz(36),min),min).slice(0,8);
  const harmonicSources=[...evidence,...lowerFundamentals];
  for(const p of evidence) {
    if(out.length>=setting.maxVoices) break;
    if(p.powerShare < .012 || out.some(a=>a.pitch===p.pitch)) continue;
    const harmonic=harmonicSources.some(a=>{
      if(a.frequency>=p.frequency*.8 || a.amp<p.amp*(out.length?1.05:1.45)) return false;
      const ratio=p.frequency/a.frequency, harmonic=Math.round(ratio);
      return harmonic>=2 && harmonic<=6 && Math.abs(ratio-harmonic)<=harmonic*.017;
    });
    if(harmonic) continue;
    const confidence=limit(.29+.60*p.amp/top+.22*p.powerShare-.16*p.tuning,.25,.90);
    out.push({...p,confidence});
  }
  return out;
}

function pitched(samples, rate, start, end, settings, bass) {
  if (!samples?.length) return [];
  const windowSize=bass?2048:1536, fftSize=bass?8192:4096, step=bass?192:220;
  const frameTime=step/rate;
  const span=end-start;
  const frames=[];
  const rms=[];
  let peakEnergy=0;
  for(let n=0;n<=Math.ceil(span/frameTime);n++) {
    const t=start+n*frameTime;
    const spec=spectrum(samples,Math.round(t*rate),windowSize,fftSize);
    frames.push(framePitchs(spec,rate,settings,bass));rms.push(spec.rms);
    peakEnergy=Math.max(peakEnergy,spec.rms);
  }
  if(peakEnergy<.00012) return [];
  const gate=Math.max(.00012,q(rms,.92)*(bass?.15-.09*settings.sensitivity:.18-.11*settings.sensitivity));
  const minFrames=bass?Math.max(4,Math.ceil(.075/frameTime)):Math.max(4,Math.ceil((.12-.05*settings.sensitivity)/frameTime));
  const records=new Map();
  const notes=[];
  const finish=(pitch,run)=>{
    if(run.count<minFrames || run.count/(run.last-run.first+1)<.64) return;
    const offset=(bass ? .52 : .3)*windowSize/rate;
    const noteStart=limit(start+run.first*frameTime+offset*.25,start,end);
    const noteEnd=limit(start+(run.last+1)*frameTime-offset*.32,noteStart,end);
    const duration=ms(noteEnd-noteStart);
    if(duration < .045) return;
    const velocity=limit(.24+.64*Math.sqrt(run.rms/run.count/Math.max(gate,q(rms,.95))),.24,.97);
    notes.push({start:ms(noteStart),duration,pitch,velocity:ms(velocity),confidence:ms(run.confidence/run.count)});
  };
  for(let n=0;n<frames.length;n++) {
    for(const [pitch,run] of records) {
      if(n-run.last>2) { finish(pitch,run); records.delete(pitch); }
    }
    if(rms[n]<gate) continue;
    for(const p of frames[n]) {
      let rec=records.get(p.pitch);
      if(!rec) {
        rec={first:n,last:n,count:0,rms:0,confidence:0};
        records.set(p.pitch,rec);
      }
      rec.last=n;rec.count++;rec.rms+=rms[n];rec.confidence+=p.confidence;
    }
  }
  for(const [pitch,run] of records) finish(pitch,run);
  // A bass lane is monophonic. Midpoint clipping neutralizes short spectral
  // crossfades at note boundaries without inventing an extra attack.
  notes.sort((a,b)=>a.start-b.start || a.pitch-b.pitch);
  if(bass) for(let n=0;n<notes.length-1;n++) {
    const a=notes[n], b=notes[n+1];
    if(a.start+a.duration>b.start) a.duration=ms(b.start-a.start);
  }
  return notes.filter(n=>n.duration>=.045);
}

function band(bins,df,lo,hi) {
  let p=0, count=0;
  for(let i=Math.max(1,Math.ceil(lo/df));i<Math.min(bins.length,Math.ceil(hi/df));i++) { p+=bins[i]**2;count++; }
  return Math.sqrt(p/Math.max(1,count));
}
function drumHits(samples,rate,start,end,settings) {
  const defaults={kick:[],snare:[],hat:[]};
  if(!samples?.length) return defaults;
  const N=1024, step=128, hop=step/rate;
  const bands=[];
  const binsHz=rate/N;
  const lead=Math.ceil(.05/hop);
  const count=Math.ceil((end-start)/hop)+lead+2;
  for(let n=0;n<count;n++) {
    const {bins}=spectrum(samples,Math.round((start+(n-lead)*hop)*rate),768,N);
    bands.push([band(bins,binsHz,23,152),band(bins,binsHz,170,430),
      band(bins,binsHz,660,3300),band(bins,binsHz,3500,rate/2-15)]);
  }
  const onset=bands.map((current,n)=>current.map((v,k)=>Math.max(0,v-bands[Math.max(0,n-2)][k])));
  const scales=[0,1,2,3].map(k=>Math.max(.006,q(onset.map(row=>row[k]),.965),Math.max(...onset.map(row=>row[k]))*.085));
  const scaled=onset.map(vals=>vals.map((v,k)=>v/scales[k]));
  const point=(i,c)=>Math.max(scaled[i]?.[c] ?? 0,scaled[i-1]?.[c] ?? 0,scaled[i+1]?.[c] ?? 0);
  const sensitivity=settings.sensitivity;
  const defs=[
    { name:'kick', which:0, midi:36, length:.14, spacing:.087, gate:Math.max(.18,.64-.55*sensitivity),
      decide:i=>point(i,0)>=.26*point(i,1) && bands[i][0]>=.75*bands[i][1] && bands[i][0]>=.58*bands[i][2] },
    { name:'snare', which:2, midi:38, length:.12, spacing:.079, gate:Math.max(.22,.75-.58*sensitivity),
      decide:i=>point(i,1)>.11 && bands[i][1]>=.18*bands[i][3] && (bands[i][2]+.5*bands[i][1])>=bands[i][3]*.79 && (point(i,0)<point(i,2)*1.65 || point(i,2)>1.1) },
    { name:'hat', which:3, midi:42, length:.064, spacing:.046, gate:Math.max(.20,.70-.53*sensitivity),
      decide:i=>(point(i,3)>=.72*point(i,2) || point(i,1)<.25) && (bands[i][3]>=1.23*bands[i][2] || bands[i][1]<.13*bands[i][3]) }
  ];
  for(const d of defs) {
    const hits=[];
    for(let i=lead;i<scaled.length-1;i++) {
      const x=scaled[i][d.which];
      if(x<d.gate || x<scaled[i-1][d.which] || x<=scaled[i+1][d.which] || !d.decide(i)) continue;
      const time=Math.max(start,start+(i-lead)*hop+.009);
      if(time>=end-.012) continue;
      const prev=hits.at(-1);
      const event={time,strength:x};
      if(prev && time-prev.time<d.spacing) {
        if(prev.strength<x) hits[hits.length-1]=event;
      } else hits.push(event);
    }
    for(const h of hits) {
      if(d.name==='hat'&&defaults.snare.some(s=>Math.abs(s.start-h.time)<.023)&&h.strength<.78) continue;
      defaults[d.name].push({start:ms(h.time),duration:ms(Math.min(d.length,end-h.time)),
        pitch:d.midi,velocity:ms(limit(.29+.41*Math.sqrt(h.strength),.25,.98)),
        confidence:ms(limit(.28+.38*Math.sqrt(h.strength),.25,.88))});
    }
  }
  return defaults;
}

export function transcribeSegmentPCM(source, start, end, index, inputSettings = {}) {
  const rate=num(source?.sampleRate,TRANSCRIPTION_SAMPLE_RATE);
  if(!source || rate<8000 || rate>48000 || !Number.isFinite(start) || !Number.isFinite(end) || start<0 || !(end>start) || end-start>10.01) {
    throw Error('Invalid transcription segment.');
  }
  const settings=normalizeSettings(inputSettings);
  const drums=drumHits(source.drums,rate,start,end,settings);
  const noteMap={...drums,bass:pitched(source.bass,rate,start,end,settings,true),
    melody:pitched(source.other,rate,start,end,settings,false)};
  const lanes=TRANSCRIPTION_LANES.map(base=>{
    const notes=noteMap[base.id].map(n=>({...n,duration:ms(Math.min(n.duration,ms(end)-n.start))})).filter(n=>n.duration>=.012);
    return {...base,instrument:base.id==='melody'?settings.melodyInstrument:base.instrument,
      confidence:ms(mean(notes.map(n=>n.confidence))),notes};
  });
  return {index,start:ms(start),end:ms(end),settings,lanes};
}

export function transcribePCM(source, input = {}) {
  const duration=num(source?.duration,0);
  if(!(duration>0) || duration>60.02) throw Error('Choose a separated clip up to 60 seconds.');
  const segmentSeconds=limit(num(input.segmentSeconds,TRANSCRIPTION_SEGMENT_SECONDS),1,10);
  const segments=[];
  const count=Math.ceil(duration/segmentSeconds-1e-9);
  for(let index=0;index<count;index++) {
    check(input.signal);
    const start=index*segmentSeconds, end=Math.min(duration,start+segmentSeconds);
    segments.push(transcribeSegmentPCM(source,start,end,index,input.settings));
    input.onProgress?.({phase:'transcribe',progress:(index+1)/count,segmentIndex:index});
  }
  return {duration:ms(duration),segmentSeconds,segments,hasStemAudio:true,
    warnings:['Estimated pitches and hits, not independent isolated instruments. Overlapping sounds, bends, reverberation and bleed can cause missing or extra notes.','Stem audio stays local. Redo requires the original separation data.']};
}

async function decodeStems(stems, options) {
  if(!Array.isArray(stems)) throw Error('No separated audio is available.');
  const Offline=globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  if(!Offline) throw Error('This browser cannot decode the separated audio.');
  const context=new Offline(1,1,TRANSCRIPTION_SAMPLE_RATE);
  const source={sampleRate:TRANSCRIPTION_SAMPLE_RATE,duration:0};
  const wanted=['drums','bass','other'];
  let done=0;
  for(const name of wanted){
    check(options.signal);
    const stem=stems.find(s=>String(s?.name ?? s?.id ?? '').toLowerCase()===name);
    if(!(stem?.blob instanceof Blob)) throw Error('The '+name+' stem is missing.');
    const decoded=await context.decodeAudioData(await stem.blob.arrayBuffer());
    check(options.signal);
    if(decoded.duration>60.02) throw Error('Choose a separated clip up to 60 seconds.');
    const left=decoded.getChannelData(0);
    if(decoded.numberOfChannels===1) source[name]=left.slice();
    else {
      const right=decoded.getChannelData(1);
      let mono=0, first=0;
      const mix=new Float32Array(left.length);
      for(let i=0;i<left.length;i++) {mix[i]=(left[i]+right[i])*.5;mono+=mix[i]**2;first+=left[i]**2;}
      source[name]=mono<first*.10 ? left.slice() : mix;
    }
    source.duration=Math.max(source.duration,decoded.duration);
    options.onProgress?.({phase:'decode',progress:++done/wanted.length});
  }
  return source;
}

function runWorker(source, job, options) {
  check(options.signal);
  if(typeof Worker!=='function') {
    return new Promise((resolve,reject)=>setTimeout(()=>{
      try {
        check(options.signal);
        resolve(job.segment ? transcribeSegmentPCM(source,...job.segment) :
          transcribePCM(source,{...job.options,signal:options.signal,onProgress:options.onProgress}));
      } catch(e){ reject(e); }
    },0));
  }
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./rebuild-transcription.mjs',import.meta.url),{type:'module'});
    const cleanup=()=>{options.signal?.removeEventListener('abort',cancel);worker.terminate();};
    const fail=error=>{cleanup();reject(error);};
    const cancel=()=>fail(abort(options.signal));
    options.signal?.addEventListener('abort',cancel,{once:true});
    if(options.signal?.aborted){cancel();return;}
    worker.onmessage=({data})=>{
      if(data.type==='progress'){
        try{options.onProgress?.(data.value);}catch(e){fail(e);}
      } else if(data.type==='done'){cleanup();resolve(data.value);}
      else fail(Error(data.error??'Transcription failed.'));
    };
    worker.onerror=e=>fail(Error(e.message||'Could not start local note analysis.'));
    worker.onmessageerror=()=>fail(Error('The local transcription worker sent unreadable data.'));
    try{worker.postMessage({source,job});}catch(e){fail(e);}
  });
}
if(typeof WorkerGlobalScope!=='undefined'&&globalThis instanceof WorkerGlobalScope){
  globalThis.onmessage=({data:{source,job}})=>{
    try{
      const progress=value=>globalThis.postMessage({type:'progress',value});
      const value=job.segment ? transcribeSegmentPCM(source,...job.segment) : transcribePCM(source,{...job.options,onProgress:progress});
      if(job.segment) progress({phase:'transcribe',progress:1,segmentIndex:job.segment[2]});
      globalThis.postMessage({type:'done',value});
    }catch(error) {globalThis.postMessage({type:'error',error:error.message});}
  };
}

export async function transcribeStems(stems, options = {}) {
  const source=await decodeStems(stems, options);
  const result=await runWorker(source,{options:{segmentSeconds:options.segmentSeconds,settings:options.settings}},options);
  const sourceId='stem-'+Date.now().toString(36)+'-'+(++nextId).toString(36);
  const token={};
  liveSources.set(token,source);
  return {...result,sourceId,[sourceLink]:token};
}

export async function redoTranscription(result, segmentIndex, settings = {}, options = {}) {
  check(options.signal);
  const source=liveSources.get(result?.[sourceLink]);
  if(!source) throw Error('This sheet does not contain the stem audio. Reopen or separate the original audio before using Redo.');
  const position=result.segments.findIndex(s=>s.index===segmentIndex);
  if(position===-1) throw Error('Select a valid segment to redo.');
  const selected=result.segments[position];
  const replacement=await runWorker(source,{segment:[selected.start,selected.end,selected.index,{...selected.settings,...settings}]},options);
  const segments=[...result.segments];
  segments[position]=replacement;
  return {...result,segments};
}

export function releaseTranscription(result) {
  return liveSources.delete(result?.[sourceLink]);
}

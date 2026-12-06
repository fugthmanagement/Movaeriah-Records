import { estimateTempo } from './rebuild-tempo.mjs';
import { vocalActivity, reduceAlignedVocalBleed } from './rebuild-vocals.mjs';
// Local note/onset estimation from already separated stems, with no external runtime.
export const TRANSCRIPTION_SAMPLE_RATE = 11025;
export const TRANSCRIPTION_SEGMENT_SECONDS = 5;
export const TRANSCRIPTION_LANES = Object.freeze([
  Object.freeze({ id:'kick', label:'Kick', instrument:'kick', role:'drums' }),
  Object.freeze({ id:'snare', label:'Snare', instrument:'snare', role:'drums' }),
  Object.freeze({ id:'hat', label:'Hi-hat', instrument:'hat', role:'drums' }),
  Object.freeze({ id:'bass', label:'Bass', instrument:'bass', role:'bass' }),
  Object.freeze({ id:'melody', label:'Pitched layer', instrument:'piano', role:'other' }),
  Object.freeze({ id:'vocals', label:'Vocals', instrument:'voice', role:'vocals' })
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
    drumProfile: ['balanced','snare-focus','strict'].includes(input.drumProfile) ? input.drumProfile : 'balanced',
    uncertainNotes: ['keep','soften','skip'].includes(input.uncertainNotes) ? input.uncertainNotes : 'keep',
    confidenceFloor: limit(num(input.confidenceFloor,.52),.30,.72),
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

function shortRms(samples, center, width) {
  let e=0, sum=0;
  for(let i=center-(width>>1), end=i+width;i<end;i++) {
    const x=samples[i]||0;
    e+=x*x;sum+=x;
  }
  return Math.sqrt(Math.max(0,e/width-(sum/width)**2));
}

function repeatScore(samples, center, lag) {
  // Compare the band-limited waveform over several cycles. Stronger partials
  // at 2*f and 3*f still line up at their shared fundamental's period.
  if(lag<12) return 0;
  let xx=0, yy=0, xy=0, sx=0, sy=0;
  const width=Math.max(456,Math.min(1080,Math.round(lag*2.3)));
  const start=center-(width>>1)-(lag>>1);
  for(let j=0;j<width;j+=2){
    const x=samples[start+j]||0,y=samples[start+j+lag]||0;
    xx+=x*x; yy+=y*y; xy+=x*y; sx+=x; sy+=y;
  }
  const n=Math.ceil(width/2);
  return limit((xy-sx*sy/n)/Math.sqrt(Math.max(1e-18,(xx-sx*sx/n)*(yy-sy*sy/n))),-1,1);
}

function bassPitch(spec,samples,frame,rate,min,max,binHz) {
  const bins=spec.bins;
  const peaks=peakList(bins,binHz,min,Math.min(max*3.2,1200))
    .filter(p=>p.frequency<=max*3.1).slice(0,12);
  const top=peaks[0]?.amp??0;
  if(top<.008 || spec.rms<.00010) return [];
  const options=[];
  const available=peaks.filter(p=>p.amp>top*.105);
  for(const seed of available){
    for(let divisor=1;divisor<=3;divisor++){
      const f=seed.frequency/divisor;
      if(f<min||f>max || options.some(p=>Math.abs(midi(f)-midi(p.frequency))<.19)) continue;
      const near=(h)=>{
        const f0=f*h;
        const p=available.find(p=>Math.abs(p.frequency-f0)<Math.max(binHz*.85,f0*.022));
        return p ? p.amp/top : 0;
      };
      const h1=near(1),h2=near(2),h3=near(3),h4=near(4);
      // Reject theoretical subharmonics not supported by two relatively
      // prime, audible partials. Prevents moving a plain sine down an octave.
      if(h1<.105 && !(h2>.18&&h3>.18) && !(h3>.2&&h4>.2)) continue;
      const lag=Math.round(rate/f);
      let cor=-1;
      for(const d of [-2,0,2]){
        const candidate=repeatScore(samples,frame,lag+d);
        if(candidate>cor) cor=candidate;
      }
      if(cor<.43) continue;
      const pitch=midi(f);
      const tuning=Math.abs(pitch-Math.round(pitch));
      const score=.73*cor+.17*h1+.13*(h2*.47+h3*.40+h4*.13)-.018*tuning;
      const strength=Math.max(h1,.66*Math.min(h2,h3));
      options.push({frequency:f,pitch:Math.round(pitch),score,cor,tuning,strength});
    }
  }
  options.sort((a,b)=>b.score-a.score);
  if(!options.length) return [];
  const best=options[0], runner=options.find(x=>x.pitch!==best.pitch);
  const margin=limit(runner?(best.score-runner.score)/.16:1,0,1);
  return [{...best,confidence:limit(.18+.48*best.cor+.16*best.strength+.10*margin-.11*best.tuning,.27,.94)}];
}

function framePitchs(spec, rate, setting, bass, samples, frame) {
  const { bins } = spec;
  const binHz=rate/(2*(bins.length-1));
  const min=bass ? setting.bassMinHz : hz(setting.melodyMinMidi-.55);
  const max=bass ? setting.bassMaxHz : hz(setting.melodyMaxMidi+.55);
  if(bass) return bassPitch(spec,samples,frame,rate,min,max,binHz);
  let bandPower=0;
  for(let i=Math.floor(min/binHz);i<Math.min(bins.length,Math.ceil(max/binHz));i++) bandPower+=bins[i]**2;
  const peaks=peakList(bins,binHz,min,max).slice(0,15);
  const top=peaks[0]?.amp ?? 0;
  if (top < .008) return [];
  const evidence=peaks.filter(p=>p.amp>=top*(.40-.22*setting.sensitivity))
    .map(p=>{
      const notes=midi(p.frequency);
      const amp=interp(bins,p.frequency/binHz);
      const supports=[2,3,4].map(h=>interp(bins,p.frequency*h/binHz));
      const fold=(supports[0]*.26+supports[1]*.13+supports[2]*.08);
      return {...p,pitch:Math.round(notes),score:amp+fold,rawRms:spec.rms,
          tuning:Math.abs(notes-Math.round(notes)),powerShare:amp**2/Math.max(1e-12,bandPower)};
    })
    .sort((a,b)=>b.score-a.score);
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
    const confidence=limit(.25+.44*p.amp/top+.49*Math.sqrt(p.powerShare)-.25*p.tuning,.24,.89);
    out.push({...p,confidence});
  }
  return out;
}

function pitched(samples, rate, start, end, settings, bass, texture) {
  if (!samples?.length) return [];
  const windowSize=bass?2048:1536, fftSize=bass?8192:4096, step=bass?192:220;
  const frameTime=step/rate;
  const span=end-start;
  const frames=[];
  const rms=[], transients=[], brightness=[];
  let peakEnergy=0;
  for(let n=0;n<=Math.ceil(span/frameTime);n++) {
    const t=start+n*frameTime;
    const center=Math.round(t*rate);
    const spec=spectrum(samples,center,windowSize,fftSize);
    frames.push(framePitchs(spec,rate,settings,bass,samples,center));rms.push(spec.rms);
    transients.push(shortRms(samples,center,Math.round(rate*.016)));
    if(texture){
      const delta=rate/fftSize;
      let power=0,weighted=0;
      for(let k=Math.ceil(90/delta);k<Math.min(spec.bins.length,Math.ceil(4800/delta));k++){
        const p=spec.bins[k]**2;power+=p;weighted+=p*k*delta;
      }
      brightness.push(power>1e-8?weighted/power:0);
    }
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
    const stability=limit(run.count/Math.max(1,run.last-run.first+1),0,1);
    const strength=limit(run.rms/run.count/Math.max(gate,q(rms,.95)),.05,1);
    const confidence=limit(run.confidence/run.count*(.73+.16*stability+.11*Math.sqrt(strength)),.15,.94);
    notes.push({start:ms(noteStart),duration,pitch,velocity:ms(velocity),confidence:ms(confidence)});
  };
  const envelopeRef=Math.max(.0002,q(transients,.91));
  const splitDistance=Math.max(5,Math.ceil(.15/frameTime));
  const reattackMin=bass?.16:.12;
  let lastReattack=-1e6;
  for(let n=0;n<frames.length;n++) {
    if(n>=2&&n<frames.length-1&&n-lastReattack>=splitDistance) {
      const old=transients[n-1], before=Math.max(transients[n-2],transients[n-3]??0);
      const higher=Math.min(transients[n],transients[n+1]);
      if(higher>Math.max(envelopeRef*.28,old*2.5) && old<before*.83) {
        for(const [pitch,run] of records) {
          if((n-run.first)*frameTime>=reattackMin && frames[n].some(p=>p.pitch===pitch) &&
            old<Math.max(.00022,run.peak*.29)){
            run.last=Math.min(run.last,n-2);
            finish(pitch,run);
            records.delete(pitch);
            lastReattack=n;
          }
        }
      }
    }
    for(const [pitch,run] of records) {
      if(n-run.last>2) { finish(pitch,run); records.delete(pitch); }
    }
    if(rms[n]<gate) continue;
    for(const p of frames[n]) {
      let rec=records.get(p.pitch);
      if(!rec) {
        rec={first:n,last:n,count:0,rms:0,confidence:0,peak:0};
        records.set(p.pitch,rec);
      }
      rec.last=n;rec.count++;rec.rms+=rms[n];rec.confidence+=p.confidence;rec.peak=Math.max(rec.peak,transients[n]);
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
  const detected=notes.filter(n=>n.duration>=.045);
  if(texture){
    const active=rms.flatMap((r,k)=>r>=gate?[k]:[]);
    texture.activeFraction=active.length/Math.max(1,frames.length);
    texture.brightness=q(active.map(k=>brightness[k]),.5);
    texture.noteDuration=q(detected.map(n=>n.duration),.5);
    texture.crest=q(transients,.88)/Math.max(.0002,q(transients,.5));
  }
  return detected;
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
  const snareBias=settings.drumProfile==='snare-focus'?.12:settings.drumProfile==='strict'?-.10:0;
  const strictness=settings.drumProfile==='strict'?.12:0;
  const defs=[
    { name:'kick', which:0, midi:36, length:.14, spacing:.087, gate:Math.max(.18,.64-.55*sensitivity+strictness),
      decide:i=>point(i,0)>=.26*point(i,1) && bands[i][0]>=.75*bands[i][1] && bands[i][0]>=.58*bands[i][2] },
    { name:'snare', which:2, midi:38, length:.12, spacing:.079, gate:Math.max(.18,.75-.58*sensitivity-snareBias),
      decide:i=>point(i,1)>.11 && bands[i][1]>=.18*bands[i][3] && (bands[i][2]+.5*bands[i][1])>=bands[i][3]*.79 && (point(i,0)<point(i,2)*1.65 || point(i,2)>1.1) },
    { name:'hat', which:3, midi:42, length:.064, spacing:.046, gate:Math.max(.20,.70-.53*sensitivity+strictness),
      decide:i=>(point(i,3)>=.72*point(i,2) || point(i,1)<.25) && (bands[i][3]>=1.23*bands[i][2] || bands[i][1]<.13*bands[i][3]) }
  ];
  for(const d of defs) {
    const hits=[];
    for(let i=lead;i<scaled.length-1;i++) {
      const x=scaled[i][d.which];
      if(x<d.gate || x<scaled[i-1][d.which] || x<=scaled[i+1][d.which] || !d.decide(i)) continue;
      const time=Math.max(start,start+(i-lead)*hop+.009);
      if(time>=end-.012) continue;
      const [low,body,mid,high]=bands[i];
      const bodyRatio=body/Math.max(.001,high), edgeRatio=high/Math.max(.001,mid);
      const nearKick=defaults.kick.some(k=>Math.abs(k.start-time)<.028);
      const nearSnare=defaults.snare.some(k=>Math.abs(k.start-time)<.024);
      // Low + cymbal events can resemble the broadband shape of a snare.
      // Look for independent snare-body energy before adding a third label.
      if(d.name==='snare'&&nearKick) {
        const tail=bands[i+2]??bands[i];
        if(bodyRatio<1.54-snareBias*1.6 && tail[1]<tail[3]*(1.18-snareBias)) continue;
      }
      // A loud snare's own top edge is not automatically a separate hat.
      if(d.name==='hat'&&nearSnare&&edgeRatio<1.62+strictness&&bodyRatio>.45) continue;
      const character=d.name==='kick' ? limit(low/Math.max(.001,body)*.22,0,1) :
        d.name==='snare' ? limit(bodyRatio*.38,0,1) :
        limit(edgeRatio*.27+(1-limit(bodyRatio,0,1))*.30,0,1);
      const prev=hits.at(-1);
      const event={time,strength:x,character,overlaps:nearKick||nearSnare};
      if(prev && time-prev.time<d.spacing) {
        if(prev.strength<x) hits[hits.length-1]=event;
      } else hits.push(event);
    }
    for(const h of hits) {
      defaults[d.name].push({start:ms(h.time),duration:ms(Math.min(d.length,end-h.time)),
        pitch:d.midi,velocity:ms(limit(.29+.41*Math.sqrt(h.strength),.25,.98)),
        confidence:ms(limit(.19+.34*Math.sqrt(h.strength)+.27*h.character-(h.overlaps?.055:0),.22,.91))});
    }
  }
  return defaults;
}

function timbreSuggestions(id, notes, texture = {}) {
  if(!notes.length) return [];
  const out=[];
  const add=(instrument,label,reason)=>{if(!out.some(x=>x.instrument===instrument))out.push({instrument,label,reason});};
  if(id==='melody'){
    const sustaining=(texture.activeFraction>.71 && texture.crest<3.3) ||
      (texture.noteDuration>.32 && texture.crest<3.1);
    const bright=texture.brightness>780;
    const attacky=texture.crest>2.55 || texture.noteDuration<.20;
    if(bright) add('bells','Bright bell','A brighter patch can bring out the upper notes of this segment.');
    if(texture.brightness>=535 && texture.brightness<=780 && texture.crest>=1.29 && texture.noteDuration<=.23)
      add('piano','Recorded piano','A defined attack can keep these midrange note changes clear.');
    if(sustaining) add('pad','Soft strings / pad','A continuous texture can carry the longer notes without hard re-attacks.');
    if(attacky) add('pluck','Tight pluck','A short patch leaves space between the sharper attacks.');
    add('piano','Recorded piano','A clear neutral patch for checking pitch and note timing.');
    if(!bright) add('guitar','Soft guitar','A softer alternate color without the heavy sustained tail.');
    if(!sustaining) add('pad','Soft strings / pad','A sustained alternative if you want a less percussive result.');
  }else if(id==='bass'){
    const deep=q(notes.map(n=>n.pitch),.5)<=36;
    add(deep?'bass-deep':'bass-bright',deep?'Deep 808':'Bright bass',
      deep?'Most estimated notes sit in the sub register.':'An upper bass register can read more clearly with extra harmonic color.');
    add('bass','Recorded 808','A neutral substitute for comparing the bass note timing.');
  }else if(id==='snare'){
    add('snare','Recorded snare','A neutral patch for checking the transcribed backbeat.');
    add('snare-rim','Dry rim','A short alternative that separates fast accents.');
    add('snare-room','Room snare','A fuller alternate tone, not an identification of the source.');
  }
  return out.slice(0,3);
}

export function transcribeSegmentPCM(source, start, end, index, inputSettings = {}) {
  const rate=num(source?.sampleRate,TRANSCRIPTION_SAMPLE_RATE);
  if(!source || rate<8000 || rate>48000 || !Number.isFinite(start) || !Number.isFinite(end) || start<0 || !(end>start) || end-start>10.01) {
    throw Error('Invalid transcription segment.');
  }
  const settings=normalizeSettings(inputSettings);
  const drums=drumHits(source.drums,rate,start,end,settings);
  const texture={};
  const activity=vocalActivity(source,rate,start,end);
  const accompaniment=activity.length?reduceAlignedVocalBleed(source.other,source.vocals,rate,Math.floor((start-.10)*rate),Math.ceil((end+.10)*rate)):source.other;
  const noteMap={...drums,bass:pitched(source.bass,rate,start,end,settings,true),
    melody:pitched(accompaniment,rate,start,end,settings,false,texture),
    vocals:activity.length ? pitched(source.vocals,rate,start,end,{...settings,melodyMinMidi:40,melodyMaxMidi:87,maxVoices:1},false)
      .filter(n=>activity.some(r=>n.start+n.duration>r.start && n.start<r.start+r.duration)) : []};
  const lanes=TRANSCRIPTION_LANES.map(base=>{
    const notes=noteMap[base.id].flatMap(n=>{
      const uncertain=n.confidence<settings.confidenceFloor;
      if(uncertain&&settings.uncertainNotes==='skip') return [];
      const duration=ms(Math.min(n.duration,ms(end)-n.start));
      if(duration<.012) return [];
      const velocity=uncertain&&settings.uncertainNotes==='soften' ?
        ms(n.velocity*limit(.22+.63*n.confidence/settings.confidenceFloor,.3,.85)) : n.velocity;
      return [{...n,duration,velocity}];
    });
    const suggestions=timbreSuggestions(base.id,notes,texture);
    return {...base,instrument:base.id==='melody'?settings.melodyInstrument:base.instrument,
      confidence:ms(mean(notes.map(n=>n.confidence))),notes,suggestions,
      ...(base.id==='vocals'?{activity,hidden:true}:{})};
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
  const hits=segments.flatMap(s=>s.lanes.filter(l=>l.role==='drums').flatMap(l=>l.notes.map(n=>({...n,lane:l.id}))));
  const tempo=estimateTempo(hits,{duration});
  return {duration:ms(duration),segmentSeconds,segments,hasStemAudio:true,tempo,bpm:tempo?.bpm,
    warnings:['Estimated pitches and hits, not independent isolated instruments. Overlapping sounds, bends, reverberation and bleed can cause missing or extra notes.','Stem audio stays local. Redo requires the original separation data.']};
}

async function decodeStems(stems, options) {
  if(!Array.isArray(stems)) throw Error('No separated audio is available.');
  const Offline=globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  if(!Offline) throw Error('This browser cannot decode the separated audio.');
  const context=new Offline(1,1,TRANSCRIPTION_SAMPLE_RATE);
  const source={sampleRate:TRANSCRIPTION_SAMPLE_RATE,duration:0};
  const wanted=['drums','bass','other','vocals'];
  const has=name=>stems.some(s=>String(s?.name ?? s?.id ?? '').toLowerCase()===name && s.blob instanceof Blob);
  const total=wanted.filter(name=>name!=='vocals' || has('vocals')).length;
  let done=0;
  for(const name of wanted){
    check(options.signal);
    const stem=stems.find(s=>String(s?.name ?? s?.id ?? '').toLowerCase()===name);
    if(name==='vocals' && !(stem?.blob instanceof Blob)) continue;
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
    options.onProgress?.({phase:'decode',progress:++done/total});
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

function attachSource(result, source) {
  const sourceId='stem-'+Date.now().toString(36)+'-'+(++nextId).toString(36);
  const token={};
  liveSources.set(token,source);
  return {...result,sourceId,[sourceLink]:token};
}

export async function transcribeStems(stems, options = {}) {
  const source=await decodeStems(stems, options);
  const result=await runWorker(source,{options:{segmentSeconds:options.segmentSeconds,settings:options.settings}},options);
  return attachSource(result,source);
}

export async function restoreTranscription(result, stems, options = {}) {
  if(!Array.isArray(result?.segments)||!result.segments.length) throw Error('No saved analysis windows are available.');
  const source=await decodeStems(stems,options);
  if(result.segments.some(segment=>!Number.isFinite(segment?.start)||!Number.isFinite(segment?.end)||
    !Number.isInteger(segment?.index)||segment.start<0||segment.end<=segment.start||segment.end>source.duration+.025)) {
    throw Error('The locally saved stems do not match these analysis windows.');
  }
  return attachSource(result,source);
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

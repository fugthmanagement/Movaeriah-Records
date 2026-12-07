// Only these public project identifiers and explicitly selected musical fields leave Genesis.
export const DIAGNOSTIC_PROJECT=Object.freeze({
  name:'Movaeriah Records / Genesis',
  repository:'https://github.com/fugthmanagement/Movaeriah-Records',
  branch:'instrument-genesis',
  entry:'https://movaeriah-records.vercel.app/genesis.html',
  files:['genesis.html','rebuild-ui.mjs','rebuild-evaluator.mjs','rebuild-transcription.mjs','rebuild-basic-pitch.mjs','rebuild-mixer.mjs']
});
const round=(v,n=0)=>Math.round(v*10**n)/10**n;
const bounded=(v,lo,hi)=>Number.isFinite(v)?Math.min(hi,Math.max(lo,v)):null;
const duration=v=>bounded(v,0,1805);
const RETRY_MODES=['balanced','strict','snare-focus','keep','soften','skip'];
const TONES=new Set(['kick','snare','clap','hat','openhat','rim','perc','bass','bass-deep','bass-bright','808','piano','epiano','organ','guitar','violin','strings','pad','bells','synth','mallet','snare-rim','snare-room','flute','sax','brass','pluck','voice']);
const lanerole=l=>l?.id==='vocals'||l?.role==='vocals'?'vocals':
 ['kick','snare','clap','hat','openhat','rim','perc'].includes(l?.id)||l?.role==='drums'?'drums':
 l?.id==='bass'||l?.role==='bass'||l?.instrument?.startsWith('bass')?'bass':'accompaniment';
const median=items=>items.length?items.slice().sort((a,b)=>a-b)[Math.floor(items.length/2)]:null;
const toMs=v=>Math.round(v*1000);
export function onsetComparison(reference,rebuild,tolerance=.065){
 const candidates=[];
 for(let a=0;a<reference.length;a++)for(let b=0;b<rebuild.length;b++){
  const delta=rebuild[b]-reference[a];if(Math.abs(delta)<=tolerance)candidates.push({a,b,delta});
 }
 candidates.sort((x,y)=>Math.abs(x.delta)-Math.abs(y.delta));
 const refs=new Set(),hits=new Set(),offsets=[];
 for(const {a,b,delta} of candidates){if(refs.has(a)||hits.has(b))continue;refs.add(a);hits.add(b);offsets.push(delta);}
 const signed=median(offsets),absolute=median(offsets.map(Math.abs));
 return {referenceEvents:reference.length,rebuildEvents:rebuild.length,matched:offsets.length,
  coveragePct:reference.length?Math.round(offsets.length/reference.length*100):null,
  medianOffsetMs:signed===null?null:toMs(signed),medianAbsOffsetMs:absolute===null?null:toMs(absolute),matchingToleranceMs:toMs(tolerance)};
}
export function profilePcm(pcm,from=0,to=pcm?.duration){
 if(!pcm||!Number.isFinite(to)||from>=to)return null;
 const start=Math.max(0,Math.floor(from*pcm.sampleRate)),last=Math.min(pcm.length,Math.ceil(to*pcm.sampleRate));
 const views=Array.from({length:Math.min(pcm.numberOfChannels,2)},(_,i)=>pcm.getChannelData(i));
 let peak=0,energy=0,frames=0;const stride=Math.max(1,Math.floor((last-start)/240000));
 for(let i=start;i<last;i++){ // Peak considers each frame; RMS may subsample long audio.
  for(const v of views){const x=v[i];peak=Math.max(peak,Math.abs(x));if((i-start)%stride===0){energy+=x*x;frames++;}}
 }
 const db=v=>v>0?round(20*Math.log10(v),1):null;
 return {sampleRateHz:pcm.sampleRate,channels:views.length,durationSeconds:round((last-start)/pcm.sampleRate,3),
  peakDbfs:db(peak),rmsDbfs:db(Math.sqrt(energy/Math.max(1,frames)))};
}
// Detect transients on the isolated *drum group*, not the mixed song.
// Bands are proxies (not labels for individual kick/snare samples).
export function drumEvidence(pcm,start,end,notes){
 if(!pcm||start>=end||pcm.sampleRate<8000)return null;
 const rate=pcm.sampleRate,frames=Math.max(1,Math.round(rate*.01)),from=Math.max(0,Math.round(start*rate)),to=Math.min(pcm.length,Math.round(end*rate));
 const channels=Array.from({length:Math.min(2,pcm.numberOfChannels)},(_,i)=>pcm.getChannelData(i));
 let a=0,b=0,i=from;
 const alpha=1-Math.exp(-2*Math.PI*180/rate),beta=1-Math.exp(-2*Math.PI*2200/rate);
 const levels=[[],[],[]];
 for(;i<to;i+=frames){
  const stop=Math.min(to,i+frames),v=[0,0,0];
  for(let k=i;k<stop;k++){
   let x=0;for(const c of channels)x+=c[k]/channels.length;
   a+=alpha*(x-a);b+=beta*(x-b);
   v[0]+=a*a;v[1]+=(b-a)**2;v[2]+=(x-b)**2;
  }
  for(let j=0;j<3;j++)levels[j].push(Math.sqrt(v[j]/(stop-i)));
 }
 const roles=[['low','kick'],['mid','snare','clap'],['high','hat','openhat']];
 const results={};
 for(let j=0;j<roles.length;j++){
  const [band,...instruments]=roles[j],v=levels[j],peak=Math.max(0,...v),marks=[];
  const floor=Math.max(.0004,(median(v)??0)*1.8,peak*.08);
  for(let k=1;k<v.length;k++){
   const previous=Math.max(.00016,(v[k-1]+(v[k-2]??v[k-1]))/2);
   if(v[k]>=floor&&v[k]>=previous*1.6&&v[k]>= (v[k+1]??0)*.72&&(!marks.length||k-marks.at(-1)>=5))marks.push(k);
  }
  const expected=notes.filter(x=>instruments.includes(x.instrument)).map(x=>x.at);
  results[band]=onsetComparison(marks.map(m=>m*frames/rate),expected);
 }
 return results;
}

function notesFor(segment,setting,max=10000,offset=0,allowVocalEvents=false){
 const lanes=[];
 for(const lane of segment.lanes??[]){
  const role=lanerole(lane),patch=setting(lane), instrument=TONES.has(patch?.id)?patch.id:TONES.has(lane.instrument)?lane.instrument:role;
  const item={role,instrument,enabled:patch?.enabled!==false,standIn:lane.uncertain===true,notes:[]};
  if(role!=='vocals'||allowVocalEvents)for(const n of lane.notes??[]){
   if(max<=0||!Number.isFinite(n.start)||!Number.isFinite(n.duration)||n.duration<=0||!Number.isInteger(n.pitch)||n.pitch<0||n.pitch>127)continue;
   max--;
   item.notes.push({at:round(n.start-offset,3),duration:round(n.duration,3),midi:n.pitch,hz:round(440*2**((n.pitch-69)/12),2),velocity:bounded(n.velocity,0,1),confidence:bounded(n.confidence,0,1)});
  }
  item.noteCount=role==='vocals'&&!allowVocalEvents?null:(lane.notes?.length??0);
  lanes.push(item);
 }
 return {lanes,remaining:max};
}
function fitFields(fit){
 if(!fit)return null;
 return {score:bounded(fit.score,0,100),evidence:bounded(fit.confidence,0,100),
  timing:bounded(fit.metrics?.timing,0,100),density:bounded(fit.metrics?.density,0,100),energy:bounded(fit.metrics?.energy,0,100),register:bounded(fit.metrics?.register,0,100)};
}
const safeProfiles=['original','drums','bass','other','vocals'];
const cleanProfile=p=>p?Object.fromEntries(['sampleRateHz','channels','durationSeconds','peakDbfs','rmsDbfs'].filter(k=>p[k]===null||Number.isFinite(p[k])).map(k=>[k,p[k]])):null;
const onsetKeys=['referenceEvents','rebuildEvents','matched','coveragePct','medianOffsetMs','medianAbsOffsetMs','matchingToleranceMs'];
function cleanDrums(v){return v?Object.fromEntries(['low','mid','high'].filter(k=>v[k]).map(k=>[k,Object.fromEntries(onsetKeys.filter(n=>v[k][n]===null||Number.isFinite(v[k][n])).map(n=>[n,v[k][n]]))])):null;}
function reportAdvice(windows){
 const hints=[];
 let early=0,late=0,poor=0,strong=0;
 for(const w of windows)for(const m of Object.values(w.drumBands??{})){
  if(m.referenceEvents<2)continue;
  strong++;if(m.coveragePct<50)poor++;
  if(m.matched>=3&&m.medianOffsetMs>20)late++;
  if(m.matched>=3&&m.medianOffsetMs<-20)early++;
 }
 if(poor)hints.push('Some windows have low transient coverage in the isolated drums. Inspect missing or extra kick/snare/hat events in those windows.');
 if(late||early)hints.push('Some matched drum transients show a systematic '+(late&&early?'early/late':' '+(late?'late':'early')).trim()+' offset. Check the listed windows before shifting individual drum lanes; do not quantize the whole track.');
 if(!strong)hints.push('No reliable per-band drum comparison was available. Rebuild from a source with separated drums before diagnosing alignment.');
 if(windows.some(w=>w.lanes.some(l=>l.role==='accompaniment'&&l.standIn)))hints.push('Accompaniment uses unverified substitute patches. Check its note timing and pitch separately from the instrument sound.');
 if(windows.some(w=>w.fit?.evidence<38))hints.push('Low evidence in some windows; compare by ear rather than trusting the fit score.');
 return hints;
}

export function diagnosticPacket({source={},settings={},windows=[],variation=[],commit,setting=()=>({}),includeNotes=true,includeVocalEvents=false}={}){
 let budget=10000;
 const exportWindows=(items,withDiagnostics)=>items.slice(0,360).map(({segment,fit,drumBands})=>{
  const offset=segment.start,{lanes,remaining}=notesFor(segment,setting,includeNotes?budget:0,offset,includeVocalEvents);budget=remaining;
  const row={startSeconds:duration(segment.start),endSeconds:duration(segment.end),kept:segment.kept===true,
   retries:bounded(segment.retries??0,0,100000),lanes};
  if(withDiagnostics)Object.assign(row,{fit:fitFields(fit),drumBands:cleanDrums(drumBands)});
  return row;
 });
 const rebuild=exportWindows(windows,true);
 const newBeat=exportWindows(variation,false);
 return {
  format:'movaeriah-genesis-handoff',version:1,createdAt:new Date().toISOString(),project:{...DIAGNOSTIC_PROJECT,commit:/^[a-f0-9]{40}$/.test(commit??'')?commit:null},
  limitations:['Fit scores are heuristic signals about estimated notes, not measured instrument accuracy or perceptual similarity.','Drum bands compare likely transients from separated drum audio with note attacks; bleed and detection errors are possible. Positive offsets mean the rebuilt event is late.','New Beat is a creative variation, not a score against the source.','No audio, file names, accounts, secrets, private project IDs, or browser storage contents are embedded.'],
  source:{durationSeconds:duration(source.duration),profileStartSeconds:duration(source.profileStart),tempoBpm:bounded(source.bpm,20,300),
   audioAvailable:source.audioAvailable===true,method:['mixed-audio','supplied-stems','note-sheet'].includes(source.method)?source.method:'unknown',
   profiles:Object.fromEntries(safeProfiles.filter(k=>source.profiles?.[k]).map(k=>[k,cleanProfile(source.profiles[k])]))},
  settings:{enhancedPitch:settings.enhancedPitch===true,drumProfile:RETRY_MODES.includes(settings.drumProfile)?settings.drumProfile:null,
   uncertainNotes:RETRY_MODES.includes(settings.uncertainNotes)?settings.uncertainNotes:null},
  rebuild,newBeat,reconstruction:{windowCount:rebuild.length,fitWindowCount:rebuild.filter(w=>w.fit&&w.fit.evidence>=38).length},notesIncluded:includeNotes,vocalNotesIncluded:includeNotes&&includeVocalEvents,noteLimit:10000,
  nextChecks:reportAdvice(rebuild),
  prompt:'Continue Genesis from the public repository. Inspect the exact windows and metrics below. Separate alignment problems from uncertain notes or substitute instruments. Compare the original and rebuild by ear if audio is separately supplied. Patch the smallest verified issue, add a regression test, and never treat these scores as proof of a faithful reconstruction.'
 };
}

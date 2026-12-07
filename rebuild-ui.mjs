import { clock, readScore, makeScore, remixSegments, variationSourcePlan, isAccompanimentLane } from './rebuild-logic.mjs';
import { recordedInstruments, resolveLanePatch } from './sample-instruments.mjs';
import { wave } from './audio.js';
import { SOURCE_ROLES, alignSuppliedScore } from './rebuild-source-stems.mjs';
import { MIX_RATE, mixDefaults, mixSettings, mixDb, dbToGain, guardMixPeak } from './rebuild-mixer.mjs';
import { createRebuildJobStore, classifyLocalRebuild, normalizeAnalysisSpan, REBUILD_AUDIO_LIMIT } from './rebuild-jobs.mjs';
import { acceptReferenceRetry, chooseRetry, learnRetry, referenceFit } from './rebuild-evaluator.mjs';

const $=id=>document.getElementById(id), status=t=>{$('status').textContent=t;}, clipStatus=t=>{$('clip-status').textContent=t;};
const node=(name,txt)=>{const n=document.createElement(name);if(txt!=null)n.textContent=txt;return n;};
const errorText=e=>e instanceof Error?e.message:String(e);
const svgNS='http://www.w3.org/2000/svg', clip=(x,a,b)=>Math.max(a,Math.min(b,x));
const labelTime=x=>clock(x)+(x%1?'.'+Math.round((x%1)*10)%10:'');
const fallbackNames=Object.fromEntries(recordedInstruments.map(x=>[x.id,x.label]));
const allowedIds=Object.keys(fallbackNames);
let file, fileURL, decodedPromise, revision=0, ctx, bankCache, task, trackSeconds=0, bpm, manualBpm, segments=[], selectedId,
    currentPlayback, operation=0, remixed, selectedForNew=new Set(), lanePlan=new Map(), sessionTitle='Genesis rebuild', retryPolicy={}, fitBySegment=new Map();
const analysedWindows=new Map();
const initialMix=()=>({drums:'source',bass:'source',other:'source',vocals:'off'});
const groupName={drums:'Drums',bass:'Bass',other:'Accompaniment',vocals:'Vocals'};
let mixModes=initialMix(), mixLevels=mixDefaults(), directSourceRoles=null;
const laneRole=l=>l.id==='vocals'?'vocals':l.role==='drums'||['kick','snare','clap','hat','openhat'].includes(l.id)?'drums':
 l.role==='bass'||l.id==='bass'||l.instrument?.startsWith('bass')?'bass':'other';
const segmentsById=()=>segments.find(s=>s.id===selectedId);
const audioModule=()=>import('./sample-instruments.mjs');
const transcripts=()=>import('./rebuild-transcription.mjs');
const shownLanes=()=>[...new Map(segments.flatMap(s=>s.lanes.filter(l=>(l.notes.length||l.activity?.length)).map(l=>[l.id,l]))).values()];
function analysisSpan(){return normalizeAnalysisSpan($('analysis-span')?.value);}
function windowKey(offset,span=60){return Number(offset)+':'+normalizeAnalysisSpan(span);}
const localJobs=createRebuildJobStore();
let localJob, localStage='ready', localPending, saveTimer, exiting=false, stemMemory, importedPack, sourceSave;
const resumeRow=node('div'), jobText=node('p'), jobActions=node('div'), resumeButton=node('button','Resume saved step'),
 forgetButton=node('button','Remove saved copy');
resumeRow.className='card stack';jobText.className='muted';jobText.setAttribute('aria-live','polite');
jobActions.className='row';resumeButton.type=forgetButton.type='button';
jobActions.append(resumeButton,forgetButton);resumeRow.append(jobText,jobActions);$('status').before(resumeRow);
function localStatus(message){
 jobText.textContent=message||(!localJob?'Runs in this tab. Genesis is not a server background job.':
  'Saved on this device for recovery. Closing the tab pauses work; reopen Genesis to resume. Nothing is uploaded.');
 resumeButton.hidden=classifyLocalRebuild({...localJob,stage:localStage,pending:localPending})!=='resume';
 resumeButton.disabled=!!task||(!file&&localPending?.kind==='analyze');
 forgetButton.hidden=!localJob;
}
function persistentSnapshot(){
 return {
  title:sessionTitle, trackSeconds, bpm, manualBpm, directSourceRoles, mixModes, mixLevels, segments, selectedId, selectedForNew:[...selectedForNew],
  lanePlan:[...lanePlan], retryPolicy, fitBySegment:[...fitBySegment], windows:[...analysedWindows].map(([offset,state])=>[offset,{duration:state.duration,
   segmentSeconds:state.segmentSeconds,bpm:state.bpm,tempo:state.tempo,segments:state.segments,warnings:state.warnings}]),
  remixed, variationTone:$('variation-tone').value, span:analysisSpan(), settings:analysisChoices(), offset:Number($('window').value)||0, sourceName:$('source-label').dataset.name||null,
  ...(importedPack?{importedPack}:{}),
 };
}
async function saveLocal(stage=localStage,pending=localPending){
 if(!localJob)return false;
 const id=localJob.jobId;
 localStage=stage;localPending=pending;localStatus();
 try{
  const written=await localJobs.patch(id,{stage,pending,snapshot:structuredClone(persistentSnapshot())});
  if(!written&&localJob?.jobId===id){localJob=undefined;localStatus('Another tab replaced the saved job. This tab can keep working without a saved copy.');}
  return written;
 }catch(e){
  if(localJob?.jobId===id)localStatus('Saved copy couldn’t be updated. This tab can still work; export notes before closing. '+errorText(e));
  return false;
 }
}
function queueLocalSave(){
 if(!localJob)return;
 clearTimeout(saveTimer);
 saveTimer=setTimeout(()=>{void saveLocal();},170);
}
async function startLocal(file,name){
 clearTimeout(saveTimer);
 const stamp=revision;
 localJob=undefined;localStage='ready';localPending=undefined;
 localStatus('Saving this source on this device only…');
 try{
  const created=await localJobs.begin({file,name,snapshot:structuredClone(persistentSnapshot())});
  if(stamp!==revision)return;
  localJob=created;localStatus();
 }catch(e){
  if(stamp!==revision)return;
  localStatus('Local recovery is unavailable, but this tab can keep working. '+errorText(e));
 }
}
async function rememberedStems(offset,span){
 if(stemMemory?.key===windowKey(offset,span))return stemMemory.stems;
 if(!localJob)return null;
 try{return await localJobs.getStems(localJob.jobId,offset,span);}catch{return null;}
}
async function keepStems(offset,span,stems){
 stemMemory={key:windowKey(offset,span),stems};
 if(!localJob)return;
 try{
  const saved=await localJobs.rememberStems(localJob.jobId,offset,stems,span);
  if(!saved)localStatus('This tab has the stems, but couldn’t cache them for recovery. If you close it, this window may need separating again.');
 }catch{
  localStatus('This tab can keep working, but storage is full or restricted. If you close it, this window may need separating again.');
 }
}
async function inLocalJob(run){
 await sourceSave;
 const key=localJob?.jobId;
 if(!key||!navigator.locks?.request)return run();
 return navigator.locks.request('movaeriah-rebuild-'+key,{ifAvailable:true},async lock=>{
  if(!lock){localStatus('Another Genesis tab is already working on this saved job. Let it finish or close that tab first.');return;}
  return run();
 });
}
function restoreState(saved){
 const state=saved.snapshot||{};
 localJob=saved;localStage=saved.stage;localPending=saved.pending;
 sessionTitle=state.title||saved.source?.name||'Genesis rebuild';
 trackSeconds=Number.isFinite(state.trackSeconds)?state.trackSeconds:0;
 bpm=state.bpm;manualBpm=state.manualBpm;
 directSourceRoles=Array.isArray(state.directSourceRoles)?state.directSourceRoles.filter(r=>SOURCE_ROLES.includes(r)):null;
 mixModes={...initialMix(),...Object.fromEntries(SOURCE_ROLES.filter(r=>['source','notes','off'].includes(state.mixModes?.[r])).map(r=>[r,state.mixModes[r]]))};
 mixLevels=mixSettings(state.mixLevels,!!directSourceRoles);
 segments=Array.isArray(state.segments)?state.segments:[];
 selectedId=state.selectedId;selectedForNew=new Set(state.selectedForNew??[]);
 lanePlan=new Map(state.lanePlan??[]);retryPolicy=state.retryPolicy&&typeof state.retryPolicy==='object'?state.retryPolicy:{};fitBySegment=new Map(state.fitBySegment??[]);remixed=state.remixed;
 for(const [key,origin] of state.windows??[])analysedWindows.set(typeof key==='number'?windowKey(key,60):key,origin);
 if($('analysis-span'))$('analysis-span').value=localPending?.span??state.span??60;
 restoreChoices(localPending?.settings??state.settings);
 if(saved.file)installSource(saved.file,saved.source.name,{restore:true,offset:localPending?.offset??state.offset});
 else{
  working(false);
  status(segments.length?'Recovered this device’s editable notes. Original audio is unavailable.':'No saved source audio is available in this browser.');
 }
 if(state.importedPack?.scores?.length>1){importedPack=state.importedPack;drawImportPack();}
 drawAll();
 if(['auto','violin','notes'].includes(state.variationTone))$('variation-tone').value=state.variationTone;
 if(remixed?.segments?.length){
  $('new-result').hidden=false;$('variation-info').textContent=clock(remixed.duration)+' · recovered variation';
  drawRoll($('new-roll'),remixed.segments[0]);updateVariationSound();
 }
 const resume=classifyLocalRebuild(saved)==='resume';
 localStatus(resume?'Local work is paused. Resume the saved step here; an unfinished separation restarts only that window.':
  'Local source and editable notes recovered on this device. No background server job was running.');
}
forgetButton.onclick=async()=>{
 const old=localJob;
 if(!old)return;
 clearTimeout(saveTimer);
 localJob=undefined;localPending=undefined;
 try{await localJobs.clear(old.jobId);localStatus('Removed the saved local copy. This open tab can keep working until you close it.');}
 catch(e){localJob=old;localStatus('The saved copy could not be removed. '+errorText(e));}
};
resumeButton.onclick=()=>void inLocalJob(async()=>{
 const next=localPending;
 if(!next)return;
 if(next.kind==='redo'){const window=segments.find(s=>s.id===next.segmentId);if(window){choose(window);await retrySegment(window,next.mode,next.settings,next.learnedPlan);}}
 else if(file&&trackSeconds>0){$('window').value=next.offset;await analyzeWindow(next.offset,{reuse:true,span:next.span,settings:next.settings});}
 else localStatus('The source is still loading. Try Resume after the duration appears.');
}).catch(e=>localStatus(errorText(e)));
localStatus();
const stemRow=node('div'), stemChoice=node('select'), stemLabel=node('label','Isolated stem'), stemHear=node('button','▶ Isolated 5s'),
 stemPlayer=node('audio');
stemRow.className='row';stemRow.hidden=true;stemHear.type='button';stemPlayer.hidden=true;stemPlayer.controls=true;stemPlayer.preload='metadata';
stemPlayer.setAttribute('aria-label','Isolated source-stem audio');
for(const [id,name] of [['instrumental','Instrumental (no vocal stem)'],['drums','Drums'],['bass','Bass'],['other','Other / accompaniment'],['vocals','Vocals (when available)']]){
 const option=node('option',name);option.value=id;stemChoice.append(option);
}
stemLabel.append(stemChoice);stemRow.append(stemLabel,stemHear,stemPlayer);$('clip-status').before(stemRow);
const tempoRow=node('div'), tempoLabel=node('label','Tempo override (BPM)'), tempoNumber=node('input'), tempoText=node('span');
tempoRow.className='row';tempoRow.hidden=true;tempoNumber.type='number';tempoNumber.min=55;tempoNumber.max=200;
tempoNumber.step='any';tempoNumber.placeholder='Auto';tempoNumber.id='rebuild-bpm-override';tempoText.className='muted';
tempoLabel.append(tempoNumber);tempoRow.append(tempoLabel,tempoText);$('roll').before(tempoRow);
tempoNumber.onchange=()=>{
 const n=Number(tempoNumber.value);
 manualBpm=tempoNumber.value!==''&&Number.isFinite(n)&&n>=55&&n<=200?n:undefined;
 updateTempo(segmentsById());drawRoll($('roll'),segmentsById());queueLocalSave();
};
function tempoFor(s){
 const local=s?.origin?analysedWindows.get(windowKey(s.origin.offset,s.origin.span??60))?.tempo:null;
 return {bpm:manualBpm??local?.bpm??bpm,anchor:s?.origin?(local?.beatOffset!=null?s.origin.offset+local.beatOffset:s.start):0,local};
}
function updateTempo(s){
 tempoRow.hidden=!s;tempoNumber.value=manualBpm??'';
 const t=tempoFor(s);
 tempoText.textContent=manualBpm?'Manual tempo · visual guide only; notes stay in place.':
   t.local?.bpm?(t.local.confidence>=.65?'Estimated ':'Tentative ')+t.local.bpm+' BPM'+(t.local.alternateBpm?' · also plausible: '+t.local.alternateBpm:'')+' · notes stay in place.':
   Number.isFinite(t.bpm)?t.bpm+' BPM · notes stay in place.':'No reliable tempo in this section. Enter a BPM or try a longer range.';
}
const analysisControls=node('div');analysisControls.className='row';$('window-pick').after(analysisControls);
function analysisControl(title,id,choices) {
 const label=node('label',title), select=node('select');select.id=id;
 for(const [key,name] of choices){const option=node('option',name);option.value=key;select.append(option);}
 label.append(select);analysisControls.append(label);
 select.onchange=queueLocalSave;
 return select;
}
const drumProfile=analysisControl('Drum focus','rebuild-drum-profile',[['balanced','Balanced'],['snare-focus','Highlight snare'],['strict','Conservative drum detection']]);
const uncertainNotes=analysisControl('Uncertain notes','rebuild-uncertain-notes',[['keep','Keep for review'],['soften','Play more quietly'],['skip','Skip below confidence threshold']]);
const enhancedBox=node('input'), enhancedLabel=node('label','Detailed pitch model ');
enhancedBox.type='checkbox';enhancedBox.checked=true;enhancedBox.id='enhanced-pitch';enhancedLabel.append(enhancedBox);analysisControls.append(enhancedLabel);
enhancedBox.onchange=queueLocalSave;
function analysisChoices(){return {drumProfile:drumProfile.value,uncertainNotes:uncertainNotes.value,enhancedPitch:enhancedBox.checked};}
async function enhanceResult(result,stems,signal,offset=0,localSegments=result.segments,pitchFloor=.50){
 const blob=stems.find(x=>x.name==='other')?.blob;
 if(!blob)return {result,enhanced:false};
 const {refinePitchNotes}=await import('./rebuild-basic-pitch.mjs');
 const {applyAccompaniment}=await import('./rebuild-accompaniment.mjs');
 const end=localSegments.at(-1).end;
 const notes=[];
 for(let at=offset;at<end-.13;at+=30){
  const found=await refinePitchNotes(blob,{signal,kind:'other',offset:at,duration:Math.min(30,end-at),
   onProgress:p=>progress({message:'Reading pitched notes with the detailed model…',progress:p})});
  notes.push(...found.filter(n=>n.confidence>=pitchFloor).map(n=>({...n,start:n.start+at})));
 }
 let enhanced=false;
 const replace=new Map(localSegments.map(s=>[s.index,s]));
 const segments=result.segments.map(s=>{
  if(!replace.has(s.index))return s;
  const owned=notes.flatMap(n=>{
   const start=Math.max(s.start,n.start),end=Math.min(s.end,n.start+n.duration);
   return end-start>=.035?[{...n,start,duration:end-start}]:[];
  });
  if(!owned.length)return s;
  enhanced=true;
  return {...s,lanes:applyAccompaniment(s.lanes,owned)};
 });
 return {result:{...result,segments},enhanced};
}
function restoreChoices(settings){
 if(!settings)return;
 enhancedBox.checked=settings.enhancedPitch!==false;
 if(['balanced','snare-focus','strict'].includes(settings.drumProfile))drumProfile.value=settings.drumProfile;
 if(['keep','soften','skip'].includes(settings.uncertainNotes))uncertainNotes.value=settings.uncertainNotes;
}
let isolatedURL;
function abandonStem(){
 stemPlayer.pause();
 if(isolatedURL){URL.revokeObjectURL(isolatedURL);isolatedURL=undefined;}
 stemPlayer.removeAttribute('src');stemPlayer.hidden=true;
}
stemHear.onclick=async()=>{
 const s=segmentsById();
 if(!s?.origin)return;
 stop();abandonStem();
 const token=operation, selected=stemChoice.value;
 if(selected==='instrumental'){await playInstrumentalStems(s,token);return;}
 try {
  const stems=await rememberedStems(s.origin.offset,s.origin.span??60);
  if(token!==operation)return;
  const lane=stems?.find(item=>String(item.name??item.id).toLowerCase()===selected);
  if(!lane?.blob)throw Error('That isolated stem isn’t saved for this window. Rebuild the source window or choose another stem.');
  isolatedURL=URL.createObjectURL(lane.blob);stemPlayer.src=isolatedURL;stemPlayer.hidden=false;
  const start=s.start-s.origin.offset,duration=s.end-s.start;
  const go=async()=>{
   if(token!==operation)return;
   stemPlayer.currentTime=Math.min(Math.max(0,start),Math.max(0,stemPlayer.duration-.01));
   currentPlayback={type:'stem',player:stemPlayer,start:stemPlayer.currentTime,duration};
   try{await stemPlayer.play();clipStatus('Playing the isolated '+selected+' source · not the sampled rebuild.');}
   catch{clipStatus('Tap Play on the isolated source player. This audio is from the actual separated stem, not the note estimate.');}
  };
  if(stemPlayer.readyState>=1)await go();
  else stemPlayer.onloadedmetadata=()=>void go().catch(e=>clipStatus(errorText(e)));
 }catch(e){if(token===operation)clipStatus(errorText(e));}
};


async function playInstrumentalStems(s,token){
 try {
  const context=await ensureAudio();
  const buffers=await readStemBuffers(context,s.origin,['drums','bass','other']);
  if(token!==operation)return;
  if(buffers.length!==3)throw Error('These source stems are no longer stored. Rebuild the audio window to hear the instrumental.');
  const start=context.currentTime+.04,duration=s.end-s.start,gain=context.createGain();
  gain.gain.value=.85;gain.connect(context.destination);
  const sources=buffers.flatMap(buffer=>scheduleStem(context,gain,buffer,start,s.start-s.origin.offset,duration));
  currentPlayback={type:'rebuild',sources,gain,start,duration,context};
  clipStatus('Playing the separated instrumental · drums, bass and accompaniment. Residual voice bleed is possible.');
 }catch(e){if(token===operation)clipStatus(errorText(e));}
}
const stemBuffers=new WeakMap();
async function readStemBuffers(context,origin,names){
 if(!origin)return [];
 const stored=await rememberedStems(origin.offset,origin.span??60);
 return (await Promise.all(names.map(async name=>{
  const blob=stored?.find(s=>s.name===name)?.blob;
  if(!blob)return;
  let saved=stemBuffers.get(blob);
  if(!saved){
   saved=blob.arrayBuffer().then(data=>context.decodeAudioData(data));
   stemBuffers.set(blob,saved);saved.catch(()=>stemBuffers.delete(blob));
  }
  return saved;
 }))).filter(Boolean);
}
function scheduleStem(context,gain,buffer,start,offset,duration){
 const pos=Math.max(0,offset),length=Math.min(duration,buffer.duration-pos);
 if(length<=.005)return [];
 const source=context.createBufferSource(),level=context.createGain();
 source.buffer=buffer;source.connect(level);level.connect(gain);
 const fade=Math.min(.005,length/4);
 level.gain.setValueAtTime(0,start);level.gain.linearRampToValueAtTime(1,start+fade);
 level.gain.setValueAtTime(1,start+length-fade);level.gain.linearRampToValueAtTime(0,start+length);
 source.start(start,pos,length);
 source.onended=()=>{source.disconnect();level.disconnect();};
 return [source];
}

function selectView(){
 const views=['rebuild','new-beat','diagnostics'],requested=location.hash.slice(1);
 const next=views.includes(requested)?requested:'rebuild';
 for(const id of views){
  $(id).hidden=id!==next;
  if(id===next)$('tab-'+id).setAttribute('aria-current','page');else $('tab-'+id).removeAttribute('aria-current');
 }
 if(next==='new-beat')drawNewWindows();
}
window.addEventListener('hashchange',selectView);
selectView();
function setting(lane){
 if(lane.id==='vocals'){
  if(!lanePlan.has(lane.id))lanePlan.set(lane.id,{enabled:lane.hidden===false,id:'voice'});
  return lanePlan.get(lane.id);
 }
 if(!lanePlan.has(lane.id)){
  const suggested=lane.confidence>=.67&&lane.suggestions?.find(x=>allowedIds.includes(x.instrument));
  const enabled=lane.hidden===true?false:lane.hidden===false?true:lane.id!=='vocals';
  lanePlan.set(lane.id,{enabled,id:suggested?.instrument??resolveLanePatch(lane),suggested:Boolean(suggested)});
 }
 return lanePlan.get(lane.id);
}
async function ensureAudio(){
 const AC=window.AudioContext||window.webkitAudioContext;if(!AC)throw Error('Web Audio isn’t available in this browser.');
 ctx??=new AC();
 if(ctx.state!=='running')await ctx.resume();
 return ctx;
}
function stop(){
 operation++;
 if(currentPlayback?.sources)for(const s of currentPlayback.sources){try{s.stop();}catch{}}
 if(currentPlayback?.gain){try{currentPlayback.gain.disconnect();}catch{}}
 currentPlayback=undefined;
 $('original').pause();stemPlayer.pause();
 $('play-position').value=0;
}
$('stop').onclick=$('stop-new').onclick=stop;
$('original').addEventListener('play',()=>{
 if(currentPlayback?.type==='stem'){stemPlayer.pause();currentPlayback=undefined;operation++;}
 if(currentPlayback?.type==='rebuild'){
  const was=currentPlayback;
  for(const s of was.sources){try{s.stop();}catch{}}
  try{was.gain.disconnect();}catch{}
  currentPlayback=undefined;
  operation++;
 }
});
function clearWork(){
 directSourceRoles=null;mixModes=initialMix();mixLevels=mixDefaults();
 stop();abandonStem();segments=[];analysedWindows.clear();fitBySegment.clear();retryPolicy={};selectedId=undefined;bpm=undefined;manualBpm=undefined;remixed=undefined;
 selectedForNew=new Set();lanePlan=new Map();
 $('new-result').hidden=true;drawAll();
}
function loadWindows(offset){
 const opts=[];const span=analysisSpan(), maximum=Math.min(1800,trackSeconds);
 for(let start=0;start<maximum-.02;start+=span){
  const o=node('option',clock(start)+' – '+clock(Math.min(maximum,start+span)));o.value=start;opts.push(o);
 }
 $('window').replaceChildren(...opts);
 const start=Number(offset);
 if(Number.isFinite(start)&&opts.length)$('window').value=String(Math.min(Number(opts.at(-1).value),Math.floor(start/span)*span));
 $('analyze').disabled=Boolean(task)||!opts.length||!!directSourceRoles;
 $('window-pick').hidden=!!directSourceRoles||!opts.length;
}
if($('analysis-span'))$('analysis-span').onchange=()=>{
 loadWindows(Number($('window').value));queueLocalSave();
};
function installSource(src,name,{restore=false,offset=0}={}){
 const stamp=revision;
 file=src;decodedPromise=undefined;
 if(fileURL)URL.revokeObjectURL(fileURL);fileURL=URL.createObjectURL(src);
 const player=$('original');
 $('source-controls').hidden=false;$('window-pick').hidden=true;
 $('source-label').dataset.name=name;$('source-label').textContent=name;
 if(trackSeconds>0)loadWindows(offset);
 player.onloadedmetadata=()=>{
  if(stamp!==revision)return;
  trackSeconds=player.duration;
  if(!Number.isFinite(trackSeconds)||trackSeconds<=0){status('This browser couldn’t read the length of this audio. Try converting it to MP3 or WAV.');return;}
  $('source-label').textContent=name+' · '+clock(trackSeconds);
  loadWindows(offset);
  status(restore&&localPending?'Saved audio is ready. Resume the work on this device.':restore&&segments.length?'Audio and editable notes restored.':'Pick a window, then start the rebuild.');
  queueLocalSave();localStatus();
 };
 player.onerror=()=>{if(stamp===revision)status('This browser couldn’t open this file. Try a standard MP3 or WAV.');};
 player.src=fileURL;player.load();
}
function openAudioFile(src){
 if(!src)return;
 if(src.size>REBUILD_AUDIO_LIMIT){status('This browser workflow accepts files up to 128 MB. Try an MP3 or a trimmed clip.');return;}
 ++revision;task?.abort();task=undefined;decodedPromise=undefined;stemMemory=undefined;
 file=src;trackSeconds=0;working(false);$('progress').hidden=true;sessionTitle=src.name.replace(/\.[a-z0-9]+$/i,'');
 importedPack=undefined;drawImportPack();clearWork();
 installSource(src,src.name);
 sourceSave=startLocal(src,src.name);
}
$('source').onchange=()=>{
 const src=$('source').files[0];$('source').value='';openAudioFile(src);
};
const audioDrop=$('audio-drop');
audioDrop.ondragover=e=>{
 if(!e.dataTransfer?.types.includes('Files'))return;
 e.preventDefault();e.dataTransfer.dropEffect='copy';audioDrop.classList.add('dragging');
};
audioDrop.ondragleave=()=>audioDrop.classList.remove('dragging');
audioDrop.ondrop=e=>{
 e.preventDefault();audioDrop.classList.remove('dragging');
 const files=e.dataTransfer?.files;
 if(files?.length!==1){status('Drop one mixed audio file here, or use Original stems for separate tracks.');return;}
 openAudioFile(files[0]);
};

async function sourcePCM(src,signal){
 const Offline=window.OfflineAudioContext||window.webkitOfflineAudioContext;
 if(!Offline)throw Error('This browser cannot decode audio locally.');
 if(!decodedPromise)decodedPromise=(async()=>{
  const bytes=await src.arrayBuffer();
  return new Offline(2,1,44100).decodeAudioData(bytes);
 })().catch(e=>{decodedPromise=undefined;throw e;});
 const pcm=await decodedPromise;
 if(signal.aborted)throw new DOMException('Cancelled','AbortError');
 return pcm;
}
function cropPCM(data,start,length){
 const offset=Math.floor(start*data.sampleRate), frames=Math.max(1,Math.min(data.length-offset,Math.floor(length*data.sampleRate)));
 const channel=i=>data.getChannelData(Math.min(i,data.numberOfChannels-1)).subarray(offset,offset+frames);
 return wave({length:frames,sampleRate:data.sampleRate,numberOfChannels:2,getChannelData:channel});
}
function progress(update){
 const names={decode:'Reading the audio…',download:'Downloading the separation model…',load:'Loading the audio model…',separate:'Separating the stems…',encode:'Preparing the stems…',
  transcribe:'Estimating notes from the isolated stems…',analyze:'Estimating notes from the isolated stems…',analysis:'Estimating notes from the isolated stems…'};
 const p=$('progress');p.hidden=false;
 if(Number.isFinite(update?.progress))p.value=clip(update.progress,0,1);else p.removeAttribute('value');
 status(update?.message||names[update?.phase]||'Working on this device…');
}
function mergeWindow(offset,span,result){
 analysedWindows.set(windowKey(offset,span),result);
 const updates=result.segments.map((raw,i)=>({
  id:'audio:'+offset+':'+span+':'+i,start:raw.start+offset,end:raw.end+offset,origin:{offset,span,index:raw.index??i},kept:false,
  lanes:raw.lanes.map(lane=>({...lane,...(lane.activity?{activity:lane.activity.map(r=>({...r,start:r.start+offset}))}:{}),notes:lane.notes.map(n=>({...n,start:n.start+offset}))}))
 }));
 const start=offset,end=offset+(result.duration??60)-.005;
 const original=segments.filter(s=>s.start>=end||s.end<=start+.005||s.kept);
 for(const s of updates)if(!original.some(o=>o.kept&&Math.abs(o.start-s.start)<.05))original.push(s);
 segments=original.sort((a,b)=>a.start-b.start);
 const strongest=[...analysedWindows.values()].filter(x=>Number.isFinite(x.tempo?.bpm))
   .sort((a,b)=>(b.tempo.confidence-a.tempo.confidence)||(b.duration-a.duration))[0];
 if(strongest)bpm=strongest.tempo.bpm;
 selectedId=updates[0]?.id??segments[0]?.id;
}
function working(on){
 $('analyze').disabled=on||!file||!(trackSeconds>0)||!!directSourceRoles;
 $('cancel').disabled=!on;
 if($('analysis-span'))$('analysis-span').disabled=on;
 drumProfile.disabled=uncertainNotes.disabled=enhancedBox.disabled=on;
 $('window').disabled=on;
 $('retry').disabled=on||!segmentsById()?.origin;
 $('retry-learn').disabled=on||!segmentsById()?.origin||!file||segmentsById()?.kept;
 if(on)resumeButton.disabled=true;else localStatus();
}
async function getWindowStems(src,offset,signal,{cached=true,span=analysisSpan()}={}){
 const stamp=revision;
 const prior=cached?await rememberedStems(offset,span):null;
 if(signal.aborted||stamp!==revision)throw new DOMException('Cancelled','AbortError');
 if(prior)return prior;
 if(directSourceRoles)throw Error('The original tracks are no longer cached. Reopen the original stems to retry.');
 progress({phase:'decode',progress:0});
 const {separateStems}=await import('./stem-engine.mjs');
 let input=src;
 if(offset>0||trackSeconds>span-.02||src.size>24*1024*1024){
  const decoded=await sourcePCM(src,signal);
  input=cropPCM(decoded,offset,Math.min(span-.02,trackSeconds-offset));
 }
 const stems=await separateStems(input,{signal,onProgress:progress});
 if(signal.aborted||stamp!==revision)throw new DOMException('Cancelled','AbortError');
 await keepStems(offset,span,stems);
 return stems;
}
async function analyzeWindow(offset,{reuse=true,span=analysisSpan(),settings=analysisChoices()}={}){
 if(!file||task||directSourceRoles)return;
 if(!Number.isFinite(offset)||offset<0||offset>=trackSeconds){status('Pick a valid audio window before rebuilding.');return;}
 const src=file,stamp=revision,abort=new AbortController(),pending={kind:'analyze',offset,span,settings};
 task=abort;stop();working(true);
 try{
  const prior=reuse?await rememberedStems(offset,span):null;
  await saveLocal(prior?'transcribing':'separating',pending);
  const stems=prior??await getWindowStems(src,offset,abort.signal,{cached:false,span});
  if(stamp!==revision)return;
  if(abort.signal.aborted)throw new DOMException('Cancelled','AbortError');
  await saveLocal('transcribing',pending);
  const {transcribeStems}=await transcripts();
  let result=await transcribeStems(stems,{signal:abort.signal,onProgress:progress,segmentSeconds:5,settings}), detail='';
  if(settings.enhancedPitch!==false){
   try{const next=await enhanceResult(result,stems,abort.signal);result=next.result;
    detail=next.enhanced?' Detailed pitch pass applied.':' The detailed model found no usable pitches; kept the standard notes.';}
   catch(e){if(abort.signal.aborted)throw e;detail=' Detailed pitch was unavailable; kept the standard notes.';}
  }
  if(stamp!==revision)return;
  if(abort.signal.aborted)throw new DOMException('Cancelled','AbortError');
  mergeWindow(offset,span,result);drawAll();
  await saveLocal('ready',null);
  const noteCount=result.segments.reduce((n,s)=>n+s.lanes.reduce((k,l)=>k+l.notes.length,0),0);
  status(noteCount?noteCount+' estimated notes in '+result.segments.length+' windows. Compare A and B and correct one window at a time.'+detail:'No reliable notes were detected. Try a section with clearer instrumentation.');
 }catch(e){if(stamp===revision){
  if(!exiting)await saveLocal(abort.signal.aborted?'ready':'failed',abort.signal.aborted?null:pending);
  status(abort.signal.aborted?'Rebuild cancelled. Existing sections are unchanged.':errorText(e));
 }}finally{if(task===abort){task=undefined;working(false);$('progress').hidden=true;}}
}
$('cancel').onclick=()=>task?.abort();
$('analyze').onclick=()=>void inLocalJob(()=>analyzeWindow(Number($('window').value))).catch(e=>status(errorText(e)));
$('window').onchange=queueLocalSave;

function formatPitch(midi){
 return ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][midi%12]+(Math.floor(midi/12)-1);
}
function drawRoll(target,s){
 target.replaceChildren();
 if(!s){target.append(node('p','No window selected.'));return;}
 const svg=document.createElementNS(svgNS,'svg'), layers=s.lanes.filter(l=>setting(l).enabled);
 const h=Math.max(60,layers.length*37+28), first=103,w=430,total=s.end-s.start;
 svg.setAttribute('viewBox','0 0 560 '+h);svg.setAttribute('role','img');svg.setAttribute('aria-label','Note timing in this window');
 const add=(kind,attrs,text)=>{const el=document.createElementNS(svgNS,kind);for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);if(text)el.textContent=text;svg.append(el);return el;};
 for(let i=0;i<=Math.ceil(total);i++){
  const x=first+w*Math.min(1,i/total);
  add('line',{x1:x,x2:x,y1:15,y2:h-13,stroke:'#4b3d4e','stroke-width':1});
  if(i<total-.05)add('text',{x:x+2,y:12,fill:'#c7b8cc','font-size':10},i+'s');
 }
 if(target.id==='roll'){
  const t=tempoFor(s);
  if(Number.isFinite(t.bpm)){
   const beat=60/t.bpm;
   let n=Math.ceil((s.start-t.anchor)/beat);
   for(let i=0;i<40;i++,n++){
    const at=t.anchor+n*beat;
    if(at>=s.end)break;
    const x=first+w*(at-s.start)/total;
    add('line',{x1:x,x2:x,y1:16,y2:h-12,stroke:'#ffc48c','stroke-opacity':'.35','stroke-dasharray':'3 4','data-beat-guide':'true'});
   }
  }
 }
 const color=['#ffa7bf','#ffcf92','#95dbc8','#adbcff','#d5b0fc','#f2deb4','#fcb99f'];
 layers.forEach((l,i)=>{
  const y=21+i*37;
  add('text',{x:8,y:y+15,fill:'#f4eaf1','font-size':11},l.label.slice(0,16));
  add('line',{x1:first,x2:first+w,y1:y+25,y2:y+25,stroke:'#403345','stroke-width':.8});
  if(l.id==='vocals')for(const r of l.activity??[]){
   const x=first+w*clip((r.start-s.start)/total,0,1);
   add('rect',{x,y:y+7,width:Math.max(1,Math.min(first+w-x,r.duration*w/total)),height:17,fill:'#c492ef',opacity:.34,rx:2,'data-voice-range':'true'});
  }
  const pitches=l.notes.map(n=>n.pitch), baseline=pitches.length?Math.min(...pitches):60;
  for(const n of l.notes){
   const x=first+w*clip((n.start-s.start)/total,0,1),wid=Math.max(2,Math.min(first+w-x,n.duration*w/total));
   const box=add('rect',{x,y:y+18-clip(n.pitch-baseline,0,17),width:wid,height:5,fill:color[i%color.length],rx:2,'data-note':'true'});
   const tip=document.createElementNS(svgNS,'title');tip.textContent=formatPitch(n.pitch)+' · '+(n.start-s.start).toFixed(2)+'s';box.append(tip);
  }
 });
 target.append(svg);
}
function drawLanes(){
 const lanes=shownLanes(), root=$('lanes');
 root.replaceChildren(...lanes.map(l=>{
  const wrap=node('label'), flag=node('input'), choice=node('select'), pref=setting(l);
  flag.type='checkbox';flag.checked=pref.enabled;flag.setAttribute('aria-label','Include '+l.label);
  const updateVoiceLabel=()=>{info.textContent=pref.enabled?
   'Vocals · shown on sheet and included in Rebuilt playback when the local stem is available.':'Vocals · hidden and muted by default.';};
  const info=l.id==='vocals'?node('span'):null;
  flag.onchange=()=>{pref.enabled=flag.checked;stop();if(info)updateVoiceLabel();drawRoll($('roll'),segmentsById());drawNotes();if(remixed)drawRoll($('new-roll'),remixed.segments[0]);queueLocalSave();};
  if(l.id==='vocals'){
   updateVoiceLabel();wrap.append(flag,info);return wrap;
  }
  choice.setAttribute('aria-label','Sample for '+l.label);
  const tone=allowedIds.includes(pref.id)?pref.id:'piano';
  const suggestions=new Map((l.suggestions??[]).map(x=>[x.instrument,x]));
  for(const id of allowedIds){
   const proposal=suggestions.get(id), o=node('option',fallbackNames[id]+(proposal?' · suggested':''));
   o.value=id;if(proposal)o.title=proposal.reason;choice.append(o);
  }
  choice.value=tone;choice.onchange=()=>{pref.id=choice.value;pref.suggested=false;stop();queueLocalSave();};
  const confidence=Number.isFinite(l.confidence)?' · '+(l.confidence>=.67?'clearer':'estimate'):'';
  const name=l.label;
  const tag=pref.suggested?' · suggested patch, not source ID':l.uncertain?' · stand-in patch, instrument not identified':'';
  const label=node('span',name+confidence+tag);if(l.evidence)label.title=l.evidence;
  wrap.append(flag,label,choice);return wrap;
 }));
}
function editorField(label,v,min,max,step,action){
 const field=node('input');field.type='number';field.min=min;field.max=max;field.step=step;field.value=v;
 field.setAttribute('aria-label',label);
 field.onchange=()=>action(Number(field.value));
 return field;
}
function drawNotes(){
 const s=segmentsById(), root=$('note-edit');root.replaceChildren();
 if(!s||!$('note-details').open)return;
 const cards=[];
 for(const lane of s.lanes.filter(l=>setting(l).enabled)){
  if(!lane.notes.length)continue;
  for(const [idx,n] of lane.notes.entries()){
   const row=node('div');row.className='note-row';
   const remove=node('button','Remove');
   remove.onclick=()=>{stop();lane.notes.splice(idx,1);drawRoll($('roll'),s);drawNotes();queueLocalSave();};
   row.append(node('strong',lane.label),editorField('Note start seconds',(n.start-s.start).toFixed(2),0,(s.end-s.start)-.02,.01,x=>{
    if(!Number.isFinite(x))return;n.start=s.start+clip(x,0,s.end-s.start-.02);n.duration=Math.max(.02,Math.min(n.duration,s.end-n.start));stop();drawRoll($('roll'),s);drawNotes();queueLocalSave();
   }),editorField('MIDI pitch',n.pitch,0,127,1,x=>{
    if(!Number.isFinite(x))return;n.pitch=clip(Math.round(x),0,127);stop();drawRoll($('roll'),s);drawNotes();queueLocalSave();
   }),editorField('Note duration seconds',n.duration.toFixed(2),.02,(s.end-n.start),.01,x=>{
    if(!Number.isFinite(x))return;n.duration=clip(x,.02,s.end-n.start);stop();drawRoll($('roll'),s);drawNotes();queueLocalSave();
   }),remove);
   cards.push(row);
   if(cards.length>=150)break;
  }
  if(cards.length>=150)break;
 }
 const tools=node('div');tools.className='note-tools';
 for(const l of s.lanes.filter(l=>l.id!=='vocals'&&setting(l).enabled)){
  const plus=node('button','Add '+l.label+' note');
  plus.onclick=()=>{
   const last=l.notes.at(-1), at=last?Math.min(s.end-.06,last.start+.12):s.start;
   const drum={kick:36,snare:38,hat:42,openhat:46,clap:39};
   l.notes.push({start:at,duration:Math.min(.22,s.end-at),pitch:last?.pitch??drum[l.id]??(l.id==='bass'?40:60),velocity:.65});stop();drawRoll($('roll'),s);drawNotes();queueLocalSave();
  };
  tools.append(plus);
 }
 root.append(node('p','Each row: instrument, start within window (seconds), MIDI pitch, duration (seconds).'),...cards,tools);
}
$('note-details').ontoggle=drawNotes;
async function refreshReferenceFit(segment){const stamp=revision,output=$('fit-report');if(!segment?.origin||!file){if(output)output.textContent='Load original audio to score the reconstructed note map.';return null;}try{const pcm=await sourcePCM(file,{aborted:false});if(stamp!==revision)return null;const fit=referenceFit(pcm,segment);fitBySegment.set(segment.id,fit);if(segmentsById()?.id===segment.id&&output){const metrics=fit.metrics;output.textContent='Reference fit '+fit.score+'/100 · '+fit.confidence+'% confidence · timing '+metrics.timing+' · density '+metrics.density+' · energy '+metrics.energy+' · register '+metrics.register+'. '+fit.summary;}return fit;}catch(error){if(stamp===revision&&segmentsById()?.id===segment.id&&output)output.textContent='Reference fit is unavailable for this source. '+errorText(error);return null;}}
function choose(s){
 selectedId=s.id;
 for(const button of $('windows').children)button.setAttribute('aria-pressed',String(button.dataset.id===s.id));
 $('clip-label').textContent=labelTime(s.start)+' – '+labelTime(s.end)+(s.kept?' · kept':'');
 $('keep').textContent=s.kept?'Unkeep this 5s':'Keep this 5s';
 $('play-original').disabled=!file;
 stemRow.hidden=!s.origin;
 $('retry').disabled=Boolean(task)||!s.origin;
 $('retry-learn').disabled=Boolean(task)||!s.origin||!file||s.kept;
 updateTempo(s);drawRoll($('roll'),s);drawNotes();drawNewWindows();drawStemMixer(s);void refreshReferenceFit(s);
}
function drawAll(){
 $('rebuild-results').hidden=!segments.length;
 $('new-options').hidden=!segments.length;
 $('new-status').hidden=Boolean(segments.length);
 if(!segments.length){updateTempo(null);drawStemMixer(null);return;}
 $('windows').replaceChildren(...segments.map(s=>{
  const button=node('button',clock(s.start)+' – '+clock(s.end)+(s.kept?' ✓':''));
  button.dataset.id=s.id;button.onclick=()=>{stop();choose(s);clipStatus('');queueLocalSave();};return button;
 }));
 drawLanes();
 choose(segmentsById()||segments[0]);
}
$('keep').onclick=()=>{
 const s=segmentsById(); if(!s)return;
 s.kept=!s.kept;
 if(s.kept)selectedForNew.add(s.id);else selectedForNew.delete(s.id);
 drawAll();queueLocalSave();clipStatus(s.kept?'Kept. This window is selected for New Beat and will not be overwritten by a new pass.':'Not marked to keep.');
};
async function retrySegment(s,mode=$('retry-mode').value,settings=analysisChoices(),learnedPlan){
 if(!s?.origin||task)return;
 if(s.kept){clipStatus('Unkeep this window first so the approved version stays safe.');return;}
 const origin=s.origin, abort=new AbortController(),stamp=revision,
  pending={kind:'redo',offset:origin.offset,span:origin.span??60,segmentIndex:origin.index,segmentId:s.id,mode,settings,...(learnedPlan?{learnedPlan}:{})},key=windowKey(origin.offset,pending.span);
 let prior=analysedWindows.get(key);
 if(learnedPlan)settings={...settings,...learnedPlan.settings};
 if(!prior){clipStatus('Rebuild the larger original window before retrying this 5s section.');return;}
 const attempt=s.retries||0,sense={balanced:[.53,.63,.44][attempt%3],strict:.2,sensitive:.84}[mode];
 task=abort;stop();working(true);await saveLocal('redoing',pending);
 try{
  const {redoTranscription,restoreTranscription}=await transcripts();
  if(!prior.hasStemAudio){
   if(!file){clipStatus('Reopen the original audio to retry this window.');await saveLocal('ready',null);return;}
   const stems=await getWindowStems(file,origin.offset,abort.signal,{span:pending.span});
   prior=await restoreTranscription(prior,stems,{signal:abort.signal,onProgress:progress});
   if(stamp!==revision)return;
  if(abort.signal.aborted)throw new DOMException('Cancelled','AbortError');
   analysedWindows.set(key,prior);
  }
  let next=await redoTranscription(prior,origin.index,{...settings,sensitivity:learnedPlan?.settings?.sensitivity??sense,maxVoices:learnedPlan?.settings?.maxVoices??(mode==='strict'?1:mode==='sensitive'?3:2)},{signal:abort.signal,onProgress:progress});
  if(stamp!==revision)return;
  if(abort.signal.aborted)throw new DOMException('Cancelled','AbortError');
  let detail='';
  if(settings.enhancedPitch!==false){
   const target=next.segments.find(x=>x.index===origin.index);
   const stems=await rememberedStems(origin.offset,pending.span);
   if(stems&&target)try{
    const extra=await enhanceResult(next,stems,abort.signal,target.start,[target],learnedPlan?.settings?.confidenceFloor??.50);
    next=extra.result;detail=extra.enhanced?' Detailed pitch pass applied.':' The detailed model did not return usable pitches.';
   }catch(e){if(abort.signal.aborted)throw e;detail=' Detailed pitch was unavailable; kept the standard notes.';}
  }
  if(stamp!==revision||abort.signal.aborted)return;
  const raw=next.segments.find(x=>x.index===origin.index)??next.segments[origin.index];
  if(!raw)throw Error('The selected window could not be rebuilt.');
  const lanes=raw.lanes.map(l=>({...l,...(l.activity?{activity:l.activity.map(r=>({...r,start:r.start+origin.offset}))}:{}),notes:l.notes.map(n=>({...n,start:n.start+origin.offset}))}));
  let afterFit,accepted=true;
  if(learnedPlan){
   if(file){
    const pcm=await sourcePCM(file,abort.signal);
    if(stamp!==revision||abort.signal.aborted)return;
    afterFit=referenceFit(pcm,{...s,lanes});
   }
   accepted=acceptReferenceRetry(learnedPlan.before,afterFit);
   if(afterFit)retryPolicy=learnRetry(retryPolicy,learnedPlan,learnedPlan.before,afterFit);
  }
  s.retries=attempt+1;
  if(accepted){analysedWindows.set(key,next);s.lanes=lanes;}
  drawAll();
  await saveLocal('ready',null);
  const change=afterFit?' Reference fit '+learnedPlan.before.score+' → '+afterFit.score+'.':'';
  clipStatus(accepted?'Only '+clock(s.start)+' – '+clock(s.end)+' was re-estimated. Neighboring windows are unchanged.'+detail+change:
   'Kept the earlier notes: the guided retry did not give a reliable improvement.'+change);
  status(accepted?'Window re-estimated. Compare Original and Rebuilt again.':'Earlier reconstruction kept.');

 }catch(e){if(stamp===revision){
  if(!exiting)await saveLocal(abort.signal.aborted?'ready':'failed',abort.signal.aborted?null:pending);
  clipStatus(abort.signal.aborted?'Redo cancelled.':errorText(e));
 }}finally{if(task===abort){task=undefined;working(false);$('progress').hidden=true;}}
}
$('retry').onclick=()=>void inLocalJob(()=>retrySegment(segmentsById())).catch(e=>clipStatus(errorText(e)));
$('retry-learn').onclick=()=>void inLocalJob(async()=>{const segment=segmentsById(),stamp=revision;if(!segment||task||segment.kept)return;const before=await refreshReferenceFit(segment);if(stamp!==revision||segment!==segmentsById())return;if(!before){clipStatus('Load the source audio before running a reference-guided retry.');return;}const plan=chooseRetry(retryPolicy,before,segment.retries||0);$('retry-mode').value=plan.mode;clipStatus('Recommended retry: '+plan.id+' · '+plan.reason);await retrySegment(segment,plan.mode,{...analysisChoices(),...plan.settings},{...plan,before});}).catch(e=>clipStatus(errorText(e)));

function activeEvents(items,from,to,include=()=>true,patchFor=(l,id)=>id){
 const events=[];
 for(const s of items)for(const lane of s.lanes){
  const plan=setting(lane);if(lane.id==='vocals'||!plan.enabled||!include(lane,s))continue;
  for(const n of lane.notes)if(n.start>=from-.002&&n.start<to&&n.velocity>0){
   const start=Math.max(from,n.start);
   events.push({id:patchFor(lane,plan.id),role:laneRole(lane),at:start-from,duration:Math.min(n.start+n.duration,to)-start,pitch:n.pitch,velocity:n.velocity});
  }
 }
 return events;
}
async function playback(items,from,to,panelStatus=clipStatus,useVocals=false){
 stop();const token=operation;
 const events=activeEvents(items,from,to);
 const voiceWindows=useVocals?items.filter(s=>s.lanes.some(l=>l.id==='vocals'&&(l.activity?.length||l.notes.length)&&setting(l).enabled)):[];
 if(!events.length&&!voiceWindows.length){panelStatus('No enabled notes in this selection.');return;}
 try{
  const context=await ensureAudio(), sampler=await audioModule();
  panelStatus('Loading recorded samples…');
  const ids=[...new Set(events.map(e=>e.id))];
  const signature=ids.sort().join(',');
  if(bankCache?.signature!==signature){
   bankCache={signature,bank:sampler.loadInstrumentSamples(context,{ids})};
   bankCache.bank.catch(()=>{if(bankCache?.signature===signature)bankCache=undefined;});
  }
  const bank=await bankCache.bank;
  const bySource=new Map();
  const voice=await Promise.all(voiceWindows.map(async s=>{
   if(!s.origin)return {s};
   const key=windowKey(s.origin.offset,s.origin.span??60);
   if(!bySource.has(key))bySource.set(key,readStemBuffers(context,s.origin,['vocals']).catch(()=>[]));
   return {s,buffer:(await bySource.get(key))[0]};
  }));
  if(operation!==token)return;
  const gain=context.createGain();gain.gain.value=.68;gain.connect(context.destination);
  const start=context.currentTime+.045, sources=[];
  for(const e of events)sources.push(...sampler.scheduleSampleHit(context,bank,e.id,{at:start+e.at,velocity:e.velocity,note:e.pitch,
    gate:e.duration,destination:gain}));
  for(const {s,buffer} of voice)if(buffer){
   const a=Math.max(from,s.start),b=Math.min(to,s.end);
   sources.push(...scheduleStem(context,gain,buffer,start+a-from,a-s.origin.offset,b-a));
  }
  if(!sources.length){gain.disconnect();throw Error('The local vocal recording is not available. Rebuild the original audio window to hear it.');}
  currentPlayback={type:'rebuild',sources,gain,start,duration:to-from,context};
  panelStatus(voice.some(v=>v.buffer)?'Playing the rebuild with the actual isolated vocal stem.':
   voice.length?'Playing recorded instruments. Vocal notes are visible, but the source audio isn’t stored with this sheet.':'Playing with recorded samples.');
 }catch(e){if(operation===token)panelStatus(errorText(e));}
}
$('play-original').onclick=async()=>{
 const s=segmentsById();if(!file||!s)return;stop();
 const player=$('original');
 try{
  player.currentTime=s.start;
  currentPlayback={type:'original',start:s.start,duration:s.end-s.start};
  await player.play();
  clipStatus('Playing original · '+clock(s.start)+' – '+clock(s.end)+'.');
 }catch(e){clipStatus(errorText(e));}
};
$('play-rebuilt').onclick=()=>{const s=segmentsById();if(s)playback([s],s.start,s.end,clipStatus,true);};
$('play-all').onclick=()=>{if(segments.length)playback(segments,segments[0].start,segments.at(-1).end,clipStatus,true);};
setInterval(()=>{
 const p=currentPlayback;if(!p)return;
 if(p.type==='original'&&$('original').paused||p.type==='stem'&&p.player.paused)return;
 const t=p.type==='stem'?p.player.currentTime-p.start:p.type==='original'?$('original').currentTime-p.start:p.context.currentTime-p.start;
 $('play-position').value=clip(t/p.duration,0,1);
 if(t>=p.duration+.012||p.type==='original'&&$('original').ended)stop();
},44);
function saveBlob(blob,name){
 const url=URL.createObjectURL(blob), a=node('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),12000);
}
function drawStemMixer(s){
 const shell=$('source-mixer');shell.hidden=!s?.origin;$('play-close-mix').hidden=shell.hidden;
 if(shell.hidden)return;
 const source=s.origin, selected=()=>segmentsById();
 const sourceRoles=directSourceRoles??SOURCE_ROLES;
 $('mix-scope-label').textContent=directSourceRoles?'Original uploaded tracks':'Separated source audio';
 $('mix-layers').replaceChildren(...SOURCE_ROLES.filter(role=>sourceRoles.includes(role)||role!=='vocals'&&segments.some(s=>s.lanes.some(l=>laneRole(l)===role&&l.notes.length))).map(role=>{
  const card=node('div'),row=node('label',groupName[role]+' '),sel=node('select');
  card.className='mix-layer';
  const values=[...(sourceRoles.includes(role)?[['source','Source audio']]:[]),...(role!=='vocals'?[['notes','Edited notes']]:[]),['off','Off']];
  for(const [v,label] of values){const option=node('option',label);option.value=v;sel.append(option);}
  sel.value=values.some(([v])=>v===mixModes[role])?mixModes[role]:'off';
  const level=node('input'), db=node('output'), vol=node('label','Level ');
  level.type='range';level.min='-18';level.max='6';level.step='.5';level.value=String(mixLevels[role]);
  level.setAttribute('aria-label',groupName[role]+' level');
  const refresh=()=>{const v=mixLevels[role];db.textContent=(v>0?'+':'')+v+' dB';level.disabled=sel.value==='off';};
  refresh();
  level.oninput=()=>{mixLevels[role]=mixDb(Number(level.value));refresh();if(currentPlayback)stop();queueLocalSave();};
  level.onchange=()=>stop();
  sel.onchange=()=>{mixModes[role]=sel.value;refresh();stop();queueLocalSave();};
  row.append(sel);vol.append(level,db);card.append(row,vol);return card;
 }));
 $('download-source-stems').replaceChildren(...sourceRoles.map(role=>{
  const button=node('button','Download '+groupName[role]);
  button.onclick=async()=>{
   const blob=(await rememberedStems(source.offset,source.span??60))?.find(x=>x.name===role)?.blob;
   if(selected()?.id!==s.id)return;
   if(!blob){$('mix-status').textContent='That source track isn’t available for this range.';return;}
   saveBlob(blob,'genesis-'+role+'-'+Math.round(source.offset)+'s.wav');
  };
  return button;
 }));
}
async function stemMix(download=false,quick=false,artist=false){
 const s=segmentsById(), source=s?.origin;
 const message=t=>{if(quick)clipStatus(t);else $('mix-status').textContent=t;};
 if(!source)return;
 stop();const token=operation, render=$('download-stem-mix');
 if(download)render.disabled=true;
 const modes={...mixModes}, levels={...mixLevels};
 try{
  const live=download?null:await ensureAudio();
  const scope=quick?'window':$('mix-scope').value;
  const length=analysedWindows.get(windowKey(source.offset,source.span??60))?.duration;
  const from=scope==='range'?source.offset:s.start;
  const to=scope==='range'&&Number.isFinite(length)?source.offset+length:s.end;
  const duration=to-from;
  if(!Number.isFinite(duration)||duration<=0||duration>60.1)throw Error('Choose a valid analyzed range of 60 seconds or less.');
  const Offline=window.OfflineAudioContext||window.webkitOfflineAudioContext;
  if(!Offline)throw Error('This browser cannot render a local WAV mix.');
  const context=new Offline(2,Math.max(1,Math.round(MIX_RATE*duration)),MIX_RATE);
  const includes=SOURCE_ROLES.filter(r=>(!artist||r!=='vocals')&&modes[r]==='source'&&(!directSourceRoles||directSourceRoles.includes(r)));
  // The global edited timeline includes locked notes from prior passes.
  // Use it for a full range; a short comparison follows the selected window.
  const windowItems=scope==='window'?[s]:segments;
  const events=activeEvents(windowItems,from,to,l=>modes[laneRole(l)]==='notes');
  message(download?'Rendering WAV locally…':'Preparing the mix locally…');
  const ids=[...new Set(events.map(e=>e.id))],sampler=await audioModule();
  const [buffers,bank]=await Promise.all([readStemBuffers(context,source,includes),
   ids.length?sampler.loadInstrumentSamples(context,{ids}):null]);
  if(operation!==token)return;
  if(buffers.length<includes.length){message('Some source stems are unavailable. Choose Off for those layers or rebuild this audio range.');return;}
  const gains=Object.fromEntries(SOURCE_ROLES.map(role=>{
   const gain=context.createGain();gain.gain.value=dbToGain(levels[role]);gain.connect(context.destination);return [role,gain];
  }));
  const sources=buffers.flatMap((buffer,i)=>scheduleStem(context,gains[includes[i]],buffer,0,from-source.offset,duration));
  if(bank)for(const e of events)sources.push(...sampler.scheduleSampleHit(context,bank,e.id,{at:e.at,velocity:e.velocity,note:e.pitch,gate:e.duration,destination:gains[e.role]}));
  if(!sources.length){message('Nothing to play. Choose Source audio or Edited notes for a layer with content.');return;}
  const audio=await context.startRendering();
  if(operation!==token)return;
  guardMixPeak(audio);
  if(download){
   const wav=wave(audio);
   if(artist){openArtistShare({wav,bpm:manualBpm??bpm,duration},'Stem mix · isolated vocal stem excluded.');message('Instrumental prepared for artist sharing.');}
   else{saveBlob(wav,'genesis-stem-mix-'+Math.round(from)+'s.wav');message('Stem mix WAV downloaded.');}
  }else{
   const start=live.currentTime+.02, output=live.createBufferSource();
   output.buffer=audio;output.connect(live.destination);output.onended=()=>output.disconnect();output.start(start);
   currentPlayback={type:'rebuild',sources:[output],start,duration,context:live};
   message('Playing '+(scope==='range'?'the analyzed range':'this 5-second window')+' with your stem mix settings.');
  }
 }catch(e){if(operation===token)message(errorText(e));}
 finally{if(download)render.disabled=false;}
}
$('mix-level-reset').onclick=()=>{mixLevels=mixDefaults(!!directSourceRoles);stop();drawStemMixer(segmentsById());queueLocalSave();};
$('play-stem-mix').onclick=()=>void stemMix();
$('play-close-mix').onclick=()=>void stemMix(false,true);
$('download-stem-mix').onclick=()=>void stemMix(true);
$('market-mix').onclick=()=>void stemMix(true,false,true);

$('open-original-stems').onclick=async()=>{
 const files=SOURCE_ROLES.map(name=>({name,file:$('stem-file-'+name).files[0]})).filter(x=>x.file);
 return openAlignedReference({files,scoreFile:$('stem-notes-file').files[0]});
};
$('reference-pack').onchange=()=>void inLocalJob(async()=>{
 const input=$('reference-pack'),pack=input.files[0];input.value='';
 if(!pack||task)return;
 const stamp=revision;
 try{
  const {readReferencePack}=await import('./rebuild-reference-pack.mjs');
  const contents=await readReferencePack(pack);
  if(stamp===revision)await openAlignedReference(contents);
 }catch(e){if(stamp===revision)status(errorText(e));}
}).catch(e=>status(errorText(e)));
async function openAlignedReference({files,scoreFile,source,title}){
 const button=$('open-original-stems'),packInput=$('reference-pack');
 if(task||button.disabled)return;
 button.disabled=packInput.disabled=true;
 const stamp=revision;
 try{
  status('Opening original tracks locally…');
  const {importAlignedStems}=await import('./rebuild-source-stems.mjs');
  const {stems,mix,duration,roles}=await importAlignedStems(files);
  if(source){
   const Offline=window.OfflineAudioContext||window.webkitOfflineAudioContext;
   const ref=await new Offline(1,1,44100).decodeAudioData(await source.arrayBuffer());
   if(Math.abs(ref.duration-duration)>.12)throw Error('The original and its reference stems have different durations.');
  }
  let score;
  if(scoreFile){
   const {importNoteFile}=await import('./rebuild-import.mjs');
   const imported=await importNoteFile(scoreFile);
   if(imported.scores.length!==1)throw Error('Choose a single MIDI or note sheet to align to the original tracks.');
   score=imported.scores[0];
   if(score.segments.at(-1).end>duration+.04)throw Error('The note sheet is longer than these stems. Export both from the same start and end points.');
  }
  const {transcribeStems}=await transcripts();
  let result=await transcribeStems(stems,{segmentSeconds:5,settings:analysisChoices(),onProgress:evt=>{if(stamp===revision)progress(evt);}});
  if(stamp!==revision)return;
  if(!score&&roles.includes('other')&&analysisChoices().enhancedPitch){
    try{result=(await enhanceResult(result,stems)).result;}catch{/* Standard notes remain usable. */}
    if(stamp!==revision)return;
  }
  if(score)result=alignSuppliedScore(result,score,roles.includes('vocals'));
  const importedName=title||score?.title||'Original stems',original=source||mix;
  ++revision;stop();stemMemory=undefined;importedPack=undefined;drawImportPack();clearWork();
  directSourceRoles=roles;mixLevels=mixDefaults(true);mixModes=Object.fromEntries(SOURCE_ROLES.map(r=>[r,r==='vocals'?'off':roles.includes(r)?'source':'off']));
  sessionTitle=importedName;trackSeconds=duration;$('analysis-span').value='60';
  installSource(original,importedName,{restore:true});
  mergeWindow(0,60,result);if(score?.bpm)bpm=score.bpm;
  // The notes can be manually edited, but a retry must not replace supplied MIDI.
  if(score)for(const s of segments)s.kept=true;
  drawAll();sourceSave=startLocal(original,importedName);await sourceSave;
  if(revision!==stamp+1)return;
  await keepStems(0,60,stems);
  if(revision!==stamp+1)return;
  await saveLocal('ready',null);
  if(revision===stamp+1)status(source?'Private reference opened. Compare the original, separated mix, and estimated notes.':score?'Original stems and supplied notes loaded. No separator was run.':'Original stems loaded. Notes estimated directly from the supplied tracks.');
 }catch(e){if(stamp===revision||revision===stamp+1)status(errorText(e));}
 finally{button.disabled=packInput.disabled=false;$('progress').hidden=true;}
}

async function exportMidi(title,segments,update){
 try{
  const {exportGenesisMidi}=await import('./rebuild-midi.mjs');
  const midi=exportGenesisMidi(sheetFor(title,segments));
  saveBlob(new Blob([midi],{type:'audio/midi'}),'movaeriah-genesis.mid');
  update('Editable MIDI downloaded. MIDI does not include stem audio.');
 }catch(e){update(errorText(e));}
}
$('export-midi').onclick=()=>void exportMidi(sessionTitle,segments,clipStatus);
$('export-new-midi').onclick=()=>{if(remixed)void exportMidi(sessionTitle+' · variation',remixed.segments,text=>{$('variation-info').textContent=text;});};

function sheetFor(title,part){
 const filtered=part.map(s=>({...s,lanes:s.lanes.filter(l=>setting(l).enabled||l.id==='vocals').map(l=>({...l,instrument:setting(l).id,hidden:!setting(l).enabled}))}));
 return makeScore(title,filtered,manualBpm??bpm);
}
function exportScore(title,part){
 const score=sheetFor(title,part);
 saveBlob(new Blob([JSON.stringify(score)],{type:'application/json'}),'movaeriah-genesis-notes.json');
}
$('export').onclick=()=>{try{exportScore(sessionTitle,segments);clipStatus('Editable note sheet downloaded. No source audio is embedded.');}catch(e){clipStatus(errorText(e));}};
function drawImportPack(){
 const wrapper=$('import-pack'), select=$('import-pack-score');
 if(!wrapper||!select)return;
 wrapper.hidden=!(importedPack?.scores?.length>1);
 if(wrapper.hidden){select.replaceChildren();return;}
 const placeholder=node('option','Choose a score from this pack');placeholder.value='';placeholder.disabled=true;
 select.replaceChildren(placeholder,...importedPack.scores.map((score,index)=>{
  const option=node('option',score.title||'Score '+(index+1));option.value=index;return option;
 }));
 select.value=Number.isInteger(importedPack.selected)?String(importedPack.selected):'';
}
function openScore(score,pack){
 ++revision;task?.abort();task=undefined;decodedPromise=undefined;stemMemory=undefined;
 clearWork();file=undefined;trackSeconds=0;working(false);$('progress').hidden=true;
 if(fileURL)URL.revokeObjectURL(fileURL);fileURL=undefined;$('original').removeAttribute('src');$('original').load();
 $('source-controls').hidden=true;
 segments=structuredClone(score.segments);sessionTitle=score.title;bpm=score.bpm;importedPack=pack;
 selectedForNew=new Set(segments.filter(s=>s.kept).map(s=>s.id));
 drawImportPack();drawAll();sourceSave=startLocal(undefined);
 status('Note sheet opened. Original playback and automatic redo require loading the original audio again.');
}
if($('import-pack-score'))$('import-pack-score').onchange=()=>{
 const index=Number($('import-pack-score').value), score=importedPack?.scores?.[index];
 if(!score)return;
 openScore(score,{...importedPack,selected:index});
};
$('import-score').onchange=async()=>{
 const src=$('import-score').files[0];$('import-score').value='';
 if(!src)return;
 const stamp=revision;
 try{
  const {importNoteFile}=await import('./rebuild-import.mjs');
  const result=await importNoteFile(src);
  if(stamp!==revision)return;
  if(result.scores.length===1)openScore(result.scores[0]);
  else{
   importedPack={scores:result.scores,format:result.format,details:result.details};
   drawImportPack();
   status(result.scores.length+' editable scores found. Choose one to open. These scores will stay separate.');
  }
 }catch(e){status(errorText(e));}
};

function hasVariationSource(s){return Boolean(s?.origin&&(!directSourceRoles||directSourceRoles.includes('other')));}
function drawNewWindows(){
 const root=$('new-windows');
 const choices=segments.filter(s=>hasVariationSource(s)||s.lanes.some(l=>l.id!=='vocals'&&l.notes.length>0));
 root.replaceChildren(...choices.map(s=>{
  const label=node('label'), flag=node('input');flag.type='checkbox';flag.checked=selectedForNew.has(s.id);
  flag.onchange=()=>{if(flag.checked)selectedForNew.add(s.id);else selectedForNew.delete(s.id);queueLocalSave();};
  label.append(flag,node('span',clock(s.start)+' – '+clock(s.end)));return label;
 }));
}
$('make-new').onclick=()=>{
 const chosen=segments.filter(s=>selectedForNew.has(s.id));
 if(!chosen.length){
  const active=segmentsById();
  if(active?.origin)chosen.push(...segments.filter(s=>s.origin?.offset===active.origin.offset&&s.origin?.span===active.origin.span));
  else if(active)chosen.push(active);
 }
 if(!chosen.length)return;
 const filtered=chosen.map(s=>({...s,lanes:s.lanes.filter(l=>l.id!=='vocals'&&setting(l).enabled)}));
 const preserveAccompaniment=$('variation-tone').value==='auto'&&filtered.some(hasVariationSource);
 if(!preserveAccompaniment&&!filtered.some(s=>s.lanes.some(l=>l.notes.length))){
  $('new-result').hidden=false;$('variation-info').textContent='Select a window with at least one enabled instrument.';return;
 }
 const seed=crypto.getRandomValues(new Uint32Array(1))[0]||1;
 remixed=remixSegments(filtered,{seed,bpm:manualBpm??bpm,strength:$('variation').value,previous:remixed?.segments,preserveAccompaniment});
 $('new-result').hidden=false;
 $('variation-info').textContent=clock(remixed.duration)+' · '+remixed.moved+' timing moves · source pitches retained';
 drawRoll($('new-roll'),remixed.segments[0]);updateVariationSound();queueLocalSave();
 void playVariation();
};
$('play-new').onclick=()=>void playVariation();
$('variation-tone').onchange=()=>{stop();updateVariationSound();queueLocalSave();if(remixed)void playVariation();};
$('export-new').onclick=()=>{try{if(remixed)exportScore(sessionTitle+' · variation',remixed.segments);}catch(e){$('variation-info').textContent=errorText(e);}};
let beatToShare;
function openArtistShare(beat,description){
 beatToShare=beat;
 $('artist-name').value='Genesis beat';
 $('artist-genre').value='';
 $('artist-help').textContent=description+' · '+clock(beat.duration);
 $('artist-status').textContent='';
 $('artist-open-market').hidden=true;
 if(!$('artist-dialog').open)$('artist-dialog').showModal();
}
$('artist-dialog').addEventListener('close',()=>{beatToShare=undefined;});
let beatTools;
function artistTools(){return beatTools??=import('./beat-marketplace.mjs');}
void artistTools().catch(()=>{beatTools=undefined;});
$('artist-market-save').onclick=async()=>{
 const beat=beatToShare;if(!beat)return;
 const btn=$('artist-market-save');btn.disabled=true;
 const title=$('artist-name').value.trim()||'Genesis beat';
 try{
  const {saveBeatDraft}=await artistTools();
  await saveBeatDraft({...beat,title,genre:$('artist-genre').value});
  if(beatToShare!==beat)return;
  $('artist-open-market').hidden=false;
  $('artist-status').textContent='Saved to this device’s Marketplace. Share the beat from here or from Marketplace.';
 }catch(e){$('artist-status').textContent=errorText(e);}
 finally{btn.disabled=false;}
};
$('artist-send').onclick=async()=>{
 const beat=beatToShare;if(!beat)return;
 const btn=$('artist-send');btn.disabled=true;
 try{
  const {shareBeatAudio}=await artistTools();
  const outcome=await shareBeatAudio({wav:beat.wav,title:$('artist-name').value.trim()||'Genesis beat'});
  if(beatToShare!==beat)return;
  $('artist-status').textContent=outcome==='cancelled'?'Share cancelled.':outcome==='downloaded'?'WAV downloaded. You can send it to the artist from your device.':'Your device handled the share. Genesis does not track delivery.';
 }catch(e){$('artist-status').textContent=errorText(e);}
 finally{btn.disabled=false;}
};
function variationMode(take){
 const selected=$('variation-tone').value;
 if(selected==='auto')return (!directSourceRoles||directSourceRoles.includes('other'))&&variationSourcePlan(take.segments).length?'source':'notes';
 return selected;
}
function updateVariationSound(){
 if(!remixed)return;
 const mode=variationMode(remixed);
 $('variation-sound').textContent=mode==='source'?
  'Source accompaniment: plays its actual recording over the new rhythm. The note sheet is still an editable estimate.':
  mode==='violin'?'Recorded violin: estimated melody pitches drive bowed violin samples, not the original recording.':
  'Edited notes: instrument samples play the note sheet. For an older saved variation, create a new beat to include its available source accompaniment.';
}
async function renderVariation(take,mode,token){
 const useSource=mode==='source',rate=useSource?MIX_RATE:22050;
 if(!Number.isFinite(take.duration)||take.duration<=0||take.duration>180)throw Error('Select up to three minutes of windows for this local render.');
 const Offline=window.OfflineAudioContext||window.webkitOfflineAudioContext;
 if(!Offline)throw Error('This browser cannot render audio locally.');
 const offline=new Offline(2,Math.ceil(rate*(take.duration+.08)),rate);
 const ranges=useSource?variationSourcePlan(take.segments):[];
 const centres=new Set();
 for(const s of take.segments)if(ranges.some(r=>r.at<=s.start+.002&&r.at+r.duration>=s.end-.002))centres.add(s);
 const patch=(lane,id)=>mode==='violin'&&isAccompanimentLane(lane)?'violin':id;
 const events=activeEvents(take.segments,0,take.duration,(lane,s)=>!centres.has(s)||!isAccompanimentLane(lane),patch);
 const ids=[...new Set(events.map(e=>e.id))],sampler=await audioModule();
 const gain=offline.createGain(),sourceGain=offline.createGain();
 gain.gain.value=.68;gain.connect(offline.destination);
 sourceGain.gain.value=.87;sourceGain.connect(offline.destination);
 const cached=new Map();
 for(const range of ranges){
  const key=windowKey(range.offset,range.span);
  if(!cached.has(key))cached.set(key,readStemBuffers(offline,range,['other']));
 }
 const bank=ids.length?await sampler.loadInstrumentSamples(offline,{ids}):null;
 let sourceCount=0;
 for(const range of ranges){
  const [pcm]=await cached.get(windowKey(range.offset,range.span));
  if(token!==operation)return null;
  if(!pcm||pcm.duration+0.05<range.pos+range.duration)throw Error('The original accompaniment isn’t stored for one of these windows. Rebuild it again, or choose Recorded bowed violin to use notes.');
  sourceCount+=scheduleStem(offline,sourceGain,pcm,range.at,range.pos,range.duration).length;
 }
 if(!sourceCount&&!events.length)throw Error('No enabled audio or notes for this variation.');
 if(token!==operation)return null;
 if(bank)for(const e of events)sampler.scheduleSampleHit(offline,bank,e.id,{at:e.at,velocity:e.velocity,note:e.pitch,gate:e.duration,destination:gain});
 const audio=await offline.startRendering();
 if(token!==operation)return null;
 guardMixPeak(audio);return audio;
}
async function playVariation(){
 if(!remixed)return;
 stop();const token=operation,take=remixed,mode=variationMode(take);
 const change=t=>{$('variation-info').textContent=t;};
 try{
  const live=await ensureAudio();
  if(token!==operation)return;
  change('Preparing the variation…');updateVariationSound();
  const audio=await renderVariation(take,mode,token);
  if(!audio||token!==operation||take!==remixed)return;
  const at=live.currentTime+.03,player=live.createBufferSource();
  player.buffer=audio;player.connect(live.destination);player.onended=()=>player.disconnect();player.start(at);
  currentPlayback={type:'rebuild',sources:[player],start:at,duration:audio.duration,context:live};
  change(clock(take.duration)+' · '+take.moved+' timing moves · '+(mode==='source'?'Playing original accompaniment with the new rhythm.':mode==='violin'?'Playing recorded bowed violin samples.':'Playing with recorded samples.'));
 }catch(e){if(token===operation)change(errorText(e));}
}
async function exportVariation(artist=false){
 if(!remixed)return;
 stop();const token=operation,take=remixed,mode=variationMode(take);
 const button=$(artist?'market-new':'export-new-wav');button.disabled=true;
 const change=t=>{$('variation-info').textContent=t;};
 try{
  change('Rendering the variation to WAV…');
  const audio=await renderVariation(take,mode,token);
  if(!audio||token!==operation||take!==remixed)return;
  const wav=wave(audio);
  if(artist){openArtistShare({wav,bpm:manualBpm??bpm,duration:take.duration},mode==='source'?'New Beat · includes the original accompaniment recording':'New Beat · recorded instrument render');change('Beat prepared for artist sharing.');}
  else{saveBlob(wav,'movaeriah-genesis-variation.wav');change('Variation WAV downloaded.');}
 }catch(e){if(token===operation)change(errorText(e));}finally{button.disabled=false;}
}
$('export-new-wav').onclick=()=>void exportVariation();
$('market-new').onclick=()=>void exportVariation(true);

async function buildDiagnostic(download=false){
 const update=t=>{$('diag-status').textContent=t;};
 const controls=[$('diag-download'),$('diag-preview-button')];
 for(const b of controls)b.disabled=true;
 const stamp=revision, active=segmentsById(), emitNotes=$('diag-notes').checked, scope=$('diag-scope').value;
 try{
  update('Preparing an allowlisted report on this device…');
  const {diagnosticPacket,profilePcm,drumEvidence}=await import('./rebuild-diagnostics.mjs');
  const sameRange=x=>(!active?.origin&&!x.origin)||(active?.origin&&x.origin&&active.origin.offset===x.origin.offset&&active.origin.span===x.origin.span);
  const picked=(scope==='window'?(active?[active]:[]):scope==='range'?segments.filter(sameRange):segments).slice(0,60);
  const original=file?await sourcePCM(file,{aborted:false}).catch(()=>null):null;
  const profiles={}, stemReads=new Map();
  const first=active?.origin?.offset??picked[0]?.start??0;
  const length=active?.origin?(analysedWindows.get(windowKey(active.origin.offset,active.origin.span??60))?.duration??60):60;
  if(original)profiles.original=profilePcm(original,first,Math.min(original.duration,first+length));
  const Offline=window.OfflineAudioContext||window.webkitOfflineAudioContext;
  const decode=Offline?new Offline(2,1,MIX_RATE):null;
  if(decode&&active?.origin)for(const role of SOURCE_ROLES){
   const [stem]=await readStemBuffers(decode,active.origin,[role]).catch(()=>[]);
   if(stem)profiles[role]=profilePcm(stem);
   if(role==='drums')stemReads.set(windowKey(active.origin.offset,active.origin.span??60),stem);
  }
  const rebuilt=[];
  for(const segment of picked){
   if(stamp!==revision)return;
   let drums=null;
   if(decode&&segment.origin){
    const key=windowKey(segment.origin.offset,segment.origin.span??60);
    if(!stemReads.has(key))stemReads.set(key,(await readStemBuffers(decode,segment.origin,['drums']).catch(()=>[]))[0]);
    const at=segment.start-segment.origin.offset;
    // Compare the notes a listener actually hears when the drum role uses Edited notes.
    const notes=segment.lanes.flatMap(l=>laneRole(l)==='drums'&&setting(l).enabled?l.notes.map(n=>({instrument:setting(l).id,at:n.start-segment.start})):[]);
    drums=drumEvidence(stemReads.get(key),at,at+segment.end-segment.start,notes);
   }
   rebuilt.push({segment,drumBands:drums,fit:original&&segment.origin?referenceFit(original,segment):null});
  }
  if(stamp!==revision)return;
  const release=await fetch('./genesis-release.json',{credentials:'omit'}).then(r=>r.ok?r.json():null).catch(()=>null);
  if(stamp!==revision)return;
  const packet=diagnosticPacket({commit:release?.commit,source:{duration:trackSeconds||undefined,profileStart:first,bpm:manualBpm??bpm,audioAvailable:!!original,
   method:directSourceRoles?'supplied-stems':file?'mixed-audio':'note-sheet',profiles},settings:analysisChoices(),windows:rebuilt,
   variation:(remixed?.segments??[]).map(segment=>({segment})),setting,includeNotes:emitNotes});
  const text=JSON.stringify(packet,null,2);
  $('diag-json').textContent=text;$('diag-preview').hidden=false;$('diag-preview').open=!download;
  const summary=$('diag-summary');
  const rows=packet.rebuild.filter(w=>w.fit||w.drumBands).map(w=>{
   const fit=w.fit?' · Reference fit '+w.fit.score+'/100 (signal evidence '+w.fit.evidence+'/100)':'';
   const drums=Object.entries(w.drumBands??{}).filter(([,x])=>x.referenceEvents>0).map(([band,x])=>band+' '+x.coveragePct+'%'+(x.matched>=3?' ('+(x.medianOffsetMs>0?'+':'')+x.medianOffsetMs+' ms)':'')).join(', ');
   return node('li',clock(w.startSeconds)+' – '+clock(w.endSeconds)+fit+(drums?' · Drum bands: '+drums:''));
  });
  const list=node('ul');list.append(...rows);
  summary.replaceChildren(node('p',packet.rebuild.length+' rebuild windows · '+packet.newBeat.length+' variation windows'),...packet.nextChecks.map(hint=>node('p',hint)),...(rows.length?[list]:[]));
  update(download?'Chatbot report downloaded. No audio included.':'Report preview is ready. Review it before sharing.');
  if(download)saveBlob(new Blob([text],{type:'application/json'}),'genesis-chatbot-report.json');
 }catch(e){update(errorText(e));}
 finally{for(const b of controls)b.disabled=false;}
}
$('diag-download').onclick=()=>void buildDiagnostic(true);
$('diag-preview-button').onclick=()=>void buildDiagnostic();

window.addEventListener('pagehide',event=>{
 exiting=true;
 clearTimeout(saveTimer);void saveLocal();
 stop();task?.abort();
 if(!event.persisted){if(fileURL)URL.revokeObjectURL(fileURL);abandonStem();}
});
document.addEventListener('visibilitychange',()=>{
 if(document.visibilityState==='hidden'&&localJob){clearTimeout(saveTimer);void saveLocal();}
});
window.addEventListener('pageshow',event=>{if(event.persisted){exiting=false;localStatus();}});
const bootStamp=revision;
void localJobs.get().then(saved=>{
 if(saved&&revision===bootStamp)restoreState(saved);
}).catch(e=>{if(revision===bootStamp)localStatus('This browser can’t reopen a local saved job. You can still work while this tab is open.');});

import { clock, readScore, makeScore, remixSegments } from './rebuild-logic.mjs';
import { recordedInstruments } from './sample-instruments.mjs';
import { wave } from './audio.js';

const $=id=>document.getElementById(id), status=t=>{$('status').textContent=t;}, clipStatus=t=>{$('clip-status').textContent=t;};
const node=(name,txt)=>{const n=document.createElement(name);if(txt!=null)n.textContent=txt;return n;};
const errorText=e=>e instanceof Error?e.message:String(e);
const svgNS='http://www.w3.org/2000/svg', clip=(x,a,b)=>Math.max(a,Math.min(b,x));
const labelTime=x=>clock(x)+(x%1?'.'+Math.round((x%1)*10)%10:'');
const fallbackNames=Object.fromEntries(recordedInstruments.map(x=>[x.id,x.label]));
const allowedIds=Object.keys(fallbackNames);
let file, fileURL, decodedPromise, revision=0, ctx, bankCache, task, trackSeconds=0, bpm, segments=[], selectedId,
    currentPlayback, operation=0, remixed, selectedForNew=new Set(), lanePlan=new Map(), sessionTitle='Genesis rebuild';
const analysedWindows=new Map();
const segmentsById=()=>segments.find(s=>s.id===selectedId);
const audioModule=()=>import('./sample-instruments.mjs');
const transcripts=()=>import('./rebuild-transcription.mjs');
const shownLanes=()=>[...new Map(segments.flatMap(s=>s.lanes.filter(l=>l.notes.length).map(l=>[l.id,l]))).values()];
function selectView(){
 const next=location.hash==='#new-beat'?'new-beat':'rebuild';
 for(const id of ['rebuild','new-beat']){
  $(id).hidden=id!==next;
  if(id===next)$('tab-'+id).setAttribute('aria-current','page');else $('tab-'+id).removeAttribute('aria-current');
 }
 if(next==='new-beat')drawNewWindows();
}
window.addEventListener('hashchange',selectView);
selectView();
function requestedTone(lane){
 const aliases={keys:'piano',melody:'piano',other:'piano',strings:'pad',closedhat:'hat'};
 const canonical=aliases[lane.instrument]||aliases[lane.id]||lane.instrument||lane.id;
 return allowedIds.includes(canonical)?canonical:'piano';
}
function setting(lane){
 if(!lanePlan.has(lane.id))lanePlan.set(lane.id,{enabled:true,id:requestedTone(lane)});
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
 $('original').pause();
 $('play-position').value=0;
}
$('stop').onclick=$('stop-new').onclick=stop;
$('original').addEventListener('play',()=>{
 if(currentPlayback?.type==='rebuild'){
  const was=currentPlayback;
  for(const s of was.sources){try{s.stop();}catch{}}
  try{was.gain.disconnect();}catch{}
  currentPlayback=undefined;
  operation++;
 }
});
function clearWork(){
 stop();segments=[];analysedWindows.clear();selectedId=undefined;bpm=undefined;remixed=undefined;
 selectedForNew=new Set();lanePlan=new Map();
 $('new-result').hidden=true;drawAll();
}
function loadWindows(){
 const opts=[];const maximum=Math.min(1800,trackSeconds);
 for(let start=0;start<maximum-.02;start+=60){
  const o=node('option',clock(start)+' – '+clock(Math.min(maximum,start+60)));o.value=start;opts.push(o);
 }
 $('window').replaceChildren(...opts);
 $('window-pick').hidden=!opts.length;
 $('analyze').disabled=!opts.length;
}
$('source').onchange=()=>{
 const src=$('source').files[0];$('source').value='';
 if(!src)return;
 if(src.size>128*1024*1024){status('This browser workflow accepts files up to 128 MB. Try an MP3 or a trimmed clip.');return;}
 const stamp=++revision;
 task?.abort();task=undefined;decodedPromise=undefined;
 file=src;trackSeconds=0;working(false);$('progress').hidden=true;sessionTitle=src.name.replace(/\.[a-z0-9]+$/i,'');
 clearWork();
 if(fileURL)URL.revokeObjectURL(fileURL);fileURL=URL.createObjectURL(src);
 const player=$('original');
 $('source-controls').hidden=false;$('window-pick').hidden=true;
 $('source-label').textContent=src.name;
 player.onloadedmetadata=()=>{
  if(stamp!==revision)return;
  trackSeconds=player.duration;
  if(!Number.isFinite(trackSeconds)||trackSeconds<=0){status('This browser couldn’t read the length of this audio. Try converting it to MP3 or WAV.');return;}
  $('source-label').textContent=src.name+' · '+clock(trackSeconds);
  loadWindows();status('Pick a window, then start the rebuild.');
 };
 player.onerror=()=>{if(stamp===revision)status('This browser couldn’t open this file. Try a standard MP3 or WAV.');};
 player.src=fileURL;player.load();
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
function mergeWindow(offset,result){
 analysedWindows.set(offset,result);
 const updates=result.segments.map((raw,i)=>({
  id:'audio:'+offset+':'+i,start:raw.start+offset,end:raw.end+offset,origin:{offset,index:raw.index??i},kept:false,
  lanes:raw.lanes.map(lane=>({...lane,notes:lane.notes.map(n=>({...n,start:n.start+offset}))}))
 }));
 const start=offset,end=offset+(result.duration??60)-.005;
 const original=segments.filter(s=>s.start>=end||s.end<=start+.005||s.kept);
 for(const s of updates)if(!original.some(o=>o.kept&&Math.abs(o.start-s.start)<.05))original.push(s);
 segments=original.sort((a,b)=>a.start-b.start);
 if(Number.isFinite(result.bpm))bpm=result.bpm;
 selectedId=updates[0]?.id??segments[0]?.id;
}
function working(on){
 $('analyze').disabled=on||!file;
 $('cancel').disabled=!on;
 $('retry').disabled=on||!segmentsById()?.origin;
}
$('cancel').onclick=()=>task?.abort();
$('analyze').onclick=async()=>{
 if(!file||task)return;
 const src=file,stamp=revision,offset=Number($('window').value), abort=new AbortController();
 task=abort;stop();working(true);
 try{
  progress({phase:'decode',progress:0});
  const {separateStems}=await import('./stem-engine.mjs');
  // A short file can be passed directly; longer files are sliced locally first.
  let input=src;
  if(offset>0||trackSeconds>59.98||src.size>24*1024*1024){
   const decoded=await sourcePCM(src,abort.signal);
   input=cropPCM(decoded,offset,Math.min(59.98,trackSeconds-offset));
  }
  const stems=await separateStems(input,{signal:abort.signal,onProgress:progress});
  const {transcribeStems}=await transcripts();
  const result=await transcribeStems(stems,{signal:abort.signal,onProgress:progress,segmentSeconds:5});
  if(stamp!==revision||abort.signal.aborted)return;
  mergeWindow(offset,result);drawAll();
  const noteCount=result.segments.reduce((n,s)=>n+s.lanes.reduce((k,l)=>k+l.notes.length,0),0);
  status(noteCount?noteCount+' estimated notes in '+result.segments.length+' windows. Compare A and B and correct one window at a time.':'No reliable notes were detected. Try a section with clearer instrumentation.');
 }catch(e){if(stamp===revision)status(abort.signal.aborted?'Rebuild cancelled. Existing sections are unchanged.':errorText(e));}
 finally{if(task===abort){task=undefined;working(false);$('progress').hidden=true;}}
};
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
 const color=['#ffa7bf','#ffcf92','#95dbc8','#adbcff','#d5b0fc','#f2deb4','#fcb99f'];
 layers.forEach((l,i)=>{
  const y=21+i*37;
  add('text',{x:8,y:y+15,fill:'#f4eaf1','font-size':11},l.label.slice(0,16));
  add('line',{x1:first,x2:first+w,y1:y+25,y2:y+25,stroke:'#403345','stroke-width':.8});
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
  flag.onchange=()=>{pref.enabled=flag.checked;stop();drawRoll($('roll'),segmentsById());drawNotes();if(remixed)drawRoll($('new-roll'),remixed.segments[0]);};
  choice.setAttribute('aria-label','Sample for '+l.label);
  const tone=allowedIds.includes(pref.id)?pref.id:'piano';
  for(const id of allowedIds){const o=node('option',fallbackNames[id]);o.value=id;choice.append(o);}
  choice.value=tone;choice.onchange=()=>{pref.id=choice.value;stop();};
  const confidence=Number.isFinite(l.confidence)?' · '+(l.confidence>=.67?'clearer':'estimate'):'';
  wrap.append(flag,node('span',l.label+confidence),choice);return wrap;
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
   remove.onclick=()=>{stop();lane.notes.splice(idx,1);drawRoll($('roll'),s);drawNotes();};
   row.append(node('strong',lane.label),editorField('Note start seconds',(n.start-s.start).toFixed(2),0,(s.end-s.start)-.02,.01,x=>{
    if(!Number.isFinite(x))return;n.start=s.start+clip(x,0,s.end-s.start-.02);n.duration=Math.max(.02,Math.min(n.duration,s.end-n.start));stop();drawRoll($('roll'),s);drawNotes();
   }),editorField('MIDI pitch',n.pitch,0,127,1,x=>{
    if(!Number.isFinite(x))return;n.pitch=clip(Math.round(x),0,127);stop();drawRoll($('roll'),s);drawNotes();
   }),editorField('Note duration seconds',n.duration.toFixed(2),.02,(s.end-n.start),.01,x=>{
    if(!Number.isFinite(x))return;n.duration=clip(x,.02,s.end-n.start);stop();drawRoll($('roll'),s);drawNotes();
   }),remove);
   cards.push(row);
   if(cards.length>=150)break;
  }
  if(cards.length>=150)break;
 }
 const tools=node('div');tools.className='note-tools';
 for(const l of s.lanes.filter(l=>setting(l).enabled)){
  const plus=node('button','Add '+l.label+' note');
  plus.onclick=()=>{
   const last=l.notes.at(-1), at=last?Math.min(s.end-.06,last.start+.12):s.start;
   const drum={kick:36,snare:38,hat:42,openhat:46,clap:39};
   l.notes.push({start:at,duration:Math.min(.22,s.end-at),pitch:last?.pitch??drum[l.id]??(l.id==='bass'?40:60),velocity:.65});stop();drawRoll($('roll'),s);drawNotes();
  };
  tools.append(plus);
 }
 root.append(node('p','Each row: instrument, start within window (seconds), MIDI pitch, duration (seconds).'),...cards,tools);
}
$('note-details').ontoggle=drawNotes;
function choose(s){
 selectedId=s.id;
 for(const button of $('windows').children)button.setAttribute('aria-pressed',String(button.dataset.id===s.id));
 $('clip-label').textContent=labelTime(s.start)+' – '+labelTime(s.end)+(s.kept?' · kept':'');
 $('keep').textContent=s.kept?'Unkeep this 5s':'Keep this 5s';
 $('play-original').disabled=!file;
 $('retry').disabled=Boolean(task)||!s.origin;
 drawRoll($('roll'),s);drawNotes();drawNewWindows();
}
function drawAll(){
 $('rebuild-results').hidden=!segments.length;
 $('new-options').hidden=!segments.length;
 $('new-status').hidden=Boolean(segments.length);
 if(!segments.length)return;
 $('windows').replaceChildren(...segments.map(s=>{
  const button=node('button',clock(s.start)+' – '+clock(s.end)+(s.kept?' ✓':''));
  button.dataset.id=s.id;button.onclick=()=>{stop();choose(s);clipStatus('');};return button;
 }));
 drawLanes();
 choose(segmentsById()||segments[0]);
}
$('keep').onclick=()=>{
 const s=segmentsById(); if(!s)return;
 s.kept=!s.kept;
 if(s.kept)selectedForNew.add(s.id);else selectedForNew.delete(s.id);
 drawAll();clipStatus(s.kept?'Kept. This window is selected for New Beat and will not be overwritten by a new pass.':'Not marked to keep.');
};
$('retry').onclick=async()=>{
 const s=segmentsById();if(!s?.origin||task)return;
 if(s.kept){clipStatus('Unkeep this window first so the approved version stays safe.');return;}
 const origin=s.origin, prior=analysedWindows.get(origin.offset), abort=new AbortController();
 if(!prior){clipStatus('Re-import the original audio and rebuild it to retry this window.');return;}
 const mode=$('retry-mode').value;
 const attempt=s.retries||0,sense={balanced:[.53,.63,.44][attempt%3],strict:.2,sensitive:.84}[mode];
 task=abort;stop();working(true);
 try{
  const {redoTranscription}=await transcripts();
  const next=await redoTranscription(prior,origin.index,{sensitivity:sense,maxVoices:mode==='strict'?1:mode==='sensitive'?3:2},{signal:abort.signal,onProgress:progress});
  if(abort.signal.aborted)return;
  const raw=next.segments.find(x=>x.index===origin.index)??next.segments[origin.index];
  if(!raw)throw Error('The selected window could not be rebuilt.');
  analysedWindows.set(origin.offset,next);
  s.retries=attempt+1;
  s.lanes=raw.lanes.map(l=>({...l,notes:l.notes.map(n=>({...n,start:n.start+origin.offset}))}));
  drawAll();clipStatus('Only '+clock(s.start)+' – '+clock(s.end)+' was re-estimated. Neighboring windows are unchanged.');
  status('Window re-estimated. Compare Original and Rebuilt again.');
 }catch(e){clipStatus(abort.signal.aborted?'Redo cancelled.':errorText(e));}
 finally{if(task===abort){task=undefined;working(false);$('progress').hidden=true;}}
};
function activeEvents(items,from,to){
 const events=[];
 for(const s of items)for(const lane of s.lanes){
  const plan=setting(lane);if(!plan.enabled)continue;
  for(const n of lane.notes)if(n.start>=from-.002&&n.start<to&&n.velocity>0){
   events.push({id:plan.id,at:Math.max(0,n.start-from),duration:Math.min(n.duration,to-n.start),pitch:n.pitch,velocity:n.velocity});
  }
 }
 return events;
}
async function playback(items,from,to,panelStatus=clipStatus){
 stop();const token=operation;
 const events=activeEvents(items,from,to);
 if(!events.length){panelStatus('No enabled notes in this selection.');return;}
 try{
  const context=await ensureAudio(), sampler=await audioModule();
  panelStatus('Loading recorded samples…');
  const ids=[...new Set(events.map(e=>e.id))];
  const signature=ids.sort().join(',');
  if(bankCache?.signature!==signature){
   bankCache={signature,bank:sampler.loadInstrumentSamples(context,{ids})};
   bankCache.bank.catch(()=>{if(bankCache?.signature===signature)bankCache=undefined;});
  }
  const bank=await bankCache.bank;if(operation!==token)return;
  const gain=context.createGain();gain.gain.value=.68;gain.connect(context.destination);
  const start=context.currentTime+.045, sources=[];
  for(const e of events)sources.push(...sampler.scheduleSampleHit(context,bank,e.id,{at:start+e.at,velocity:e.velocity,note:e.pitch,
    gate:e.duration,destination:gain}));
  if(!sources.length){gain.disconnect();throw Error('No matching recorded samples played.');}
  currentPlayback={type:'rebuild',sources,gain,start,duration:to-from,context};
  panelStatus('Playing with recorded samples.');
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
$('play-rebuilt').onclick=()=>{const s=segmentsById();if(s)playback([s],s.start,s.end);};
$('play-all').onclick=()=>{if(segments.length)playback(segments,segments[0].start,segments.at(-1).end);};
setInterval(()=>{
 const p=currentPlayback;if(!p)return;
 if(p.type==='original'&&$('original').paused)return;
 const t=p.type==='original'?$('original').currentTime-p.start:p.context.currentTime-p.start;
 $('play-position').value=clip(t/p.duration,0,1);
 if(t>=p.duration+.012||p.type==='original'&&$('original').ended)stop();
},44);
function saveBlob(blob,name){
 const url=URL.createObjectURL(blob), a=node('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),12000);
}
function sheetFor(title,part){
 const filtered=part.map(s=>({...s,lanes:s.lanes.filter(l=>setting(l).enabled).map(l=>({...l,instrument:setting(l).id}))}));
 return makeScore(title,filtered,bpm);
}
function exportScore(title,part){
 const score=sheetFor(title,part);
 saveBlob(new Blob([JSON.stringify(score)],{type:'application/json'}),'movaeriah-genesis-notes.json');
}
$('export').onclick=()=>{try{exportScore(sessionTitle,segments);clipStatus('Editable note sheet downloaded. No source audio is embedded.');}catch(e){clipStatus(errorText(e));}};
$('import-score').onchange=async()=>{
 const src=$('import-score').files[0];$('import-score').value='';
 if(!src)return;
 try{
  const score=readScore(await src.text());
  const stamp=++revision;task?.abort();task=undefined;
  clearWork();file=undefined;trackSeconds=0;working(false);$('progress').hidden=true;
  if(fileURL)URL.revokeObjectURL(fileURL);fileURL=undefined;$('original').removeAttribute('src');$('original').load();
  $('source-controls').hidden=true;
  segments=score.segments;sessionTitle=score.title;bpm=score.bpm;
  selectedForNew=new Set(segments.filter(s=>s.kept).map(s=>s.id));
  if(stamp!==revision)return;
  drawAll();status('Note sheet opened. Original playback and automatic redo require loading the original audio again.');
 }catch(e){status(errorText(e));}
};
function drawNewWindows(){
 const root=$('new-windows');
 const choices=segments.filter(s=>s.lanes.some(l=>l.notes.length>0));
 root.replaceChildren(...choices.map(s=>{
  const label=node('label'), flag=node('input');flag.type='checkbox';flag.checked=selectedForNew.has(s.id);
  flag.onchange=()=>{if(flag.checked)selectedForNew.add(s.id);else selectedForNew.delete(s.id);};
  label.append(flag,node('span',clock(s.start)+' – '+clock(s.end)));return label;
 }));
}
$('make-new').onclick=()=>{
 const chosen=segments.filter(s=>selectedForNew.has(s.id));
 if(!chosen.length&&segmentsById())chosen.push(segmentsById());
 if(!chosen.length)return;
 const filtered=chosen.map(s=>({...s,lanes:s.lanes.filter(l=>setting(l).enabled)}));
 if(!filtered.some(s=>s.lanes.some(l=>l.notes.length))){
  $('new-result').hidden=false;$('variation-info').textContent='Select a window with at least one enabled instrument.';return;
 }
 const seed=crypto.getRandomValues(new Uint32Array(1))[0]||1;
 remixed=remixSegments(filtered,{seed,bpm,strength:$('variation').value,previous:remixed?.segments});
 $('new-result').hidden=false;
 $('variation-info').textContent=clock(remixed.duration)+' · '+remixed.moved+' timing moves · source pitches retained';
 drawRoll($('new-roll'),remixed.segments[0]);
 playback(remixed.segments,0,remixed.duration, t=>{$('variation-info').textContent=clock(remixed.duration)+' · '+remixed.moved+' timing moves · '+t;});
};
$('play-new').onclick=()=>{if(remixed)playback(remixed.segments,0,remixed.duration,t=>{$('variation-info').textContent=t;});};
$('export-new').onclick=()=>{try{if(remixed)exportScore(sessionTitle+' · variation',remixed.segments);}catch(e){$('variation-info').textContent=errorText(e);}};
$('export-new-wav').onclick=async()=>{
 if(!remixed)return;
 const button=$('export-new-wav');button.disabled=true;
 const change=t=>{$('variation-info').textContent=t;};
 try{
  const events=activeEvents(remixed.segments,0,remixed.duration);
  if(!events.length)throw Error('No enabled instrument notes to render.');
  const Offline=window.OfflineAudioContext||window.webkitOfflineAudioContext, rate=22050;
  const offline=new Offline(2,Math.ceil(rate*(remixed.duration+.3)),rate);
  const sampler=await audioModule(), ids=[...new Set(events.map(e=>e.id))];
  change('Rendering the variation to WAV…');
  const bank=await sampler.loadInstrumentSamples(offline,{ids});
  const gain=offline.createGain();gain.gain.value=.68;gain.connect(offline.destination);
  for(const e of events)sampler.scheduleSampleHit(offline,bank,e.id,{at:e.at,velocity:e.velocity,note:e.pitch,gate:e.duration,destination:gain});
  saveBlob(wave(await offline.startRendering()),'movaeriah-genesis-variation.wav');
  change('Variation WAV downloaded.');
 }catch(e){change(errorText(e));}finally{button.disabled=false;}
};
window.addEventListener('pagehide',()=>{stop();task?.abort();if(fileURL)URL.revokeObjectURL(fileURL);});

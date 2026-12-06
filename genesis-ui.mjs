import { genres, generateArrangement, blendPatterns, retryPattern, analyzeAudio, schedulePattern, renderPattern, updatePreference, genesisTools, readRhythmSheet, generateFromRhythmSheet, rhythmFingerprint, rhythmSheetFromAnalysis, composeFromRoot, describeRoot, composerInstruments, composerDirections, approveArrangement } from './genesis-engine.mjs';
import { focusRoots,focusCatalog,getFocusRoot,getFocusPreset,playFocusPreset } from './focused-catalog.mjs';
import { ARRANGEMENT_SHEET_FORMAT,readArrangementSheet,writeArrangementSheet } from './arrangement-sheet.mjs';
import { wave } from './audio.js';
import { connectAccount } from './account.js';

const $ = id => document.getElementById(id);
const prefsKey = 'movaeriah-genesis-q-v1';
const debugKey = 'movaeriah-genesis-inspector-v1';
const feedbackKey = 'movaeriah-genesis-feedback-v1';
const rhythmSheetsKey = 'movaeriah-genesis-rhythm-sheets-v1';
const composerKey = 'movaeriah-genesis-composer-v1';
const hostedStemSplitVerified = true;
const durationOf = p => p.bars * 240 / p.bpm;
const clock = s => Math.floor(s/60) + ':' + String(Math.floor(s%60)).padStart(2,'0');
const labelFor = id => genres.find(g => g.id === id)?.label || (id==='Drum blueprints'?'Drum blueprints':'Blend');
const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const save = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } };
const status = value => { if ($('status')) $('status').textContent = value; };
const errorText = e => e instanceof Error ? e.message : String(e);
const element = (tag, text, clazz) => { const x = document.createElement(tag); if (text !== undefined) x.textContent = text; if (clazz) x.className = clazz; return x; };
let audio, playing, playingTimer, nowPlaying, playEpoch=0;
async function audioContext() {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) throw Error('This browser does not support Web Audio.');
  audio ??= new Audio();
  await audio.resume();
  return audio;
}
function stop() {
  playEpoch++; nowPlaying=undefined;
  clearTimeout(playingTimer);
  playing?.stop();
  playing = undefined;
  if ($('stop')) $('stop').disabled = true;
}
async function play(pattern, label, startBar = 0) {
  stop();
  const epoch = playEpoch;
  const context = await audioContext();
  if(epoch !== playEpoch) return;
  $('original')?.pause();
  $('stem-results')?.querySelectorAll('audio').forEach(p=>p.pause());
  nowPlaying={pattern,startBar,at:context.currentTime+.06};
  playing = schedulePattern(context, pattern, { at:nowPlaying.at,startBar });
  if ($('stop')) $('stop').disabled = false;
  status('Playing ' + label + ' · ' + clock(durationOf(pattern)) + (startBar ? ' · from bar ' + (startBar+1) : ''));
  playingTimer = setTimeout(() => { playing = undefined; nowPlaying=undefined; if ($('stop')) $('stop').disabled = true; status('Playback finished.'); }, 1000 * (playing.duration + .45));
}
const samples=focusCatalog;
const styleNames={drill:'Chicago Drill',trap:'Trap Rap',fusion:'Chicago × Trap'};
function addGenreOptions(select) {
  for (const genre of genres) {
    const o = element('option', genre.label);
    o.value = genre.id;
    select.append(o);
  }
}
function showLibrary() {
  const filter = $('filter');
  const transport=element('aside',undefined,'library-transport');
  transport.setAttribute('aria-label','Beat preview player');
  const now=element('strong','Choose a beat to listen');
  const elapsed=element('output','0:00'), position=element('input');
  position.type='range';position.min='0';position.max='0';position.value='0';position.disabled=true;
  position.setAttribute('aria-label','Seek within beat preview');
  const halt=element('button','Pause');halt.disabled=true;
  transport.append(now,elapsed,position,halt);
  document.body.append(transport);
  let song, started=0, originBar=0, pausedBar=0, lastActive=false, dragging=false;
  position.onpointerdown=()=>dragging=true;
  for(const event of ['pointerup','pointercancel','blur']) position.addEventListener(event,()=>dragging=false);
  const sync=()=>{
    if(!song)return;
    const t=playing ? Math.max(0,(audio.currentTime-started)+originBar*240/song.pattern.bpm):pausedBar*240/song.pattern.bpm;
    if (lastActive && !playing) { halt.textContent='Play'; lastActive=false; }
    elapsed.value=clock(Math.min(durationOf(song.pattern),t))+' / '+clock(durationOf(song.pattern));
    if(!dragging) position.value=Math.min(song.pattern.bars-1,Math.floor(t*song.pattern.bpm/240));
  };
  setInterval(sync,350);
  async function preview(pattern,title,bar=0) {
    song={pattern,title}; now.textContent=title; originBar=pausedBar=bar;
    position.disabled=false;position.max=pattern.bars-1;halt.disabled=false;
    await play(pattern,title,bar);
    started=audio.currentTime+.06;
    lastActive=true; halt.textContent='Pause'; sync();
  }
  function pause(atBar) {
    if(song && playing) pausedBar=atBar ?? Math.max(originBar,Math.min(song.pattern.bars-1,Math.floor((audio.currentTime-started)*song.pattern.bpm/240)+originBar));
    stop(); sync(); status('Preview paused.');
  }
  halt.onclick=()=>{ if(playing) pause(); else if(song) preview(song.pattern,song.title,pausedBar).catch(e=>status(errorText(e))); };
  position.onchange=()=>{ if(song) preview(song.pattern,song.title,Number(position.value)).catch(e=>status(errorText(e))); };
  for (const [id,label] of Object.entries(styleNames)){
    const option=element('option',label);option.value=id;filter.append(option);
  }
  const draw=()=>{
    status('');
    $('cards').replaceChildren(...samples.filter(p=>!filter.value||filter.value===p.style).map(preset=>{
      const root=getFocusRoot(preset.rootId), card=element('article',undefined,'card');
      const listen=element('button','▶ Preview');
      listen.onclick=async()=>{try{await preview(playFocusPreset(preset),preset.title);}catch(e){status(errorText(e));}};
      const stopButton=element('button','Stop');
      stopButton.onclick=()=>{stop();pausedBar=0;originBar=0;sync();status('Preview stopped.');};
      const open=element('a','Edit in Genesis ↗','primary');
      open.href='./genesis.html?'+new URLSearchParams({preset:preset.id})+'#composer';
      open.target='_blank';open.rel='noopener';
      const actions=element('div',undefined,'row');actions.append(listen,stopButton,open);
      card.append(element('span',root.label+' · '+styleNames[preset.style],'eyebrow'),element('h3',preset.title),
        element('span',preset.description,'muted'),element('span','About '+clock(preset.length),'muted'),actions);
      return card;
    }));
  };
  filter.onchange=draw;
  const selection=new URLSearchParams(location.search).get('genre');
  if(Object.hasOwn(styleNames,selection))filter.value=selection;
  draw();
}

function download(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 20000);
}
const asData = blob => new Promise((res,rej) => {
  const reader = new FileReader(); reader.onload = () => res(reader.result); reader.onerror = () => rej(reader.error); reader.readAsDataURL(blob);
});
let historyDB;
function takesDB() {
  return historyDB ??= new Promise((resolve,reject)=>{
    if (!globalThis.indexedDB) return reject(Error('Beat history is unavailable.'));
    const request = indexedDB.open('movaeriah-beat-history',1);
    request.onupgradeneeded = () => request.result.createObjectStore('takes',{keyPath:'id'});
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function useTakes(mode, operation) {
  const connection = await takesDB();
  return new Promise((resolve,reject)=>{
    const tx = connection.transaction('takes',mode);
    const request = operation(tx.objectStore('takes'));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = tx.onerror = () => reject(tx.error || Error('Could not save beat history.'));
  });
}
function showGenesis() {
  const query = new URLSearchParams(location.search);
  addGenreOptions($('genre'));
  let pattern, analysis, bar = 0, recording, recordTimeout, referenceRevision = 0, pendingMic = false, isAdmin = false;
  let referenceURL, history = [], activeUsesReference = false, activeSources = [], playbackStep=-1;
  let pickedStemFile, stems=[], stemAbort, stemURLs=[], stemSource, activeStyle, activeDrumBlueprint, activeRhythmSheet;
  let localSheets=read(rhythmSheetsKey,[]), composerResult, activeComposer, paletteKey, syncingPalette=false;
  const styleLabel={'drill':'Chicago Drill','trap':'Trap Rap','fusion':'Chicago Drill × Trap Rap'};
  const instrumentIds=new Set(composerInstruments.map(x=>x.id));
  for(const direction of composerDirections){const o=element('option',direction.label);o.value=direction.id;$('composer-direction').append(o);}
  let composerPrefs=read(composerKey,{});
  if(!composerPrefs || typeof composerPrefs!=='object')composerPrefs={};
  const composerText=value=>{ $('composer-status').textContent=value; };
  function rootByKey(key) {
    if(!key)return null;
    if(key.startsWith('focus:'))return getFocusRoot(key)??null;
    if(key.startsWith('sheet:')){
      const s=localSheets.find(x=>x.id===key.slice(6));
      return s?{type:'sheet',id:key,title:s.value.title,data:s.value,tag:s.tag,instruments:s.instruments,tonic:s.tonic}:null;
    }
    if(!key.startsWith('take:'))return null;
    const h=history.find(x=>x.id===key.slice(5) && (x.pattern?.root || x.pattern?.rhythmFingerprint || x.pattern?.importedPlayable));
    if(!h)return null;
    const parent=h.pattern.rhythmFingerprint?localSheets.find(x=>{
      try{return rhythmFingerprint(x.value)===h.pattern.rhythmFingerprint;}catch{return false;}
    }):null;
    return {type:'pattern',id:key,title:h.name,data:h.pattern,tag:h.pattern.style||parent?.tag||h.pattern.genre,instruments:h.pattern.tracks?.map(t=>t.id),tonic:h.pattern.tonic??parent?.tonic};
  }
  function composerOptions(){
    const keys=['composer-root','composer-donor-a','composer-donor-b'];
    const prior=keys.map(key=>$(key).value||composerPrefs[key]);
    const primary=localSheets.map(item=>({id:'sheet:'+item.id,name:item.value.title}));
    const rooted=history.filter(item=>item.pattern?.root || item.pattern?.rhythmFingerprint || item.pattern?.importedPlayable);
    for(const [i,key] of keys.entries()){
      const node=$(key);
      const first=element('option',i===0?'Choose root':'None');first.value='';
      const groups=[['Three focus guides',focusRoots.map(x=>({id:x.id,name:x.title}))],['Private rhythm sheets',primary],['Saved reference takes',rooted.map(x=>({id:'take:'+x.id,name:x.name}))]];
      node.replaceChildren(first);
      for(const [label,items] of groups){
        if(!items.length)continue;
        const optgroup=document.createElement('optgroup');optgroup.label=label;
        for(const item of items){const opt=element('option',item.name);opt.value=item.id;optgroup.append(opt);}
        node.append(optgroup);
      }
      node.value=rootByKey(prior[i])?prior[i]:'';
    }
    describeSelection();
  }
  const checkedPalette=()=>Array.from($('composer-instruments').querySelectorAll('input:checked'),x=>x.value);
  function paletteFor(root){
    if(Array.isArray(root?.instruments)&&root.instruments.some(id=>instrumentIds.has(id))) return root.instruments.filter(id=>instrumentIds.has(id));
    const bpm=root?.data?.bpm;
    const guide=Number.isFinite(bpm)?focusRoots.slice().sort((a,b)=>Math.abs(a.data.bpm-bpm)-Math.abs(b.data.bpm-bpm))[0]:focusRoots[0];
    return guide.instruments.filter(id=>instrumentIds.has(id));
  }
  function refreshPalette(root,reset=false){
    const key=root?.id||'';
    if(paletteKey===key&&!reset)return;
    paletteKey=key;
    const stored=composerPrefs.palettes?.[key];
    const selected=new Set(!reset&&Array.isArray(stored)?stored:paletteFor(root));
    syncingPalette=true;
    $('composer-instruments').replaceChildren(...composerInstruments.map(instrument=>{
      const input=element('input'), label=element('label',undefined,'check');
      input.type='checkbox';input.value=instrument.id;input.checked=selected.has(instrument.id);
      input.onchange=()=>{if(syncingPalette)return;storeComposer();updateInstrumentTake();};
      label.append(input,element('span',instrument.label));return label;
    }));
    syncingPalette=false;
  }
  function describeSelection(){
    const root=rootByKey($('composer-root').value), controls=[$('compose-song'),$('compose-random')];
    refreshPalette(root);
    controls.forEach(el=>el.disabled=!root);
    if(!root){$('composer-root-details').textContent='Import a rhythm pack or save a take to create its root.';return;}
    try{
      const x=describeRoot(root), f=x.features||{};
      const counts=[f.snareAnchors==null?'':(Array.isArray(f.snareAnchors)?f.snareAnchors.length:f.snareAnchors)+' snare anchors', f.stops==null?'':(Array.isArray(f.stops)?f.stops.length:f.stops)+' breaks'].filter(Boolean);
      $('composer-root-details').textContent=(x.title||root.title)+' · '+(x.tempo??x.bpm??root.data.bpm)+' BPM · '+x.bars+' source bars'+(counts.length?' · '+counts.join(' · '):'');
    }catch(e){$('composer-root-details').textContent=errorText(e);controls.forEach(el=>el.disabled=true);}
  }
  function storeComposer(){
    for(const id of ['composer-root','composer-donor-a','composer-donor-b','composer-style','composer-length','composer-direction'])composerPrefs[id]=$(id).value;
    if(paletteKey){if(!composerPrefs.palettes||typeof composerPrefs.palettes!=='object')composerPrefs.palettes={};composerPrefs.palettes[paletteKey]=checkedPalette();}
    save(composerKey,composerPrefs);
  }
  for (const id of ['composer-root','composer-donor-a','composer-donor-b','composer-style','composer-length','composer-direction']){
    $(id).onchange=()=>{describeSelection();storeComposer();};
  }
  $('composer-reset-palette').onclick=()=>{refreshPalette(rootByKey($('composer-root').value),true);storeComposer();updateInstrumentTake();};
  if(['auto','drill','trap','fusion'].includes(composerPrefs['composer-style']))$('composer-style').value=composerPrefs['composer-style'];
  if(['120','150','180'].includes(composerPrefs['composer-length']))$('composer-length').value=composerPrefs['composer-length'];
  if(composerDirections.some(x=>x.id===composerPrefs['composer-direction']))$('composer-direction').value=composerPrefs['composer-direction'];
  function installSheets(sheets){
    const seen=new Set(), inserted=[];
    for(const x of sheets){
      const value=readRhythmSheet(x);
      if(seen.has(value.title))continue;seen.add(value.title);
      const prior=localSheets.find(item=>item.value.title===value.title);
      const rawTag=x.style||x.genre||x.analysis?.style;
      const tag=['drill','trap','fusion'].includes(rawTag)?rawTag:prior?.tag;
      const instruments=Array.isArray(x.defaultInstruments)?x.defaultInstruments.filter(id=>instrumentIds.has(id)):prior?.instruments;
      const tonic=Number.isFinite(x.tonic)?x.tonic:prior?.tonic;
      inserted.push({id:prior?.id||newSeed(),value,tag,instruments,tonic});
    }
    localSheets=[...inserted,...localSheets.filter(r=>!seen.has(r.value.title))].slice(0,24);
    const persisted=save(rhythmSheetsKey,localSheets);
    fillSheets(inserted[0]?.id);
    return {inserted,persisted};
  }
  if(!Array.isArray(localSheets))localSheets=[];
  localSheets=localSheets.filter(sheet=>sheet&&typeof sheet.id==='string'&&sheet.value);
  const updateLength=()=>Number($('length').value);
  const selectedSheet=()=>localSheets.find(item=>item.id===$('sheet-select').value);
  function updateSheetState() {
    const sheet=selectedSheet()?.value;
    $('sheet-exact').disabled=$('sheet-new').disabled=$('sheet-use-root').disabled=!sheet;
    $('sheet-status').textContent=sheet ? sheet.title+' · '+sheet.bpm+' BPM · '+(typeof sheet.bars==='number'?sheet.bars:sheet.barCount||sheet.bars?.length)+' bars' : 'No rhythm sheet selected.';
  }
  function fillSheets(selected) {
    const options=[element('option','Choose saved sheet')];options[0].value='';
    for(const item of localSheets){const o=element('option',item.value.title);o.value=item.id;options.push(o);}
    $('sheet-select').replaceChildren(...options);
    $('sheet-select').value=selected || localSheets[0]?.id || '';
    updateSheetState();
    composerOptions();
  }
  $('sheet-select').onchange=updateSheetState;
  $('sheet-file').onchange=async()=>{
    const file=$('sheet-file').files[0];$('sheet-file').value='';
    if(!file)return;
    try{
      if(file.size>2*1024*1024)throw Error('Choose a rhythm sheet or pack under 2 MB.');
      const incoming=JSON.parse(await file.text());
      if(incoming?.format===ARRANGEMENT_SHEET_FORMAT){
        const result=readArrangementSheet(incoming);
        const id=await archive(result);
        showPattern(result,{event:'open imported playable sheet',mode:'imported',saveToHistory:false});
        $('sheet-status').textContent='Playable sheet imported into saved reference takes. Open Beat Lab to hear it or use it as a song root.';
        selectPrimary('take:'+id);
        return;
      }
      const sheets=incoming?.format==='movaeriah-rhythm-pack' && incoming.version===1?incoming.sheets:[incoming];
      if(!Array.isArray(sheets)||sheets.length<1||sheets.length>12)throw Error('A rhythm pack must contain 1 to 12 sheets.');
      const {inserted,persisted}=installSheets(sheets);
      $('sheet-status').textContent='Loaded '+inserted.length+(inserted.length===1?' rhythm sheet.':' rhythm sheets.')+(persisted?' Saved on this device.':' Only available in this tab.');
    }catch(e){$('sheet-status').textContent=errorText(e);}
  };
  const stemText=text=>{ $('stem-status').textContent=text; };
  const stemBrowserAvailable=hostedStemSplitVerified || ['localhost','127.0.0.1'].includes(location.hostname);
  if(!stemBrowserAvailable){
    $('stems').querySelectorAll('[data-split-control]').forEach(el=>el.hidden=true);
    stemText('The browser splitter is not ready on this site. You can still import audio into Reference A/B.');
  }
  const svgNS='http://www.w3.org/2000/svg';
  const colors={keys:'#ffc48c',piano:'#ffc48c',bass:'#ff88ad',sax:'#a9b3ff',guitar:'#77d7b2',pluck:'#e6a8f8',pad:'#9db5ff',brass:'#eedd91',organ:'#90d5d9'};
  const svg=(kind,attrs={})=>{const x=document.createElementNS(svgNS,kind);for(const [key,value] of Object.entries(attrs)) x.setAttribute(key,value);return x;};
  const pitchName=n=>['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][((n%12)+12)%12]+(Math.floor(n/12)-1);
  const barSection=()=>[...(pattern.sections || [])].reverse().find(section=>section.startBar<=bar);
  function drawRoll() {
    const target=$('note-roll'), x0=46, width=500, h=190, lo=24, hi=95, top=12;
    const title=svg('title',{id:'note-title'});
    const section=barSection();
    title.textContent='Beat notes for bar '+(bar+1)+(section?' in '+section.name:'');
    const nodes=[title];
    const drumRows=pattern.tracks.filter(t=>['kick','snare','clap','hat','openhat'].includes(t.id)&&!t.mute);
    const drumsOnly=!pattern.tracks.some(t=>colors[t.id]&&!t.mute&& t.steps?.some(v=>v>0));
    if(drumsOnly){
      for(const [index,row] of drumRows.entries()){
        const y=24+index*35, name=svg('text',{x:3,y:y+12,fill:'#d1c5d2','font-size':11});
        name.textContent={kick:'Kick',snare:'Snare',clap:'Clap',hat:'Hat',openhat:'Open'}[row.id];nodes.push(name);
        nodes.push(svg('path',{d:'M '+x0+' '+(y+18)+' h '+width,stroke:'#4b4052','stroke-width':'.6'}));
        for(let step=0;step<16;step++){
          const v=row.steps[bar*16+step];
          if(!(v>0))continue;
          const mark=svg('rect',{x:x0+step*width/16+3,y:y+v*2,width:width/16-6,height:15,rx:4,fill:row.id==='snare'?'#ff88ad':row.id==='kick'?'#ffc48c':'#a9b3ff',opacity:.4+Math.min(1,v)*.6,class:'piano-note drum-mark','data-track':row.id,'data-step':step,'data-velocity':v.toFixed(2)});
          const tip=svg('title');tip.textContent=row.label+' · step '+(step+1)+' · velocity '+v.toFixed(2);mark.append(tip);nodes.push(mark);
          const roll=row.rolls?.[bar*16+step];if(roll)nodes.push(svg('path',{d:'M '+(x0+step*width/16+9)+' '+(y+17)+' h 12',stroke:'#fff','stroke-width':2}));
        }
      }
    }
    $('roll-legend').textContent=drumsOnly?'Kick, snare, and hats on the 16-step grid. Brighter blocks hit harder.':'Height shows pitch; left to right shows time.';
    for(let pitch=24;!drumsOnly&&pitch<=84;pitch+=12) {
      const y=top+(hi-pitch)*h/(hi-lo);
      nodes.push(svg('path',{d:'M '+x0+' '+y+' h '+width,stroke:'#4b4052','stroke-width':'.6'}));
      const label=svg('text',{x:7,y:y+4,fill:'#d1c5d2','font-size':13});
      label.textContent=pitchName(pitch);nodes.push(label);
    }
    for(let step=0;step<=16;step++) {
      const x=x0+step*width/16;
      nodes.push(svg('path',{d:'M '+x+' '+top+' v '+h,stroke:step%4===0?'#61546a':'#31293a','stroke-width':'.8'}));
    }
    for(const row of pattern.tracks.filter(t=>colors[t.id]&&!t.mute)) for(let step=0;step<16;step++) {
      const i=bar*16+step;
      if(!(row.steps[i]>0))continue;
      const notes=[row.notes?.[i],...(Array.isArray(row.chords?.[i])?row.chords[i]:[])].filter(Number.isFinite);
      for(const [j,pitch] of [...new Set(notes)].entries()) {
        const note=svg('rect',{x:x0+step*width/16+2,y:top+(hi-Math.max(lo,Math.min(pitch,hi)))*h/(hi-lo)-3,width:width/16-4,height:j===0?7:4,rx:2,fill:colors[row.id],
          class:'piano-note','data-track':row.id,'data-pitch':pitch,'data-step':step});
        const tip=svg('title');tip.textContent=row.label+' · '+pitchName(pitch)+' · step '+(step+1);note.append(tip);nodes.push(note);
      }
    }
    const line=svg('path',{id:'roll-playhead',d:'M '+x0+' '+top+' v '+h,stroke:'#fff4b7','stroke-width':2,visibility:'hidden'});
    nodes.push(line);target.replaceChildren(...nodes);
  }
  function previewCurrent(label='your arrangement',atBar=0) { void play(pattern,label,atBar).catch(e=>status(errorText(e))); }
  setInterval(()=>{
    const session=nowPlaying;
    if(!session || session.pattern!==pattern) {
      if(playbackStep!==-1){playbackStep=-1;$('roll-playhead')?.setAttribute('visibility','hidden');$('sequencer').querySelectorAll('[data-beat-on]').forEach(el=>el.removeAttribute('data-beat-on'));}
      return;
    }
    const steps=Math.max(0,(audio.currentTime-session.at)*pattern.bpm/15)+session.startBar*16;
    const atBar=Math.min(pattern.bars-1,Math.floor(steps/16));
    if($('follow').checked && atBar!==bar){bar=atBar;draw();}
    const line=$('roll-playhead');
    if(line) {
      line.setAttribute('d','M '+(46+(steps%16)*500/16)+' 12 v 190');
      line.setAttribute('visibility',atBar===bar?'visible':'hidden');
    }
    if(playbackStep!==Math.floor(steps)){
      playbackStep=Math.floor(steps);
      $('sequencer').querySelectorAll('[data-beat-on]').forEach(el=>el.removeAttribute('data-beat-on'));
      if(atBar===bar) $('sequencer').querySelectorAll('[data-step="'+(playbackStep%16)+'"]').forEach(el=>el.dataset.beatOn='true');
    }
  },75);
  const selected = new Set();
  const library = new Map(samples.map(preset=>['sample:'+preset.id,preset]));
  const blendStatus = value => { $('blend-status').textContent = value; };
  if ([120,150,180].includes(Number(query.get('length')))) $('length').value = query.get('length');
  const totalSeconds = () => Number($('length').value);
  const refsOptional = () => ({analysis, referencePercussion:true});
  let preferences = read(prefsKey, {});
  if (!preferences || typeof preferences !== 'object' || Array.isArray(preferences)) preferences = {};
  if (genres.some(g => g.id === query.get('genre'))) $('genre').value = query.get('genre');
  function standardTempo() { return genres.find(g => g.id === $('genre').value).bpm; }
  const requestedTempo = Number(query.get('bpm'));
  $('bpm').value = requestedTempo >= 55 && requestedTempo <= 190 ? requestedTempo : standardTempo();
  const newSeed = () => globalThis.crypto?.randomUUID?.() ?? String(Date.now() + Math.random());
  function draw() {
    const grid = element('div',undefined,'grid');
    grid.append(element('span','Instrument'));
    for (let step = 0; step < 16; step++) grid.append(element('span',String(step + 1)));
    for (const track of pattern.tracks.filter(t=>!t.mute)) {
      grid.append(element('span',track.label));
      for (let step = 0; step < 16; step++) {
        const i = bar*16+step;
        const button = element('button',track.steps[i] > 0 ? '●' : '·');
        button.dataset.step=step;
        button.setAttribute('aria-label',track.label + ', bar ' + (bar+1) + ', step ' + (step+1));
        button.setAttribute('aria-pressed',String(track.steps[i] > 0));
        button.onclick = () => {
          track.steps[i] = track.steps[i] > 0 ? 0 : .8;
          button.textContent = track.steps[i] > 0 ? '●' : '·';
          button.setAttribute('aria-pressed',String(track.steps[i] > 0));
          if(track.steps[i]>0 && !Number.isFinite(track.notes?.[i]) && colors[track.id]) {
            track.notes ??= [];track.notes[i]=track.id==='bass'?36:track.id==='sax'?62:48;
          }
          drawRoll();stop(); status('Step updated. Play to hear your edit.');
        };
        grid.append(button);
      }
    }
    $('sequencer').replaceChildren(grid);
    $('bar').value = 'Bar ' + (bar+1) + ' of ' + pattern.bars;
    $('prev').disabled = bar === 0;
    $('next').disabled = bar >= pattern.bars-1;
    const currentSection=barSection();
    if (currentSection) $('section').value = currentSection.startBar;
    drawRoll();
  }
  function inspect(event,reward,previous) {
    const note = {event,at:new Date().toISOString(),pattern:{genre:pattern.genre,bpm:pattern.bpm,bars:pattern.bars,seed:pattern.seed,variant:pattern.variant}, sourceCount:activeSources.length};
    if (previous) note.previous = {seed:previous.seed,variant:previous.variant,genre:previous.genre};
    if (reward) {
      note.reward=reward;
      const rated=previous || pattern;
      note.action=rated.variant==='drum-blueprint'?rated.blueprintId:rated.variant==='blend'?rated.blendVariant:rated.variant;
      note.updatedValue=preferences?.[rated.variant==='drum-blueprint'?'Drum blueprints':rated.variant==='blend'?'blend':rated.genre]?.[note.action] ?? null;
      const log = read(feedbackKey,[]);
      save(feedbackKey,[note,...(Array.isArray(log)?log:[])].slice(0,28));
    }
    if (!isAdmin) return;
    save(debugKey,{...note,analysis:analysis ? {bpm:analysis.bpm,confidence:analysis.confidence,duration:analysis.duration,onsets:analysis.onsets.slice(0,80),pauses:analysis.pauses.slice(0,30), rhythmHints:analysis.percussion?.length ?? 0,pitchHints:analysis.pitchHints?.length ?? 0} : null});
  }
  function showPattern(next,{usesReference=false,sources=[],event='generateArrangement',reward,previous,saveToHistory=true,mode,blueprint,rhythmSheet,composer} = {}) {
    stop(); bar=0; pattern=next; activeUsesReference=usesReference; activeSources=sources;
    activeStyle=mode;activeDrumBlueprint=blueprint;activeRhythmSheet=rhythmSheet;activeComposer=composer;
    const meta=next.title || next.blueprint?.label || next.blueprintLabel || blueprint?.label;
    $('blueprint-info').textContent=(composer?'Root: '+composer.roots[0].title+' · '+(styleLabel[composer.options.style]||'Root arrangement'):rhythmSheet?rhythmSheet.title+' · '+(mode==='sheet-exact'?'Grid playback':'New take from this grid'):meta||'')+
      (next.blueprint?.familyLabel?' · '+next.blueprint.familyLabel:'')+(blueprint?.description?' · '+blueprint.description:'');
    const sections = (pattern.sections || [{name:'Arrangement',startBar:0}]).map(section=>{
      const option = element('option',section.name + (section.motif?' · '+section.motif:'') + ' · bar ' + (section.startBar+1));
      option.value = section.startBar; return option;
    });
    $('section').replaceChildren(...sections);
    $('form-map').textContent=(next.sections||[]).map(s=>s.name+(s.motif?' ('+s.motif+')':'')).join(' → ');
    $('blend-sources').hidden=!sources.length;
    const sourceName=(source,i)=>source?.displayName || labelFor(source?.genre)+' #'+(i+1);
    $('blend-sources').textContent=sources.length?'Sources: '+sources.map(sourceName).join(' + '):'';
    $('source-details').hidden=!next.sourceFeatures?.length;
    $('source-parts').replaceChildren(...(next.sourceFeatures||[]).map(f=>element('li',
      sourceName(sources[f.index]||f,f.index)+' · '+f.bpm+' BPM · '+(f.tracks||[]).slice(0,5).join(', ')+' · '+f.drumHits+' drum hits / '+f.melodyHits+' pitched hits placed')));
    draw(); inspect(event,reward,previous);
    status(labelFor(pattern.genre) + ' · ' + pattern.bpm + ' BPM · ' + clock(durationOf(pattern)) + ' · ' + pattern.bars + ' bars');
    $('comparison').textContent = usesReference ? 'This version uses the reference rhythm. Listen A/B, then retry if the groove is off.' :
      analysis ? 'The current beat is independent. Choose Generate from reference to remake it.' : 'Load a reference to compare it with a remake.';
    $('compare-play').disabled = $('compare-retry').disabled = !usesReference;
    $('remake').disabled = !analysis;
    if (saveToHistory) void archive(pattern).catch(()=>blendStatus('Could not save this take on this device. You can still download it.'));
  }
  function playSheet(mode) {
    const sheet=selectedSheet()?.value;
    if(!sheet)return;
    try{
      const next=generateFromRhythmSheet(sheet,{mode,seed:newSeed(),targetSeconds:updateLength(),previous:pattern,preferences});
      $('bpm').value=next.bpm;
      showPattern(next,{event:'rhythm sheet '+mode,mode:'sheet-'+mode,rhythmSheet:sheet,saveToHistory:mode!=='exact'});
      previewCurrent(mode==='exact'?sheet.title+' rhythm sheet':'a new take from '+sheet.title);
      $('sheet-status').textContent=mode==='exact'?'Playing the sheet with Genesis drum sounds. No source audio is used.':'Playing a new drum take drawn from this sheet.';
    }catch(e){$('sheet-status').textContent=errorText(e);}
  }
  fillSheets();
  $('sheet-exact').onclick=()=>playSheet('exact');
  $('sheet-new').onclick=()=>playSheet('variant');
  function selectPrimary(key) {
    if(!rootByKey(key))return;
    $('composer-root').value=key;
    storeComposer();describeSelection();location.hash='composer';
  }
  $('sheet-use-root').onclick=()=>selectPrimary('sheet:'+selectedSheet()?.id);
  function currentComposer(){
    const root=rootByKey($('composer-root').value);
    if(!root)return null;
    const ids=new Set([$('composer-donor-a').value,$('composer-donor-b').value]);
    ids.delete('');ids.delete(root.id);
    const roots=[root,...Array.from(ids,rootByKey).filter(Boolean)];
    const picked=$('composer-style').value;
    const style=picked==='auto'?(roots.length>1?'fusion':styleLabel[root.tag]?root.tag:(root.tag==='bounce'?'trap':'drill')):picked;
    const instruments=checkedPalette();
    return {roots,options:{style,targetSeconds:Number($('composer-length').value),direction:$('composer-direction').value,instruments,include808:instruments.includes('bass')}};
  }
  function renderComposerMap(result,setup){
    composerResult={result,setup};
    $('composer-results').hidden=false;
    $('composer-approval').textContent=approvalText(result);
    const clips=setup.roots.map((root,i)=>{
      const data=(result.roots||[]).find(x=>x.id===root.id);
      const count=Number.isFinite(data?.contributedHits)?' · '+data.contributedHits+' hits carried into this take':'';
      return root.title+(i===0?' (primary)':' (support '+i+')')+count;
    });
    $('composer-contributors').textContent=clips.join(' | ');
    $('composer-sections').replaceChildren(...(result.sections||[]).map(section=>{
      const tile=element('article'), button=element('button','▶ Audition');
      const origin=section.startBar*240/result.bpm;
      const named=section.name+(section.motif?' · '+section.motif:'');
      button.setAttribute('aria-label','Audition '+section.name);
      button.onclick=()=>{
        if(pattern!==result)showPattern(result,{event:'open composition',mode:'composer',composer:setup,saveToHistory:false});
        bar=section.startBar;draw();previewCurrent(section.name,bar);
      };
      const indexes=Array.isArray(section.sourceRootIds)?section.sourceRootIds:Array.isArray(section.sources)?section.sources:Array.isArray(section.contributors)?section.contributors:[];
      const donated=indexes.map(x=>typeof x==='number'?setup.roots[x]?.title:setup.roots.find(y=>y.id===x)?.title).filter(Boolean);
      tile.append(element('h4',named),element('span',clock(origin)+' · '+section.bars+' bars','muted'));
      if(donated.length)tile.append(element('span',donated.join(' + '),'muted'));
      tile.append(button);return tile;
    }));
  }
  function approvalText(result){
    if(!result?.tracks?.some(t=>!t.mute&&t.steps.some(Boolean)))return 'No instruments selected. Playback and sheet export are paused.';
    const qa=result.qa||approveArrangement(result);
    const good=(qa.checks||[]).filter(x=>x.pass??x.ok).length;
    const count=(qa.checks||[]).length;
    const details=(qa.issues||[]).slice(0,2).map(x=>typeof x==='string'?x:x.description||x.message||x.id).filter(Boolean);
    return (qa.approved??qa.passed??qa.ok?'Arrangement check passed':'Arrangement check flagged something')+
      (count?' · '+good+'/'+count+' checks':'')+(details.length?' · '+details.join(' · '):'')+'.';
  }
  function updateInstrumentTake(){
    if(!composerResult||!activeComposer)return;
    const {result,setup}=composerResult;
    if(rootByKey($('composer-root').value)?.id!==setup.roots[0].id)return;
    const instruments=checkedPalette(), wasPlaying=Boolean(playing), fromBar=bar;
    const nextSetup={...setup,options:{...setup.options,instruments,include808:instruments.includes('bass')}};
    try{
      let updated;
      const set=new Set(instruments);
      if(instruments.every(id=>result.tracks.some(t=>t.id===id))){
        const tracks=result.tracks.filter(t=>set.has(t.id)), counts=[];
        for(const t of tracks)for(let i=0;i<t.steps.length;i++){
          const donor=t.sourceIndices?.[i];
          if(t.steps[i]>0&&Number.isInteger(donor))counts[donor]=(counts[donor]||0)+1;
        }
        const sections=(result.sections||[]).map(sec=>{
          const found=new Set();
          for(const t of tracks)for(let i=sec.startBar*16;i<(sec.startBar+sec.bars)*16;i++){
            const donor=t.sourceIndices?.[i];
            if(t.steps[i]>0&&Number.isInteger(donor))found.add(donor);
          }
          const sources=[...found].sort((a,b)=>a-b);
          return {...sec,sources,sourceRootIds:sources.map(i=>result.roots?.[i]?.id).filter(Boolean),sourceCount:sources.length};
        });
        updated={...result,tracks,sections,checkedInstruments:instruments,qa:undefined,
          roots:result.roots?.map((root,i)=>({...root,contributedHits:counts[i]||0})),has808:set.has('bass')};
        if(tracks.length)updated.qa=approveArrangement(updated);
      }else{
        updated=composeFromRoot(nextSetup.roots,{...nextSetup.options,seed:setup.seed||result.seed});
      }
      showPattern(updated,{mode:'composer',composer:nextSetup,event:'change instruments',saveToHistory:false});
      renderComposerMap(updated,nextSetup);
      bar=Math.min(fromBar,updated.bars-1);draw();
      const count=updated.tracks.length;
      composerText(count?count+' instrument'+(count===1?'':'s')+' in this take. The sheet and exports match.':'No instruments selected. Check one to hear the take.');
      if(wasPlaying&&count)previewCurrent('your updated arrangement',bar);
    }catch(e){composerText(errorText(e));}
  }
  function composeSong({retrySetup,reward}={}){
    const setup=retrySetup||currentComposer();
    if(!setup){composerText('Choose a primary root first. Import the private pack under Rhythm Sheets if your roots are not here.');location.hash='composer';return;}
    const prior=pattern;
    if(!setup.options.instruments?.length){composerText('Check at least one instrument, then generate again.');return;}
    try {
      setup.seed=newSeed();
      const result=composeFromRoot(setup.roots,{...setup.options,seed:setup.seed,previous:prior});
      showPattern(result,{mode:'composer',composer:setup,event:'compose from root',previous:prior,reward});
      $('bpm').value=result.bpm;
      renderComposerMap(result,setup);
      composerText(styleLabel[setup.options.style]+' · '+clock(durationOf(result))+' · '+result.bpm+' BPM · '+(result.sections||[]).length+' sections');
      previewCurrent('the '+(reward?'new ':'')+'root-based song');
    }catch(e){composerText(errorText(e));}
  }
  $('compose-song').onclick=()=>composeSong();
  $('compose-random').onclick=()=>composeSong();
  function exportPlayable(result=pattern) {
    try{
      const payload=writeArrangementSheet(result);
      const name=(result.title||'movaeriah-song').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,65);
      download(new Blob([JSON.stringify(payload)],{type:'application/json'}),(name||'movaeriah-song')+'.arrangement.json');
      status('Playable sheet exported. Import it under Rhythm Sheets to hear it or merge it as a root.');
    }catch(e){composerText(errorText(e));status(errorText(e));}
  }
  $('composer-approve').onclick=()=>{
    const result=composerResult?.result;
    if(result)$('composer-approval').textContent=approvalText({...result,qa:undefined});
  };
  $('composer-sheet-download').onclick=()=>exportPlayable(composerResult?.result);
  $('playable-export').onclick=()=>exportPlayable();
  $('composer-map-download').onclick=()=>{
    if(!composerResult)return;
    const {result,setup}=composerResult;
    const map={format:'movaeriah-arrangement-map',version:1,title:result.title||setup.roots[0].title,style:setup.options.style,bpm:result.bpm,
      bars:result.bars,durationSeconds:durationOf(result),roots:result.roots||setup.roots.map(x=>({id:x.id,title:x.title})),
      sections:(result.sections||[]).map(section=>({...section,startsAtSeconds:section.startBar*240/result.bpm})),instruments:result.tracks.filter(t=>!t.mute).map(t=>t.id)};
    download(new Blob([JSON.stringify(map,null,2)],{type:'application/json'}),'movaeriah-song-arrangement.json');
  };
  function generate(seed = newSeed(),usesReference=false,event='generateArrangement',saveToHistory=true, distinct=false) {
    const bpm = Math.min(190,Math.max(55,Number($('bpm').value) || standardTempo()));
    $('bpm').value = bpm;
    const previous = distinct && pattern?.genre === $('genre').value ? pattern : undefined;
    showPattern(generateArrangement({genre:$('genre').value,bpm,seed,targetSeconds:totalSeconds(),preferences,previous,
      ...(usesReference ? refsOptional() : {})}),{usesReference,event,saveToHistory});
  }
  function rowPick(id,name,meta,load) {
    const row=element('div'), label=element('label',undefined,'check'), check=element('input');
    check.type='checkbox'; check.checked=selected.has(id);
    check.onchange=()=>{ if(check.checked) selected.add(id); else selected.delete(id); tally(); };
    label.append(check,element('span', name+(meta?' · '+meta:'')));
    row.append(label);
    if(load) { const open=element('button','Open');open.onclick=load;row.append(open); }
    return row;
  }
  function tally() { $('selection-count').value=selected.size + ' selected'; $('blend-button').disabled=selected.size===0; }
  function drawHistory() {
    const relevant=history.filter(item=>item.pattern?.root||item.pattern?.rhythmFingerprint||item.pattern?.importedPlayable);
    $('history-pool').replaceChildren(...(relevant.length ? relevant.map(entry=>rowPick('take:'+entry.id,entry.name,
      clock(durationOf(entry.pattern)),()=>{
        const previous=structuredClone(entry.pattern);
        $('genre').value=previous.genre; $('bpm').value=previous.bpm;
        const close=[120,150,180].reduce((a,b)=>Math.abs(b-durationOf(previous))<Math.abs(a-durationOf(previous))?b:a);
        $('length').value=close;
        showPattern(previous,{event:'open saved beat',saveToHistory:false});
        location.hash='pattern';
      })):[element('p','Generated takes will show here.','muted')]));
    tally();composerOptions();
  }
  const reload = async()=>{ history=(await useTakes('readonly',s=>s.getAll())).sort((a,b)=>b.saved-a.saved); drawHistory(); };
  async function archive(take) {
    const id = newSeed();
    const kind = (take.root?.title ? take.root.title + ' · '+(styleLabel[take.style]||'song') : undefined) || take.blueprint?.label || take.blueprintLabel || (take.variant==='blend' ? 'Blend' : labelFor(take.genre));
    const stamp = new Date();
    const name = kind+' · '+stamp.toLocaleTimeString([], {hour:'numeric',minute:'2-digit',second:'2-digit'});
    await useTakes('readwrite',s=>s.put({id,name,pattern:take,saved:stamp.getTime()}));
    await reload();
    return id;
  }
  $('sample-pool').replaceChildren(...Array.from(library,([id,sample])=>rowPick(id,sample.title,styleNames[sample.style])));
  $('clear-picks').onclick=()=>{ selected.clear(); $('sample-pool').querySelectorAll('input').forEach(input=>input.checked=false); drawHistory(); blendStatus('Selection cleared.'); };
  $('save-take').onclick=()=>archive(pattern).then(()=>blendStatus('Saved this version on this device.'),e=>blendStatus(errorText(e)));
  $('blend-button').onclick=()=>{
    const picked = [...selected].map(id=>{
      if(library.has(id)) {
        const preset=library.get(id);
        return {...playFocusPreset(preset),displayName:preset.title};
      }
      const take=history.find(entry=>'take:'+entry.id===id);
      return take?{...take.pattern,displayName:take.name}:null;
    }).filter(Boolean);
    if(!picked.length) return;
    try {
      const options={seed:newSeed(),targetSeconds:totalSeconds(),preferences,previous:pattern?.variant==='blend'?pattern:undefined};
      showPattern(blendPatterns(picked,options),{sources:picked,event:'blendPatterns'});
      blendStatus('Blended '+picked.length+' '+(picked.length===1?'beat':'beats')+'. The new arrangement is playing in Beat Lab.');
      previewCurrent('the new blend');
    } catch(e) { blendStatus(errorText(e)); }
  };
  drawHistory();
  void reload().catch(()=>blendStatus('Beat history is not available in this browser.'));
  const stemLabel=name=>({drums:'Drums',bass:'Bass',vocals:'Vocals',other:'Other instruments'})[name]||name;
  function clearStems() {
    for(const el of $('stem-results').querySelectorAll('audio')) el.pause();
    for(const uri of stemURLs) URL.revokeObjectURL(uri);
    stemURLs=[]; stems=[]; stemSource=undefined; $('stem-results').replaceChildren();
    $('use-stems').disabled=$('export-stems').disabled=$('stems-root').disabled=true;
  }
  function pickForSeparation(file) {
    if(stemAbort || !stemBrowserAvailable) return;
    if(file!==pickedStemFile) clearStems();
    pickedStemFile=file;
    $('split').disabled=!file;
    if(file) stemText((file.name || 'Microphone recording')+' selected. Tap Split to start.');
    else stemText('Pick an audio file up to 60 seconds and 24 MB.');
  }
  $('stem-file').onchange=()=>{
    const file=$('stem-file').files[0];$('stem-file').value='';
    if(file)pickForSeparation(file);
  };
  $('cancel-split').onclick=()=>stemAbort?.abort();
  $('split').onclick=async()=>{
    if(!stemBrowserAvailable || !pickedStemFile || stemAbort)return;
    clearStems();
    const chosen=pickedStemFile, controller=new AbortController();
    stemAbort=controller;
    $('split').disabled=$('stem-file').disabled=true; $('cancel-split').disabled=false;
    const progress=$('stem-progress');progress.hidden=false;progress.removeAttribute('value');
    stemText('Preparing the local model…');
    try {
      const {separateStems}=await import('./stem-engine.mjs');
      const result=await separateStems(chosen,{signal:controller.signal,onProgress(update){
        if(controller.signal.aborted)return;
        if(typeof update==='string')stemText(update);
        else if(update && typeof update==='object'){
          stemText(update.message||({decode:'Reading the audio…',download:'Downloading the separation model…',load:'Loading the model on this device…',separate:'Separating drums, bass, vocals, and instruments…',encode:'Preparing four WAV files…'})[update.phase]||'Processing your audio on this device…');
          const ratio=update.progress;
          if(Number.isFinite(ratio))progress.value=Math.max(0,Math.min(1,ratio));else progress.removeAttribute('value');
        }
      }});
      if(controller.signal.aborted)throw new DOMException('Cancelled','AbortError');
      if(result?.length!==4 || !['vocals','drums','bass','other'].every(name=>result.some(s=>s.name===name&&s.blob instanceof Blob&&s.blob.size>44))) throw Error('The model did not return all four audio files.');
      stems=result;stemSource=chosen;
      for(const stem of stems){
        const card=element('div'), listen=element('audio'), dl=element('button','Download WAV');
        const uri=URL.createObjectURL(stem.blob);stemURLs.push(uri);
        listen.preload='none';listen.controls=true;listen.src=uri;listen.setAttribute('aria-label',stemLabel(stem.name)+' stem');
        listen.onplay=()=>{
          stop();$('original').pause();
          $('stem-results').querySelectorAll('audio').forEach(audio=>{if(audio!==listen)audio.pause();});
        };
        dl.onclick=()=>download(stem.blob,'movaeriah-'+stem.name+'.wav');
        card.append(element('h3',stemLabel(stem.name)),listen,dl);$('stem-results').append(card);
      }
      $('use-stems').disabled=$('export-stems').disabled=$('stems-root').disabled=false;
      stemText('Four stems ready. Listen, download, or use drums and bass to guide a new beat.');
    } catch(e) { stemText(controller.signal.aborted ? 'Stem split cancelled.' : errorText(e)); }
    finally {stemAbort=undefined;progress.hidden=true;$('cancel-split').disabled=true;$('stem-file').disabled=false;$('split').disabled=!pickedStemFile;}
  };
  $('use-stems').onclick=async()=>{
    if(!stemSource || stems.length!==4)return;
    const source=stemSource, current=stems;
    const control=$('use-stems');control.disabled=true;
    try {
      const drums=await readAudio(current.find(s=>s.name==='drums').blob);
      const bass=await readAudio(current.find(s=>s.name==='bass').blob);
      if(current!==stems)return;
      setReference({...drums,pitchHints:bass.pitchHints},(source.name||'Recording')+' · separated drums and bass',source);
      location.hash='pattern';
      previewCurrent('the new stem-guided remake');
    } catch(e){stemText(errorText(e));} finally{control.disabled=stems.length!==4;}
  };
  $('stems-root').onclick=async()=>{
    if(!stemSource||stems.length!==4)return;
    const current=stems, source=stemSource;
    const button=$('stems-root');button.disabled=true;
    try{
      const drums=await readAudio(current.find(s=>s.name==='drums').blob);
      if(current!==stems)return;
      const hits=(drums.percussion||[]).filter(e=>Number.isFinite(e.at)&&['kick','snare','clap','hat','openhat'].includes(e.kind));
      if(hits.length<3)throw Error('Not enough drum hits detected. Try a busier section of the recording.');
      const title=(source.name||'Recording').replace(/\.[a-z0-9]+$/i,'').slice(0,85)+' · isolated drum root';
      const fallback=Math.max(55,Math.min(200,Number($('bpm').value)||140));
      const bpm=Number.isFinite(drums.bpm)&&drums.confidence>=.22&&drums.bpm>=55&&drums.bpm<=200 ? drums.bpm : fallback;
      const sheet=rhythmSheetFromAnalysis({...drums,percussion:hits},{title,bpm,offsetSeconds:hits[0].at});
      const {inserted,persisted}=installSheets([sheet]);
      selectPrimary('sheet:'+inserted[0].id);
      composerText('Estimated drum root ready. '+(persisted?'Saved on this device.':'Only available in this tab.')+(bpm===fallback?' Tempo uses the Beat Lab setting.':''));
    }catch(e){stemText(errorText(e));}finally{button.disabled=stems.length!==4;}
  };
  $('export-stems').onclick=async()=>{
    if(stems.length!==4)return;
    const current=stems, control=$('export-stems');control.disabled=true;
    try {
      const tracks=[];
      for(const stem of current)tracks.push({name:stemLabel(stem.name),kind:'Backing',offset:0,volume:1,mute:false,blob:await asData(stem.blob)});
      download(new Blob([JSON.stringify({version:1,title:'Separated stems',cues:[],tracks})],{type:'application/json'}),'movaeriah-separated-stems.movaeriah');
      stemText('Four aligned WAV layers exported. Open the package in Studio → Generator → Open session file.');
    } catch(e){stemText(errorText(e));} finally{control.disabled=stems.length!==4;}
  };
  function setAudioSource(blob) {
    const player=$('original');
    player.pause(); player.removeAttribute('src');
    if (referenceURL) URL.revokeObjectURL(referenceURL);
    referenceURL=blob ? URL.createObjectURL(blob) : undefined;
    player.hidden=!blob;
    $('original-hint').hidden=!!blob;
    $('original-hint').textContent=analysis?'This score has no original audio. Upload a recording to use side A.':'Upload audio or record to hear it here.';
    if (referenceURL) player.src=referenceURL;
    player.load();
  }
  $('original').onplay=()=>{stop();$('stem-results').querySelectorAll('audio').forEach(el=>el.pause());status('Playing the original reference.');};
  $('remake').onclick=()=>{ if(analysis) generate(undefined,true,'reference → generateArrangement'); };
  $('compare-play').onclick=()=>{ if(activeUsesReference) play(pattern,'the Genesis remake').catch(e=>status(errorText(e))); };
  $('compare-retry').onclick=()=>{ if(activeUsesReference) retry(); };
  async function readAudio(blob) {
    const context = await audioContext();
    return analyzeAudio(await context.decodeAudioData(await blob.arrayBuffer()));
  }
  function setReference(result, name, source) {
    analysis = result;
    setAudioSource(source);
    if(source && source!==stemSource)pickForSeparation(source);
    if (result.bpm >= 55 && result.bpm <= 190) $('bpm').value = Math.round(result.bpm);
    $('reference-info').textContent = name + ' · ' + result.onsets.length + ' timing marks · ' + result.pauses.length + ' pauses' + (result.bpm ? ' · ~' + Math.round(result.bpm) + ' BPM' : ' · no reliable tempo') + (result.percussion?.length ? ' · '+result.percussion.length+' drum hints' : '') + (result.pitchHints?.length ? ' · '+result.pitchHints.length+' pitch estimates' : '');
    $('clear').disabled = false;
    generate(undefined,true,'analyze reference → generateArrangement');
  }
  $('reference').onchange = async () => {
    const file = $('reference').files[0];
    $('reference').value = '';
    if (!file) return;
    const revision = ++referenceRevision;
    $('clear').disabled = false;
    $('reference-info').textContent = 'Analyzing on this device…';
    try {
      const score = /\.(mid|midi|musicxml|xml)$/i.test(file.name);
      if (file.size > (score ? 4 : 64) * 1024 * 1024) throw Error(score ? 'Select a score under 4 MB.' : 'Trim the audio to under 64 MB, then retry.');
      const result = score ? await (await import('./score-import.mjs')).importScore(file) : await readAudio(file);
      if (revision === referenceRevision) setReference(result,file.name,score ? undefined : file);
    } catch(e) { if (revision === referenceRevision) $('reference-info').textContent = errorText(e) + (analysis ? ' The previous reference is still active.' : ' No reference loaded.'); }
  };
  $('clear').onclick = () => { ++referenceRevision; if(recording?.state === 'recording') recording.stop(); analysis = undefined; setAudioSource(); $('clear').disabled = true; $('reference-info').textContent = 'No reference loaded.'; $('bpm').value = standardTempo(); generate(); };
  $('record').onclick = async () => {
    if (recording) { if (recording.state !== 'inactive') recording.stop(); return; }
    if (pendingMic) return;
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { $('reference-info').textContent = 'Live recording is not supported here. You can import a recording instead.'; return; }
    pendingMic = true; let stream, restoreAudioSession = () => {};
    try {
      await audioContext();
      if ($('keep-beat').checked && navigator.audioSession) {
        const previous=navigator.audioSession.type;
        try { navigator.audioSession.type='play-and-record'; restoreAudioSession=()=>{try{navigator.audioSession.type=previous;}catch{}}; } catch {}
      } else if (!$('keep-beat').checked) { stop(); $('original').pause(); }
      stream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:false,channelCount:{ideal:1}}});
      try { if (audio?.state === 'suspended' || audio?.state === 'interrupted') await audio.resume(); } catch {}
      const recorder = new MediaRecorder(stream);
      recording = recorder;
      const revision = ++referenceRevision;
      const chunks = [];
      let recordError = false;
      recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      recorder.onerror = () => { recordError = true; stream.getTracks().forEach(t=>t.stop()); restoreAudioSession(); if (revision === referenceRevision) $('reference-info').textContent = 'Recording failed. Try importing a file.'; };
      recorder.onstop = async () => {
        stream.getTracks().forEach(t => t.stop()); restoreAudioSession(); recording = undefined; clearTimeout(recordTimeout);
        $('record').textContent = '● Record reference';
        if (recordError || revision !== referenceRevision) return;
        $('reference-info').textContent = 'Analyzing your recording…';
        try {
          if (!chunks.length) throw Error('No audio was recorded.');
          const source = new Blob(chunks,{type:recorder.mimeType});
          const result = await readAudio(source);
          if (revision === referenceRevision) setReference(result,'Microphone recording',source);
        } catch(e) { if (revision === referenceRevision) $('reference-info').textContent = errorText(e); }
      };
      recorder.start();
      $('record').textContent = '■ Finish recording';
      $('reference-info').textContent = 'Recording locally, up to 45 seconds…';
      $('clear').disabled = false;
      recordTimeout = setTimeout(() => { if (recorder.state !== 'inactive') recorder.stop(); },45000);
    } catch(e) { stream?.getTracks().forEach(t=>t.stop()); restoreAudioSession(); recording = undefined; $('reference-info').textContent = 'Could not start the microphone. Check browser permission or import audio. (' + errorText(e) + ')'; }
    finally { pendingMic = false; }
  };
  $('genre').onchange = () => { $('bpm').value=standardTempo(); };
  $('generate').onclick=()=>composeSong();

  $('play').onclick = () => pattern?.tracks?.some(t=>t.steps.some(Boolean))?previewCurrent('your arrangement',bar):status('Check an instrument before playing.');
  $('stop').onclick = () => { stop(); status('Playback stopped.'); };
  $('prev').onclick = () => { if (bar > 0) { if(playing) $('follow').checked=false; bar--; draw(); } };
  $('next').onclick = () => { if (bar + 1 < pattern.bars) { if(playing) $('follow').checked=false; bar++; draw(); } };
  $('section').onchange = () => { if(playing) $('follow').checked=false; bar=Number($('section').value); draw(); };
  function rate(reward,previous) {
    const current=read(prefsKey,preferences);
    if(current && typeof current==='object' && !Array.isArray(current)) preferences=current;
    preferences=updatePreference(preferences,previous,reward);
    return save(prefsKey,preferences);
  }
  $('like').onclick = () => {
    status(rate(1,pattern) ? 'Preference saved on this device.' : 'Preference kept for this tab only.');
    inspect('updatePreference +1',1,pattern);
  };
  function retry() {
    const previous=pattern,usesReference=activeUsesReference,sources=activeSources,style=activeStyle,sheet=activeRhythmSheet;
    rate(-1,previous);
    if(style==='composer'&&activeComposer){composeSong({retrySetup:activeComposer,reward:-1});return;}

    if(sheet){
      try {
        const next=generateFromRhythmSheet(sheet,{mode:'variant',seed:newSeed(),targetSeconds:updateLength(),previous,preferences});
        showPattern(next,{event:'rhythm sheet retry',mode:'sheet-variant',rhythmSheet:sheet,previous,reward:-1});
        previewCurrent('another take from '+sheet.title);
      }catch(e){status(errorText(e));}
      return;
    }
    const options={seed:newSeed(),genre:previous.genre,bpm:previous.bpm,targetSeconds:totalSeconds(),preferences,previous,
      ...(usesReference ? refsOptional() : {})};
    try {
      const next=sources.length ? blendPatterns(sources,options) : retryPattern(previous,options);
      showPattern(next,{usesReference,sources,event:'updatePreference -1 → distinct retry',reward:-1,previous});
      if(usesReference) $('comparison').textContent='New remake ready. Switch between A and B to compare; the rejected groove was down-ranked.';
      previewCurrent(usesReference?'the new remake':'the new take');
    } catch(e) { status(errorText(e)); }
  }
  $('retry').onclick = retry;
  async function exportAudio(asSession) {
    const button = $(asSession ? 'session' : 'export');
    if(!pattern?.tracks?.some(t=>!t.mute&&t.steps.some(Boolean))){status('Check at least one audible instrument before exporting.');return;}
    button.disabled = true; const source = structuredClone(pattern);
    try {
      status('Rendering your beat…');
      if (asSession) {
        const tracks = [];
        const active=source.tracks.filter(t=>!t.mute&&t.steps.some(v=>v>0));
        const sampleRate=active.length>9&&durationOf(source)>150?16000:22050;
        for (const row of active) {
          const buffer = await renderPattern({...source, tracks:[row]},{sampleRate,channels:1});
          tracks.push({name:'Genesis ' + row.label, kind:'Backing', offset:0, volume:1, mute:false, blob:await asData(wave(buffer))});
        }
        if (!tracks.length) throw Error('Turn on at least one step before exporting.');
        const cues=source.root?(source.sections||[]).map(s=>({time:s.startBar*240/source.bpm,text:s.name})):[];
        download(new Blob([JSON.stringify({version:1,title:source.title||('Genesis ' + source.genre),cues,tracks})],{type:'application/json'}),'movaeriah-genesis.movaeriah');
        status('In Studio, open Generator → Open session file. Export or save your current work first; opening a session replaces the timeline.');
      } else {
        download(wave(await renderPattern(source)),'movaeriah-' + source.genre + '-' + source.bpm + '.wav');
        status('WAV ready. In Studio, use Import audio to add it without replacing your timeline.');
      }
    } catch(e) { status(errorText(e)); } finally { button.disabled = false; }
  }
  $('export').onclick = () => exportAudio(false);
  $('session').onclick = () => exportAudio(true);
  function openPreset(preset,{apply=true}={}){
    const root=getFocusRoot(preset.rootId);
    if(apply){
      $('composer-root').value=root.id;
      $('composer-style').value=preset.style;
      $('composer-direction').value=preset.direction;
      $('composer-donor-a').value=$('composer-donor-b').value='';
      paletteKey=undefined;
      refreshPalette(root);
      for(const control of $('composer-instruments').querySelectorAll('input'))control.checked=preset.instruments.includes(control.value);
      storeComposer();describeSelection();
    }
    const result=playFocusPreset(preset), setup={roots:[root],options:{style:preset.style,direction:preset.direction,targetSeconds:preset.length,
      instruments:preset.instruments,include808:preset.instruments.includes('bass')},seed:result.seed};
    $('bpm').value=result.bpm;
    showPattern(result,{mode:'composer',composer:setup,event:'open curated preset',saveToHistory:false});
    renderComposerMap(result,setup);
  }
  const initial=getFocusPreset(query.get('preset'))||focusCatalog[0];
  const explicit=query.has('preset');
  openPreset(initial,{apply:explicit||!rootByKey($('composer-root').value)});
  void connectAccount(a => {
    isAdmin = a?.admin === true;
    $('diagnostics-link').hidden = !isAdmin;
    if (isAdmin) inspect('Admin inspection started');
    else { try { localStorage.removeItem(debugKey); } catch {} }
  }, () => { isAdmin = false; $('diagnostics-link').hidden = true; }).catch(()=>{});
}

function showDebug() {
  let admin = false;
  const draw = () => {
    if (!admin) return;
    const values=read(prefsKey,{});
    const summary=$('q-summary');
    summary.replaceChildren();
    for(const [genre,choices] of Object.entries(values)) {
      summary.append(element('h3',labelFor(genre)));
      const list=element('dl');
      for(const [variant,value] of Object.entries(choices)) list.append(element('dt',variant),element('dd',Number(value).toFixed(3)));
      summary.append(list);
    }
    if(!summary.childElementCount) summary.append(element('p','No ratings yet. Like or retry a beat to give Genesis feedback.','muted'));
    $('log').textContent = JSON.stringify({tools:Object.keys(genesisTools),lastEvent:read(debugKey,null),feedback:read(feedbackKey,[])},null,2);
  };
  const gate = a => {
    admin = a?.admin === true;
    $('diagnostics').hidden = !admin;
    if (admin) { status('Verified admin session.'); draw(); }
    else { status('Sign in to Studio with your verified admin account to view this page.'); $('log').textContent = ''; $('q-summary').replaceChildren(); }
  };
  $('refresh').onclick = draw;
  $('reset').onclick = () => {
    if (!admin || !confirm('Reset learned Genesis preferences for this browser?')) return;
    if (save(prefsKey,{})) { save(feedbackKey,[]); status('Preferences reset. Reload open Genesis tabs to apply it.'); draw(); }
    else status('Could not reset preferences in this browser.');
  };
  window.addEventListener('storage',draw);
  void connectAccount(gate,() => { gate(null); status('Could not verify your Firebase session.'); }).catch(()=>{ gate(null); status('Could not connect to Firebase.'); });
}
switch(document.body.dataset.page) {
case 'library': showLibrary(); break;
case 'genesis': showGenesis(); break;
case 'debug': showDebug(); break;
}

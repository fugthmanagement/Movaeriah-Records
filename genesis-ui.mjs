import { genres, generateArrangement, blendPatterns, retryPattern, analyzeAudio, schedulePattern, renderPattern, updatePreference, genesisTools } from './genesis-engine.mjs';
import { wave } from './audio.js';
import { connectAccount } from './account.js';

const $ = id => document.getElementById(id);
const prefsKey = 'movaeriah-genesis-q-v1';
const debugKey = 'movaeriah-genesis-inspector-v1';
const feedbackKey = 'movaeriah-genesis-feedback-v1';
const durationOf = p => p.bars * 240 / p.bpm;
const clock = s => Math.floor(s/60) + ':' + String(Math.floor(s%60)).padStart(2,'0');
const labelFor = id => genres.find(g => g.id === id)?.label || 'Blend';
const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const save = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } };
const status = value => { if ($('status')) $('status').textContent = value; };
const errorText = e => e instanceof Error ? e.message : String(e);
const element = (tag, text, clazz) => { const x = document.createElement(tag); if (text !== undefined) x.textContent = text; if (clazz) x.className = clazz; return x; };
let audio, playing, playingTimer;
async function audioContext() {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) throw Error('This browser does not support Web Audio.');
  audio ??= new Audio();
  await audio.resume();
  return audio;
}
function stop() {
  clearTimeout(playingTimer);
  playing?.stop();
  playing = undefined;
  if ($('stop')) $('stop').disabled = true;
}
async function play(pattern, label, startBar = 0) {
  stop();
  const context = await audioContext();
  stop();
  $('original')?.pause();
  playing = schedulePattern(context, pattern, { at:context.currentTime + .06,startBar });
  if ($('stop')) $('stop').disabled = false;
  status('Playing ' + label + ' · ' + clock(durationOf(pattern)) + (startBar ? ' · from bar ' + (startBar+1) : ''));
  playingTimer = setTimeout(() => { playing = undefined; if ($('stop')) $('stop').disabled = true; status('Playback finished.'); }, 1000 * (playing.duration + .45));
}
const samples = [
  ['Blue Line After Dark','drill',144,'Dark bell tones, a half-time snare and sliding low-end.'],
  ['Cold Platform','drill',140,'A sparse minor-key verse with quick hat rolls.'],
  ['Corner Echo','drill',146,'Off-grid-feeling kick placements and a lean bell hook.'],
  ['Wind Tunnel','drill',148,'Hard stops and 808 slides, with a stripped-down bridge.'],
  ['Fast Lane Bounce','bounce',152,'Springy claps, rising 808 accents, and bright plucks.'],
  ['Pressure Check','bounce',156,'Busy hat rolls and a snappy two-bar pocket.'],
  ['No Coasting','bounce',150,'A syncopated low-end with room to punch in vocals.'],
  ['Glow on Go','bounce',154,'Short melodic stabs and quick kick-and-clap exchanges.'],
  ['After Hours','hiphop',146,'A deep 808, tight hats and a half-time backbeat.'],
  ['Brick & Brass','hiphop',136,'A heavier drum pocket with room for a verse.'],
  ['Sunday Lift','gospel',144,'Gospel-inspired chords against trap drums.'],
  ['Choir Steps','gospel',152,'A brighter bounce for a hook or chorus.'],
  ['Rose Gold','rnb',92,'A softer groove for stacked vocals.'],
  ['Velvet Room','rnb',88,'An unhurried groove for a late-night melody.'],
  ['Backroad Lights','country',104,'A warm country pocket for a lead vocal.'],
  ['Porch Radio','country',112,'A steady country rhythm with room to tell a story.'],
  ['Night Bus','hiphop',152,'Skittering hats over a heavy 808 pocket.'],
  ['Side Street','hiphop',140,'Space in the verse, heavier drums in the hook.'],
  ['Concrete Moon','hiphop',134,'Dark keys and sharp rim accents.'],
  ['Late Checkout','hiphop',148,'A fast trap grid with a measured backbeat.'],
  ['Open Doors','gospel',138,'Bright keys, claps and a rising hook.'],
  ['First Light','gospel',142,'Warm chords and an open drum pocket.'],
  ['Amen Corner','gospel',134,'Room to call and respond over rolling hats.'],
  ['Sunday Drive','gospel',146,'Bouncy drums and a lighter bridge.'],
  ['Slow Burn','rnb',80,'A slow pocket for layered harmonies.'],
  ['Silk & Smoke','rnb',96,'Soft keys, sax accents and late-night swing.'],
  ['Blue Hour','rnb',90,'A loose groove with a softer verse.'],
  ['Stay Awhile','rnb',86,'A steady rhythm with room to stretch a vocal.'],
  ['County Line','country',106,'Plucked guitar with a steady backbeat.'],
  ['Dust on the Dash','country',114,'A brisk pocket for a story-led verse.'],
  ['Somewhere South','country',100,'An easy country groove with an open bridge.'],
  ['Long Way Home','country',110,'A warm guitar-led rhythm and a lift in the hook.'],
];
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
  addGenreOptions(filter);
  const draw = () => {
    status('');
    $('cards').replaceChildren(...samples.filter(([,genre]) => !filter.value || filter.value === genre).map(([name,genre,bpm,description]) => {
      const card = element('article',undefined,'card');
      const label = genres.find(g => g.id === genre).label;
      const sample = () => generateArrangement({genre,bpm,seed:name,targetSeconds:150});
      const listen = element('button','▶ Preview');
      listen.onclick = () => preview(sample(), name).catch(e => status(errorText(e)));
      const stopButton = element('button','Stop');
      stopButton.onclick = () => { stop(); pausedBar=0; originBar=0; sync(); status('Preview stopped.'); };
      const open = element('a','Edit in Genesis ↗','primary');
      open.href = './genesis.html?' + new URLSearchParams({genre,bpm,seed:name});
      open.target = '_blank'; open.rel = 'noopener';
      const actions = element('div',undefined,'row'); actions.append(listen,stopButton,open);
      card.append(element('span',label + ' · ' + bpm + ' BPM · ' + clock(durationOf(sample())),'eyebrow'),element('h3',name),element('span',description,'muted'),actions);
      return card;
    }));
  };
  filter.onchange = draw;
  const selection = new URLSearchParams(location.search).get('genre');
  if(genres.some(g=>g.id===selection)) filter.value=selection;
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
  let referenceURL, history = [], activeUsesReference = false, activeSources = [];
  const selected = new Set();
  const library = new Map(samples.map(([name,genre,bpm])=>['sample:'+name,{name,genre,bpm}]));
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
    for (const track of pattern.tracks) {
      grid.append(element('span',track.label));
      for (let step = 0; step < 16; step++) {
        const i = bar*16+step;
        const button = element('button',track.steps[i] > 0 ? '●' : '·');
        button.setAttribute('aria-label',track.label + ', bar ' + (bar+1) + ', step ' + (step+1));
        button.setAttribute('aria-pressed',String(track.steps[i] > 0));
        button.onclick = () => {
          track.steps[i] = track.steps[i] > 0 ? 0 : .8;
          button.textContent = track.steps[i] > 0 ? '●' : '·';
          button.setAttribute('aria-pressed',String(track.steps[i] > 0));
          stop(); status('Step updated. Play to hear your edit.');
        };
        grid.append(button);
      }
    }
    $('sequencer').replaceChildren(grid);
    $('bar').value = 'Bar ' + (bar+1) + ' of ' + pattern.bars;
    $('prev').disabled = bar === 0;
    $('next').disabled = bar >= pattern.bars-1;
    const currentSection = [...(pattern.sections || [])].reverse().find(section => section.startBar <= bar);
    if (currentSection) $('section').value = currentSection.startBar;
  }
  function inspect(event,reward,previous) {
    const note = {event,at:new Date().toISOString(),pattern:{genre:pattern.genre,bpm:pattern.bpm,bars:pattern.bars,seed:pattern.seed,variant:pattern.variant}, sourceCount:activeSources.length};
    if (previous) note.previous = {seed:previous.seed,variant:previous.variant,genre:previous.genre};
    if (reward) {
      note.reward=reward;
      const rated=previous || pattern;
      note.action=rated.variant==='blend'?rated.blendVariant:rated.variant;
      note.updatedValue=preferences?.[rated.variant==='blend'?'blend':rated.genre]?.[note.action] ?? null;
      const log = read(feedbackKey,[]);
      save(feedbackKey,[note,...(Array.isArray(log)?log:[])].slice(0,28));
    }
    if (!isAdmin) return;
    save(debugKey,{...note,analysis:analysis ? {bpm:analysis.bpm,confidence:analysis.confidence,duration:analysis.duration,onsets:analysis.onsets.slice(0,80),pauses:analysis.pauses.slice(0,30), rhythmHints:analysis.percussion?.length ?? 0,pitchHints:analysis.pitchHints?.length ?? 0} : null});
  }
  function showPattern(next,{usesReference=false,sources=[],event='generateArrangement',reward,previous,saveToHistory=true} = {}) {
    stop(); bar=0; pattern=next; activeUsesReference=usesReference; activeSources=sources;
    const sections = (pattern.sections || [{name:'Arrangement',startBar:0}]).map(section=>{
      const option = element('option',section.name + ' · bar ' + (section.startBar+1));
      option.value = section.startBar; return option;
    });
    $('section').replaceChildren(...sections);
    draw(); inspect(event,reward,previous);
    status(labelFor(pattern.genre) + ' · ' + pattern.bpm + ' BPM · ' + clock(durationOf(pattern)) + ' · ' + pattern.bars + ' bars');
    $('comparison').textContent = usesReference ? 'This version uses the reference rhythm. Listen A/B, then retry if the groove is off.' :
      analysis ? 'The current beat is independent. Choose Generate from reference to remake it.' : 'Load a reference to compare it with a remake.';
    $('compare-play').disabled = $('compare-retry').disabled = !usesReference;
    $('remake').disabled = !analysis;
    if (saveToHistory) void archive(pattern).catch(()=>blendStatus('Could not save this take on this device. You can still download it.'));
  }
  function generate(seed = newSeed(),usesReference=false,event='generateArrangement',saveToHistory=true) {
    const bpm = Math.min(190,Math.max(55,Number($('bpm').value) || standardTempo()));
    $('bpm').value = bpm;
    showPattern(generateArrangement({genre:$('genre').value,bpm,seed,targetSeconds:totalSeconds(),preferences,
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
    $('history-pool').replaceChildren(...(history.length ? history.map(entry=>rowPick('take:'+entry.id,entry.name,
      clock(durationOf(entry.pattern)),()=>{
        const previous=structuredClone(entry.pattern);
        $('genre').value=previous.genre; $('bpm').value=previous.bpm;
        const close=[120,150,180].reduce((a,b)=>Math.abs(b-durationOf(previous))<Math.abs(a-durationOf(previous))?b:a);
        $('length').value=close;
        showPattern(previous,{event:'open saved beat',saveToHistory:false});
        location.hash='pattern';
      })):[element('p','Generated takes will show here.','muted')]));
    tally();
  }
  const reload = async()=>{ history=(await useTakes('readonly',s=>s.getAll())).sort((a,b)=>b.saved-a.saved); drawHistory(); };
  async function archive(take) {
    const id = newSeed();
    const kind = take.variant==='blend' ? 'Blend' : labelFor(take.genre);
    const stamp = new Date();
    const name = kind+' · '+stamp.toLocaleTimeString([], {hour:'numeric',minute:'2-digit',second:'2-digit'});
    await useTakes('readwrite',s=>s.put({id,name,pattern:take,saved:stamp.getTime()}));
    await reload();
  }
  $('sample-pool').replaceChildren(...Array.from(library,([id,sample])=>rowPick(id,sample.name,labelFor(sample.genre))));
  $('clear-picks').onclick=()=>{ selected.clear(); $('sample-pool').querySelectorAll('input').forEach(input=>input.checked=false); drawHistory(); blendStatus('Selection cleared.'); };
  $('save-take').onclick=()=>archive(pattern).then(()=>blendStatus('Saved this version on this device.'),e=>blendStatus(errorText(e)));
  $('blend-button').onclick=()=>{
    const picked = [...selected].map(id=>{
      if(library.has(id)) {
        const {name,genre,bpm}=library.get(id);
        return generateArrangement({seed:name,genre,bpm,targetSeconds:150});
      }
      return history.find(entry=>'take:'+entry.id===id)?.pattern;
    }).filter(Boolean);
    if(!picked.length) return;
    try {
      const options={seed:newSeed(),bpm:Number($('bpm').value),targetSeconds:totalSeconds(),preferences};
      showPattern(blendPatterns(picked,options),{sources:picked,event:'blendPatterns'});
      blendStatus('Blended '+picked.length+' '+(picked.length===1?'beat':'beats')+'. Play the new arrangement in Beat Lab.');
    } catch(e) { blendStatus(errorText(e)); }
  };
  drawHistory();
  void reload().catch(()=>blendStatus('Beat history is not available in this browser.'));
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
  $('original').onplay=()=>{stop(); status('Playing the original reference.');};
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
  $('generate').onclick = () => generate();
  $('play').onclick = () => play(pattern,'your arrangement',bar).catch(e => status(errorText(e)));
  $('stop').onclick = () => { stop(); status('Playback stopped.'); };
  $('prev').onclick = () => { if (bar > 0) { bar--; draw(); } };
  $('next').onclick = () => { if (bar + 1 < pattern.bars) { bar++; draw(); } };
  $('section').onchange = () => { bar=Number($('section').value); draw(); };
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
    const previous=pattern,usesReference=activeUsesReference,sources=activeSources;
    rate(-1,previous);
    const options={seed:newSeed(),genre:previous.genre,bpm:previous.bpm,targetSeconds:totalSeconds(),preferences,previous,
      ...(usesReference ? refsOptional() : {})};
    try {
      const next=sources.length ? blendPatterns(sources,options) : retryPattern(previous,options);
      showPattern(next,{usesReference,sources,event:'updatePreference -1 → distinct retry',reward:-1,previous});
      if(usesReference) $('comparison').textContent='New remake ready. Switch between A and B to compare; the rejected groove was down-ranked.';
    } catch(e) { status(errorText(e)); }
  }
  $('retry').onclick = retry;
  async function exportAudio(asSession) {
    const button = $(asSession ? 'session' : 'export');
    button.disabled = true; const source = structuredClone(pattern);
    try {
      status('Rendering your beat…');
      if (asSession) {
        const tracks = [];
        for (const row of source.tracks.filter(t => !t.mute && t.steps.some(v => v > 0))) {
          const buffer = await renderPattern({...source, tracks:[row]},{sampleRate:22050,channels:1});
          tracks.push({name:'Genesis ' + row.label, kind:'Backing', offset:0, volume:1, mute:false, blob:await asData(wave(buffer))});
        }
        if (!tracks.length) throw Error('Turn on at least one step before exporting.');
        download(new Blob([JSON.stringify({version:1,title:'Genesis ' + source.genre,cues:[],tracks})],{type:'application/json'}),'movaeriah-genesis.movaeriah');
        status('In Studio, open Generator → Open session file. Export or save your current work first; opening a session replaces the timeline.');
      } else {
        download(wave(await renderPattern(source)),'movaeriah-' + source.genre + '-' + source.bpm + '.wav');
        status('WAV ready. In Studio, use Import audio to add it without replacing your timeline.');
      }
    } catch(e) { status(errorText(e)); } finally { button.disabled = false; }
  }
  $('export').onclick = () => exportAudio(false);
  $('session').onclick = () => exportAudio(true);
  generate(query.get('seed')?.slice(0,80) || newSeed(),false,'open Beat Lab',false);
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

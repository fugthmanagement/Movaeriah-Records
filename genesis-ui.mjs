import { genres, generatePattern, analyzeAudio, schedulePattern, renderPattern, updatePreference, genesisTools } from './genesis-engine.mjs';
import { wave } from './audio.js';
import { connectAccount } from './account.js';

const $ = id => document.getElementById(id);
const prefsKey = 'movaeriah-genesis-q-v1';
const debugKey = 'movaeriah-genesis-inspector-v1';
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
async function play(pattern, label) {
  stop();
  const context = await audioContext();
  stop();
  playing = schedulePattern(context, pattern, { at:context.currentTime + .06 });
  if ($('stop')) $('stop').disabled = false;
  status('Playing ' + label);
  playingTimer = setTimeout(() => { playing = undefined; if ($('stop')) $('stop').disabled = true; status('Playback finished.'); }, 1000 * (playing.duration + .45));
}
const samples = [
  ['After Hours','hiphop',146,'A deep 808, tight hats and a half-time backbeat.'],
  ['Brick & Brass','hiphop',136,'A heavier drum pocket with room for a verse.'],
  ['Sunday Lift','gospel',144,'Gospel-inspired chords against trap drums.'],
  ['Choir Steps','gospel',152,'A brighter bounce for a hook or chorus.'],
  ['Rose Gold','rnb',92,'A softer groove for stacked vocals.'],
  ['Velvet Room','rnb',88,'An unhurried groove for a late-night melody.'],
  ['Backroad Lights','country',104,'A warm country pocket for a lead vocal.'],
  ['Porch Radio','country',112,'A steady country rhythm with room to tell a story.'],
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
  addGenreOptions(filter);
  const draw = () => {
    stop();
    status('');
    $('cards').replaceChildren(...samples.filter(([,genre]) => !filter.value || filter.value === genre).map(([name,genre,bpm,description]) => {
      const card = element('article',undefined,'card');
      const label = genres.find(g => g.id === genre).label;
      const sample = () => generatePattern({genre,bpm,seed:name});
      const listen = element('button','▶ Preview');
      listen.onclick = () => play(sample(), name).catch(e => status(errorText(e)));
      const stopButton = element('button','Stop');
      stopButton.onclick = () => { stop(); status('Preview stopped.'); };
      const open = element('a','Edit in Genesis ↗','primary');
      open.href = './genesis.html?' + new URLSearchParams({genre,bpm,seed:name});
      open.target = '_blank'; open.rel = 'noopener';
      const actions = element('div',undefined,'row'); actions.append(listen,stopButton,open);
      card.append(element('span',label + ' · ' + bpm + ' BPM','eyebrow'),element('h3',name),element('span',description,'muted'),actions);
      return card;
    }));
  };
  filter.onchange = draw;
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
function showGenesis() {
  const query = new URLSearchParams(location.search);
  addGenreOptions($('genre'));
  let pattern, analysis, bar = 0, recording, recordTimeout, referenceRevision = 0, pendingMic = false, isAdmin = false;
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
  }
  function inspect(event) {
    if (!isAdmin) return;
    save(debugKey,{event,at:new Date().toISOString(),pattern:{genre:pattern.genre,bpm:pattern.bpm,bars:pattern.bars,seed:pattern.seed,variant:pattern.variant},
      analysis:analysis ? {bpm:analysis.bpm,confidence:analysis.confidence,duration:analysis.duration,onsets:analysis.onsets.slice(0,80),pauses:analysis.pauses.slice(0,30)} : null});
  }
  function generate(seed = newSeed(), variant, event='generatePattern') {
    stop(); bar = 0;
    const bpm = Math.min(190,Math.max(55,Number($('bpm').value) || standardTempo()));
    $('bpm').value = bpm;
    pattern = generatePattern({genre:$('genre').value,bpm,bars:Number($('bars').value),seed,analysis,preferences,variant});
    draw(); inspect(event);
    status(genres.find(g=>g.id === pattern.genre).label + ' · ' + pattern.bpm + ' BPM · ' + pattern.bars + ' bars');
  }
  async function readAudio(blob) {
    const context = await audioContext();
    return analyzeAudio(await context.decodeAudioData(await blob.arrayBuffer()));
  }
  function setReference(result, name) {
    analysis = result;
    if (result.bpm >= 55 && result.bpm <= 190) $('bpm').value = Math.round(result.bpm);
    $('reference-info').textContent = name + ' · ' + result.onsets.length + ' timing marks · ' + result.pauses.length + ' pauses' + (result.bpm ? ' · ~' + Math.round(result.bpm) + ' BPM' : ' · no reliable tempo');
    $('clear').disabled = false;
    generate(undefined,undefined,'analyze reference → generatePattern');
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
      if (file.size > (score ? 4 : 24) * 1024 * 1024) throw Error(score ? 'Select a score under 4 MB.' : 'Trim the audio to under 24 MB, then retry.');
      const result = score ? await (await import('./score-import.mjs')).importScore(file) : await readAudio(file);
      if (revision === referenceRevision) setReference(result,file.name);
    } catch(e) { if (revision === referenceRevision) $('reference-info').textContent = errorText(e) + (analysis ? ' The previous reference is still active.' : ' No reference loaded.'); }
  };
  $('clear').onclick = () => { ++referenceRevision; analysis = undefined; $('clear').disabled = true; $('reference-info').textContent = 'No reference loaded.'; $('bpm').value = standardTempo(); generate(); };
  $('record').onclick = async () => {
    if (recording) { if (recording.state !== 'inactive') recording.stop(); return; }
    if (pendingMic) return;
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { $('reference-info').textContent = 'Live recording is not supported here. You can import a recording instead.'; return; }
    pendingMic = true; let stream;
    try {
      await audioContext();
      stream = await navigator.mediaDevices.getUserMedia({audio:true});
      stop();
      const recorder = new MediaRecorder(stream);
      recording = recorder;
      const revision = ++referenceRevision;
      const chunks = [];
      let recordError = false;
      recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      recorder.onerror = () => { recordError = true; stream.getTracks().forEach(t=>t.stop()); if (revision === referenceRevision) $('reference-info').textContent = 'Recording failed. Try importing a file.'; };
      recorder.onstop = async () => {
        stream.getTracks().forEach(t => t.stop()); recording = undefined; clearTimeout(recordTimeout);
        $('record').textContent = '● Record reference';
        if (recordError || revision !== referenceRevision) return;
        $('reference-info').textContent = 'Analyzing your recording…';
        try {
          if (!chunks.length) throw Error('No audio was recorded.');
          const result = await readAudio(new Blob(chunks,{type:recorder.mimeType}));
          if (revision === referenceRevision) setReference(result,'Microphone recording');
        } catch(e) { if (revision === referenceRevision) $('reference-info').textContent = errorText(e); }
      };
      recorder.start();
      $('record').textContent = '■ Finish recording';
      $('reference-info').textContent = 'Recording locally, up to 45 seconds…';
      $('clear').disabled = false;
      recordTimeout = setTimeout(() => { if (recorder.state !== 'inactive') recorder.stop(); },45000);
    } catch(e) { stream?.getTracks().forEach(t=>t.stop()); recording = undefined; $('reference-info').textContent = 'Could not start the microphone. Check browser permission or import audio. (' + errorText(e) + ')'; }
    finally { pendingMic = false; }
  };
  $('genre').onchange = () => { $('bpm').value = analysis?.bpm >= 55 && analysis?.bpm <= 190 ? Math.round(analysis.bpm) : standardTempo(); generate(); };
  $('generate').onclick = () => generate();
  $('play').onclick = () => play(pattern,'your pattern').catch(e => status(errorText(e)));
  $('stop').onclick = () => { stop(); status('Playback stopped.'); };
  $('prev').onclick = () => { if (bar > 0) { bar--; draw(); } };
  $('next').onclick = () => { if (bar + 1 < pattern.bars) { bar++; draw(); } };
  $('like').onclick = () => {
    preferences = updatePreference(preferences,pattern,1);
    status(save(prefsKey,preferences) ? 'Preference saved on this device.' : 'Preference kept for this tab only.');
    inspect('updatePreference +1');
  };
  $('retry').onclick = () => {
    const previous = pattern.variant;
    preferences = updatePreference(preferences,pattern,-1);
    save(prefsKey,preferences);
    let seed = newSeed();
    const options = {genre:pattern.genre,bpm:pattern.bpm,bars:pattern.bars,analysis,preferences};
    for(let i=0;i<36 && generatePattern({...options,seed}).variant===previous;i++) seed = newSeed();
    generate(seed,undefined,'updatePreference -1 → generatePattern');
  };
  async function exportAudio(asSession) {
    const button = $(asSession ? 'session' : 'export');
    button.disabled = true; const source = structuredClone(pattern);
    try {
      status('Rendering your beat…');
      if (asSession) {
        const tracks = [];
        for (const row of source.tracks.filter(t => !t.mute && t.steps.some(v => v > 0))) {
          const buffer = await renderPattern({...source, tracks:[row]});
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
  generate(query.get('seed')?.slice(0,80) || newSeed());
  void connectAccount(a => {
    isAdmin = a?.admin === true;
    $('diagnostics-link').hidden = !isAdmin;
    if (isAdmin) inspect('Admin inspection started');
    else { try { localStorage.removeItem(debugKey); } catch {} }
  }, () => { isAdmin = false; $('diagnostics-link').hidden = true; }).catch(()=>{});
}

function showDebug() {
  let admin = false;
  const draw = () => { if (admin) $('log').textContent = JSON.stringify({tools:Object.keys(genesisTools),lastEvent:read(debugKey,null),qValues:read(prefsKey,{})},null,2); };
  const gate = a => {
    admin = a?.admin === true;
    $('diagnostics').hidden = !admin;
    if (admin) { status('Verified admin session.'); draw(); }
    else { status('Sign in to Studio with your verified admin account to view this page.'); $('log').textContent = ''; }
  };
  $('refresh').onclick = draw;
  $('reset').onclick = () => {
    if (!admin || !confirm('Reset learned Genesis preferences for this browser?')) return;
    if (save(prefsKey,{})) { status('Preferences reset. Reload open Genesis tabs to apply it.'); draw(); }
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

import { createLoop, genres, instruments, note, scheduleTrack, wave } from './audio.js';
import {focusCatalog,playFocusPreset} from './focused-catalog.mjs';
import {renderPattern,schedulePattern} from './genesis-engine.mjs';
import { bindResetForm, connectAccount } from './account.js';
import { configureCloudStore, readWorkspace, writeWorkspace, encodeBlob, decodeBlob } from './storage.js';

const $ = id => document.getElementById(id);
const sections = [...document.querySelectorAll('section')];
const defaults = () => ({ title:'Untitled session', profile:'', tracks:[], cues:[], favorites:[], catalog:[] });
const focusGenre={drill:'Chicago Drill',trap:'Trap Rap',fusion:'Chicago × Trap'};
const stock=focusCatalog.map(preset=>({id:'focus-stock:'+preset.id,name:preset.title,genre:focusGenre[preset.style],bpm:preset.bpm,kind:'Beat',preset}));
const studioGenres=[...new Set([...Object.values(focusGenre),...genres])];
const timeText = value => {
  const tenths = Math.floor(Math.max(0, value) * 10);
  return [Math.floor(tenths / 600), Math.floor(tenths / 10) % 60]
    .map(part => String(part).padStart(2, '0')).join(':') + '.' + tenths % 10;
};
function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function option(label, value = label) { return new Option(label, value); }
function button(label, callback, pressed) {
  const node = element('button', label, 'button');
  node.type = 'button';
  if (pressed !== undefined) node.setAttribute('aria-pressed', pressed);
  node.onclick = () => run(callback);
  return node;
}
function empty(text) { return element('p', text, 'empty'); }

let workspace = defaults();
let account, accountClient, audio, preview, playback, recording, keyTake, noticeTimer;
let position = 0;
let sessionVersion = 0;
let micPending = false;
let outputId = '';
let outputChanging = false;
const mediaDevices = navigator.mediaDevices;
const buffers = new Map();
const decoded = new WeakMap();

function notice(message) {
  $('notice').textContent = message;
  $('notice').hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { $('notice').hidden = true; }, 5000);
}
async function run(action) {
  try { await action(); } catch (error) { notice(error.message || 'The operation failed.'); }
}
function save() {
  if (account) void writeWorkspace(account.uid, workspace).catch(error => notice('Could not save: ' + error.message));
}
function requireIdle() {
  if (recording || keyTake || micPending) throw Error('Finish recording before changing the session.');
}
function sounds() { return [...stock, ...workspace.catalog]; }
function duration() {
  return workspace.tracks.reduce((end, track) => Math.max(end, track.offset + track.duration), 0);
}
function route() {
  const requested = location.hash.slice(1);
  let target = account === undefined ? '' : 'login';
  if (account) target = sections.some(section => section.id === requested) &&
    requested !== 'login' && (requested !== 'admin' || account.admin) ? requested : 'booth';
  sections.forEach(section => { section.hidden = section.id !== target; });
  document.querySelectorAll('nav a').forEach(link => {
    if (link.hash === '#' + target) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  document.querySelector('nav').hidden = !account;
  $('adminLink').hidden = !account?.admin;
}
async function changeAccount(next) {
  if (account?.uid === next?.uid && account && next) {
    account = next;
    route();
    return;
  }
  const version = ++sessionVersion;
  stopPreview();
  stopPlayback();
  disposeTake();
  keyTake = null;
  $('keyRecord').textContent = 'Record keys';
  account = undefined;
  route();
  workspace = defaults();
  if (next) {
    try {
      const saved = await readWorkspace(next.uid);
      if (version !== sessionVersion) return;
      if (saved) workspace = saved;
    } catch (error) {
      if (version !== sessionVersion) return;
      notice('Could not open saved workspace: ' + error.message);
    }
  }
  if (version !== sessionVersion) return;
  account = next;
  position = 0;
  buffers.clear();
  render();
  route();
}

async function context() {
  audio ??= new AudioContext();
  await audio.resume();
  return audio;
}
function canRoutePlayback() {
  return typeof window.AudioContext?.prototype?.setSinkId === 'function';
}
function devicesStatus(message) {
  $('deviceStatus').textContent = message;
}
async function refreshDevices() {
  const routePlayback = canRoutePlayback();
  $('outputChoices').hidden = !routePlayback;
  $('chooseOutput').hidden = !routePlayback || typeof mediaDevices?.selectAudioOutput !== 'function';
  if (!mediaDevices?.enumerateDevices) return;
  let devices;
  try { devices = await mediaDevices.enumerateDevices(); }
  catch { return; }
  for (const [id,kind,preferred,defaultName] of [
    ['micInput','audioinput',$('micInput').value,'System microphone'],
    ['audioOutput','audiooutput',outputId,'System audio output']
  ]) {
    const select = $(id);
    if (!preferred && document.activeElement === select) continue;
    const physical = devices.filter(device => device.kind === kind && device.deviceId && !['default','communications'].includes(device.deviceId));
    const entries = physical.map((device,index)=>option(device.label || (kind === 'audioinput' ? 'Microphone ' : 'Output ') + (index+1),device.deviceId));
    if (preferred && !entries.some(entry=>entry.value===preferred)) {
      entries.push(option(kind === 'audioinput' ? 'Previously selected microphone' : 'Selected output',preferred));
    }
    select.replaceChildren(option(defaultName,''),...entries);
    select.value = preferred;
  }
}
async function changeOutput(sinkId) {
  requireIdle();
  if (!canRoutePlayback()) throw Error('Choose your headphones or speaker in your device’s audio settings.');
  if (outputChanging) throw Error('Audio output is already switching.');
  outputChanging = true;
  try {
    const ctx = await context();
    requireIdle();
    await ctx.setSinkId(sinkId);
    outputId = sinkId;
    await refreshDevices();
    devicesStatus(sinkId ? 'Playback output changed. The recorder still captures only your microphone.' : 'Using the system audio output.');
  } finally {
    outputChanging = false;
  }
}
function stopPreview() {
  if (preview) preview.stop();
  preview = null;
  document.querySelector('[data-action=preview]').textContent = '▶ Preview';
}
async function audioFor(blob, ctx) {
  if (!decoded.has(blob)) decoded.set(blob, blob.arrayBuffer().then(data => ctx.decodeAudioData(data)));
  return decoded.get(blob);
}
function soundBuffer(sound, ctx) {
  if (sound.blob) return audioFor(sound.blob, ctx);
  if(!buffers.has(sound.id)){
    if(buffers.size>=2)buffers.delete(buffers.keys().next().value);
    const task=sound.preset ? renderPattern(playFocusPreset(sound.preset)) : createLoop(sound);
    buffers.set(sound.id,task.catch(error=>{buffers.delete(sound.id);throw error;}));
  }
  return buffers.get(sound.id);
}
async function previewSound(sound) {
  if (!sound) throw Error('Choose a sound first.');
  requireIdle();
  if (preview) {
    const same = preview.soundId === sound.id;
    stopPreview();
    if (same) return;
  }
  stopPlayback();
  const ctx = await context();
  requireIdle();
  if (playback) return;
  if(sound.preset){
    stopPreview();
    const generated=schedulePattern(ctx,playFocusPreset(sound.preset));
    const handle={soundId:sound.id,stop:()=>{clearTimeout(timer);generated.stop();}};
    const timer=setTimeout(()=>{if(preview===handle){preview=null;document.querySelector('[data-action=preview]').textContent='▶ Preview';}},(generated.duration+.6)*1000);
    preview=handle;
    document.querySelector('[data-action=preview]').textContent='■ Stop preview';
    return;
  }
  const buffer = await soundBuffer(sound, ctx);
  requireIdle();
  if (playback) return;
  stopPreview();
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.soundId = sound.id;
  source.connect(ctx.destination);
  source.onended = () => {
    source.disconnect();
    if (preview === source) {
      preview = null;
      document.querySelector('[data-action=preview]').textContent = '▶ Preview';
    }
  };
  preview = source;
  source.start();
  document.querySelector('[data-action=preview]').textContent = '■ Stop preview';
}
function addTrack(name, kind, blob, seconds, offset = 0) {
  workspace.tracks.push({ id:crypto.randomUUID(), name, kind, blob, duration:seconds, offset, volume:1, mute:false });
  save();
  render();
}
async function addSound(sound) {
  requireIdle();
  if (!sound) throw Error('Choose a sound first.');
  const ctx = await context();
  if(sound.preset)notice('Rendering '+sound.name+' for Studio…');
  const buffer = await soundBuffer(sound, ctx);
  requireIdle();
  addTrack(sound.name, sound.kind, sound.blob || wave(buffer), buffer.duration);
  notice('Added ' + sound.name + ' to the timeline.');
}
function currentPosition() {
  return playback ? playback.position + Math.max(0, audio.currentTime - playback.at) : position;
}
function stopPlayback() {
  if (!playback) return;
  position = Math.min(duration(), currentPosition());
  playback.sources.forEach(source => source.stop());
  playback = null;
}
async function prepareTracks(ctx) {
  const tracks = workspace.tracks.slice();
  return Promise.all(tracks.map(async track => [track, await audioFor(track.blob, ctx)]));
}
function startPlayback(ctx, tracks, at, start, overdub = false) {
  stopPlayback();
  stopPreview();
  playback = {
    at, position:start, overdub,
    sources:tracks.map(([track, buffer]) => scheduleTrack(ctx, ctx.destination, buffer, track, at, start)).filter(Boolean)
  };
}
async function toggleTransport() {
  requireIdle();
  if (playback) return stopPlayback();
  if (!workspace.tracks.length) throw Error('Add a sound or record a take first.');
  const ctx = await context();
  const tracks = await prepareTracks(ctx);
  requireIdle();
  const start = position >= duration() ? 0 : position;
  startPlayback(ctx, tracks, ctx.currentTime + .035, start);
}

function disposeTake() {
  if (!recording) return;
  const take = recording;
  recording = null;
  if (take.recorder.state !== 'inactive') take.recorder.stop();
  take.stream.getTracks().forEach(track => track.stop());
  take.input.disconnect();
}
async function toggleRecord() {
  if (recording) {
    if (recording.recorder.state === 'recording') recording.recorder.stop();
    return;
  }
  requireIdle();
  if (outputChanging) throw Error('Wait for the playback output to switch, then record.');
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder)
    throw Error('Microphone recording requires HTTPS or localhost and a compatible browser.');
  stopPreview();
  stopPlayback();
  const version = sessionVersion;
  micPending = true;
  $('record').disabled = true;
  let stream;
  try {
    const ctx = await context();
    const selected = $('micInput').value;
    const capture = { echoCancellation:true, noiseSuppression:false, autoGainControl:false };
    if (selected) capture.deviceId = {exact:selected};
    try {
      stream = await mediaDevices.getUserMedia({ audio:capture });
    } catch (error) {
      if (['NotFoundError','OverconstrainedError'].includes(error.name)) {
        throw Error('That microphone is unavailable. Reconnect it or choose System microphone, then try again.');
      }
      if (error.name === 'NotAllowedError') throw Error('Microphone permission was denied. Allow it in your browser and try again.');
      throw error;
    }
    void refreshDevices();
    if (version !== sessionVersion || !account) return;
    const tracks = await prepareTracks(ctx);
    if (version !== sessionVersion || !account) return;
    const recorder = new MediaRecorder(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    const input = ctx.createMediaStreamSource(stream);
    input.connect(analyser);
    const chunks = [];
    const offset = position >= duration() ? 0 : position;
    const take = { recorder, stream, input, analyser, samples:new Float32Array(analyser.fftSize), offset, started:ctx.currentTime };
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    recorder.onerror = () => {
      if (recording !== take) return;
      disposeTake();
      stopPlayback();
      notice('The microphone stopped unexpectedly.');
    };
    recorder.onstop = () => void run(async () => {
      if (recording !== take) return;
      disposeTake();
      stopPlayback();
      if (!chunks.length) throw Error('The microphone did not return a recording.');
      const blob = new Blob(chunks, { type:recorder.mimeType || chunks[0].type });
      const buffer = await audioFor(blob, ctx);
      if (version !== sessionVersion) return;
      addTrack('Vocal take ' + (workspace.tracks.filter(track => track.kind === 'Vocals').length + 1),
        'Vocals', blob, buffer.duration, offset);
      notice('Vocal take saved as a separate layer.');
    });
    recorder.start();
    recording = take;
    stream = null;
    startPlayback(ctx, tracks, ctx.currentTime, offset, true);
  } finally {
    stream?.getTracks().forEach(track => track.stop());
    micPending = false;
    $('record').disabled = false;
  }
}

function labeled(label, input) {
  const wrapper = element('label', label);
  wrapper.append(input);
  return wrapper;
}
function inputField(type, value, update, bounds = {}) {
  const input = element('input');
  input.type = type;
  Object.assign(input, bounds);
  input.value = value;
  input.onchange = () => run(() => update(input));
  return input;
}
function saveTrack(track, update) {
  try { requireIdle(); } catch (error) { renderTracks(); throw error; }
  stopPlayback();
  update(track);
  save();
  renderTracks();
}
function saveDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = element('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function downloadTrack(track) {
  const extensions = { 'audio/wav':'wav', 'audio/webm':'webm', 'audio/ogg':'ogg', 'audio/mp4':'m4a', 'audio/mpeg':'mp3', 'audio/aac':'aac', 'audio/flac':'flac' };
  saveDownload(track.blob, track.name + '.' + (extensions[track.blob.type.split(';')[0]] || 'audio'));
}
function renderTracks() {
  const length = duration();
  const end = Math.max(1, length);
  const tracks = workspace.tracks.map(track => {
    const row = element('div', undefined, 'track');
    const controls = element('div', undefined, 'filters');
    const timeline = element('div', undefined, 'timeline');
    const clip = element('div', track.kind, 'clip');
    clip.style.left = track.offset / end * 100 + '%';
    clip.style.width = track.duration / end * 100 + '%';
    timeline.append(clip);
    controls.append(
      labeled('Layer name', inputField('text', track.name, field => saveTrack(track, current => {
        current.name = field.value.trim() || current.name;
      }), { maxLength:100 })),
      labeled('Start (s)', inputField('number', +track.offset.toFixed(3), field => saveTrack(track, current => {
        current.offset = Math.min(600, Math.max(0, Number(field.value) || 0));
      }), { min:0, max:600, step:.01 })),
      labeled('Volume', inputField('range', track.volume, field => saveTrack(track, current => {
        current.volume = Number(field.value);
      }), { min:0, max:1.5, step:.01 })),
      button(track.mute ? 'Unmute' : 'Mute', () => saveTrack(track, current => { current.mute = !current.mute; }), track.mute),
      button('Download', () => downloadTrack(track)),
      button('Remove', () => saveTrack(track, () => {
        workspace.tracks = workspace.tracks.filter(layer => layer !== track);
      }))
    );
    row.append(controls, timeline);
    return row;
  });
  $('tracks').replaceChildren(...(tracks.length ? tracks : [empty('Add a backing track, import audio, or record your first take.')]));
  const takes = workspace.tracks.filter(track => track.kind === 'Vocals');
  $('takes').replaceChildren(...(takes.length ? takes.map(track => {
    const row = element('div', undefined, 'row');
    row.append(element('span', track.name + ' · ' + timeText(track.duration)),
      button('Download', () => downloadTrack(track)));
    return row;
  }) : [empty('Your mic recordings will appear here.')]));
  $('seek').max = end;
  $('duration').textContent = timeText(length);
}
function renderSounds() {
  const current = $('backing').value;
  const available = sounds();
  $('backing').replaceChildren(...available.map(sound => option(sound.name + ' · ' + sound.genre, sound.id)));
  if (available.some(sound => sound.id === current)) $('backing').value = current;
  const search = $('search').value.trim().toLowerCase();
  const genre = $('genre').value;
  const cards = available.filter(sound =>
    [sound.name, sound.genre, sound.kind].some(field => field.toLowerCase().includes(search)) &&
    (!genre || sound.genre === genre) && (!$('favorites').checked || workspace.favorites.includes(sound.id))
  ).map(sound => {
    const card = element('article', undefined, 'panel card');
    const controls = element('div', undefined, 'row');
    const favorite = workspace.favorites.includes(sound.id);
    controls.append(button('Preview', () => previewSound(sound)), button('Add', () => addSound(sound)),
      button(favorite ? '★ Saved' : '☆ Save', () => {
        workspace.favorites = favorite ? workspace.favorites.filter(id => id !== sound.id) : [...workspace.favorites, sound.id];
        save();
        renderSounds();
      }, favorite));
    card.append(element('strong', sound.name), element('p', [sound.genre, sound.kind, sound.bpm && sound.bpm + ' BPM'].filter(Boolean).join(' · ')), controls);
    return card;
  });
  $('sounds').replaceChildren(...(cards.length ? cards : [empty('No sounds match these filters.')]));
  $('catalog').replaceChildren(...(workspace.catalog.length ? workspace.catalog.map(sound => {
    const row = element('div', undefined, 'row');
    row.append(element('span', sound.name + ' · ' + sound.genre), button('Remove', () => {
      if (!account?.admin) return;
      workspace.catalog = workspace.catalog.filter(item => item !== sound);
      workspace.favorites = workspace.favorites.filter(id => id !== sound.id);
      save();
      renderSounds();
    }));
    return row;
  }) : [empty('Uploaded catalog sounds are saved in this browser.')]));
}
function renderCues() {
  $('cues').replaceChildren(...workspace.cues.map(cue => {
    const line = element('div', undefined, 'row');
    line.append(element('span', timeText(cue.time) + ' · ' + cue.text), button('Remove', () => {
      workspace.cues = workspace.cues.filter(item => item !== cue);
      save();
      renderCues();
    }));
    return line;
  }));
}
function render() {
  $('sessionName').textContent = workspace.title;
  $('title').value = workspace.title;
  $('profile').value = workspace.profile;
  $('sessionMode').textContent = account?.local ? 'Local workspace' : 'Studio account';
  $('account').textContent = account?.local ? 'Local workspace · Audio and profile are saved on this device.' : account?.email || '';
  $('signOut').hidden = !account || account.local;
  document.querySelector('.avatar').textContent = (workspace.profile || account?.email || 'M')[0].toUpperCase();
  renderTracks();
  renderSounds();
  renderCues();
}

const keyboard = 'awsedftgyhujk';
const labels = ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B','C'];
async function playKey(index, key) {
  const ctx = await context();
  if (!account) return;
  const instrument = $('instrument').value;
  const midi = (Number($('octave').value) + 1) * 12 + index;
  const length = .36;
  note(ctx, ctx.destination, instrument, midi, ctx.currentTime, length);
  if (keyTake) keyTake.events.push({ instrument, midi, length, time:ctx.currentTime - keyTake.started });
  if (key.animate) key.animate([{background:'#b497ff'},{opacity:1}], {duration:220});
}
labels.forEach((label, index) => {
  const key = element('button', undefined, 'key' + (label.includes('♯') ? ' sharp' : ''));
  key.append(element('strong', label), element('small', keyboard[index].toUpperCase()));
  key.onclick = () => run(() => playKey(index, key));
  $('keys').append(key);
});
document.addEventListener('keydown', event => {
  if ($('instruments').hidden || event.repeat || event.metaKey || event.ctrlKey || event.altKey ||
    event.target.closest('input, select, textarea, [contenteditable]')) return;
  const index = keyboard.indexOf(event.key.toLowerCase());
  if (index < 0) return;
  event.preventDefault();
  void run(() => playKey(index, $('keys').children[index]));
});
$('keyRecord').onclick = () => run(async () => {
  if (keyTake) {
    const { events, offset } = keyTake;
    keyTake = null;
    stopPlayback();
    $('keyRecord').textContent = 'Record keys';
    if (!events.length) return notice('Play a note before stopping the performance.');
    const length = events.at(-1).time + .5;
    const ctx = new OfflineAudioContext(2, Math.ceil(length * 44100), 44100);
    events.forEach(event => note(ctx, ctx.destination, event.instrument, event.midi, event.time, event.length));
    const version = sessionVersion;
    const buffer = await ctx.startRendering();
    if (version === sessionVersion) addTrack('Keyboard performance', 'Keys', wave(buffer), buffer.duration, offset);
    return;
  }
  requireIdle();
  stopPreview();
  stopPlayback();
  const ctx = await context();
  const tracks = await prepareTracks(ctx);
  requireIdle();
  const offset = position >= duration() ? 0 : position;
  keyTake = { events:[], started:ctx.currentTime, offset };
  startPlayback(ctx, tracks, ctx.currentTime, offset, true);
  $('keyRecord').textContent = 'Stop & add layer';
});

async function exportMix() {
  requireIdle();
  if (!duration()) throw Error('Add a layer before exporting.');
  const ctx = await context();
  const tracks = await prepareTracks(ctx);
  const offline = new OfflineAudioContext(2, Math.ceil(duration() * 44100), 44100);
  const compressor = offline.createDynamicsCompressor();
  compressor.connect(offline.destination);
  tracks.forEach(([track, buffer]) => scheduleTrack(offline, compressor, buffer, track, 0, 0));
  saveDownload(wave(await offline.startRendering()), workspace.title + '.wav');
}
async function exportSession() {
  requireIdle();
  const { title, tracks, cues } = workspace;
  const encoded = await Promise.all(tracks.map(async track => ({ ...track, blob:await encodeBlob(track.blob) })));
  saveDownload(new Blob([JSON.stringify({ version:1, title, tracks:encoded, cues })], { type:'application/json' }),
    title + '.movaeriah');
}
async function importSession(file) {
  requireIdle();
  if (file.size > 100 * 1024 * 1024) throw Error('Session files must be under 100 MB.');
  const session = JSON.parse(await file.text());
  if (session.version !== 1 || !Array.isArray(session.tracks) || !Array.isArray(session.cues) ||
      typeof session.title !== 'string') throw Error('Unrecognized Movaeriah session.');
  if (workspace.tracks.length && !confirm('Replace the open timeline with this session? Export your current session first to keep a copy.')) return;
  const ctx = await context();
  const tracks = await Promise.all(session.tracks.map(async item => {
    if (!item || typeof item.name !== 'string' || typeof item.kind !== 'string' ||
        !Number.isFinite(item.offset) || item.offset < 0 || item.offset > 600 ||
        !Number.isFinite(item.volume) || item.volume < 0 || item.volume > 1.5) throw Error('Invalid timeline layer.');
    const blob = decodeBlob(item.blob);
    const buffer = await audioFor(blob, ctx);
    return { id:crypto.randomUUID(), name:item.name.slice(0,100), kind:item.kind.slice(0,40), blob,
      duration:buffer.duration, offset:item.offset, volume:item.volume, mute:item.mute === true };
  }));
  const cues = session.cues.map(cue => {
    if (!cue || !Number.isFinite(cue.time) || cue.time < 0 || typeof cue.text !== 'string') throw Error('Invalid session cue.');
    return { time:cue.time, text:cue.text.slice(0,250) };
  }).sort((first, second) => first.time - second.time);
  requireIdle();
  stopPlayback();
  stopPreview();
  position = 0;
  workspace = { ...workspace, title:session.title.slice(0,100), tracks, cues };
  save();
  render();
  location.hash = 'studio';
  notice('Session opened. Timed cues appear during playback.');
}
const actions = {
  transport:toggleTransport,
  preview:() => previewSound(sounds().find(sound => sound.id === $('backing').value)),
  loadBacking:() => addSound(sounds().find(sound => sound.id === $('backing').value)),
  mix:exportMix,
  package:exportSession,
  generate:async () => {
    const sound=stock.find(item=>item.id===$('generateGenre').value);
    await addSound(sound);
  },
  cue:() => {
    const time = Number($('cueTime').value);
    const text = $('cueText').value.trim();
    if (!text || !Number.isFinite(time) || time < 0) throw Error('Enter a cue and a valid time.');
    workspace.cues.push({ time, text });
    workspace.cues.sort((first, second) => first.time - second.time);
    $('cueText').value = '';
    save();
    renderCues();
  },
  saveProfile:() => {
    workspace.profile = $('profile').value.trim();
    workspace.title = $('title').value.trim() || 'Untitled session';
    save();
    render();
    notice('Settings saved.');
  }
};
document.querySelectorAll('[data-action]').forEach(control => {
  control.onclick = () => run(actions[control.dataset.action]);
});
$('audioFile').onchange = event => {
  const files = [...event.target.files];
  event.target.value = '';
  void run(async () => {
    requireIdle();
    const ctx = await context();
    for (const file of files) {
      const buffer = await audioFor(file, ctx);
      requireIdle();
      addTrack(file.name.replace(/\.[^.]+$/, ''), 'Audio', file, buffer.duration);
    }
  });
};
$('sessionFile').onchange = event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (file) void run(() => importSession(file));
};
$('catalogForm').onsubmit = event => {
  event.preventDefault();
  void run(async () => {
    if (!account?.admin) throw Error('Admin access is required.');
    const form = event.target;
    const fields = new FormData(form);
    const name = String(fields.get('name')).trim();
    const genre = fields.get('genre');
    const blob = fields.get('file');
    if (!name || !blob.size) throw Error('Choose audio and enter a name.');
    await audioFor(blob, await context());
    if (!account?.admin) return;
    workspace.catalog.push({ id:crypto.randomUUID(), name, genre, kind:'Uploaded audio', blob });
    form.reset();
    save();
    renderSounds();
    notice('Sound added to the local library.');
  });
};
$('seek').oninput = () => run(async () => {
  requireIdle();
  const target = Math.min(duration(), Number($('seek').value));
  if (playback) {
    const tracks = await prepareTracks(audio);
    requireIdle();
    startPlayback(audio, tracks, audio.currentTime + .02, target);
  } else position = target;
});
$('record').onclick = () => run(toggleRecord);
$('audioOutput').onchange = async event => {
  try {
    await changeOutput(event.target.value);
  } catch {
    event.target.value = outputId;
    devicesStatus(recording || micPending ? 'Finish recording before changing playback output.' : 'The browser could not switch output. Check your device’s audio settings.');
  }
};
$('chooseOutput').onclick = async event => {
  const button = event.currentTarget;
  if (recording || micPending || keyTake) {
    devicesStatus('Finish recording before changing playback output.');
    return;
  }
  button.disabled = true;
  try {
    const selected = await mediaDevices.selectAudioOutput();
    await changeOutput(selected.deviceId);
  } catch(error) {
    devicesStatus(error.name === 'NotAllowedError' ? 'No output change was authorized.' : 'Could not choose an output here. Use your device’s audio settings.');
  } finally {
    button.disabled = false;
  }
};
$('micInput').onfocus = () => { void refreshDevices(); };
mediaDevices?.addEventListener?.('devicechange', () => { void refreshDevices(); });
void refreshDevices();
$('search').oninput = renderSounds;
$('genre').onchange = renderSounds;
$('favorites').onchange = renderSounds;
$('loginForm').onsubmit = event => {
  event.preventDefault();
  void run(async () => {
    const fields = new FormData(event.target);
    if (!accountClient) throw Error('Sign-in is unavailable.');
    await accountClient.signIn(String(fields.get('email')), String(fields.get('password')));
    event.target.reset();
  });
};
bindResetForm($('resetPasswordForm'), () => accountClient, message => { $('resetPasswordStatus').textContent = message; });
$('signOut').onclick = () => run(() => {
  requireIdle();
  return accountClient.signOut();
});
$('createAccount').onclick = () => {
  const form = $('loginForm');
  void run(async () => {
    const fields = new FormData(form);
    const email = String(fields.get('email'));
    const password = String(fields.get('password'));
    if (password.length < 6) throw Error('Use a password with at least 6 characters.');
    await accountClient.createAccount(email, password);
    form.reset();
  });
};
window.addEventListener('hashchange', route);
$('genre').append(option('All genres', ''), ...studioGenres.map(genre => option(genre)));
$('catalogGenre').append(...studioGenres.map(genre=>option(genre)));
$('generateGenre').append(...stock.map(sound=>option(sound.name,sound.id)));
$('instrument').append(...Object.keys(instruments).map(name => option(name)));

function tick() {
  const elapsed = recording ? Math.max(0, audio.currentTime - recording.started) : 0;
  const length = duration();
  if (recording && elapsed >= Math.max(60, length - recording.offset) && recording.recorder.state === 'recording')
    recording.recorder.stop();
  if (keyTake && audio.currentTime - keyTake.started >= 120) $('keyRecord').click();
  if (playback && !playback.overdub && currentPosition() >= length) stopPlayback();
  const playhead = currentPosition();
  $('position').textContent = timeText(playhead);
  if (document.activeElement !== $('seek')) $('seek').value = Math.min(playhead, length);
  const cue = playback && workspace.cues.findLast(item => item.time <= playhead && playhead - item.time < 4);
  $('activeCue').hidden = !cue;
  if (cue) $('activeCue').textContent = cue.text;
  $('clock').textContent = timeText(recording ? elapsed : playback ? playhead : 0);
  const progress = recording ? elapsed / Math.max(1, length - recording.offset || 60) : playback ? playhead / Math.max(1, length) : 0;
  $('ring').style.setProperty('--angle', Math.min(1, progress) * 360 + 'deg');
  if ($('record').getAttribute('aria-pressed') !== String(!!recording)) {
    $('record').setAttribute('aria-pressed', String(!!recording));
    $('record').setAttribute('aria-label', recording ? 'Stop recording' : 'Record mic');
    $('record').querySelector('strong').textContent = recording ? 'STOP TAKE' : 'RECORD MIC';
    $('micState').lastChild.textContent = recording ? ' Recording' : ' Ready';
  }
  if (recording) {
    recording.analyser.getFloatTimeDomainData(recording.samples);
    const rms = Math.sqrt(recording.samples.reduce((sum, sample) => sum + sample * sample, 0) / recording.samples.length);
    $('level').value = Math.min(1, rms * 3);
  } else $('level').value = 0;
  document.querySelectorAll('[data-action=transport]').forEach(control => {
    const label = playback ? '■ Stop session' : '▶ Play session';
    if (control.textContent !== label) control.textContent = label;
  });
  requestAnimationFrame(tick);
}
route();
requestAnimationFrame(tick);
void connectAccount(changeAccount, error => notice(error.message), configureCloudStore).then(client => { accountClient = client; })
  .catch(error => { account = null; route(); notice('Could not initialize sign-in: ' + error.message); });

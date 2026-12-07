// Standard MIDI File type 1: a tempo track followed by named instrument lanes.
// All input is already in seconds. The export neither quantizes the groove
// nor tries to recreate the original patches, effects, or audio.
import { readScore } from './rebuild-logic.mjs';
import { resolveLanePatch } from './sample-instruments.mjs';

const PPQ = 960;
const DRUM_CHANNEL = 9; // General MIDI channel 10 (zero-based here).
const pitches = Object.freeze({
  kick:36, snare:38, 'snare-rim':37, 'snare-room':40, clap:39, hat:42, openhat:46
});
// GM program numbers are zero-based. Use a synth bass and a poly pad as
// portable approximations, not as claims about the source instrument.
const programs = Object.freeze({
  piano:0, bass:38, 'bass-deep':38, 'bass-bright':39, pluck:112, pad:89,
  violin:40, guitar:24, sax:66, synth:80, mallet:12, bells:14
});
const bytes16 = n => [(n >>> 8) & 255, n & 255];
const bytes32 = n => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const ascii = s => Array.from(s, c => c.charCodeAt(0));
const encoder = new TextEncoder();

function variableLength(n) {
  if (!Number.isInteger(n) || n < 0 || n > 0x0fffffff) throw Error('MIDI timing is out of range.');
  const out = [n & 127];
  while ((n >>>= 7) !== 0) out.push(128 | (n & 127));
  return out.reverse();
}
function textMeta(type, value) {
  const text = encoder.encode(value);
  return [255, type, ...variableLength(text.length), ...text];
}

function encodeTrack(events, end) {
  const data = [];
  let last = 0;
  for (const e of events) {
    data.push(...variableLength(e.tick - last), ...e.data);
    last = e.tick;
  }
  data.push(...variableLength(Math.max(end, last) - last), 255, 47, 0);
  const out = new Uint8Array(data.length + 8);
  out.set(ascii('MTrk'), 0);
  out.set(bytes32(data.length), 4);
  out.set(data, 8);
  return out;
}

function noteEvents(notes, channel) {
  const byPitch = new Map();
  for (const n of notes) {
    if (!byPitch.has(n.pitch)) byPitch.set(n.pitch, []);
    byPitch.get(n.pitch).push(n);
  }
  const events = [];
  for (const [pitch, list] of byPitch) {
    list.sort((a,b)=>a.start-b.start || b.velocity-a.velocity);
    // MIDI 1.0 has no per-note ID. Make duplicate same-pitch attacks one
    // attack, and release a previous voice at the subsequent retrigger.
    const distinct = [];
    for (const n of list) {
      const last = distinct.at(-1);
      if (last?.start === n.start) last.end = Math.max(last.end, n.end);
      else distinct.push({...n});
    }
    for (const [i, n] of distinct.entries()) {
      const end = Math.min(n.end, distinct[i+1]?.start ?? n.end);
      events.push({tick:n.start, off:false, data:[0x90 | channel, pitch, n.velocity]});
      events.push({tick:end, off:true, data:[0x80 | channel, pitch, 0]});
    }
  }
  return events.sort((a,b)=>a.tick-b.tick || Number(b.off)-Number(a.off));
}

export function exportGenesisMidi(score) {
  score = readScore(score);
  const micros = Math.round(60000000 / (score.bpm ?? 120));
  const tickFor = seconds => Math.round(seconds * PPQ * 1000000 / micros);
  const end = tickFor(score.segments.at(-1).end);
  const lanes = new Map();
  for (const segment of score.segments) for (const lane of segment.lanes) {
    if (lane.hidden === true || lane.id === 'vocals' || lane.instrument === 'voice') continue;
    const patch = resolveLanePatch(lane);
    const drum = Object.hasOwn(pitches, patch);
    const key = JSON.stringify([lane.id,patch]);
    let track = lanes.get(key);
    for (const n of lane.notes) {
      if (n.velocity <= 0 || n.duration <= 0) continue;
      if (!track) {
        track = {drum, program:programs[patch]??0, name:lane.label, notes:[]};
        lanes.set(key,track);
      }
      const start = tickFor(n.start);
      track.notes.push({start, end:Math.max(start+1,tickFor(n.start+n.duration)),pitch:drum?pitches[patch]:n.pitch,
        velocity:Math.max(1,Math.round(n.velocity*127))});
    }
  }
  if (!lanes.size) throw Error('There are no enabled instrument notes to export as MIDI.');
  if (lanes.size > 255) throw Error('This score has too many MIDI tracks. Try exporting a smaller selection.');
  const tracks = [encodeTrack([
    {tick:0,data:textMeta(3,score.title)},
    {tick:0,data:[255,81,3,(micros>>>16)&255,(micros>>>8)&255,micros&255]}
  ],end)];
  const channels = Array.from({length:16},(_,i)=>i).filter(i=>i!==DRUM_CHANNEL);
  const channelsByProgram = new Map();
  const used = new Set();
  for (const lane of lanes.values()) {
    if (!lane.drum && !channelsByProgram.has(lane.program)) {
      const channel = channels[used.size];
      channelsByProgram.set(lane.program,channel);used.add(channel);
    }
  }
  const first = new Set();
  for (const lane of lanes.values()) {
    let channel = DRUM_CHANNEL;
    if (!lane.drum) {
      channel = channelsByProgram.get(lane.program);
      if (first.has(lane.program) && used.size < channels.length) {
        channel = channels[used.size];used.add(channel);
      }
      first.add(lane.program);
    }
    const start = [{tick:0,data:textMeta(3,lane.name)}];
    if (!lane.drum) start.push({tick:0,data:[0xc0 | channel,lane.program]});
    tracks.push(encodeTrack([...start,...noteEvents(lane.notes,channel)],end));
  }
  const header = Uint8Array.of(...ascii('MThd'), ...bytes32(6), ...bytes16(1), ...bytes16(tracks.length), ...bytes16(PPQ));
  const result = new Uint8Array(header.length + tracks.reduce((sum,track)=>sum+track.length,0));
  result.set(header);
  let at = header.length;
  for (const track of tracks) {result.set(track,at);at+=track.length;}
  return result;
}

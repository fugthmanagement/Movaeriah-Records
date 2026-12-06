// Score analysis in the browser. No audio samples or network requests are used.
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_NOTES = 20000;

function timeline(events, initial, field) {
  const map = [{ q: 0, ...initial }, ...events]
    .filter(e => Number.isFinite(e.q) && e.q >= 0)
    .sort((a, b) => a.q - b.q);
  const unique = [];
  for (const e of map) {
    if (unique.at(-1)?.q === e.q) unique[unique.length - 1] = e;
    else unique.push(e);
  }
  if (field === 'bpm') {
    unique[0].seconds = 0;
    for (let i = 1; i < unique.length; i++) {
      const prev = unique[i - 1];
      unique[i].seconds = prev.seconds + (unique[i].q - prev.q) * 60 / prev.bpm;
    }
  }
  return unique;
}

function result(format, raw, tempoEvents, meterEvents, end, measurePositions) {
  if (!raw.length) throw Error('This score has no playable notes.');
  const tempo = timeline(tempoEvents, { bpm: 120 }, 'bpm');
  const meter = timeline(meterEvents, { numerator: 4, denominator: 4 });
  const sec = q => {
    let lo = 0, hi = tempo.length;
    while (hi - lo > 1) {
      const mid = (lo + hi) >>> 1;
      if (tempo[mid].q <= q) lo = mid;
      else hi = mid;
    }
    return tempo[lo].seconds + (q - tempo[lo].q) * 60 / tempo[lo].bpm;
  };
  if (!Number.isFinite(end) || end < 0 || sec(end) > 3600) throw Error('Only scores up to one hour are supported.');
  const positions = [];
  if (measurePositions?.length) positions.push(...measurePositions);
  else {
    for (let i = 0; i < meter.length; i++) {
      const { q, numerator, denominator } = meter[i];
      const until = Math.min(end, meter[i + 1]?.q ?? end);
      for (let p = q; p < until && positions.length < 4096; p += 4 * numerator / denominator) positions.push(p);
    }
  }
  const notes = raw.sort((a, b) => a.start - b.start).map(({ start, end, ...info }) => ({
    ...info, start: sec(start), duration: sec(end) - sec(start)
  }));
  const onsets = [], pauses = [];
  let last = -Infinity, audibleUntil = 0;
  const gapThreshold = 0.75 * 60 / tempo[0].bpm;
  for (const n of notes) {
    if (n.start - last > 0.01) { onsets.push(n.start); last = n.start; }
    if (n.start - audibleUntil >= gapThreshold) pauses.push({ start: audibleUntil, end: n.start });
    audibleUntil = Math.max(audibleUntil, n.start + n.duration);
  }
  const duration = sec(end);
  if (duration - audibleUntil >= gapThreshold) pauses.push({ start: audibleUntil, end: duration });
  return {
    format, bpm: tempo[0].bpm, confidence: tempoEvents.length ? 1 : 0.5,
    onsets, pauses, duration, notes, bars: positions.filter(p => p < end).map(sec),
    tempoChanges: tempo.map(({ bpm, seconds }) => ({ bpm, seconds })),
    meterChanges: meter.map(({ q, numerator, denominator }) => ({ seconds: sec(q), numerator, denominator }))
  };
}

export function parseMidi(bytes) {
  const d = new DataView(ArrayBuffer.isView(bytes) ? bytes.buffer : bytes, bytes.byteOffset ?? 0, bytes.byteLength);
  const is = (p, s) => [...s].every((c, i) => p + i < d.byteLength && d.getUint8(p + i) === c.charCodeAt(0));
  if (d.byteLength < 14 || !is(0, 'MThd')) throw Error('Invalid Standard MIDI header.');
  const headerSize = d.getUint32(4), type = d.getUint16(8), trackCount = d.getUint16(10), ppq = d.getUint16(12);
  if (headerSize < 6 || 8 + headerSize > d.byteLength || type > 1 || !trackCount || trackCount > 256 || (type === 0 && trackCount !== 1)) {
    throw Error('Use a Standard MIDI format 0 or 1 file.');
  }
  if (!ppq || ppq >= 0x8000) throw Error('MIDI SMPTE timecodes are not supported.');
  const raw = [], tempo = [], meter = [];
  const programs = new Uint8Array(16);
  let end = 0, p = 8 + headerSize;
  for (let track = 0; track < trackCount; track++) {
    if (!is(p, 'MTrk') || p + 8 > d.byteLength) throw Error('Missing MIDI track.');
    const stop = p + 8 + d.getUint32(p + 4);
    p += 8;
    if (stop > d.byteLength) throw Error('Truncated MIDI track.');
    let ticks = 0, running = 0;
    const active = new Map();
    const take = () => {
      if (p >= stop) throw Error('Truncated MIDI event.');
      return d.getUint8(p++);
    };
    const vlq = () => {
      let n = 0;
      for (let i = 0; i < 4; i++) {
        const b = take();
        n = n * 128 + (b & 127);
        if (!(b & 128)) return n;
      }
      throw Error('Invalid MIDI event length.');
    };
    const datum = () => {
      const b = take();
      if (b > 127) throw Error('Invalid MIDI event data.');
      return b;
    };
    while (p < stop) {
      ticks += vlq();
      const q = ticks / ppq;
      let status = take();
      if (status < 128) {
        if (!running) throw Error('Invalid MIDI running status.');
        p--;
        status = running;
      }
      if (status === 255 || status === 240 || status === 247) {
        const meta = status === 255 ? take() : -1, size = vlq();
        if (p + size > stop) throw Error('Truncated MIDI metadata.');
        if (meta === 0x51 && size === 3) {
          const us = d.getUint8(p) * 65536 + d.getUint16(p + 1);
          if (us) tempo.push({ q, bpm: 60000000 / us });
        } else if (meta === 0x58 && size === 4) {
          const numerator = d.getUint8(p), power = d.getUint8(p + 1);
          if (numerator && numerator <= 32 && power <= 5) meter.push({ q, numerator, denominator: 2 ** power });
        }
        p += size;
        if (status !== 255) running = 0;
        if (meta === 0x2f) break;
      } else {
        if (status >= 240) throw Error('Unsupported MIDI system event.');
        running = status;
        const op = status >> 4, channel = status & 15;
        const pitch = datum(), velocity = op === 12 || op === 13 ? 0 : datum();
        const key = channel * 128 + pitch;
        if (op === 12) programs[channel] = pitch;
        if (op === 9 && velocity > 0) {
          if (raw.length >= MAX_NOTES) throw Error('This score exceeds 20,000 notes.');
          const note = { channel, track, pitch, velocity, program: programs[channel], drum: channel === 9, start: q, end: q };
          raw.push(note);
          if (!active.has(key)) active.set(key, []);
          active.get(key).push(note);
        } else if (op === 8 || (op === 9 && !velocity)) {
          const group = active.get(key);
          if (group?.length) { group.shift().end = q; if (!group.length) active.delete(key); }
        }
      }
    }
    const q = ticks / ppq;
    for (const group of active.values()) for (const note of group) note.end = q;
    end = Math.max(end, q);
    p = stop;
  }
  return result('midi', raw, tempo, meter, end);
}

const children = (node, name) => Array.from(node?.children ?? []).filter(e => e.localName === name);
const child = (node, name) => children(node, name)[0];
const value = (node, name) => child(node, name)?.textContent?.trim();
const num = (node, name) => Number(value(node, name));
const semitone = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function parseMusicXML(text, parser = globalThis.DOMParser && new DOMParser()) {
  if (!parser) throw Error('MusicXML import requires a browser.');
  if (/<!ENTITY/i.test(text)) throw Error('MusicXML entities are not supported.');
  const doc = parser.parseFromString(text.replace(/<!DOCTYPE[^>]*>/gi, ''), 'application/xml');
  if (doc.documentElement?.localName !== 'score-partwise' || doc.getElementsByTagName('parsererror').length) {
    throw Error('Export an uncompressed MusicXML score-partwise file.');
  }
  const raw = [], tempo = [], meter = [], positions = [];
  let end = 0;
  const parts = children(doc.documentElement, 'part');
  if (parts.length > 128) throw Error('This score has more than 128 parts.');
  const instrumentMaps = new Map(children(child(doc.documentElement, 'part-list'), 'score-part').map(part => [
    part.getAttribute('id'), new Map(children(part, 'midi-instrument').map(inst => [
      inst.getAttribute('id'), { channel: num(inst, 'midi-channel'), drumNote: num(inst, 'midi-unpitched') }
    ]))
  ]));
  for (const [track, part] of parts.entries()) {
    let q = 0, divisions = 1;
    for (const measure of children(part, 'measure')) {
      const base = q;
      let lastStart = base, furthest = base;
      if (!track) {
        if (positions.length >= 4096) throw Error('This score exceeds 4,096 measures.');
        positions.push(base);
      }
      for (const node of measure.children) {
        const kind = node.localName;
        if (kind === 'attributes') {
          const next = num(node, 'divisions');
          if (next > 0) divisions = next;
          const timesig = child(node, 'time'), numerator = num(timesig, 'beats'), denominator = num(timesig, 'beat-type');
          if (numerator > 0 && denominator > 0 && numerator <= 32 && denominator <= 32) meter.push({ q, numerator, denominator });
        } else if (kind === 'direction' || kind === 'sound') {
          const sound = kind === 'sound' ? node : child(node, 'sound');
          const bpm = Number(sound?.getAttribute('tempo'));
          const offset = num(node, 'offset') || 0;
          if (bpm > 0 && bpm < 1000) tempo.push({ q: Math.max(base, q + offset / divisions), bpm });
          else {
            const metro = child(child(node, 'direction-type'), 'metronome');
            const perMinute = num(metro, 'per-minute'), unit = value(metro, 'beat-unit');
            const beats = { whole: 4, half: 2, quarter: 1, eighth: 0.5, '16th': 0.25 }[unit];
            if (perMinute > 0 && perMinute < 1000 && beats) tempo.push({
              q: Math.max(base, q + offset / divisions), bpm: perMinute * beats * (2 - 2 ** -children(metro, 'beat-unit-dot').length)
            });
          }
        } else if (['note', 'backup', 'forward'].includes(kind)) {
          const duration = num(node, 'duration') / divisions;
          if (!Number.isFinite(duration) || duration < 0) continue; // grace notes have no sounding duration here
          if (kind === 'backup') { q = Math.max(base, q - duration); continue; }
          if (kind === 'forward') { q += duration; furthest = Math.max(q, furthest); continue; }
          const chord = Boolean(child(node, 'chord')), start = chord ? lastStart : q;
          if (!chord) { lastStart = start; q += duration; }
          furthest = Math.max(furthest, start + duration, q);
          const pitched = child(node, 'pitch'), unpitched = child(node, 'unpitched');
          const instrument = instrumentMaps.get(part.getAttribute('id'))?.get(child(node, 'instrument')?.getAttribute('id'));
          const drum = Boolean(unpitched || instrument?.channel === 10);
          const pitch = pitched
            ? 12 * (num(pitched, 'octave') + 1) + semitone[value(pitched, 'step')] + (num(pitched, 'alter') || 0)
            : (unpitched ? (instrument?.drumNote > 0 ? instrument.drumNote - 1 : 38) : NaN);
          if (!child(node, 'rest') && Number.isFinite(pitch) && pitch >= 0 && pitch <= 127) {
            if (raw.length >= MAX_NOTES) throw Error('This score exceeds 20,000 notes.');
            raw.push({ track, pitch, drum, velocity: 80, start, end: start + duration });
          }
        }
      }
      q = furthest;
    }
    end = Math.max(end, q);
  }
  return result('musicxml', raw, tempo, meter, end, [...new Set(positions)]);
}

export async function importScore(file) {
  if (!file || !Number.isFinite(file.size) || file.size < 1 || file.size > MAX_BYTES) throw Error('Choose a nonempty score file under 8 MB.');
  const extension = file.name?.toLowerCase().split('.').at(-1);
  if (extension === 'mid' || extension === 'midi') return parseMidi(await file.arrayBuffer());
  if (extension === 'musicxml' || extension === 'xml') return parseMusicXML(await file.text());
  throw Error('Import .mid, .midi, or uncompressed .musicxml/.xml. Sheet images, PDF, and compressed .mxl are not supported.');
}

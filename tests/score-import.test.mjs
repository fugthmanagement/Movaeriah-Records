import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importScore, parseMidi, parseMusicXML } from '../score-import.mjs';

const track = (...bytes) => Uint8Array.from(bytes);
const file = (type, ...tracks) => {
  const bytes = [];
  const number = (n, width) => { for (let i = width - 1; i >= 0; --i) bytes.push((n >>> (8 * i)) & 255); };
  bytes.push(77, 84, 104, 100);
  number(6, 4); number(type, 2); number(tracks.length, 2); number(96, 2);
  for (const t of tracks) { bytes.push(77, 84, 114, 107); number(t.length, 4); bytes.push(...t); }
  return Uint8Array.from(bytes);
};

test('MIDI note lengths, running status, drum channel and pause ranges', async () => {
  const midi = file(0, track(0, 0x99, 36, 120, 48, 36, 0, 96, 0x90, 60, 96, 96, 60, 0, 96, 0xff, 0x2f, 0));
  const score = await importScore({ name: 'user.MID', size: midi.length, arrayBuffer: async () => midi.buffer });
  assert.equal(score.bpm, 120);
  assert.equal(score.confidence, .5);
  assert.equal(score.duration, 1.75);
  assert.deepEqual(score.onsets, [0, .75]);
  assert.deepEqual(score.pauses, [{ start: .25, end: .75 }, { start: 1.25, end: 1.75 }]);
  assert.equal(score.notes[0].pitch, 36);
  assert.equal(score.notes[0].drum, true);
  assert.equal(score.notes[1].duration, .5);
  assert.deepEqual(score.bars, [0]);
});

test('format 1 follows tempo changes across tracks and maps 3/4 bars', () => {
  const t1 = track(0, 255, 81, 3, 7, 161, 32, 0, 255, 88, 4, 3, 2, 24, 8, 96, 255, 81, 3, 15, 66, 64, 0, 255, 47, 0);
  const t2 = track(0, 0x90, 69, 100, 0x83, 0, 0x80, 69, 0, 0, 255, 47, 0);
  const score = parseMidi(file(1, t1, t2));
  assert.deepEqual(score.tempoChanges, [{ bpm: 120, seconds: 0 }, { bpm: 60, seconds: .5 }]);
  assert.deepEqual(score.bars, [0, 2.5]);
  assert.equal(score.notes[0].duration, 3.5);
  assert.equal(score.meterChanges[0].numerator, 3);
});

test('rejects malformed and unsupported files', async () => {
  const midi = file(0, track(0, 0x90, 36, 64));
  assert.throws(() => parseMidi(midi.slice(0, -1)), /Truncated/);
  assert.throws(() => parseMidi(file(0, track(0, 0xff, 0x2f, 0))), /no playable notes/);
  await assert.rejects(importScore({ name: 'sheet.pdf', size: 12 }), /not supported/);
  await assert.rejects(importScore({ name: 'sheet.xml', size: 9e6 }), /under 8 MB/);
  assert.throws(() => parseMusicXML('<!DOCTYPE x [<!ENTITY e "hello">]>', {}), /entities/i);
});

test('MusicXML DOM: chords, rests, measure numbers, backup and tempo', () => {
  const node = (localName, textContent, children = [], attrs = {}) => ({
    localName, textContent, children, getAttribute: name => attrs[name] ?? null
  });
  const e = (name, ...children) => node(name, '', children);
  const t = (name, value) => node(name, String(value));
  const note = (step, duration, ...extra) => e('note', ...extra, e('pitch', t('step', step), t('octave', 4)), t('duration', duration));
  const a = e('attributes', t('divisions', 2), e('time', t('beats', 2), t('beat-type', 4)));
  const m1 = e('measure', a, e('direction', node('sound', '', [], { tempo: 100 })), note('C', 2), note('E', 2, e('chord')),
    e('note', e('rest'), t('duration', 2)), e('backup', t('duration', 4)), note('G', 2));
  const m2 = e('measure', note('D', 2));
  const parser = { parseFromString: () => ({
    documentElement: e('score-partwise', node('part', '', [m1, m2], { id: 'P1' })),
    getElementsByTagName: () => []
  }) };
  const score = parseMusicXML('<score-partwise />', parser);
  assert.equal(score.bpm, 100);
  assert.equal(score.notes.length, 4);
  assert.deepEqual(score.onsets, [0, 1.2]);
  assert.deepEqual(score.bars, [0, 1.2]);
  assert.deepEqual(score.pauses, [{ start: .6, end: 1.2 }]);
});

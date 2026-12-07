import test from 'node:test';
import assert from 'node:assert/strict';
import { splitAccompaniment, applyAccompaniment, ACCOMPANIMENT_ROLES, MIN_NOTES_TO_SPLIT } from '../rebuild-accompaniment.mjs';
import { makeScore, readScore } from '../rebuild-logic.mjs';
import { resolveLanePatch } from '../sample-instruments.mjs';

const n = (start, duration, pitch, confidence = .7) => ({ start, duration, pitch, velocity: .7, confidence });
const chord = t => [n(t, 1.6, 55), n(t, 1.6, 59), n(t, 1.6, 62)];
const sample = () => [...chord(0), n(2, .12, 84), n(2.5, .1, 88), n(3, .15, 81), n(3.5, .2, 64), n(4, .25, 60)];
const key = x => `${x.start}|${x.duration}|${x.pitch}|${x.velocity}|${x.confidence}`;

test('held overlapping notes, short high notes and the rest are separated by behaviour', () => {
  const g = splitAccompaniment(sample());
  assert.deepEqual(g['melody-sustained'].map(x => x.pitch).sort(), [55, 59, 62]);
  assert.deepEqual(g['melody-high'].map(x => x.pitch).sort(), [81, 84, 88]);
  assert.deepEqual(g.melody.map(x => x.pitch).sort(), [60, 64]);
});

test('splitting moves notes exactly: nothing is added, dropped, duplicated or changed', () => {
  const input = sample(), g = splitAccompaniment(input);
  const out = Object.values(g).flat();
  assert.equal(out.length, input.length);
  assert.deepEqual(out.map(key).sort(), input.map(key).sort());
});

test('sparse excerpts still distinguish held notes but do not over-label short notes', () => {
  const few = sample().slice(0, MIN_NOTES_TO_SPLIT - 1);
  const g = splitAccompaniment(few);
  assert.equal(g['melody-sustained'].length, 3);
  assert.equal(g['melody-high'].length, 0);
  assert.equal(g.melody.length, few.length-3);
  assert.deepEqual(splitAccompaniment([]), { 'melody-sustained': [], 'melody-high': [], melody: [] });
});

test('long solo notes belong to the sustained layer, not to a bell or a chord claim', () => {
  const notes = [n(0, 2, 60), n(2, .2, 62), n(2.4, .2, 64), n(2.8, .2, 65), n(3.2, .2, 67), n(3.6, 1, 90)];
  const g = splitAccompaniment(notes);
  assert.deepEqual(g['melody-sustained'].map(x=>x.pitch), [60,90]);
  assert.equal(g['melody-high'].length, 0);
});

test('not every accompaniment note becomes piano; piano appears only as a labelled stand-in', () => {
  const lanes = applyAccompaniment([{ id: 'kick', notes: [] }, { id: 'melody', label: 'Pitched layer', instrument: 'piano', notes: [] }], sample());
  const patches = lanes.filter(l => l.id.startsWith('melody')).map(l => resolveLanePatch(l));
  assert.ok(patches.includes('pad') && !patches.includes('bells'));
  for (const l of lanes.filter(l => l.id.startsWith('melody'))) {
    assert.equal(l.uncertain, true);
    assert.match(l.evidence, /not identified|stand/i);
  }
  const main = lanes.find(l => l.id === 'melody');
  assert.match(main.label, /uncertain/);
});

test('applying twice gives the same lanes and keeps their position', () => {
  const first = applyAccompaniment([{ id: 'kick', notes: [] }, { id: 'melody', instrument: 'piano', notes: [] }, { id: 'vocals', notes: [] }], sample());
  const again = applyAccompaniment(first, first.filter(l => l.id.startsWith('melody')).flatMap(l => l.notes));
  assert.deepEqual(again.map(l => l.id), first.map(l => l.id));
  assert.equal(first[0].id, 'kick');
  assert.equal(first.at(-1).id, 'vocals');
  assert.deepEqual(again.flatMap(l => l.notes).map(key).sort(), first.flatMap(l => l.notes).map(key).sort());
});

test('the evidence flag survives a note-sheet round trip and bad flags are dropped', () => {
  const lanes = applyAccompaniment([{ id: 'melody', instrument: 'piano', notes: [] }], sample());
  const score = makeScore('t', [{ start: 0, end: 5, lanes }], 89);
  const back = readScore(JSON.parse(JSON.stringify(score)));
  const sustained = back.segments[0].lanes.find(l => l.id === 'melody-sustained');
  assert.equal(sustained.instrument, 'pad');
  assert.equal(sustained.uncertain, true);
  assert.ok(sustained.evidence.length > 10 && sustained.evidence.length <= 160);
  const bad = readScore({ ...score, segments: [{ ...score.segments[0], lanes: [{ id: 'melody', instrument: 'piano', uncertain: 'yes', evidence: 'x', notes: [] }] }] });
  assert.equal('uncertain' in bad.segments[0].lanes[0], false);
  assert.equal('evidence' in bad.segments[0].lanes[0], false);
});

test('there are three roles and none of them claims to identify an instrument', () => {
  assert.equal(ACCOMPANIMENT_ROLES.length, 3);
  for (const r of ACCOMPANIMENT_ROLES) assert.doesNotMatch(r.label + r.evidence, /identified as|is a (piano|guitar|synth)/i);
});

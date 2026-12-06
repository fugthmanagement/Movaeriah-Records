import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SAMPLE_RATE, CHUNK_FRAMES, STEM_NAMES, separatePCM, stemWav, stemHeadroom } from '../stem-core.mjs';

function mockSources(channels) {
  const output = new Float32Array(STEM_NAMES.length * channels.length);
  for (let i = 0; i < STEM_NAMES.length; i++) {
    for (let j = 0; j < channels.length; j++) output[i * channels.length + j] = channels[j] * (i + 1) / 4;
  }
  return output;
}

test('short source trims centered context back to the exact waveform bounds', async () => {
  const progress = [];
  const left = Float32Array.of(1, .5, 0);
  const right = Float32Array.of(0, .5, -1);
  const out = await separatePCM(left, right, mockSources, p => progress.push(p));
  assert.deepEqual(out[0][0], Float32Array.of(.25, .125, 0));
  assert.deepEqual(out[3], [left, right]);
  assert.deepEqual(progress, [1]);
});

test('overlap windows sum to unity without muting boundaries', async () => {
  const length = CHUNK_FRAMES + 52_110;
  const left = new Float32Array(length).fill(.75);
  const right = new Float32Array(length).fill(-.25);
  const progress = [];
  const out = await separatePCM(left, right, mockSources, p => progress.push(p));
  assert.deepEqual(progress, [.5, 1]);
  for (let k = 0; k < length; k++) {
    assert.ok(Math.abs(out[3][0][k] - left[k]) < 1e-6);
    assert.ok(Math.abs(out[3][1][k] - right[k]) < 1e-6);
  }
});

test('rejects an invalid predictor shape instead of synthesizing substitute stems', async () => {
  await assert.rejects(separatePCM(Float32Array.of(1), Float32Array.of(1), () => Float32Array.of(1)), /tensor shape/);
});

test('WAV export is stereo PCM with valid length, rate and interleaving', () => {
  const tracks = [[Float32Array.of(2, -.5), Float32Array.of(-2, .5)]];
  const gain = stemHeadroom(tracks);
  assert.equal(gain, .5);
  const wav = stemWav(tracks[0], gain), view = new DataView(wav);
  assert.equal(new TextDecoder().decode(wav.slice(0, 4)), 'RIFF');
  assert.equal(view.getUint32(4, true), 44);
  assert.equal(view.getUint16(22, true), 2);
  assert.equal(view.getUint32(24, true), SAMPLE_RATE);
  assert.equal(view.getUint32(40, true), 8);
  assert.equal(view.getInt16(44, true), 32767);
  assert.equal(view.getInt16(46, true), -32768);
  assert.equal(view.getInt16(48, true), -8192);
  assert.equal(view.getInt16(50, true), 8192);
});

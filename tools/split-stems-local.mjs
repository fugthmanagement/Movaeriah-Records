#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve, join } from 'node:path';
import { CHUNK_FRAMES, SAMPLE_RATE, STEM_NAMES, STEM_MAX_SECONDS, separatePCM, stemHeadroom, stemWav } from '../stem-core.mjs';

const args = process.argv.slice(2);
if (args.length < 3 || args.length > 4) {
  console.error('Usage: node tools/split-stems-local.mjs <audio-file> <pinned-model.onnx> <new-output-directory> [start-seconds]');
  process.exit(2);
}
try {
  const [input, modelPath, output, offset = '0'] = args;
  const startSeconds = Number(offset);
  if (!Number.isFinite(startSeconds) || startSeconds < 0) throw Error('Start time must be a nonnegative number.');
  if (!(await stat(input)).isFile()) throw Error('Select an audio file on this device.');
  const ort = createRequire(resolve('.stem-runner.cjs'))('onnxruntime-node');
  const weights = await readFile(modelPath);
  if (createHash('sha256').update(weights).digest('hex') !== 'd05c269d0178d2a72ad484b10b11dd370193fc923201c3b27a99f848745db70a') {
    throw Error('The model does not match the pinned HT-Demucs weights.');
  }
  const decoded = spawnSync('ffmpeg', ['-nostdin', '-v', 'error', '-protocol_whitelist', 'file,pipe', '-ss', String(startSeconds), '-i', resolve(input),
    '-t', String(STEM_MAX_SECONDS), '-vn', '-ac', '2', '-ar', String(SAMPLE_RATE), '-f', 'f32le', 'pipe:1'],
  { maxBuffer: 32 * 1024 * 1024, timeout: 120000 });
  if (decoded.error) throw decoded.error;
  if (decoded.status !== 0) throw Error(decoded.stderr.toString().trim() || 'FFmpeg could not open that audio.');
  if (!decoded.stdout.length || decoded.stdout.length % 8) throw Error('No decodable stereo audio at that timestamp.');
  const pcm = new DataView(decoded.stdout.buffer, decoded.stdout.byteOffset, decoded.stdout.byteLength);
  const left = new Float32Array(pcm.byteLength / 8), right = new Float32Array(left.length);
  for (let i = 0; i < left.length; i++) {
    left[i] = pcm.getFloat32(8 * i, true);
    right[i] = pcm.getFloat32(8 * i + 4, true);
  }
  console.error('Loading local HT-Demucs model…');
  const session = await ort.InferenceSession.create(weights, { executionProviders: ['cpu'], intraOpNumThreads: 4 });
  try {
    const stems = await separatePCM(left, right, async mix => {
      const { stems } = await session.run({ mix: new ort.Tensor('float32', mix, [1, 2, CHUNK_FRAMES]) });
      return stems?.data;
    }, fraction => console.error('Separated ' + Math.round(fraction * 100) + '%'));
    await mkdir(output);
    const gain = stemHeadroom(stems);
    for (const [index, name] of STEM_NAMES.entries()) {
      await writeFile(join(output, name + '.wav'), new Uint8Array(stemWav(stems[index], gain)), { flag: 'wx' });
    }
    console.log('Four WAVs saved in ' + output);
  } finally {
    await session.release();
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

// Demucs ONNX tensor geometry published by the model exporter:
// https://stemsplit.github.io/demucs-onnx/browser/
export const SAMPLE_RATE = 44_100;
export const CHUNK_FRAMES = 343_980;
export const STEM_NAMES = Object.freeze(['drums', 'bass', 'other', 'vocals']);
export const STEM_MAX_SECONDS = 60;
export const STEM_MAX_BYTES = 24 * 1024 * 1024;

// Predicts jointly separated sources for each clip segment, then stitches the
// overlapping estimates with a linear crossfade. No frequency-filter fallback.
export async function separatePCM(left, right, runChunk, onProgress = () => {}) {
  if (!(left instanceof Float32Array) || !(right instanceof Float32Array) ||
      left.length !== right.length || !left.length || left.length > STEM_MAX_SECONDS * SAMPLE_RATE) {
    throw Error('Invalid stereo recording length.');
  }
  const length = left.length;
  const overlap = Math.floor(CHUNK_FRAMES / 4);
  const stride = CHUNK_FRAMES - overlap;
  const total = Math.max(1, Math.ceil((length - CHUNK_FRAMES) / stride) + 1);
  const stems = STEM_NAMES.map(() => [new Float32Array(length), new Float32Array(length)]);
  const input = new Float32Array(2 * CHUNK_FRAMES);

  for (let index = 0; index < total; index++) {
    const start = index * stride;
    const frames = Math.min(CHUNK_FRAMES, length - start);
    const padLeft = total === 1 ? Math.floor((CHUNK_FRAMES - frames) / 2) : 0;
    input.fill(0);
    input.set(left.subarray(start, start + frames), padLeft);
    input.set(right.subarray(start, start + frames), CHUNK_FRAMES + padLeft);

    // The output data is always [batch=1, stem=4, channel=2, frame=343980].
    const prediction = await runChunk(input);
    if (!(prediction instanceof Float32Array) || prediction.length !== STEM_NAMES.length * input.length) {
      throw Error('The source model returned an unexpected tensor shape.');
    }
    for (let frame = 0; frame < frames; frame++) {
      const leading = index > 0 && frame < overlap ? (frame + 1) / (overlap + 1) : 1;
      const trailing = index + 1 < total && frame >= stride ? (CHUNK_FRAMES - frame) / (overlap + 1) : 1;
      const weight = leading * trailing;
      for (let stem = 0; stem < STEM_NAMES.length; stem++) {
        const base = stem * input.length + padLeft + frame;
        const l = prediction[base], r = prediction[base + CHUNK_FRAMES];
        if (!Number.isFinite(l) || !Number.isFinite(r)) throw Error('The source model produced invalid audio.');
        stems[stem][0][start + frame] += l * weight;
        stems[stem][1][start + frame] += r * weight;
      }
    }
    onProgress((index + 1) / total);
  }
  return stems;
}

// A shared headroom factor preserves relative stem volumes on remix.
export function stemHeadroom(stems) {
  let peak = 1;
  for (const channels of stems) for (const samples of channels) {
    for (const value of samples) peak = Math.max(peak, Math.abs(value));
  }
  return 1 / peak;
}

export function stemWav([left, right], gain = 1) {
  const n = left.length;
  const wav = new ArrayBuffer(44 + n * 4);
  const view = new DataView(wav);
  const word = (offset, value) => view.setUint16(offset, value, true);
  const dword = (offset, value) => view.setUint32(offset, value, true);
  const text = (offset, value) => Array.from(value).forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  text(0, 'RIFF'); dword(4, wav.byteLength - 8); text(8, 'WAVE'); text(12, 'fmt ');
  dword(16, 16); word(20, 1); word(22, 2); dword(24, SAMPLE_RATE);
  dword(28, SAMPLE_RATE * 4); word(32, 4); word(34, 16);
  text(36, 'data'); dword(40, n * 4);
  function sample(value) {
    const clipped = Math.max(-1, Math.min(1, value * gain));
    return Math.round(clipped * (clipped < 0 ? 32768 : 32767));
  }
  for (let i = 0; i < n; i++) {
    view.setInt16(44 + 4 * i, sample(left[i]), true);
    view.setInt16(46 + 4 * i, sample(right[i]), true);
  }
  return wav;
}

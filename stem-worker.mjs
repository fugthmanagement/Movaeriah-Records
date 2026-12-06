import { CHUNK_FRAMES, STEM_NAMES, separatePCM, stemHeadroom, stemWav } from './stem-core.mjs';

const ORT_BASE = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/';
const MODEL = 'https://huggingface.co/StemSplitio/htdemucs-onnx/resolve/d54ed9eb60e258ea82131c6ee14578628816456a/htdemucs_fp16weights.onnx';
const MODEL_BYTES = 165_612_636;
const report = (phase, progress) => self.postMessage({ type: 'progress', phase, progress });

async function getModel() {
  let response;
  try { response = await fetch(MODEL, { credentials: 'omit' }); }
  catch { throw Error('Could not download the stem model. Check your connection and retry.'); }
  if (!response.ok || !response.body) throw Error('The stem model download is temporarily unavailable.');
  const data = new Uint8Array(MODEL_BYTES);
  let offset = 0, last = -1;
  for await (const chunk of streamChunks(response.body)) {
    if (offset + chunk.length > data.length) throw Error('The downloaded stem model has an unexpected size.');
    data.set(chunk, offset);
    offset += chunk.length;
    const ratio = offset / data.length;
    if (ratio - last >= .015 || ratio === 1) { last = ratio; report('download', ratio); }
  }
  if (offset !== data.length) throw Error('The stem model download was interrupted. Retry on a stable connection.');
  return data;
}

// getReader works in Safari versions without stream async iterators.
async function* streamChunks(body) {
  const reader = body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  } finally { reader.releaseLock(); }
}

self.onmessage = async ({ data: { left, right } }) => {
  let session;
  try {
    report('download', 0);
    const ort = await import(ORT_BASE + 'ort.wasm.min.mjs');
    ort.env.wasm.wasmPaths = ORT_BASE;
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, self.navigator.hardwareConcurrency || 1) : 1;
    const model = await getModel();
    report('load', 0);
    session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'disabled', enableCpuMemArena: false, enableMemPattern: false });
    report('separate', 0);
    const sources = await separatePCM(left, right, async input => {
      const outputs = await session.run({ mix: new ort.Tensor('float32', input, [1, 2, CHUNK_FRAMES]) });
      const stems = outputs.stems;
      if (!stems || stems.dims.length !== 4 || stems.dims[0] !== 1 ||
          stems.dims[1] !== STEM_NAMES.length || stems.dims[2] !== 2 || stems.dims[3] !== CHUNK_FRAMES) {
        throw Error('The source model returned an unexpected tensor shape.');
      }
      return stems.data;
    }, ratio => report('separate', ratio));
    report('encode', 0);
    const gain = stemHeadroom(sources);
    const wavs = sources.map(source => stemWav(source, gain));
    await session.release();
    session = null;
    self.postMessage({ type: 'complete', wavs }, wavs);
  } catch (error) {
    const message = /memory|allocation|out of bounds/i.test(error.message)
      ? 'This device ran out of memory. Try a shorter clip or use a computer.'
      : error.message;
    self.postMessage({ type: 'error', message });
  } finally {
    await session?.release().catch(() => {});
  }
};

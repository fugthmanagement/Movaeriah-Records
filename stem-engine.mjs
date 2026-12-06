import { SAMPLE_RATE, STEM_NAMES, STEM_MAX_SECONDS, STEM_MAX_BYTES } from './stem-core.mjs';
export { STEM_NAMES, STEM_MAX_SECONDS, STEM_MAX_BYTES };

const abortError = signal => signal?.reason || new DOMException('Separation cancelled.', 'AbortError');
function checkCancelled(signal) { if (signal?.aborted) throw abortError(signal); }

async function decodeStereo(blob, signal) {
  const Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  if (!Offline) throw Error('This browser does not support audio separation. Try a current version of Chrome, Edge, Firefox, or Safari.');
  checkCancelled(signal);
  let decoded;
  try {
    decoded = await new Offline(2, 1, SAMPLE_RATE).decodeAudioData(await blob.arrayBuffer());
  } catch {
    throw Error('This audio format could not be opened. Try a WAV, M4A, MP3, or another format your browser can play.');
  }
  checkCancelled(signal);
  if (decoded.duration > STEM_MAX_SECONDS || decoded.length > SAMPLE_RATE * STEM_MAX_SECONDS) {
    throw Error('Choose an audio clip of 60 seconds or less.');
  }
  if (!decoded.length) throw Error('This audio file has no samples.');
  if (decoded.numberOfChannels === 2) return [decoded.getChannelData(0).slice(), decoded.getChannelData(1).slice()];
  if (decoded.numberOfChannels === 1) {
    const mono = decoded.getChannelData(0);
    return [mono.slice(), mono.slice()];
  }
  // Web Audio applies its documented stereo speaker mapping for surround inputs.
  const stereo = new Offline(2, decoded.length, SAMPLE_RATE);
  const source = stereo.createBufferSource();
  source.buffer = decoded;
  source.connect(stereo.destination);
  source.start();
  const rendered = await stereo.startRendering();
  return [rendered.getChannelData(0).slice(), rendered.getChannelData(1).slice()];
}

/** Split a local recording into four WAV sources. Abort terminates the model worker. */
export async function separateStems(blob, { signal, onProgress = () => {} } = {}) {
  checkCancelled(signal);
  if (!(blob instanceof Blob) || !blob.size || blob.size > STEM_MAX_BYTES) throw Error('Choose a nonempty audio file under 24 MB.');
  if (typeof Worker !== 'function') throw Error('This browser cannot run the stem worker.');
  onProgress({ phase: 'decode', progress: 0 });
  const [left, right] = await decodeStereo(blob, signal);
  checkCancelled(signal);

  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./stem-worker.mjs', import.meta.url), { type: 'module' });
    const clean = () => {
      signal?.removeEventListener('abort', abort);
      worker.terminate();
    };
    const fail = error => { clean(); reject(error); };
    const abort = () => fail(abortError(signal));
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) { abort(); return; }
    worker.onmessage = ({ data }) => {
      try {
        if (data.type === 'progress') {
          onProgress({ phase: data.phase, progress: data.progress });
        } else if (data.type === 'complete') {
          if (data.wavs?.length !== STEM_NAMES.length) throw Error('The source model did not return all four stems.');
          const result = data.wavs.map((wav, i) => ({ name: STEM_NAMES[i], blob: new Blob([wav], { type: 'audio/wav' }) }));
          clean();
          resolve(result);
        } else if (data.type === 'error') fail(Error(data.message || 'Stem separation failed.'));
      } catch (error) { fail(error); }
    };
    worker.onerror = event => fail(Error(event.message || 'Stem separation could not start. Try a newer browser or a computer.'));
    worker.onmessageerror = () => fail(Error('The stem worker returned unreadable data.'));
    try { worker.postMessage({ left, right }, [left.buffer, right.buffer]); }
    catch (error) { fail(error); }
  });
}

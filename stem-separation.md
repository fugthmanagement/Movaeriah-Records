# Instrument Genesis: browser-local stem separation

The separator runs a pretrained Hybrid Transformer Demucs model (HT-Demucs) to predict four waveform sources: drums, bass, other instruments, and vocals. They are estimates, not the original multitrack recording. A busy mix can leave audible bleed. Bass and drums can guide a new arrangement; no source is published or uploaded by this engine.

- 60 seconds maximum, 24 MiB maximum, audio formats supported by the current browser. WAV output is stereo, 44.1 kHz, 16-bit PCM. Separate a short local excerpt first on a phone.
- First use downloads approximately 166 MB of model weights plus the runtime. Only model/runtime assets are fetched; the selected audio stays on the device. The model is processed sequentially in 7.8-second chunks in a dedicated module worker. Cancel terminates the worker immediately once decoding has completed. Browser decoding itself cannot be interrupted, but cancellation prevents model startup if decoding has not yet finished.
- Assets are public, HTTPS, and have no API keys. Hosts need to serve the three root-level stem modules at .mjs URLs with a JavaScript MIME type and allow the pinned jsDelivr and Hugging Face/CDN origins through any Content Security Policy. COOP/COEP are optional; the worker uses one WASM thread if not cross-origin isolated. If font or Firebase resources conflict with isolation headers, use the single-threaded mode instead of changing authentication behavior.
- The [pinned StemSplit ONNX export](https://huggingface.co/StemSplitio/htdemucs-onnx/commit/d54ed9eb60e258ea82131c6ee14578628816456a) is MIT licensed. File htdemucs_fp16weights.onnx has 165,612,636 bytes and SHA-256 d05c269d0178d2a72ad484b10b11dd370193fc923201c3b27a99f848745db70a. Model credit: Simon Rouard, Francisco Massa, and Alexandre Défossez, [Hybrid Transformers for Music Source Separation](https://arxiv.org/abs/2211.08553); upstream [Meta Demucs MIT license](https://github.com/facebookresearch/demucs/blob/main/LICENSE).
- Runtime: [Microsoft ONNX Runtime Web 1.22.0](https://github.com/microsoft/onnxruntime/tree/v1.22.0), [MIT license](https://github.com/microsoft/onnxruntime/blob/v1.22.0/LICENSE), delivered by jsDelivr. Implementation uses the [exporter's published tensor contract](https://stemsplit.github.io/demucs-onnx/browser/).

## Local desktop fallback

For private audio separation without the browser backend, install Node.js and FFmpeg, then run these in a scratch directory. Only downloading the public model requires network access; the splitter reads and processes your audio on the current computer. Run with a path to this cloned repository.

```sh
npm install --ignore-scripts --no-save onnxruntime-node@1.22.0
curl --fail --location --output htdemucs.onnx 'https://huggingface.co/StemSplitio/htdemucs-onnx/resolve/d54ed9eb60e258ea82131c6ee14578628816456a/htdemucs_fp16weights.onnx'
node /path/to/repo/tools/split-stems-local.mjs /path/to/my-audio.wav htdemucs.onnx new-stems-folder 0
```

The final argument is an optional start time in seconds. The driver verifies the model hash, takes up to 60 seconds from that point, and creates a new directory with drums.wav, bass.wav, other.wav, and vocals.wav. It refuses to reuse an existing output folder.

Verification: headless Chromium downloaded the pinned model and the public WASM runtime, then split a two-second synthetic stereo clip into four distinct 352,844-byte WAVs. Native ONNX Runtime + FFmpeg also passed the desktop fallback smoke test. Default graph optimizations aborted during browser initialization in this environment, so the browser worker uses the tested lower-memory settings. No Android or iOS model-inference test has been run.

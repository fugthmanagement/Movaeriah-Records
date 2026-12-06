# Genesis Rebuild: local transcription

Rebuild transcribes the existing Demucs drums, bass and other-instrument WAV stems locally. Separation is real model inference; the following **note detection is a deterministic estimate**, not a neural model that identifies instruments. The rendered substitute timbre is your choice, not something inferred as the original preset.

- Drums: low, mid and high band transients split approximately into kick, snare and hi-hat. Bleed and overlapping hits can cause false positives or missed hits.
- Bass: monophonic spectral peak and harmonic-support tracking. This does not reconstruct exact glides, cents offsets or software preset controls.
- Other: harmonic-filtered spectral peaks, normally up to two simultaneous pitch tracks. It is one editable pitched lane, not independently isolated instruments; overlapping notes and dense chords are less reliable. Exact source notes and source tone are not promised.
- Output contains MIDI note numbers, absolute starts and durations in seconds, relative velocity, and a heuristic confidence score, **not a calibrated probability**. A separate stop or quiet window can contain no detected notes.
- Default analysis group is five seconds. A same-origin module worker computes sections off the UI thread. Cancellation terminates the worker. The decoded waveforms remain in browser memory while the analysis result is reachable. The worker sends nothing over the network.
- `redoTranscription(result, index, settings, options)` uses the same in-memory stems and replaces just one result segment with a new one. Editing or keeping the other segments does not depend on it. Sensitivity, bass frequency, upper MIDI note range and selected replay timbre can be changed. A JSON note sheet contains no original audio and cannot re-estimate notes on its own after reopening.

API:

```js
const result = await transcribeStems(stems, { signal, onProgress, segmentSeconds: 5 });
const revised = await redoTranscription(result, 2, { sensitivity: .75 }, { signal, onProgress });
```

Input is `[{name:'drums',blob}, {name:'bass',blob}, {name:'other',blob}]` with an optional unused vocals stem from the separator. The caller can explicitly release the source cache with `releaseTranscription(result)`. Chromium smoke-tested with generated stereo WAV fixtures through real OfflineAudioContext and Web Worker. Node tests check known notes, synthetic drum classes, silence, neighboring segments, redo with new pitch ranges, and cancellation. Mobile inference performance has not been measured.

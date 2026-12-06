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

## Quality tuning and original replay choices

Bass candidates now use both spectral partials and waveform period agreement. That helps choose the fundamental when the second and third harmonics dominate. The pitched layer uses short-envelope valleys to separate repeated notes or chords. Percussive estimates look for an independently strong snare body before labeling a kick-plus-hat collision as a snare, and are more conservative about calling the snare's own bright edge a second hi-hat. Dense overlapping hits can still defeat these heuristics. Confidence remains a review cue, not a probability.

Redo settings include `drumProfile` (`balanced`, `snare-focus`, or `strict`) and `uncertainNotes` (`keep`, `soften`, or `skip`) with a `confidenceFloor` (default .52). The default leaves notes and velocities intact. Softer mode keeps disputed notes editable and lowers only their velocity. Some lanes include recorded patch suggestions, based on register, brightness, and sustain characteristics or presented plainly as listening alternatives. A suggested piano, bell, or pad is **not** the identified source instrument.

A deterministic 35-event synthetic stress fixture with weak bass fundamentals, rearticulated chords, and simultaneous percussion matched 30 expected events in the previous detector and 35 in the revised detector; wrong pitch or extra drum detections reduced from 7 to 0. Timing checks use 55 ms drum and 120 ms pitched tolerance, with lane median deviations of 10–22 ms in the revised run. It is a targeted regression fixture, not a dataset benchmark or a claim about accuracy on commercial mixes. For actual user recordings, only diagnostics on private local stem excerpts are available without verified original tracks or annotations.

`restoreTranscription(result, stems, options)` optionally reattaches locally kept stem blobs to a previously saved analysis result. It decodes stems but does not run the detector on a saved section until Redo is requested.

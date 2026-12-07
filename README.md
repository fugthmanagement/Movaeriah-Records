# Movaeriah Records

Browser-based recording booth and digital label workspace. Serve the repository root over HTTPS, or run `python3 -m http.server 8080` and open http://localhost:8080. The public homepage opens Genesis. On localhost, open studio.html for the original local studio and device-local catalog controls.

- **Booth** — Add a library sound to the timeline, put on headphones, then record. The timeline plays through the speakers or headphones while the microphone writes only the new vocal layer. The ring follows the backing duration, or a one-minute clock for a standalone take. Standalone recording stops at one minute. Longer sessions can record through their backing duration.
- **Studio** — Import browser-supported audio formats, set layer offsets, change gain, mute, and export a stereo WAV. Seek before recording to place an overdub further into the timeline. Timing uses the same Web Audio clock for playback and overdub placement. Input and output latency vary by hardware, so adjust the layer offset when needed.
- **Instruments** — Play 15 synthesized instrument presets with touch, mouse, or the on-screen letter mappings. Capture keys over the arrangement and render them to their own editable layer.
- **Sound Library** — Lists private audio already in the current Studio catalog; the old included beat presets are not listed.
- **Generator** — Add timestamped text cues and export a .movaeriah session file with its audio layers and cues. Send that file to a collaborator who can open it from Generator. Cues display on the playhead during playback. The browser stores one active timeline per account on each device.
- **Settings** — Save a display name and session title.

## Firebase and Google Drive

Email/password authentication is connected to the **movaeriah-records** Firebase project. The app keeps the Firebase session across browser restarts and automatically unlocks the Admin tab when the signed-in account has the custom Firebase claim `admin: true`.

Each artist's session metadata and private audio layers are stored under that user’s Firebase identity. Audio files use `users/{uid}/studio/tracks/` in Cloud Storage and session metadata uses `users/{uid}/studio/workspace` in Firestore. Session audio is also kept in browser storage as a local working copy for faster reopening.

Deploy `firestore.rules` and `storage.rules` before publishing. They restrict every session document and audio object to its signed-in owner. Use the Firebase Admin SDK from a trusted server environment to assign the `admin: true` claim, then have that user sign out and back in.

The [Movaeriah Records Drive folder](https://drive.google.com/drive/folders/1YXnH5iq7Rn2L3gZQrYQaWdgPwOu5OJGk) is ready for later archive integration. Google Drive credentials remain server-side and are not included in this browser app.
## Genesis: Rebuild and New Beat

- **Rebuild** accepts audio your browser can decode, including common MP3/WAV/M4A files. On-device HT-Demucs splits drums, bass, vocals, and other instruments. The note estimator analyzes drum events, bass, and up to three prominent pitched voices from Other. It cannot reliably identify every instrument, recover original synth settings, or transcribe every overlapping part. Genesis replays estimated notes using its actual recorded sample bank, not an oscillator fallback. See [sample credits](samples/RECORDING-CREDITS.md) and [transcription notes](rebuild-transcription.md).
- Compare the original and rebuilt audio in five-second windows. Keep a good window or re-estimate one window using sensitivity settings without changing its neighbors. Edit note start, pitch, and duration or remove a note. For longer originals, analyze one up-to-60-second portion at a time; choose a short file first on a phone. First separation may require about 166 MB of model assets. Audio stays on the browser device.
- **New Beat** takes selected sections and moves some notes or chord events in time without inventing an unrelated chord sequence. Export an editable note sheet or WAV. Exported sheets do not include source audio; original playback and model redo require a fresh audio analysis after reopening.
- The old public preset catalog is no longer in the build. This release is not a migration or deletion of prior Studio sessions, Firebase data, saved audio, or browser history.

Run `node --test tests/*.test.mjs` and `node deploy/build.mjs`. Serve the `dist` build via HTTPS or localhost. The separate Creator Desk retains its [Firebase rules and rollout steps](WORKSPACE.md).

### Recovery and file compatibility

Genesis can keep your active rebuild in the current browser profile. It stores the source file, the selected analysis range, completed notes and supported checkpoints locally. Reopening can restore completed work or let you resume an interrupted pass. A browser running in the background can be paused by the phone, and closing the tab stops on-device compute. This static Vercel app does not upload or finish separation server-side. Saved data is subject to browser storage limits and can be cleared from Genesis.

You can open versioned Genesis note sheets, legacy rhythm sheets and packs, legacy playable arrangements, Standard MIDI, or plain MusicXML. The picker inspects content instead of trusting the suffix, so JSON saved as .txt can still open. Old drum packs are drums only; a metadata-only arrangement map has no playable notes. Note sheets don't contain the original audio.

The public, pinned HT-Demucs weights (about 166 MB) can be cached locally after a verified download. A warm cache can skip the repeat transfer; inference still runs for new audio. Genesis uses cross-origin isolation to permit WebAssembly threads on compatible browsers. It does not change authentication or access rules for the Studio or Production Desk.

### Timing and vocal isolation

Genesis estimates a tempo and beat offset from isolated drum hits when enough rhythmic evidence exists. The beat guide and optional BPM override do not snap or shift detected notes. Short, sparse, or irregular sections can show no estimate; a halftime/double-time reading may be ambiguous.

The vocal stem is analyzed in a separate, hidden-by-default lane. Strongly correlated voice bleed is reduced before estimating notes from the accompaniment. Showing the vocals plays the original isolated local stem alongside the rebuild if the stem is cached. Exported note sheets retain activity markers and the visibility flag, not any audio; New Beat stays instrumental. The Instrumental stem preview sums separated drums, bass, and other audio without the vocal stem. Some bleed can remain. No Firebase configuration or model has changed.

### Preserve sounds, edit notes, and exchange with a DAW

- **Stem mix** keeps separated audio (or supplied original stems) in sync for the selected five seconds or analyzed range. Use Source audio, Edited notes, or Off per layer, and set individual levels. The Mix 5s button compares those settings with the same original or note-rebuild window. Playback and mix WAV share the same renderer and peak headroom. Original supplied tracks start at unity; separated mixes start with a small drum lift and bass reduction. Export the mix or individual tracks. Standard MIDI Type 1 exports the editable notes, not the audio mix.
- **Use original stems or MIDI** accepts aligned original audio roles (drums, bass, accompaniment, optional vocals) up to 60 seconds per import. A matching MIDI or note sheet supplies the notes instead of extracting them. This route skips the separator entirely. The vocal stem starts off in Stem mix, and no audio is uploaded.
- The default optional detailed pitch pass applies [Spotify Basic Pitch](rebuild-basic-pitch.md) to the separated accompaniment, not the full mix. It leaves drums, bass and the originals alone. Uncheck it to use the standard detector only. If unavailable, the standard notes remain usable. The model estimates pitches and does not identify the original synth, sample, or instrument settings.

### Private reference packs

**Open private reference pack** opens a local `.genesisref.json` file containing a reference MP3 and its aligned, separated MP3 tracks (up to 60 seconds; pack under 8 MB). The version-1 format contains `format: "movaeriah-reference-pack"`, `version: 1`, `title`, base64 `source` and a `stems` object keyed by `drums`, `bass`, `other` or `vocals`. Reference audio stays in the browser and is not served with the app. A pack skips the separator and estimates notes from its prepared stems; it is not an exact editable recreation of the original instruments.

Compare **Original 5s**, **Mix 5s**, and **Rebuilt 5s**. The reference fit is a rough note-map signal, not an audio-similarity or instrument identification score. A guided retry applies a bounded strategy for the selected interval, records the observed fit change, and preserves the earlier notes if the fit does not improve with sufficient evidence. Kept windows stay unchanged. Comparisons still need listening.

### Diagnostics and Artist Marketplace

**Diagnostics** exports a local JSON handoff for another chat. It includes public project/branch/build references, selected-range signal statistics, estimated notes with timestamps/pitch, current sample choices, and new-beat notes when generated. It excludes raw audio, filenames, account identifiers, credentials and vocal notes. The note list is optional. The fit score is a rough indication, not a reconstruction-accuracy or instrument-ID percentage. When isolated drums are cached, onset coverage and signed timing offset are measured against frequency-band transients; a positive offset is late. Cross-talk and overlapping sounds can affect the measurement.

From **Stem mix** or **New Beat**, use **Prepare for artists** to render an audio-only WAV, share it from the phone/share menu, or save it to the browser's Marketplace list. The vocal source is excluded from the artist stem render; residual bleed from other stems remains possible. Marketplace can share a WAV artist pack with title, BPM and genre, or create a listing link for an already public direct audio file. Recipients can add the pack/link to their own list. Nothing is published or sent automatically. The list is device-local, not a server-hosted registry. Only share audio you have permission to use.

Artists can play/import a local WAV pack and choose **Record over beat** with a microphone and headphones. The combined take is rendered on-device and can be downloaded. The microphone is not monitored. External listing audio must first be downloaded and imported as a locally supported WAV to use this recorder.

**New Beat melody sound:** The default keeps the aligned source accompaniment (the original pitched recording, not MIDI), when cached, and varies the other layers around it. Adjacent selected ranges from the same source stay continuous. Editable notes still export separately and do not contain the source recording. Switch to **Recorded bowed violin** or **Use edited-note instruments** for a samples-only melody; neither option identifies the original instrument. An old variation made before the source-preserving update needs to be created again. If the browser discarded a stem, rebuild that range or choose a notes-only sound.

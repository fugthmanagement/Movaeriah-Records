# Movaeriah Records

Browser-based recording booth and digital label workspace. Serve the repository root over HTTPS, or run `python3 -m http.server 8080` and open http://localhost:8080. The public homepage opens to the beat library. On localhost, open studio.html for the original local studio and device-local catalog controls.

- **Booth** — Add a library sound to the timeline, put on headphones, then record. The timeline plays through the speakers or headphones while the microphone writes only the new vocal layer. The ring follows the backing duration, or a one-minute clock for a standalone take. Standalone recording stops at one minute. Longer sessions can record through their backing duration.
- **Studio** — Import browser-supported audio formats, set layer offsets, change gain, mute, and export a stereo WAV. Seek before recording to place an overdub further into the timeline. Timing uses the same Web Audio clock for playback and overdub placement. Input and output latency vary by hardware, so adjust the layer offset when needed.
- **Instruments** — Play 15 synthesized instrument presets with touch, mouse, or the on-screen letter mappings. Capture keys over the arrangement and render them to their own editable layer.
- **Sound Library** — Includes original synthesized beats, melodies, and vocal-style pads. Filter by genre, search, preview, and favorite. Admin can upload additional audio into the device-local catalog.
- **Generator** — Create tempo- and genre-based loops, add timestamped text cues, and export a .movaeriah session file with its audio layers and cues. Send that file to a collaborator who can open it from Generator. Cues display on the playhead during playback. The browser stores one active timeline per account on each device.
- **Settings** — Save a display name and session title.

## Firebase and Google Drive

Email/password authentication is connected to the **movaeriah-records** Firebase project. The app keeps the Firebase session across browser restarts and automatically unlocks the Admin tab when the signed-in account has the custom Firebase claim `admin: true`.

Each artist's session metadata and private audio layers are stored under that user’s Firebase identity. Audio files use `users/{uid}/studio/tracks/` in Cloud Storage and session metadata uses `users/{uid}/studio/workspace` in Firestore. Session audio is also kept in browser storage as a local working copy for faster reopening.

Deploy `firestore.rules` and `storage.rules` before publishing. They restrict every session document and audio object to its signed-in owner. Use the Firebase Admin SDK from a trusted server environment to assign the `admin: true` claim, then have that user sign out and back in.

The [Movaeriah Records Drive folder](https://drive.google.com/drive/folders/1YXnH5iq7Rn2L3gZQrYQaWdgPwOu5OJGk) is ready for later archive integration. Google Drive credentials remain server-side and are not included in this browser app.
## Instrument Genesis and creator workflow

- `index.html`: public homepage with 32 full-length original beat demos across Chicago drill, bounce trap, hip-hop/trap, gospel trap, R&B and country. The Marketplace tab is a free preview catalog, not a payment, licensing or distributor integration.
- `genesis.html`: editable 16-step patterns, synthesized drums/bass/keys/sax/guitar, local mic and audio reference analysis, MIDI and uncompressed MusicXML import, preference learning, stereo WAV export, and a layered Studio package. Imported audio never leaves the browser. Compare the original and a new arrangement side by side. Timing, rests, percussion onsets, and strong low-note hints inform the remake. The separate Stem Splitter runs real HT-Demucs inference on-device. Generate 2–3-minute verse/hook arrangements with a contrasting B phrase and a return to A, or blend older takes and library beats. The note roll shows the pitches and follows playback. Random defaults to original drum-first drill/trap pockets and includes 50 fully synthesized blueprints. Import a private rhythm sheet to replay its drum grid or preserve its snare anchors while generating a different take. Reference files are never included in the deployment. See [browser-local stem separation](stem-separation.md) for input limits, model attribution, and on-device processing. Takes and Q-learning feedback stay in this browser. PDFs, scanned scores, and compressed MXL are not supported.
- `studio.html`: original authenticated Booth and Studio. Add a WAV to an existing session, or open a layered packet from Generator. No migration of artists’ existing Firebase studio data is needed.
- `genesis-debug.html`: admin-claim gate for this browser’s tool registry, last analysis and Q-values. Diagnostics and ratings are local, not cloud-shared.
- `workspace.html`: creator profiles and explicit private production submissions, claims, and delivery. See [Workspace rollout and roles](WORKSPACE.md). Neither selecting a role nor verifying an email grants privileges. Use Firebase Admin SDK from an authenticated project-owner context to provision the verified management account’s admin claim.

Run `node --test tests/*.test.mjs`. Run `node deploy/build.mjs` then serve `dist` over HTTPS (localhost is suitable for local testing). The Vercel build exposes only the public web files, not configuration/rules documentation or tests. Confirm Firestore and Storage rules and browser-origin support before taking real artist uploads.

# Movaeriah Records

Browser-based recording booth and digital label workspace. Serve the repository root over HTTPS, or run `python3 -m http.server 8080` and open http://localhost:8080. Local mode opens directly into the studio and exposes its device-local catalog controls.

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
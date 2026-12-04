# Movaeriah Records

Browser-based recording booth and digital label workspace. Serve the repository root over HTTPS, or run `python3 -m http.server 8080` and open http://localhost:8080. Local mode opens directly into the studio and exposes its device-local catalog controls.

- **Booth** — Add a library sound to the timeline, put on headphones, then record. The timeline plays through the speakers or headphones while the microphone writes only the new vocal layer. The ring follows the backing duration, or a one-minute clock for a standalone take. Standalone recording stops at one minute. Longer sessions can record through their backing duration.
- **Studio** — Import browser-supported audio formats, set layer offsets, change gain, mute, and export a stereo WAV. Seek before recording to place an overdub further into the timeline. Timing uses the same Web Audio clock for playback and overdub placement. Input and output latency vary by hardware, so adjust the layer offset when needed.
- **Instruments** — Play 15 synthesized instrument presets with touch, mouse, or the on-screen letter mappings. Capture keys over the arrangement and render them to their own editable layer.
- **Sound Library** — Includes original synthesized beats, melodies, and vocal-style pads. Filter by genre, search, preview, and favorite. Admin can upload additional audio into the device-local catalog.
- **Generator** — Create tempo- and genre-based loops, add timestamped text cues, and export a .movaeriah session file with its audio layers and cues. Send that file to a collaborator who can open it from Generator. Cues display on the playhead during playback. The browser stores one active timeline per account on each device.
- **Settings** — Save a display name and session title.

## Firebase and Google Drive

Set `firebaseConfig` in `config.js` to this project's Firebase web app configuration and enable Email/Password in Firebase Authentication. Provision user accounts in Firebase. Sign-in persists in the browser. Set the boolean custom claim `admin: true` for trusted label administrators via the Admin SDK in a trusted environment. The same session unlocks the Admin tab. Local mode is a standalone workspace, so its local-admin controls are intentionally available to anyone using that browser. Firebase mode keeps browser workspaces separated by Firebase user ID and does not migrate local-mode data automatically. Export and reopen the session file to transfer a timeline.

The [Movaeriah Records Drive folder](https://drive.google.com/drive/folders/1YXnH5iq7Rn2L3gZQrYQaWdgPwOu5OJGk) is ready as an archive destination. Drive upload and cross-device storage are pending server configuration. Follow the management app's private recording archive pattern: verify the Firebase ID token on the server, store file ownership in UID-scoped metadata, use a server-side authorized Drive identity, and keep Drive files private. The static frontend has no Drive token or write access. Browser-stored recordings can be downloaded individually or transferred in a session file.

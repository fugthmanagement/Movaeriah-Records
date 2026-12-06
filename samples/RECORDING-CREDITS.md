# Built-in instrument recordings

Movaeriah’s recorded sound bank is a set of edited public-domain recordings, not generated tones. The built assets are served from the app itself; there are no runtime requests to sample-library sites.

| Source | Included recordings | License |
| --- | --- | --- |
| [Versilian Community Sample Library, Versilian Studios](https://github.com/sgossner/VCSL/tree/c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e) | Kawai grand piano, tubular bells, tenor saxophone, bass drum, snare, closed and open hi-hats, directly sampled Yamaha TX81Z Clavisynth hardware | [CC0 1.0](https://github.com/sgossner/VCSL/blob/c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e/LICENSE) |
| [VSCO 2 Community Edition, Versilian Studios](https://github.com/sgossner/VSCO-2-CE/tree/440300901dfe9275fd84e0b7763af1f8443ae62e) | Cello, viola and violin sections, concert marimba | [CC0 1.0](https://github.com/sgossner/VSCO-2-CE/blob/440300901dfe9275fd84e0b7763af1f8443ae62e/LICENSE) |
| [Roland TR-808 Sound Sample Set, recorded by Michael Fischer](https://github.com/tidalcycles/sounds-tr808-fischer/tree/85fbecf1bec32553395625ea659e2a56dfd7c0e1) | TR-808 kick, snare, rim, clap, closed and open hi-hats; tuned sub uses a long-tail kick recording from the same set | [CC0 1.0](https://github.com/tidalcycles/sounds-tr808-fischer/blob/85fbecf1bec32553395625ea659e2a56dfd7c0e1/LICENSE) |
| [Spanish Classical Guitar, by Roberto for FreePats](https://freepats.zenvoid.org/Guitar/acoustic-guitar.html) | Nylon-string guitar single notes | [CC0 1.0](https://github.com/freepats/spanish-classical-guitar/tree/6f4eb1b092acc88f5448cea1a0001bd07b971af8) |

The app bundles edited, normalized, mono 32 kHz MP3 atlases, with short silence separating recordings. Exact source URLs and original file SHA-256 checksums are in `catalog.mjs`. A tone's MIDI anchor was calibrated against the recording because file-name octave conventions vary. The player only applies pitch shifting, playback envelopes, and timing; it does not synthesize an oscillator when recordings are unavailable. Drum machine and instrument names identify the recordings and do not imply endorsement.

To rebuild the sample assets with Python + NumPy + FFmpeg:

```sh
python tools/build-recorded-samples.py --work /tmp/movaeriah-sample-source --output samples
```

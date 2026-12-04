export const genres = ['Hip-hop', 'R&B', 'Afrobeats', 'Kompa', 'House', 'Lo-fi'];
const rate = 44100;
const Tau = Math.PI * 2;

export const instruments = {
  'Grand piano': [0.7, .22, .08, .05, .02, 2.7, .004],
  'Electric piano': [.8, .08, .16, .025, .025, 2, .012],
  'Organ': [.7, .38, .28, .12, .09, .3, .018],
  'Nylon guitar': [.72, .38, .2, .1, .035, 5, .002],
  'Electric bass': [.9, .17, .04, .04, .015, 2.8, .005],
  'Violin': [.58, .34, .28, .21, .17, .65, .065],
  'Cello': [.72, .38, .19, .15, .09, .55, .05],
  'Flute': [.93, .06, .025, .015, .008, .48, .058],
  'Clarinet': [.85, .015, .32, .012, .14, .5, .047],
  'Trumpet': [.54, .39, .33, .22, .17, .75, .036],
  'Marimba': [.88, .025, .04, .23, .03, 8, .001],
  'Steel pan': [.63, .23, .18, .17, .06, 4.8, .003],
  'Synth lead': [.66, .33, .22, .16, .13, 1.35, .009],
  'Synth pad': [.8, .13, .18, .09, .04, .35, .17],
  'Vocal pad': [.76, .03, .28, .045, .18, .55, .11]
};

export function note(context, destination, instrument, midi, time, length, volume = .19) {
  const voice = instruments[instrument];
  const frequency = 440 * 2 ** ((midi - 69) / 12);
  const envelope = context.createGain();
  envelope.connect(destination);
  envelope.gain.setValueAtTime(.0001, time);
  envelope.gain.exponentialRampToValueAtTime(volume, time + voice[6]);
  const release = time + Math.max(length, voice[6] + .01);
  envelope.gain.exponentialRampToValueAtTime(Math.max(.00011, volume * Math.exp(-voice[5] * length)), release);
  envelope.gain.exponentialRampToValueAtTime(.0001, release + .06);
  for (let harmonic = 0; harmonic < 5; harmonic++) {
    if (frequency * (harmonic + 1) >= context.sampleRate / 2) break;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = frequency * (harmonic + 1);
    gain.gain.value = voice[harmonic];
    oscillator.connect(gain).connect(envelope);
    oscillator.start(time);
    oscillator.stop(release + .07);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
  }
}

const rhythms = [
  [[0,6,10],[4,12],2], [[0,7,10],[4,12],2], [[0,3,7,10,14],[4,11],2],
  [[0,6,10,14],[4,11,14],1], [[0,4,8,12],[4,12],2], [[0,6,9],[4,12],2]
];

function drum(context, type, time, seed) {
  const length = [.32,.16,.055][type];
  const buffer = context.createBuffer(1, Math.ceil(rate * length), rate);
  const data = buffer.getChannelData(0);
  let previous = 0;
  for (let i = 0; i < data.length; i++) {
    const t = i / rate;
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    const noise = seed / 2147483648 - 1;
    const high = noise - previous;
    previous = noise;
    data[i] = type === 0
      ? .63 * Math.sin(Tau * (46 * t + 2.7 * (1 - Math.exp(-t * 38)))) * Math.exp(-t * 15)
      : (type === 1 ? .19 * noise + .11 * Math.sin(Tau * 175 * t) : .10 * high) * Math.exp(-t / length * 6);
  }
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  source.start(time);
}

export async function createLoop({ genre, bpm, bars, seed, kind }) {
  const index = Math.max(0, genres.indexOf(genre));
  const step = 60 / bpm / 4;
  const context = new OfflineAudioContext(2, Math.ceil(16 * bars * step * rate), rate);
  const [kick, snare, hats] = rhythms[index];
  const chords = [[0,3,7,10],[8,12,15,19],[3,7,10,14],[10,14,17,21]];
  const root = 46 + seed % 7;
  const lead = ['Marimba','Electric piano','Steel pan','Nylon guitar','Synth lead','Grand piano'][index];
  for (let bar = 0; bar < bars; bar++) {
    const chord = chords[(bar + seed) % chords.length];
    for (let beat = 0; beat < 16; beat++) {
      const time = (bar * 16 + beat) * step;
      if (kind === 'Beat') {
        if (kick.includes(beat)) {
          drum(context, 0, time, seed + bar * 64 + beat);
          note(context, context.destination, 'Electric bass', root + chord[0] - 12, time, step * 1.7, .14);
        }
        if (snare.includes(beat)) drum(context, 1, time, seed + bar * 64 + beat);
        if (beat % hats === 0) drum(context, 2, time, seed + bar * 64 + beat);
      }
      if ([0,3,7,10,14].includes(beat) && !(kind === 'Vocal-style' && beat % 2)) {
        const midi = root + 12 + chord[(beat + seed + bar) % chord.length];
        note(context, context.destination, kind === 'Vocal-style' ? 'Vocal pad' : lead, midi,
          time, step * (kind === 'Vocal-style' ? 2.4 : 1.45), kind === 'Beat' ? .08 : .18);
      }
    }
  }
  return context.startRendering();
}

export function wave(buffer) {
  const channels = buffer.numberOfChannels;
  const bytes = new ArrayBuffer(44 + buffer.length * channels * 2);
  const view = new DataView(bytes);
  const tag = (offset, text) => [...text].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)));
  tag(0,'RIFF'); view.setUint32(4, bytes.byteLength - 8, true);
  tag(8,'WAVE'); tag(12,'fmt ');
  view.setUint32(16,16,true); view.setUint16(20,1,true); view.setUint16(22,channels,true);
  view.setUint32(24,buffer.sampleRate,true); view.setUint32(28,buffer.sampleRate * channels * 2,true);
  view.setUint16(32,channels * 2,true); view.setUint16(34,16,true);
  tag(36,'data'); view.setUint32(40,bytes.byteLength - 44,true);
  const arrays = Array.from({ length: channels }, (_, channel) => buffer.getChannelData(channel));
  let offset = 44;
  for (let frame = 0; frame < buffer.length; frame++) {
    for (const samples of arrays) {
      const sample = Math.min(1, Math.max(-1, samples[frame]));
      view.setInt16(offset, sample * (sample < 0 ? 32768 : 32767), true);
      offset += 2;
    }
  }
  return new Blob([bytes], {type:'audio/wav'});
}

export function scheduleTrack(context, destination, buffer, track, at, position) {
  if (track.mute || track.offset + buffer.duration <= position) return null;
  const source = context.createBufferSource();
  const gain = context.createGain();
  source.buffer = buffer;
  gain.gain.value = track.volume;
  source.connect(gain).connect(destination);
  source.start(at + Math.max(0, track.offset - position), Math.max(0, position - track.offset));
  source.onended = () => { source.disconnect(); gain.disconnect(); };
  return source;
}

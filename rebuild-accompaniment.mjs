// Splits the pitched accompaniment into groups by what the notes DO (held chords, short high notes),
// not by guessing which instrument played them. A mixed MP3 can't identify the original patch, so each
// group gets a behaviour-based label and a stand-in recorded patch; everything the evidence doesn't
// support stays "instrument uncertain". Notes are moved, never created, changed or dropped.
export const ACCOMPANIMENT_ROLES = Object.freeze([
  Object.freeze({ id:'melody-sustained', label:'Sustained chords', instrument:'pad',
    evidence:'Held notes that overlap other notes. A soft recorded pad stands in; the original sound is not identified.' }),
  Object.freeze({ id:'melody-high', label:'High short notes', instrument:'bells',
    evidence:'Short notes in the upper register. A recorded bell stands in; the original sound is not identified.' }),
  Object.freeze({ id:'melody', label:'Accompaniment · instrument uncertain', instrument:'piano',
    evidence:'No clear evidence for a specific sound. A neutral recorded piano stands in so the pitches can be checked.' })
]);
export const MIN_NOTES_TO_SPLIT = 6;
const SUSTAIN_SECONDS = .5, SHORT_SECONDS = .32, HIGH_MIDI = 79, OVERLAP_SHARE = .5;

export function splitAccompaniment(notes) {
  const list = Array.isArray(notes) ? notes : [];
  const groups = { 'melody-sustained':[], 'melody-high':[], melody:[] };
  if (list.length < MIN_NOTES_TO_SPLIT) { groups.melody = [...list]; return groups; }
  for (const n of list) {
    const end = n.start + n.duration;
    let overlapping = 0;
    if (n.duration >= SUSTAIN_SECONDS) {
      for (const m of list) {
        if (m === n) continue;
        const shared = Math.min(end, m.start + m.duration) - Math.max(n.start, m.start);
        if (shared >= n.duration * OVERLAP_SHARE) overlapping++;
      }
    }
    if (n.duration >= SUSTAIN_SECONDS && overlapping >= 2) groups['melody-sustained'].push(n);
    else if (n.pitch >= HIGH_MIDI && n.duration <= SHORT_SECONDS) groups['melody-high'].push(n);
    else groups.melody.push(n);
  }
  return groups;
}

// Replace the accompaniment lane(s) of one window with evidence-split lanes. Idempotent: any earlier
// split lanes are removed first, and lane order stays where the original accompaniment lane was.
export function applyAccompaniment(lanes, notes) {
  const isAccompaniment = l => l.id === 'melody' || l.id?.startsWith('melody-');
  const at = lanes.findIndex(isAccompaniment);
  const base = lanes.find(l => l.id === 'melody') ?? {};
  const groups = splitAccompaniment(notes);
  const made = ACCOMPANIMENT_ROLES.flatMap(role => {
    const group = groups[role.id];
    if (!group.length) return [];
    const confidence = group.reduce((sum, n) => sum + (Number.isFinite(n.confidence) ? n.confidence : .5), 0) / group.length;
    return [{ ...base, id:role.id, label:role.label, instrument:role.instrument, confidence, suggestions:[],
      uncertain:true, evidence:role.evidence, notes:group }];
  });
  const rest = lanes.filter(l => !isAccompaniment(l));
  if (at === -1) return [...rest, ...made];
  const before = lanes.slice(0, at).filter(l => !isAccompaniment(l)).length;
  return [...rest.slice(0, before), ...made, ...rest.slice(before)];
}

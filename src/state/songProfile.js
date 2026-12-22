// How loud each song is over its course, one value per second, so that a song played
// again is known from its first seconds: a quiet intro is then shown as quiet, because
// the app already knows how loud the song gets. Live sound alone cannot tell that.
// Kept in this browser's storage, the last 150 songs.
//
// The stored course is only used while the sound follows it, at nearly the same volume.
// Otherwise (a jump in the song, another version of it, another volume) the app goes by
// what it hears, as with a new song. A match by chance is harmless: the loudness it then
// expects is at most MAX_OFFSET off.
const KEY = 'vibsync.profiles.v1';
const MAX_SONGS = 150;
const MAX_SECONDS = 600;
const MIN_SECONDS = 60; // shorter recordings are not worth keeping
const COMPARE = 8; // seconds that have to match
const LAG = 3; // seconds the song title may come earlier or later than last time
const MAX_OFFSET = 3, MAX_SPREAD = 1.5; // dB

function readAll() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

const valid = (p) => Array.isArray(p) && p.length >= MIN_SECONDS && p.every(Number.isFinite);
const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];

export function createSongProfile() {
  return { key: '', course: [], sum: 0, time: 0, known: null, matched: false };
}

// A new song began. Its course is recorded from here on.
export function startSong(R, key) {
  saveSong(R);
  const known = key ? readAll()[key] : null;
  Object.assign(R, { key, course: [], sum: 0, time: 0, known: valid(known) ? known : null, matched: false });
}

export function saveSong(R) {
  // A stored course that matched is only replaced by a longer one (the song was skipped
  // early last time); one that did not match is replaced.
  if (!R.key || R.course.length < MIN_SECONDS) return;
  if (R.matched && R.course.length <= R.known.length) return;
  const all = readAll();
  delete all[R.key];
  all[R.key] = R.course;
  Object.keys(all).slice(0, -MAX_SONGS).forEach((k) => delete all[k]);
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // Storage full or blocked: the song is judged by listening alone.
  }
}

// Every frame with the loudness in dB (null while nothing plays, so a pause does not
// count). Returns how loud this song gets, or null while that is not known.
export function followSong(R, loudness, dt) {
  if (!R.key || loudness === null || R.course.length >= MAX_SECONDS) return null;
  R.sum += Math.pow(10, loudness / 10) * dt;
  R.time += dt;
  if (R.time < 1) return null;
  R.course.push(Math.round(100 * Math.log10(R.sum / R.time)) / 10);
  R.sum = 0;
  R.time = 0;
  const n = R.course.length;
  if (!R.known || n < COMPARE) return null;
  let best = null;
  for (let lag = -LAG; lag <= LAG; lag++) {
    const diff = [];
    for (let i = n - COMPARE; i < n; i++) if (R.known[i + lag] !== undefined) diff.push(R.course[i] - R.known[i + lag]);
    if (diff.length < COMPARE - LAG) continue;
    const offset = median(diff);
    const spread = median(diff.map((d) => Math.abs(d - offset)));
    if (!best || spread < best.spread) best = { offset, spread };
  }
  if (!best || best.spread > MAX_SPREAD || Math.abs(best.offset) > MAX_OFFSET) return null;
  R.matched = true;
  // The loud parts, not one single second.
  const loud = [...R.known].sort((a, b) => b - a)[Math.floor(R.known.length * 0.05)];
  return loud + best.offset;
}

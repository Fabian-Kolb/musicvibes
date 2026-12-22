// Tests for the remembered loudness course of a song: known on the second play, and
// ignored whenever the sound does not match it.
// Run: npm test
import assert from 'node:assert/strict';
import { check, finish } from './lib/check.mjs';
import { createEngine, updateEngine, loudnessOf, expectLoudness, DEFAULT_ENGINE_OPTIONS } from '../src/engine/audioEngine.js';
import { fromLinear } from '../src/audio/analysis.js';

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
const { createSongProfile, startSong, saveSong, followSong } = await import('../src/state/songProfile.js');

const DT = 1 / 60;
// A song: 30 s quiet intro (16 dB down, slowly moving), then loud with kicks.
const song = (t) => {
  const g = t < 30 ? 0.16 * (1 + 0.25 * Math.sin(t / 2)) : 1;
  const kick = t < 30 ? 0 : Math.exp(-((t * 2) % 1) * 9);
  return { bass: 0.3 * g + 0.5 * kick, mid: 0.3 * g, high: 0.15 * g };
};
// Plays it in a fresh app from second `from` on, `volume` as a factor.
function play(R, key, { from = 0, secs = 90, volume = 1 } = {}) {
  const E = createEngine();
  startSong(R, key);
  const rows = [];
  for (let t = 0; t < secs; t += DT) {
    const s = song(from + t);
    updateEngine(E, fromLinear({ bass: s.bass * volume, mid: s.mid * volume, high: s.high * volume }), DT, DEFAULT_ENGINE_OPTIONS);
    const known = followSong(R, loudnessOf(E), DT);
    if (known !== null) expectLoudness(E, known);
    rows.push({ t, intensity: E.intensity, known });
  }
  saveSong(R);
  return rows;
}
const mean = (rows, a, b) => { const r = rows.filter((x) => x.t >= a && x.t < b); return r.reduce((s, x) => s + x.intensity, 0) / r.length; };

check('Second play: the quiet intro is shown as quiet, the loud part as loud as before', () => {
  store.clear();
  const first = play(createSongProfile(), 'a|song');
  const second = play(createSongProfile(), 'a|song');
  assert.ok(first.every((r) => r.known === null));
  assert.ok(mean(first, 12, 29) > 0.8 && mean(second, 12, 29) < 0.6, `intro ${mean(first, 12, 29).toFixed(2)}, then ${mean(second, 12, 29).toFixed(2)}`);
  assert.ok(Math.abs(mean(first, 40, 80) - mean(second, 40, 80)) < 0.05, 'the loud part changed');
});

check('A jump into the song, another volume or another song: the stored course is ignored', () => {
  store.clear();
  play(createSongProfile(), 'a|song');
  const jump = play(createSongProfile(), 'a|song', { from: 40, secs: 25 });
  assert.ok(jump.every((r) => r.known === null) && mean(jump, 5, 25) > 0.8, 'dimmed after a jump');
  const low = play(createSongProfile(), 'a|song', { volume: 0.3, secs: 28 });
  assert.ok(low.every((r) => r.known === null), 'used at another volume');
  assert.ok(play(createSongProfile(), 'b|other', { secs: 28 }).every((r) => r.known === null));
});

check('A song skipped early: the next longer play replaces its short course, a shorter one does not', () => {
  store.clear();
  const stored = () => JSON.parse(store.get('vibsync.profiles.v1'))['a|song'].length;
  play(createSongProfile(), 'a|song', { secs: 65 });
  assert.ok(stored() < 66);
  play(createSongProfile(), 'a|song', { secs: 90 });
  assert.ok(stored() > 85);
  play(createSongProfile(), 'a|song', { secs: 65 });
  assert.ok(stored() > 85);
});

check('Broken or full storage does no harm, and at most 150 songs are kept', () => {
  store.set('vibsync.profiles.v1', '{"a|song":["x"],"b":5');
  play(createSongProfile(), 'a|song', { secs: 20 });
  store.clear();
  for (let i = 0; i < 160; i++) {
    const R = createSongProfile();
    startSong(R, `s|${i}`);
    R.course = Array(70).fill(-20);
    saveSong(R);
  }
  const kept = Object.keys(JSON.parse(store.get('vibsync.profiles.v1')));
  assert.equal(kept.length, 150);
  assert.ok(kept.includes('s|159') && !kept.includes('s|0'));
  const set = localStorage.setItem;
  localStorage.setItem = () => { throw new Error('full'); };
  play(createSongProfile(), 'c|song', { secs: 65 });
  localStorage.setItem = set;
});

finish('song profile');

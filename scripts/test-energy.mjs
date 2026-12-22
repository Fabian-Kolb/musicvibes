// Tests for long, steady, energetic parts (Techno, Schranz): as long as the music keeps
// its energy, picture and lights keep moving, also when the low end is filtered out or
// everything is one wall of distortion. And without a beat they still come to rest.
// Run: npm test
import assert from 'node:assert/strict';
import { check, finish } from './lib/check.mjs';
import { createAnalyser } from './lib/webaudio.mjs';
import { SR, render, voice, pad, hats } from './lib/synth.mjs';
import { kickAt, bassAt, clapAt, freeVoice, schranz } from './lib/beats.mjs';
import { createAnalysis, analyse } from '../src/audio/analysis.js';
import { createEngine, updateEngine, DEFAULT_ENGINE_OPTIONS } from '../src/engine/audioEngine.js';
import { createVisualState, computeFrame } from '../src/render/frame.js';
import { createLightState, computeLights } from '../src/lights/lightSync.js';
import { DEFAULTS } from '../src/state/settings.js';

const DT = 1 / 60, HOP = SR / 60;
const LIGHT = [{ ip: 'x', mode: 'segments', segments: 20 }];

// From the sound to the picture's parameters and the light strip's brightness.
function play(sections) {
  const { pcm } = render(sections);
  const an = createAnalyser({ sampleRate: SR });
  const fan = createAnalyser({ sampleRate: SR, fftSize: 2048, smoothing: 0 });
  const spec = new Float32Array(an.frequencyBinCount).fill(-Infinity);
  const A = createAnalysis(SR, an.fftSize);
  const fast = { A: createAnalysis(SR, 2048), spectrum: new Float32Array(fan.frequencyBinCount).fill(-Infinity) };
  const E = createEngine(), V = createVisualState(), L = createLightState();
  const rows = [];
  for (let end = HOP; end <= pcm.length; end += HOP) {
    an.getFloatFrequencyData(spec, pcm, end);
    fan.getFloatFrequencyData(fast.spectrum, pcm, end);
    updateEngine(E, analyse(A, spec, DT, fast), DT, DEFAULT_ENGINE_OPTIONS);
    const P = computeFrame(E, V, DEFAULTS, DT);
    const [{ colors }] = computeLights(L, E, V, P, DEFAULTS, DT, LIGHT, () => 0.5);
    rows.push({ t: end / SR, size: P.size, drive: E.drive, bpm: E.beat.bpm, event: E.pulseEvent,
      led: colors.reduce((a, c) => a + Math.max(...c), 0) / colors.length });
  }
  return rows;
}

const swing = (r, k) => Math.max(...r.map((x) => x[k])) - Math.min(...r.map((x) => x[k]));
// The least movement in any two seconds of [from, to), the mean drive and pulses per second.
function motion(rows, from, to) {
  let size = Infinity, led = Infinity;
  for (let t = from; t + 2 <= to; t += 2) {
    const w = rows.filter((r) => r.t >= t && r.t < t + 2);
    size = Math.min(size, swing(w, 'size'));
    led = Math.min(led, swing(w, 'led'));
  }
  const all = rows.filter((r) => r.t >= from && r.t < to);
  return { size, led, drive: all.reduce((a, r) => a + r.drive, 0) / all.length, pulses: all.filter((r) => r.event).length / (to - from) };
}
const show = (m) => `size ${m.size.toFixed(3)}, LEDs ${m.led.toFixed(0)}, drive ${m.drive.toFixed(2)}, ${m.pulses.toFixed(1)} pulses/s`;

const BPM = 145;
const top = () => [hats({ bpm: BPM }), clapAt(BPM, [1, 3])];
const low = () => [kickAt(BPM, [0, 1, 2, 3]), bassAt(BPM, [0.25, 0.5, 0.75, 1.25, 1.5, 1.75, 2.25, 2.5, 2.75, 3.25, 3.5, 3.75], 0.2)];

// As in a mastered track: with the low end out, the rest comes up to the same loudness.
check('Techno: 40 s without low end, percussion goes on: picture and LEDs keep moving, the drive stays', () => {
  const rows = play([{ name: 'full', secs: 14, parts: [...low(), ...top()] }, { name: 'filtered', secs: 40, gainDb: 5.5, parts: top() }]);
  const before = motion(rows, 8, 14), m = motion(rows, 16, 54);
  assert.ok(m.size > 0.02 && m.led > 20, show(m));
  assert.ok(m.pulses > (BPM / 60) * 0.9 && m.pulses < (BPM / 60) * 1.1, show(m));
  assert.ok(m.drive > before.drive * 0.75, `${show(before)} -> ${show(m)}`);
});

check('Schranz: a minute of one distorted wall keeps its beat, tempo and energy to the end', () => {
  const rows = play([{ name: 'wall', secs: 60, parts: [schranz(152)] }]);
  const early = motion(rows, 10, 24), late = motion(rows, 46, 60);
  assert.ok(late.size > 0.02 && late.led > 30, show(late));
  assert.ok(late.drive > early.drive * 0.9, `${show(early)} -> ${show(late)}`);
  // Steady sixteenths leave the tempo open at first; then it has to stay.
  const off = rows.find((r) => r.t > 30 && Math.abs(r.bpm / 152 - 1) > 0.02);
  assert.ok(!off, `${off?.bpm.toFixed(1)} BPM at ${off?.t.toFixed(1)} s`);
});

check('A breakdown without beat (pad, free voice) still comes to rest', () => {
  const rows = play([{ name: 'full', secs: 14, parts: [...low(), ...top()] }, { name: 'break', secs: 16, parts: [pad(), freeVoice(voice())] }]);
  const m = motion(rows, 19, 30);
  assert.equal(m.pulses, 0, show(m));
  assert.ok(m.drive < 0.5, show(m));
});

// Steady glow must not beat a loud part: the lights show where the energy is.
check('LEDs: a quiet part without beat glows clearly darker than the loud part, for minutes', () => {
  const quiet = (secs) => ({ name: 'quiet', secs, gainDb: -14, parts: [pad(), voice()] });
  const rows = play([quiet(10), { name: 'full', secs: 14, parts: [...low(), ...top(), pad()] }, quiet(45)]);
  const mean = (a, b, k) => { const r = rows.filter((x) => x.t >= a && x.t < b); return r.reduce((s, x) => s + x[k], 0) / r.length; };
  for (const [a, b] of [[30, 40], [58, 68]]) {
    assert.ok(mean(a, b, 'led') < 0.6 * mean(14, 24, 'led'), `LEDs loud ${mean(14, 24, 'led').toFixed(0)}, quiet from ${a} s ${mean(a, b, 'led').toFixed(0)}`);
    assert.ok(mean(a, b, 'drive') < 0.6 * mean(14, 24, 'drive'), `drive loud ${mean(14, 24, 'drive').toFixed(2)}, quiet ${mean(a, b, 'drive').toFixed(2)}`);
  }
});

finish('energy');

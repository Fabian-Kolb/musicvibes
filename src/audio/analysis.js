// Turns one analyser spectrum (dB per FFT bin) into what the audio engine needs:
// a level per band and an onset strength ("flux") per band.
// Pure JavaScript without browser APIs, so the Node tests can feed it real spectra.
//
// How the bands are built, following how music analysis tools do it:
// - Power, not amplitude: each band's level is the mean power of its bins in dB, like a
//   band-pass meter. Narrow, peaky sounds such as a voice's harmonics count fully.
// - The bands follow what people hear as bass, voice and highs:
//   bass  35 to 100 Hz: kick drum and bass line. Stops below the fundamental of most
//         sung male voices, so a voice does not read as bass.
//   mid   500 Hz to 4 kHz: vocal formants, lead melody, snare crack. Left out is
//         100 to 500 Hz, where bass overtones, voice fundamentals and drum bodies mix.
//   high  5 to 16 kHz: hi-hats, cymbals, the "s" of a voice, air.
// - In the mids each octave counts equally (the band is the average of its octaves in
//   dB). Otherwise 500 Hz to 1 kHz decides alone, and there a bass guitar's overtones
//   are as loud as the voice.
// - Onsets are spectral flux: how much each bin rose against its very recent past,
//   averaged over the band. A new hit shows up even when the band was already busy.
//   In the mids and highs the bins are first summed to third-octave bands: distorted,
//   dense music (Schranz) is close to noise there, and the level of a single bin of
//   noise jumps by several dB from frame to frame, more than a hit adds. The sum over a
//   band is steady, so the hits stand out.
// - Two spectra: the long one (4096 points, 85 ms) for the levels, because only it
//   keeps a voice's low end out of the bass; a short one (2048 points, 43 ms) for the
//   onsets, so a kick is seen about 20 ms sooner and fast kicks are not smeared together.

export const BAND_EDGES = {
  bass: [[35, 100]],
  mid: [[500, 1000], [1000, 2000], [2000, 4000]],
  high: [[5000, 16000]],
};
// Bins whose rise counts as an onset in each band.
export const FLUX_EDGES = {
  bass: [40, 110],
  mid: [1000, 4000],
  high: [6000, 16000],
};
const TOP_HZ = 16000;
const LOW_HZ = 30;
const FLUX_TAU = 0.03; // seconds of past the flux compares against
const FLUX_RANGE = 60; // dB below the loudest bin that still count toward flux

const bins = (lo, hi, hz, n) => [Math.max(1, Math.ceil(lo / hz)), Math.min(n - 1, Math.ceil(hi / hz) - 1)];

const singleBins = ([a, z]) => Array.from({ length: z - a + 1 }, (_, i) => [a + i, a + i]);
function thirds(lo, hi) {
  const n = Math.round(3 * Math.log2(hi / lo));
  const edge = (i) => lo * (hi / lo) ** (i / n);
  return Array.from({ length: n }, (_, i) => [edge(i), edge(i + 1)]);
}

// How loud a frequency sounds, as a power factor: the K-weighting of loudness meters
// (LUFS) in simple form. Sub bass counts less, everything above 1.5 kHz a little more.
function loudnessWeight(f) {
  const f2 = f * f;
  return (f2 / (f2 + 38 * 38)) ** 2 * (1 + 1.5 * (f2 / (f2 + 1500 * 1500)));
}

export function createAnalysis(sampleRate, fftSize) {
  const n = fftSize / 2;
  const hz = sampleRate / fftSize;
  const range = (lo, hi) => bins(lo, hi, hz, n);
  const top = range(LOW_HZ, TOP_HZ);
  return {
    sampleRate, fftSize,
    top,
    bands: Object.fromEntries(Object.entries(BAND_EDGES).map(([k, parts]) => [k, parts.map(([lo, hi]) => range(lo, hi))])),
    flux: Object.fromEntries(Object.entries(FLUX_EDGES).map(([k, [lo, hi]]) => {
      const parts = k === 'bass' ? singleBins(range(lo, hi)) : thirds(lo, hi).map(([a, z]) => range(a, z));
      return [k, { parts, ref: new Float32Array(parts.length), level: new Float32Array(parts.length) }];
    })),
    power: new Float32Array(top[1] + 1),
    weight: Float32Array.from({ length: top[1] + 1 }, (_, i) => loudnessWeight(i * hz)),
    primed: false,
  };
}

const DB_FLOOR = -160;

// spectrum: Float32Array of dB values per bin (AnalyserNode.getFloatFrequencyData).
// fast (optional): { A, spectrum } of the short analyser, used for the onsets.
export function analyse(A, spectrum, dt, fast = null) {
  const [lo, hi] = A.top;
  let total = 0;
  let loud = 0;
  let peak = DB_FLOOR;
  for (let i = lo; i <= hi; i++) {
    const db = spectrum[i] > DB_FLOOR ? spectrum[i] : DB_FLOOR;
    const p = Math.pow(10, db / 10);
    A.power[i] = p;
    total += p;
    loud += p * A.weight[i];
    if (db > peak) peak = db;
  }

  const out = { total: 10 * Math.log10(total + 1e-30), loud: 10 * Math.log10(loud + 1e-30), bass: 0, mid: 0, high: 0, flux: { bass: 0, mid: 0, high: 0 }, quick: null };
  for (const k of ['bass', 'mid', 'high']) out[k] = bandLevel(A, k);
  // Quick levels for the meters and the picture: mids and highs from the short window
  // (half the delay); the bass stays on the long one so a voice does not leak into it.
  if (fast) {
    const [flo, fhi] = fast.A.top;
    peak = DB_FLOOR;
    for (let i = flo; i <= fhi; i++) {
      const db = fast.spectrum[i] > DB_FLOOR ? fast.spectrum[i] : DB_FLOOR;
      fast.A.power[i] = Math.pow(10, db / 10);
      if (db > peak) peak = db;
    }
    out.quick = [bandLevel(fast.A, 'bass'), bandLevel(fast.A, 'mid'), bandLevel(fast.A, 'high')];
  }

  out.flux = fluxOf(fast ? fast.A : A, peak, dt);
  return out;
}

// Band level in dB: mean power per bin, averaged in dB over the band's parts.
function bandLevel(A, k) {
  let sum = 0;
  for (const [a, z] of A.bands[k]) {
    let s = 0;
    for (let i = a; i <= z; i++) s += A.power[i];
    sum += 10 * Math.log10(s / (z - a + 1) + 1e-30);
  }
  return sum / A.bands[k].length;
}

// Spectral flux: rise of each part of a band (a bin in the bass, a third octave above)
// over an exponentially smoothed recent past. Parts far below the loudest bin are
// clamped so noise cannot produce onsets. Reads A.power of this frame.
function fluxOf(A, peak, dt) {
  const floor = peak - FLUX_RANGE;
  const k = 1 - Math.exp(-dt / FLUX_TAU);
  const flux = { bass: 0, mid: 0, high: 0 };
  for (const b of ['bass', 'mid', 'high']) {
    const { parts, ref, level } = A.flux[b];
    let s = 0;
    for (let i = 0; i < parts.length; i++) {
      const [a, z] = parts[i];
      let p = 0;
      for (let j = a; j <= z; j++) p += A.power[j];
      level[i] = Math.max(floor, 10 * Math.log10(p / (z - a + 1) + 1e-30));
      if (A.primed && level[i] > ref[i]) s += level[i] - ref[i];
    }
    flux[b] = s / parts.length;
    for (let i = 0; i < parts.length; i++) ref[i] = A.primed ? ref[i] + (level[i] - ref[i]) * k : level[i];
  }
  A.primed = true;
  return flux;
}

export const SILENT_FRAME = Object.freeze({ total: -200, loud: -200, bass: -200, mid: -200, high: -200, flux: null, section: '' });

// The test signal produces linear band levels. This turns them into the same shape
// as a measured spectrum (flux is then derived from the levels by the engine).
export function fromLinear(raw) {
  const db = (v) => 20 * Math.log10(Math.max(v, 1e-8));
  const total = 10 * Math.log10(raw.bass * raw.bass + raw.mid * raw.mid + raw.high * raw.high + 1e-16);
  return {
    total, loud: total,
    bass: db(raw.bass), mid: db(raw.mid), high: db(raw.high),
    flux: null,
    section: raw.section || '',
  };
}

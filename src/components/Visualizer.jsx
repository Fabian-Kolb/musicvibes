import { useEffect, useRef } from 'react';
import { createEngine, resetEngine, updateEngine, moodOf, beatControl, loudnessOf, expectLoudness } from '../engine/audioEngine';
import { createRenderer } from '../render/renderer';
import { computeFrame, createVisualState } from '../render/frame';
import { readGlass } from '../render/glassSurfaces';
import { nextScale } from '../render/quality';
import { read, sourceVersion } from '../audio/controller';
import { SILENT_FRAME } from '../audio/analysis';
import { settingsStore, liveStore, lightStore, mediaStore } from '../state/store';
import { pushMeters, pushBeat, onBeatCommand } from '../state/meters';
import { songKey, rememberedTempo, rememberTempo, forgetTempo } from '../state/tempoMemory';
import { createSongProfile, startSong, saveSong, followSong } from '../state/songProfile';
import { createLightState, computeLights } from '../lights/lightSync';
import { desktopBridge } from '../audio/capture';
import { PALETTES } from '../state/palettes';
import { STYLES } from '../state/settings';

const QUALITY_SCALE = { high: 1, medium: 0.6, low: 0.4 };
const lightBridge = desktopBridge?.lights;

function nextOf(list, cur, shuffle) {
  const i = list.indexOf(cur);
  if (!shuffle || list.length < 2) return list[(i + 1) % list.length];
  let j = i;
  while (j === i) j = Math.floor(Math.random() * list.length);
  return list[j];
}

// Automatic palette or style change on drops and/or on a timer (like preset
// auto-switching in MilkDrop).
function autoSwitch(S) {
  const patch = {};
  if (S.autoSwitch === 'palette' || S.autoSwitch === 'both') {
    patch.palette = nextOf(PALETTES.map((p) => p.id), S.palette, S.shuffle);
  }
  if (S.autoSwitch === 'style' || S.autoSwitch === 'both') {
    patch.style = nextOf(STYLES.map((s) => s.id), S.style, S.shuffle);
  }
  settingsStore.set(patch);
}

export default function Visualizer() {
  const canvasRef = useRef(null);
  const noGlRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    let renderer;
    try {
      renderer = createRenderer(canvas);
    } catch (err) {
      console.error(err);
    }
    if (!renderer) { noGlRef.current.hidden = false; return undefined; }

    const E = createEngine();
    const V = createVisualState();
    const opts = {};
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const delayed = [];
    let seenVersion = -1;
    let raf = 0;
    let last = performance.now();
    let scale = 0.6, frameEma = 1 / 60, lastQCheck = 0;
    let lastSwitch = last / 1000;
    let hudT = 0, frames = 0, fpsT = 0, fps = 0;
    let section = '';
    const L = createLightState();
    const meterValues = { bass: 0, mid: 0, high: 0, drive: 0 };
    const beatValues = { bpm: 0, est: 0, state: 'search', locked: false, conf: 0, hold: 0, barBeat: 0, event: false, song: '', remembered: 0 };
    // Each song has one tempo: a new song (title from the now-playing card) starts a
    // new search, with the tempo it had last time if it played before. Once the beat
    // has held for 20 seconds, it is remembered for next time.
    let song = songKey(mediaStore.get()), stored = false;
    // How loud the song is over its course (see songProfile.js). If the app starts in the
    // middle of a song, that course does not match next time and is replaced then.
    const profile = createSongProfile();
    const stopSongWatch = mediaStore.subscribe(() => {
      const key = songKey(mediaStore.get());
      if (!key || key === song) return;
      song = key;
      stored = false;
      beatControl(E, 'reset', rememberedTempo(key));
      startSong(profile, key);
    });
    const stopBeatCommands = onBeatCommand((action) => {
      beatControl(E, action);
      // A correction by hand is what the song really has.
      if (action === 'half' || action === 'double') stored = false;
      if (action === 'reset') forgetTempo(song);
    });
    let lightKey = '', lightSent = 0;

    // Govee lights: start or stop the stream when the chosen lights change, then send
    // the colours of the current picture.
    function lights(S, P, dt, now) {
      if (!lightBridge) return;
      const devs = S.lights ? S.lightDevices.filter((d) => d.on) : [];
      const key = devs.map((d) => `${d.ip}/${d.mode}`).join(',') + (devs.length ? `@${S.lightRate}` : '');
      if (key !== lightKey) {
        lightKey = key;
        if (devs.length) {
          lightBridge.begin(devs, { rate: S.lightRate }).then((r) => lightStore.set({ error: r && r.error ? r.error : '' }), () => {});
        } else {
          lightBridge.end().catch(() => {});
        }
      }
      if (!devs.length) return;
      const frames = computeLights(L, E, V, P, S, dt, devs);
      // Slightly faster than the app sends on, so every packet carries fresh colours.
      if (now - lightSent >= 900 / S.lightRate) { lightSent = now; lightBridge.frame(frames); }
    }

    function frame(now) {
      raf = requestAnimationFrame(frame);
      const S = settingsStore.get();
      if (S.fpsLimit > 0 && now - last < 1000 / S.fpsLimit - 2) return;
      const dt = Math.min(0.1, Math.max(0.001, (now - last) / 1000));
      last = now;
      const surfaces = readGlass();

      if (sourceVersion() !== seenVersion) {
        seenVersion = sourceVersion();
        resetEngine(E);
      }

      // Bluetooth speakers play late; holding the analysis back keeps picture and sound together.
      let raw = read(dt, S.demoGenre);
      if (S.latency > 0) {
        delayed.push({ t: now, raw });
        raw = null;
        while (delayed.length && delayed[0].t <= now - S.latency) raw = delayed.shift().raw;
        if (!raw) raw = { ...SILENT_FRAME, section };
      } else if (delayed.length) {
        delayed.length = 0;
      }
      section = raw.section || '';
      window.__vibsync.raw = raw;

      opts.autoGain = S.autoGain;
      opts.agcTime = S.agcTime;
      opts.gain = S.gain;
      opts.range = S.bandRange;
      opts.floor = S.silenceLevel;
      opts.smoothing = S.smoothing;
      opts.kickSensitivity = S.kickSensitivity;
      opts.dropSensitivity = S.dropSensitivity;
      opts.dropDetection = S.dropDetection;
      updateEngine(E, raw, dt, opts);
      const songLoudness = followSong(profile, loudnessOf(E), dt);
      if (songLoudness !== null) expectLoudness(E, songLoudness);

      if (S.autoSwitch !== 'off') {
        const t = now / 1000;
        const byDrop = S.autoTrigger !== 'timer' && E.dropEvent;
        const byTimer = S.autoTrigger !== 'drop' && t - lastSwitch > S.autoInterval * 60;
        if (byDrop || byTimer) { autoSwitch(S); lastSwitch = t; }
      }

      const P = computeFrame(E, V, settingsStore.get(), dt, { reduceMotion });
      lights(settingsStore.get(), P, dt, now);

      // Resolution: fixed by the setting, or adjusted to hold the frame rate.
      frameEma = frameEma * 0.95 + dt * 0.05;
      if (S.quality === 'auto') {
        if (now - lastQCheck > 1500) {
          lastQCheck = now;
          const budget = S.fpsLimit > 0 ? 1 / S.fpsLimit : 1 / 60;
          // Glass has fine highlights that turn blocky below half resolution.
          const minScale = S.style === 'glass' ? 0.5 : 0.35;
          scale = nextScale(scale, { frame: frameEma, budget, gpu: renderer.gpuTime(), min: minScale });
        }
      } else {
        scale = QUALITY_SCALE[S.quality] || 0.6;
      }
      renderer.resize(scale);
      renderer.render(P, surfaces);

      meterValues.bass = E.meter[0]; meterValues.mid = E.meter[1]; meterValues.high = E.meter[2]; meterValues.drive = E.drive;
      pushMeters(meterValues);
      const B = E.beat;
      if (song && !stored && B.state === 'locked' && B.now - B.since > 20) { rememberTempo(song, B.bpm); stored = true; }
      beatValues.bpm = B.bpm; beatValues.est = B.est; beatValues.state = B.state; beatValues.locked = E.locked;
      beatValues.conf = B.conf; beatValues.hold = B.hold; beatValues.barBeat = B.barBeat; beatValues.event = B.event;
      beatValues.song = song ? `${mediaStore.get().artist} – ${mediaStore.get().title}` : '';
      beatValues.remembered = rememberedTempo(song);
      pushBeat(beatValues);

      frames += 1;
      fpsT += dt;
      if (fpsT >= 0.5) { fps = Math.round(frames / fpsT); frames = 0; fpsT = 0; }
      hudT += dt;
      if (hudT > 0.1) {
        hudT = 0;
        liveStore.set({
          bass: E.meter[0], mid: E.meter[1], high: E.meter[2], drive: E.drive, mood: moodOf(E.drive),
          drop: S.dropDetection && E.dropHold > 0, silent: E.silent, fps, section, scale,
        });
      }
    }
    raf = requestAnimationFrame(frame);
    // For diagnosis from the developer tools (Ctrl+Shift+I): engine and visual state.
    window.__vibsync = { E, V, raw: null };
    return () => {
      cancelAnimationFrame(raf);
      stopSongWatch();
      saveSong(profile);
      stopBeatCommands();
      renderer.destroy();
      if (lightKey) lightBridge.end().catch(() => {});
    };
  }, []);

  return (
    <>
      <canvas ref={canvasRef} className="stage" aria-label="Fließende Farben, die auf die Musik reagieren" />
      <div ref={noGlRef} className="nogl" hidden>
        Deine Grafikkarte oder dein Browser stellt kein WebGL2 bereit. Aktualisiere den Grafiktreiber oder nimm Chrome bzw. Edge.
      </div>
    </>
  );
}

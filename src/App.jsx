import { useCallback, useEffect, useRef, useState } from 'react';
import { Settings, Maximize2, EyeOff, Zap, Play, RotateCw } from 'lucide-react';
import LiquidGlass from './components/LiquidGlass';
import Visualizer from './components/Visualizer';
import SettingsPanel from './components/SettingsPanel';
import NowPlaying, { CoverSwatch } from './components/NowPlaying';
import { Segmented, Meter, BeatView, BeatPanel } from './components/controls';
import { STYLES } from './state/settings';
import { PALETTES, CUSTOM_PALETTE, COVER_PALETTE, paletteColors } from './state/palettes';
import { settingsStore, audioStore, liveStore, mediaStore, useSettings, useStore, setSetting } from './state/store';
import { mediaSupported, startNowPlaying, stopNowPlaying } from './media/nowPlaying';
import { startSource } from './audio/controller';
import { desktopBridge } from './audio/capture';

const cycle = (list, cur) => list[(list.indexOf(cur) + 1) % list.length];

function toggleFullscreen() {
  if (desktopBridge?.toggleFullscreen) {
    desktopBridge.toggleFullscreen(settingsStore.get().display);
    return;
  }
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  else document.documentElement.requestFullscreen?.().catch(() => {});
}

function SourceStatus() {
  const audio = useStore(audioStore);
  const live = useStore(liveStore);
  if (audio.state === 'needs-gesture') {
    return (
      <button type="button" className="lg-btn primary status-btn" onClick={() => startSource(settingsStore.get().source, { userGesture: true })}>
        <Play size={14} aria-hidden="true" /> Desktop-Audio starten
      </button>
    );
  }
  if (audio.state === 'error') {
    return (
      <button type="button" className="lg-btn status-btn error" title={audio.message} onClick={() => startSource(settingsStore.get().source, { userGesture: true })}>
        <RotateCw size={14} aria-hidden="true" /> Erneut verbinden
      </button>
    );
  }
  let cls = 'live', text = audio.label || 'Audio';
  if (audio.state === 'starting') { cls = 'wait'; text = 'Verbinde …'; }
  else if (audio.state === 'live' && live.silent) { cls = 'silent'; text = `${audio.label} · keine Musik`; }
  return <span className={`status ${cls}`} role="status" title={text}><span className="dot" aria-hidden="true" /><span className="status-text">{text}</span></span>;
}

function Hud({ s, uiHandlers }) {
  const live = useStore(liveStore);
  return (
    <div className="hud ui">
      <div className="brand"><b>VibSync</b></div>
      <div className="mood-row">
        <LiquidGlass as="span" className="chip-mood" surface="clear" radius="pill" refract>{live.mood}</LiquidGlass>
        <BeatView open={s.beatPanel} onClick={() => setSetting('beatPanel', !s.beatPanel)} uiHandlers={uiHandlers} />
        {live.drop && <span className="chip-drop">Drop</span>}
        {s.source === 'demo' && live.section && (
          <LiquidGlass as="span" className="chip-section" surface="clear" radius="pill" refract>Testsignal · {live.section}</LiquidGlass>
        )}
      </div>
      {s.showHud && (
        <LiquidGlass className="meters" surface="clear" radius={20} refract>
          <Meter label="Bass" band="bass" />
          <Meter label="Mitte" band="mid" />
          <Meter label="Höhen" band="high" />
          <Meter label="Drive" band="drive" />
        </LiquidGlass>
      )}
    </div>
  );
}

// Own component: the live values change ten times per second, and only this line needs them.
function Fps({ softwareGl }) {
  const { fps } = useStore(liveStore);
  return <div className="fps">{fps} FPS{softwareGl ? ' · Grafik ohne GPU' : ''}</div>;
}

function Notice() {
  const audio = useStore(audioStore);
  if (audio.state === 'needs-gesture') {
    return (
      <LiquidGlass className="notice" surface="dense" radius={26} refract backdrop="css">
        <h1>Desktop-Ton verbinden</h1>
        <p>Im Browser muss Chrome einmal fragen. Wähle im Dialog <b>Gesamter Bildschirm</b> und setze das Häkchen bei <b>Systemaudio teilen</b>. Das Bild selbst wird nicht aufgenommen.</p>
        <button type="button" className="lg-btn primary" onClick={() => startSource(settingsStore.get().source, { userGesture: true })}>Desktop-Audio starten</button>
        <button type="button" className="text-btn" onClick={() => setSetting('source', 'demo')}>Erst mal mit Testsignal ansehen</button>
      </LiquidGlass>
    );
  }
  if (audio.state === 'error') {
    return (
      <LiquidGlass className="notice" surface="dense" radius={26} refract backdrop="css">
        <h1>Kein Ton verbunden</h1>
        <p>{audio.message}</p>
        <button type="button" className="lg-btn primary" onClick={() => startSource(settingsStore.get().source, { userGesture: true })}>Erneut versuchen</button>
        <button type="button" className="text-btn" onClick={() => setSetting('source', 'demo')}>Testsignal nutzen</button>
      </LiquidGlass>
    );
  }
  return null;
}

// Shown at every start until switched off: the app can flash fast on screen and on
// connected lights, and there is no fixed flash limit unless the user sets one.
function StartWarning() {
  const [open, setOpen] = useState(() => settingsStore.get().startWarning);
  const [hide, setHide] = useState(false);
  const dialogRef = useRef(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !open) return;
    if (!dialog.open) dialog.showModal();
  }, [open]);

  if (!open) return null;

  const handleClose = () => {
    if (hide) setSetting('startWarning', false);
    setOpen(false);
  };

  const close = () => {
    const dialog = dialogRef.current;
    if (dialog?.open) dialog.close();
    else handleClose();
  };

  return (
    <dialog ref={dialogRef} className="lg-dialog" aria-labelledby="warn-title" aria-describedby="warn-text" onClose={handleClose}>
      <LiquidGlass className="notice warning" surface="dense" radius={26} refract backdrop="css">
        <h1 id="warn-title">Achtung: Lichtblitze</h1>
        <p id="warn-text">VibSync kann schnelle Lichtblitze und flackerndes Licht erzeugen, auf dem Bildschirm und auf angeschlossenen Lichtern. Bei Menschen mit lichtempfindlicher Epilepsie können solche Blitze Anfälle auslösen. Ist jemand im Raum betroffen, lass den Strobe aus oder schalte unter Einstellungen → Effekte die Sicherheitsgrenze ein.</p>
        <label className="check"><input type="checkbox" checked={hide} onChange={(e) => setHide(e.target.checked)} /> Beim Start nicht mehr anzeigen</label>
        <button type="button" className="lg-btn primary" autoFocus onClick={close}>Verstanden</button>
      </LiquidGlass>
    </dialog>
  );
}

export default function App() {
  const s = useSettings();
  const media = useStore(mediaStore);
  const [panel, setPanel] = useState(false);
  const [idle, setIdle] = useState(false);
  const timer = useRef(0);
  const overUi = useRef(false);
  const panelRef = useRef(panel);
  useEffect(() => { panelRef.current = panel; }, [panel]);

  // Sync active palette (including album-cover colors) to :root so meters and slider fills harmonize.
  useEffect(() => {
    const cols = s.palette === COVER_PALETTE && Array.isArray(media.colors) && media.colors.length >= 3
      ? media.colors
      : paletteColors({ palette: s.palette, customColors: s.customColors });
    const root = document.documentElement.style;
    root.setProperty('--pal-1', cols[1] || cols[0] || '#00e5ff');
    root.setProperty('--pal-2', cols[0] || '#ff2bd6');
    root.setProperty('--pal-3', cols[2] || cols[0] || '#6a00ff');
  }, [s.palette, s.customColors, media.colors]);

  // Start (or switch) the audio source whenever the setting changes.
  useEffect(() => { startSource(s.source); }, [s.source]);

  // Song that plays: only asked for while the song is shown or its cover gives the colours.
  const wantMedia = mediaSupported && (s.nowPlaying !== 'off' || s.palette === COVER_PALETTE);
  useEffect(() => {
    if (wantMedia) startNowPlaying();
    else stopNowPlaying();
  }, [wantMedia]);

  // Desktop app window options.
  useEffect(() => { desktopBridge?.setAlwaysOnTop?.(s.alwaysOnTop); }, [s.alwaysOnTop]);
  // WebGL without the GPU caps the frame rate (often around 30 FPS): say so next to the FPS.
  const [softwareGl, setSoftwareGl] = useState(false);
  useEffect(() => {
    desktopBridge?.gpuInfo?.().then((info) => {
      const gl = info?.webgl2 || info?.webgl || '';
      setSoftwareGl(!!gl && !gl.startsWith('enabled'));
    }, () => {});
  }, []);
  useEffect(() => {
    if (settingsStore.get().fullscreenOnStart) desktopBridge?.setFullscreen?.(true, settingsStore.get().display);
  }, []);

  // Menus fade out when the pointer rests and come back on any movement.
  const armTimer = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (!overUi.current && !panelRef.current) setIdle(true);
    }, settingsStore.get().autoHide * 1000);
  }, []);
  const wake = useCallback(() => {
    setIdle(false);
    armTimer();
  }, [armTimer]);
  useEffect(() => {
    armTimer();
    window.addEventListener('pointermove', wake);
    window.addEventListener('pointerdown', wake);
    return () => {
      window.removeEventListener('pointermove', wake);
      window.removeEventListener('pointerdown', wake);
      clearTimeout(timer.current);
    };
  }, [wake, armTimer]);
  useEffect(() => { if (!panel) armTimer(); }, [panel, armTimer]);

  useEffect(() => {
    const onKey = (e) => {
      const tag = e.target.tagName;
      if ((tag === 'INPUT' && e.target.type !== 'range') || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      const S = settingsStore.get();
      if (k === 'f') toggleFullscreen();
      else if (k === 'h') { if (idle) wake(); else setIdle(true); return; }
      else if (k === 'e') setPanel((p) => !p);
      else if (k === 'escape') setPanel(false);
      else if (k === 'g') setSetting('style', cycle(STYLES.map((x) => x.id), S.style));
      else if (k === 'p') setSetting('palette', cycle(PALETTES.map((x) => x.id), S.palette === CUSTOM_PALETTE ? PALETTES[0].id : S.palette));
      else if (k === 's') setSetting('strobe', !S.strobe);
      else return;
      wake();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [idle, wake]);

  const uiHandlers = {
    onPointerEnter: () => { overUi.current = true; },
    onPointerLeave: () => { overUi.current = false; wake(); },
  };

  return (
    <div className={`app${idle ? ' idle' : ''}${panel ? ' panel-open' : ''}`}>
      <Visualizer />
      <Hud s={s} uiHandlers={uiHandlers} />
      {s.beatPanel && <BeatPanel onClose={() => setSetting('beatPanel', false)} uiHandlers={uiHandlers} />}
      <div className="top-right">
        {s.showFps && <Fps softwareGl={softwareGl} />}
        {mediaSupported && <NowPlaying mode={s.nowPlaying} idle={idle} uiHandlers={uiHandlers} />}
      </div>
      <Notice />
      <StartWarning />
      <LiquidGlass as="nav" className="dock ui" surface="clear" radius="pill" refract aria-label="Schnellleiste" {...uiHandlers}>
        <SourceStatus />
        <span className="vsep" aria-hidden="true" />
        <Segmented compact label="Stil" value={s.style} options={STYLES} onChange={(v) => setSetting('style', v)} />
        <div className="swatches" role="group" aria-label="Farbpalette">
          {PALETTES.map((p) => (
            <button key={p.id} type="button" className="swatch" title={p.name} aria-label={`Palette ${p.name}`}
              aria-pressed={s.palette === p.id} style={{ background: `linear-gradient(90deg, ${p.cols.slice(0, 4).join(', ')})` }}
              onClick={() => setSetting('palette', p.id)} />
          ))}
          <CoverSwatch s={s} />
        </div>
        <span className="vsep" aria-hidden="true" />
        <button type="button" className={`lg-btn${s.strobe ? ' on-hot' : ''}`} aria-pressed={s.strobe}
          onClick={() => setSetting('strobe', !s.strobe)}
          title="Lichtblitze, standardmäßig nur während eines Drops">
          <Zap size={15} aria-hidden="true" /> Strobe
        </button>
        <button type="button" className={`lg-btn${panel ? ' on-glass' : ''}`} aria-pressed={panel}
          onClick={() => { setPanel((p) => !p); wake(); }}>
          <Settings size={15} aria-hidden="true" /> Einstellungen
        </button>
        <button type="button" className="lg-btn round" onClick={toggleFullscreen} aria-label="Vollbild" title="Vollbild (F)">
          <Maximize2 size={16} aria-hidden="true" />
        </button>
        <button type="button" className="lg-btn round" onClick={(e) => { e.stopPropagation(); setPanel(false); setIdle(true); }}
          aria-label="Menü ausblenden" title="Menü ausblenden (H)">
          <EyeOff size={16} aria-hidden="true" />
        </button>
      </LiquidGlass>
      <div {...uiHandlers}>
        <SettingsPanel open={panel} onClose={() => setPanel(false)} />
      </div>
    </div>
  );
}

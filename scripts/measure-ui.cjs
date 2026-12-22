// What the interface costs per frame on this computer. Not part of `npm test`.
//
//   npx vite build && npx electron scripts/measure-ui.cjs [dist folder ...]
//
// Opens a window with the built-in test signal and prints frame rate and, on Windows,
// the load on the graphics card: without interface, with the dock, with the settings
// open. Give two dist folders to compare two builds. A fast card holds the frame rate
// either way, so compare the load. Leave the mouse alone while it runs.

const { app, BrowserWindow } = require('electron');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SECONDS = 4;
const HIDE = '.hud,.dock,.top-right{display:none!important}';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dists = process.argv.slice(2).filter((a) => fs.existsSync(path.join(a, 'index.html')));
if (!dists.length) dists.push(path.join(__dirname, '..', 'dist'));

// Own profile: the settings of the real app stay untouched.
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'vibsync-measure-'));
app.setPath('userData', profile);
if (process.platform === 'linux') app.commandLine.appendSwitch('ignore-gpu-blocklist');

const COUNT = `new Promise((done) => {
  const times = []; let last = performance.now(); const start = last;
  const tick = (now) => {
    times.push(now - last); last = now;
    if (now - start < ${SECONDS * 1000}) { requestAnimationFrame(tick); return; }
    times.shift(); times.sort((a, b) => a - b);
    done({ mean: times.reduce((a, b) => a + b, 0) / times.length, p95: times[Math.floor(times.length * 0.95)] });
  };
  requestAnimationFrame(tick);
})`;

// Load of the graphics card by this app in percent. The class has the same name in every
// Windows language, unlike the performance counters.
function gpuLoad() {
  const gpu = app.getAppMetrics().find((m) => m.type === 'GPU');
  if (process.platform !== 'win32' || !gpu) return Promise.resolve(null);
  const ps = `$v = 1..3 | ForEach-Object { (Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine | Where-Object { $_.Name -like 'pid_${gpu.pid}_*engtype_3D' } | Measure-Object UtilizationPercentage -Sum).Sum; Start-Sleep -Milliseconds 300 }; ($v | Measure-Object -Average).Average.ToString([cultureinfo]::InvariantCulture)`;
  return new Promise((done) => {
    execFile('powershell.exe', ['-NoProfile', '-Command', ps], { windowsHide: true }, (err, out) => {
      const v = parseFloat(out);
      done(err || !Number.isFinite(v) ? null : v);
    });
  });
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1920, height: 1080, useContentSize: true, webPreferences: { backgroundThrottling: false } });
  const js = (code) => win.webContents.executeJavaScript(code);
  const load = async (dist, style, panel, css) => {
    const file = path.resolve(dist, 'index.html');
    await win.loadFile(file);
    await js(`localStorage.setItem('vibsync.settings.v2', ${JSON.stringify(JSON.stringify({ source: 'demo', startWarning: false, quality: 'medium', style, autoHide: 600 }))})`);
    await win.loadFile(file);
    if (panel) await js("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e' }))");
    if (css) await win.webContents.insertCSS(css);
    await wait(2500);
  };
  await load(dists[0], 'minimal');
  const info = await js(`(() => { const gl = document.createElement('canvas').getContext('webgl2'); const e = gl && gl.getExtension('WEBGL_debug_renderer_info');
    return { gpu: e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?', timer: !!(gl && gl.getExtension('EXT_disjoint_timer_query_webgl2')), size: innerWidth + 'x' + innerHeight, dpr: devicePixelRatio }; })()`);
  console.log(JSON.stringify(info));
  for (const style of ['minimal', 'glass']) {
    for (const [name, panel, css] of [['ohne Oberfläche', false, HIDE], ['Leiste', false, ''], ['Einstellungen offen', true, '']]) {
      for (const dist of dists) {
        await load(dist, style, panel, css);
        const [r, load3d] = await Promise.all([js(COUNT), gpuLoad()]);
        console.log(`${style} | ${name} | ${dist} | ${(1000 / r.mean).toFixed(0)} FPS, ${r.mean.toFixed(1)} ms (95 %: ${r.p95.toFixed(1)})${load3d === null ? '' : `, Grafikkarte ${load3d.toFixed(1)} %`}`);
      }
    }
  }
  win.destroy();
  app.quit();
}).catch((err) => { console.error(err); app.exit(1); });
app.on('quit', () => { try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* still in use: the system cleans its temp folder */ } });

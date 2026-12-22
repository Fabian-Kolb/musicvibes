// Glass surfaces of the interface (dock, chips, meters, settings panel). The renderer
// bends the picture behind them in WebGL. The browser could do the same with
// backdrop-filter: url(), but then it has to copy and filter the page again for every
// surface in every frame, because the picture behind never stands still.

export const MAX_SURFACES = 12;
const surfaces = new Map();

// Rim width and bend strength in CSS pixels; the same numbers feed the CSS variant.
export function glassShape(w, h, { radius, bezel, strength, dense }) {
  const m = Math.min(w, h);
  const r = radius === 'pill' ? m / 2 : Math.max(0, Math.min(Number(radius) || 0, m / 2));
  const b = bezel ?? (dense ? 24 : Math.min(22, Math.max(9, Math.round(m * 0.28))));
  const s = strength ?? (dense ? 36 : Math.min(48, Math.max(18, Math.round(b * 2.15))));
  // Slight magnification of the whole surface, on top of the bend at the rim.
  const mag = dense ? 0.03 : 0.14 * Math.min(1, 100 / Math.max(1, m));
  return { r, bezel: b, strength: s, mag };
}

export function registerGlass(el, lens, opts) {
  // Everything that can fade the surface: its own box, its ancestors and the lens layer.
  const styles = [getComputedStyle(lens)];
  for (let n = el; n && n !== document.body; n = n.parentElement) styles.push(getComputedStyle(n));
  surfaces.set(el, { el, styles, opts, out: { x: 0, y: 0, w: 0, h: 0, alpha: 0, dense: opts.dense, shape: null } });
  return () => surfaces.delete(el);
}

const visible = [];

// Position and opacity of every surface on screen right now. Call it at the start of a
// frame, before anything writes to the page, so it does not force an extra layout.
export function readGlass() {
  visible.length = 0;
  const vw = window.innerWidth, vh = window.innerHeight;
  for (const s of surfaces.values()) {
    if (visible.length >= MAX_SURFACES) break;
    let alpha = 1;
    for (let i = 0; i < s.styles.length && alpha > 0; i++) alpha *= Number(s.styles[i].opacity);
    if (!(alpha > 0.004)) continue;
    const b = s.el.getBoundingClientRect();
    if (b.width < 8 || b.height < 8 || b.left >= vw || b.top >= vh || b.right <= 0 || b.bottom <= 0) continue;
    const o = s.out;
    if (!o.shape || o.w !== b.width || o.h !== b.height) o.shape = glassShape(b.width, b.height, s.opts);
    o.x = b.left; o.y = b.top; o.w = b.width; o.h = b.height; o.alpha = alpha;
    visible.push(o);
  }
  return visible;
}

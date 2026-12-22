import {
  VS, FS, PS, SMALL_FS, BLUR_FS, GLASS_FS,
  UNIFORMS, PRESENT_UNIFORMS, SMALL_UNIFORMS, BLUR_UNIFORMS, GLASS_UNIFORMS,
} from './shaders';

// The frosted copy for the settings panel: one texel per 8 CSS pixels, blurred by 16.
const SMALL_STEP = 8;
const FROST = 16;

// WebGL2 renderer: one pass draws the colour field into a texture (blended with the
// previous frame for trails), a second pass presents it with tone mapping and flash.
// Then the glass surfaces of the interface are drawn on top (see glassSurfaces.js).
export function createRenderer(canvas) {
  const gl = canvas.getContext('webgl2', {
    antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance',
  });
  if (!gl) return null;

  let prog, present, small, blur, glass, U = {}, PU = {}, SU = {}, BU = {}, GU = {};
  let frost = [];
  // Time the graphics card needs for the picture (without the interface), 0 = unknown.
  let timer = null, query = null, gpuTime = 0, timed = 0;
  let targets = [], cur = 0, halfFloat = false, lost = false;

  function compile(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  function link(fs) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, VS));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'a');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }
  function init() {
    halfFloat = !!gl.getExtension('EXT_color_buffer_float');
    prog = link(FS);
    present = link(PS);
    small = link(SMALL_FS);
    blur = link(BLUR_FS);
    glass = link(GLASS_FS);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    U = {};
    UNIFORMS.forEach((n) => { U[n] = gl.getUniformLocation(prog, n === 'uCol' ? 'uCol[0]' : n); });
    PU = locate(present, PRESENT_UNIFORMS);
    SU = locate(small, SMALL_UNIFORMS);
    BU = locate(blur, BLUR_UNIFORMS);
    GU = locate(glass, GLASS_UNIFORMS);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    targets = [];
    frost = [];
    timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    query = null;
    gpuTime = 0;
  }
  function locate(p, names) {
    return Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(p, n)]));
  }
  function makeTarget(w, h, half) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (half) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { tex, fb, w, h };
  }
  function freeTargets(list) {
    list.forEach((t) => { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb); });
  }
  function makeTargets(w, h) {
    const old = targets;
    targets = [makeTarget(w, h, halfFloat), makeTarget(w, h, halfFloat)];
    // Carry the last picture over, so the trails do not blink when the resolution changes.
    if (old.length) {
      const from = old[1 - cur], to = targets[1 - cur];
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from.fb);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to.fb);
      gl.blitFramebuffer(0, 0, from.w, from.h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.LINEAR);
    }
    freeTargets(old);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  // After a driver reset or standby the context comes back empty: rebuild everything.
  const onLost = (e) => { e.preventDefault(); lost = true; };
  const onRestored = () => { init(); lost = false; };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);
  init();

  // scale: fraction of the device pixels to render. The look is soft, so 0.6 is
  // indistinguishable from full resolution and four times cheaper.
  function resize(scale) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(2, Math.round(canvas.clientWidth * dpr * scale));
    const h = Math.max(2, Math.round(canvas.clientHeight * dpr * scale));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  }

  function render(p, surfaces = []) {
    if (lost || gl.isContextLost()) return;
    const W = canvas.width, H = canvas.height;
    if (!targets.length || targets[0].w !== W || targets[0].h !== H) makeTargets(W, H);
    const dst = targets[cur], src = targets[1 - cur];

    const timing = startTimer();
    gl.useProgram(prog);
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb);
    gl.viewport(0, 0, W, H);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, src.tex);
    gl.uniform1i(U.uPrev, 0);
    gl.uniform2f(U.uRes, W, H);
    gl.uniform1f(U.uTrail, p.trail);
    gl.uniform1f(U.uTrailUp, p.trailUp);
    gl.uniform1f(U.uFbZoom, p.fbZoom);
    gl.uniform1f(U.uFbRot, p.fbRot);
    gl.uniform1f(U.uT, p.flow);
    gl.uniform1f(U.uZoom, p.zoom);
    gl.uniform1f(U.uWarp, p.warp);
    gl.uniform1f(U.uSharp, p.sharp);
    gl.uniform1f(U.uGlass, p.glass);
    gl.uniform1f(U.uShimmer, p.shimmer);
    gl.uniform4f(U.uGlint, p.glintId, p.glintAge, p.glintPrevId, p.glintPrevAge);
    gl.uniform1f(U.uGlintAmt, p.glintAmt);
    gl.uniform1f(U.uTwinkle, p.twinkle);
    gl.uniform1f(U.uDepth, p.depth);
    gl.uniform1f(U.uHue, p.hue);
    gl.uniform1f(U.uRipAge, p.ripAge);
    gl.uniform1f(U.uRipAmp, p.ripAmp);
    gl.uniform1f(U.uSat, p.sat);
    gl.uniform1f(U.uStyle, p.style);
    gl.uniform1f(U.uSize, p.size);
    gl.uniform1f(U.uCount, p.count);
    gl.uniform3fv(U.uBg, p.bg);
    gl.uniform1f(U.uSym, p.sym);
    gl.uniform1f(U.uSymN, p.symN);
    gl.uniform1f(U.uSymRot, p.symRot);
    gl.uniform3fv(U.uCol, p.colors);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.useProgram(present);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.bindTexture(gl.TEXTURE_2D, dst.tex);
    setTone(PU, p, W, H);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (timing) gl.endQuery(timer.TIME_ELAPSED_EXT);
    if (surfaces.length) drawGlass(p, surfaces, dst, W, H);
    cur = 1 - cur;
  }

  function setTone(u, p, W, H) {
    gl.uniform1i(u.uImg, 0);
    gl.uniform2f(u.uRes, W, H);
    gl.uniform1f(u.uBright, p.bright);
    gl.uniform1f(u.uFlash, p.flash);
    gl.uniform1f(u.uVignette, p.vignette);
    gl.uniform3fv(u.uFlashCol, p.flashCol);
  }

  // One measurement at a time, a few per second.
  function startTimer() {
    if (!timer) return false;
    if (query) {
      if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) return false;
      if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) {
        const t = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e9;
        gpuTime = gpuTime > 0 ? gpuTime * 0.7 + t * 0.3 : t;
      }
      gl.deleteQuery(query);
      query = null;
    }
    const now = performance.now();
    if (now - timed < 100) return false;
    timed = now;
    query = gl.createQuery();
    gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
    return true;
  }

  // surfaces: [{ x, y, w, h, alpha, dense, shape }] in CSS pixels, from readGlass().
  function drawGlass(p, surfaces, img, W, H) {
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    if (surfaces.some((s) => s.dense)) drawFrost(p, img, cw, ch);
    gl.useProgram(glass);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    if (frost.length) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, frost[0].tex);
      gl.activeTexture(gl.TEXTURE0);
    }
    gl.bindTexture(gl.TEXTURE_2D, img.tex);
    setTone(GU, p, W, H);
    gl.uniform1i(GU.uBlur, 1);
    gl.uniform2f(GU.uCss, cw, ch);
    gl.enable(gl.BLEND);
    gl.enable(gl.SCISSOR_TEST);
    for (const s of surfaces) {
      const kx = W / cw, ky = H / ch;
      const x0 = Math.floor(s.x * kx) - 1, y0 = Math.floor((ch - s.y - s.h) * ky) - 1;
      gl.scissor(x0, y0, Math.ceil(s.w * kx) + 3, Math.ceil(s.h * ky) + 3);
      gl.uniform4f(GU.uRect, s.x + s.w / 2, ch - s.y - s.h / 2, s.w / 2, s.h / 2);
      gl.uniform4f(GU.uShape, s.shape.r, s.shape.bezel, s.shape.strength, s.shape.mag);
      gl.uniform1f(GU.uAlpha, s.alpha);
      gl.uniform1f(GU.uDense, s.dense ? 1 : 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
  }

  function drawFrost(p, img, cw, ch) {
    const w = Math.max(2, Math.ceil(cw / SMALL_STEP)), h = Math.max(2, Math.ceil(ch / SMALL_STEP));
    if (!frost.length || frost[0].w !== w || frost[0].h !== h) {
      freeTargets(frost);
      frost = [makeTarget(w, h, false), makeTarget(w, h, false)];
    }
    gl.viewport(0, 0, w, h);
    gl.useProgram(small);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frost[0].fb);
    gl.bindTexture(gl.TEXTURE_2D, img.tex);
    setTone(SU, p, img.w, img.h);
    gl.uniform2f(SU.uSmall, w, h);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.useProgram(blur);
    gl.uniform1i(BU.uImg, 0);
    gl.uniform2f(BU.uSmall, w, h);
    gl.uniform1f(BU.uSigma, FROST / SMALL_STEP);
    for (let i = 0; i < 2; i++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, frost[1 - i].fb);
      gl.bindTexture(gl.TEXTURE_2D, frost[i].tex);
      gl.uniform2f(BU.uDir, i ? 0 : 1, i);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  function destroy() {
    canvas.removeEventListener('webglcontextlost', onLost);
    canvas.removeEventListener('webglcontextrestored', onRestored);
    freeTargets(targets);
    freeTargets(frost);
    targets = [];
    frost = [];
    if (query) gl.deleteQuery(query);
    [prog, present, small, blur, glass].forEach((x) => gl.deleteProgram(x));
  }

  return { render, resize, destroy, isLost: () => lost, gpuTime: () => gpuTime };
}

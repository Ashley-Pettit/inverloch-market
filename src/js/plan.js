// Draws the site map (photo plus stall bays) on a 2D canvas. Used by the map
// view, the AR mini-map, the share card and the ground of the 3D view.

export const C = {
  turf: '#2f5d33', turfDark: '#001f5c', brand: '#00338d', paint: '#ffffff', marker: '#ffd21f', ink: '#10201a', sea: '#0f6e8c', you: '#1976ff',
};
export const TEXT = '"Plus Jakarta Sans", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
export const STENCIL = TEXT;   // headline numerals use the same family at weight 800

let photoPromise = null;
export function loadPhoto(model) {
  if (!model.site.photo) return Promise.resolve(null);
  if (!photoPromise) {
    photoPromise = new Promise((res) => {
      const im = new Image();
      im.onload = () => res(im); im.onerror = () => res(null);
      im.src = `${model.site.photo.src}?v=${encodeURIComponent(document.documentElement.dataset.version || 'dev')}`;
    });
  }
  return photoPromise;
}

// view = { s: pixels per metre, ox, oy }  ->  x = ox + u*s, y = oy - v*s
export function fitView(b, w, h, pad = 0) {
  const s = Math.min((w - 2 * pad) / (b.u1 - b.u0), (h - 2 * pad) / (b.v1 - b.v0));
  return { s, ox: (w - (b.u1 - b.u0) * s) / 2 - b.u0 * s, oy: (h + (b.v1 - b.v0) * s) / 2 + b.v0 * s };
}

export function drawPlan(ctx, model, view, o = {}) {
  const { s, ox, oy } = view;
  const X = (u) => ox + u * s, Y = (v) => oy - v * s;
  const b = model.bounds;
  if (o.bg !== false) { ctx.fillStyle = o.bg || C.turf; ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height); }
  if (o.group) ctx.filter = 'saturate(.7) brightness(.8)';
  if (o.photo) {
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(o.photo, X(b.u0), Y(b.v1), (b.u1 - b.u0) * s, (b.v1 - b.v0) * s);
  } else {
    ctx.fillStyle = C.turf; ctx.fillRect(X(b.u0), Y(b.v1), (b.u1 - b.u0) * s, (b.v1 - b.v0) * s);
  }
  ctx.filter = 'none';
  const target = o.target || null;
  const near = new Set(target ? Object.values(target.nb).filter(Boolean).map((x) => x.id) : []);
  const poly = (st) => { ctx.beginPath(); st.corners.forEach(([u, v], i) => (i ? ctx.lineTo(X(u), Y(v)) : ctx.moveTo(X(u), Y(v)))); ctx.closePath(); };
  const lw = Math.max(1, s * 0.09);

  for (const st of model.stalls) {
    if (st === target) continue;
    poly(st);
    if (o.group) { ctx.fillStyle = o.group.has(st.id) ? C.marker : 'rgba(0,31,92,.55)'; ctx.fill(); if (o.group.has(st.id)) { ctx.lineWidth = 2.5; ctx.strokeStyle = C.marker; ctx.stroke(); } continue; }
    ctx.fillStyle = near.has(st.id) ? 'rgba(15,110,140,.86)' : 'rgba(0,31,92,.66)'; ctx.fill();
    ctx.lineWidth = lw; ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.stroke();
  }
  if (target) {
    poly(target); ctx.fillStyle = C.marker; ctx.fill();
    ctx.lineWidth = lw * 1.6; ctx.strokeStyle = C.ink; ctx.stroke();
    // front edge, where the painted line is
    ctx.beginPath(); ctx.moveTo(X(target.corners[0][0]), Y(target.corners[0][1])); ctx.lineTo(X(target.corners[1][0]), Y(target.corners[1][1]));
    ctx.lineWidth = lw * 3; ctx.strokeStyle = '#fff'; ctx.stroke();
  }
  if (o.labels !== false) {
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const st of model.stalls) {
      const px = Math.min(st.w, st.d) * s * 0.5;
      if (px < 7 && st !== target) continue;
      ctx.font = `800 ${Math.max(px, 9)}px ${STENCIL}`;
      ctx.fillStyle = st === target ? C.ink : '#fff';
      ctx.fillText(st.id, X(st.u), Y(st.v) + px * 0.06);
    }
  }
  if (o.landmarks !== false && s > 2.2) {
    ctx.font = `700 ${Math.max(11, Math.min(15, s * 1.6))}px ${TEXT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const lm of model.site.landmarks || []) {
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.strokeText(lm.label, X(lm.u), Y(lm.v));
      ctx.fillStyle = '#fff'; ctx.fillText(lm.label, X(lm.u), Y(lm.v));
    }
  }
  if (o.link) {
    const [a, b] = o.link; ctx.save(); ctx.lineCap = 'round';
    ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(15,27,51,.55)'; ctx.beginPath(); ctx.moveTo(X(a.u), Y(a.v)); ctx.lineTo(X(b.u), Y(b.v)); ctx.stroke();
    ctx.setLineDash([9, 8]); ctx.lineWidth = 3; ctx.strokeStyle = C.marker; ctx.stroke(); ctx.restore();
  }
  for (const p of o.pins || []) {
    ctx.beginPath(); ctx.arc(X(p.u), Y(p.v), p.r || 7, 0, 7); ctx.fillStyle = p.fill || '#fff'; ctx.fill();
    ctx.lineWidth = 2.5; ctx.strokeStyle = p.stroke || C.ink; ctx.stroke();
    if (p.text) { ctx.font = `700 11px ${TEXT}`; ctx.fillStyle = p.ink || C.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(p.text, X(p.u), Y(p.v) + 0.5); }
  }
  if (o.user) {
    const { u, v, acc, heading } = o.user, x = X(u), y = Y(v);
    if (acc) { ctx.beginPath(); ctx.arc(x, y, Math.max(acc * s, 8), 0, 7); ctx.fillStyle = 'rgba(25,118,255,.16)'; ctx.fill(); }
    if (heading != null) {
      const a = (heading - 90) * Math.PI / 180;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, 30, a - 0.5, a + 0.5); ctx.closePath(); ctx.fillStyle = 'rgba(25,118,255,.45)'; ctx.fill();
    }
    ctx.beginPath(); ctx.arc(x, y, 7, 0, 7); ctx.fillStyle = C.you; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.stroke();
  }
}

// Pan and zoom map on a canvas element.
//
// The photo always covers the whole canvas: drags past an edge stretch a little and spring back,
// a flick coasts to a stop, and pinching can't shrink the photo smaller than the canvas.
// On maps inside the page, an up or down swipe scrolls the page; sideways or two-finger drags move the map.
// Maps opened with { grab: true } take every gesture.
const MAX_S = 60;
const reduced = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export class MapView {
  constructor(canvas, model, opts = {}) {
    Object.assign(this, { canvas, model, opts, view: null, photo: null, extra: {}, onTap: null, locked: !!opts.locked });
    this.vel = [0, 0]; this.tween = null; this.raf = 0; this.dragging = false; this.focus = null; this.hinted = 0;
    this.ctx = canvas.getContext('2d');
    if (opts.controls && canvas.parentNode) this.addControls();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    loadPhoto(model).then((p) => { this.photo = p; this.requestDraw(); });
    if (!this.locked) this.bindGestures();
    this.resize();
    (window.__maps = window.__maps || []).push(this);
  }
  addControls() {
    const wrap = document.createElement('div');
    wrap.className = `map-wrap ${this.opts.wrapClass || ''}`;
    this.canvas.parentNode.insertBefore(wrap, this.canvas); wrap.appendChild(this.canvas);
    wrap.insertAdjacentHTML('beforeend', '<div class="map-zoom"><button type="button" aria-label="Zoom in">+</button><button type="button" aria-label="Zoom out">&minus;</button></div><div class="map-hint" aria-hidden="true">Use two fingers to move the map</div>');
    const [zin, zout] = wrap.querySelectorAll('.map-zoom button');
    zin.addEventListener('click', () => this.zoomBy(1.8));
    zout.addEventListener('click', () => this.zoomBy(1 / 1.8));
    this.wrap = wrap; this.hint = wrap.querySelector('.map-hint');
  }

  // ----- geometry
  minScale() { const b = this.model.bounds; return Math.max(this.w / (b.u1 - b.u0), this.h / (b.v1 - b.v0)); }
  limits(s = this.view.s) {
    const b = this.model.bounds, pw = (b.u1 - b.u0) * s, ph = (b.v1 - b.v0) * s;
    const cx = (this.w - pw) / 2 - b.u0 * s, cy = (this.h + ph) / 2 + b.v0 * s;
    return { x: pw >= this.w ? [this.w - b.u1 * s, -b.u0 * s] : [cx, cx], y: ph >= this.h ? [this.h + b.v0 * s, b.v1 * s] : [cy, cy] };
  }
  // the nearest view that keeps the photo covering the canvas, holding the same centre point
  clampTarget(v) {
    const s = Math.min(MAX_S, Math.max(this.minScale(), v.s));
    const cu = (this.w / 2 - v.ox) / v.s, cv = (v.oy - this.h / 2) / v.s, L = this.limits(s);
    return { s, ox: Math.min(L.x[1], Math.max(L.x[0], this.w / 2 - cu * s)), oy: Math.min(L.y[1], Math.max(L.y[0], this.h / 2 + cv * s)) };
  }
  toSite(x, y) { return [(x - this.view.ox) / this.view.s, (this.view.oy - y) / this.view.s]; }
  stallAt(u, v) {
    return this.model.stalls.find((st) => {
      const du = u - st.u, dv = v - st.v;
      return Math.abs(du * st.r[0] + dv * st.r[1]) <= st.w / 2 && Math.abs(du * st.f[0] + dv * st.f[1]) <= st.d / 2;
    }) || null;
  }

  // ----- moving the view
  fit(b, pad = 10, animate = false) {
    this.pendingFit = b; this.pendingPad = pad;
    if (!this.w) return;
    this.go(this.clampTarget(fitView(b, this.w, this.h - (this.opts.insetBottom || 0), pad)), animate);
  }
  centreOn(u, v, s, animate = false) {
    if (!this.w) return;
    this.pendingFit = null;
    this.go(this.clampTarget({ s, ox: this.w / 2 - u * s, oy: this.h / 2 + v * s }), animate);
  }
  zoomBy(k) {
    if (!this.view) return;
    this.pendingFit = null;
    const v = this.view, x = this.w / 2, y = this.h / 2;
    this.go(this.clampTarget({ s: v.s * k, ox: x - (x - v.ox) * k, oy: y - (y - v.oy) * k }), true);
  }
  go(target, animate) {
    this.tween = null; this.vel = [0, 0];
    if (animate && this.view && !reduced()) this.tween = { from: { ...this.view }, to: target, t0: performance.now(), ms: 320 };
    else this.view = target;
    this.requestDraw();
  }
  panBy(dx, dy) {
    const v = this.view, L = this.limits();
    const give = (val, lim, d) => {
      const over = val < lim[0] ? lim[0] - val : val > lim[1] ? val - lim[1] : 0;
      const outward = (d < 0 && val + d < lim[0]) || (d > 0 && val + d > lim[1]);
      return outward ? d * 0.5 / (1 + over / 40) : d;          // past the edge the map stretches, it doesn't slide
    };
    v.ox += give(v.ox, L.x, dx); v.oy += give(v.oy, L.y, dy);
  }
  zoomRaw(x, y, k) { const v = this.view; v.ox = x - (x - v.ox) * k; v.oy = y - (y - v.oy) * k; v.s *= k; }
  pinch(x, y, k) {
    const s = this.view.s;
    if (k < 1 && s < this.minScale()) k = 1 - (1 - k) * 0.3;
    if (k > 1 && s > MAX_S) k = 1 + (k - 1) * 0.3;
    this.zoomRaw(x, y, k); this.focus = [x, y];
  }

  // ----- animation: tweens, flick momentum and spring-back at the edges
  requestDraw() {
    if (this.raf) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame((t) => this.tick(t));
  }
  stopMotion() { this.tween = null; this.vel = [0, 0]; }
  tick(t) {
    this.raf = 0;
    if (!this.view || !this.w) return;
    const dt = Math.max(1, Math.min(48, t - this.last)); this.last = t;
    let more = false;
    if (this.tween) {
      const { from, to, t0, ms } = this.tween, k = Math.min(1, (t - t0) / ms), e = 1 - (1 - k) ** 3, W = this.w / 2, H = this.h / 2;
      const c0 = [(W - from.ox) / from.s, (from.oy - H) / from.s], c1 = [(W - to.ox) / to.s, (to.oy - H) / to.s];
      const s = from.s * (to.s / from.s) ** e, cu = c0[0] + (c1[0] - c0[0]) * e, cv = c0[1] + (c1[1] - c0[1]) * e;
      this.view = k < 1 ? { s, ox: W - cu * s, oy: H + cv * s } : { ...to };
      if (k < 1) more = true; else this.tween = null;
    } else if (!this.dragging) more = this.settle(dt);
    this.paint();
    if (more) { this.raf = requestAnimationFrame((tt) => this.tick(tt)); }
  }
  settle(dt) {
    const v = this.view; let more = false;
    const minS = this.minScale(), goal = Math.min(MAX_S, Math.max(minS, v.s));
    if (Math.abs(goal - v.s) > goal * 0.0005) {
      const f = this.focus || [this.w / 2, this.h / 2];
      const s2 = Math.abs(goal - v.s) < goal * 0.004 ? goal : v.s + (goal - v.s) * (1 - Math.exp(-dt / 70));
      this.zoomRaw(f[0], f[1], s2 / v.s); more = true;
    }
    const L = this.limits();
    ['ox', 'oy'].forEach((ax, i) => {
      const lim = i ? L.y : L.x;
      if (this.vel[i]) v[ax] += this.vel[i] * dt;
      const back = v[ax] < lim[0] ? lim[0] - v[ax] : v[ax] > lim[1] ? lim[1] - v[ax] : 0;
      this.vel[i] *= Math.exp(-dt / (back ? 36 : 330));
      if (Math.abs(this.vel[i]) < 0.015) this.vel[i] = 0;
      if (back && !this.vel[i]) v[ax] += Math.abs(back) < 0.5 ? back : back * (1 - Math.exp(-dt / 85));
      if (this.vel[i] || Math.abs(back) >= 0.5) more = true;
    });
    return more;
  }

  // ----- drawing
  resize() {
    const r = this.canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5), ow = this.w, oh = this.h;
    this.w = r.width; this.h = r.height; this.dpr = dpr;
    this.canvas.width = Math.round(r.width * dpr); this.canvas.height = Math.round(r.height * dpr);
    if (this.pendingFit || !this.view) this.fit(this.pendingFit || this.model.bounds, this.pendingFit ? this.pendingPad : 0);
    else { const v = this.view; v.ox += (this.w - ow) / 2; v.oy += (this.h - oh) / 2; this.view = this.clampTarget(v); }
    this.paint();
  }
  set(extra) { Object.assign(this.extra, extra); this.requestDraw(); }
  draw() { this.requestDraw(); }
  paint() {
    if (!this.view || !this.canvas.width) return;
    const c = this.ctx;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.fillStyle = C.turf; c.fillRect(0, 0, this.w, this.h);
    drawPlan(c, this.model, this.view, { photo: this.photo, bg: false, ...this.extra });
  }
  showHint() {
    if (!this.hint || this.hinted) return;
    const L = this.limits(); if (L.y[1] - L.y[0] < 2) return;       // nothing to move up or down anyway
    this.hinted = 1; this.hint.classList.add('on'); setTimeout(() => this.hint && this.hint.classList.remove('on'), 1600);
  }

  // ----- gestures
  bindGestures() {
    const el = this.canvas, grab = !!this.opts.grab;
    el.style.touchAction = grab ? 'none' : 'pan-y';
    el.addEventListener('gesturestart', (e) => e.preventDefault());   // stop iOS zooming the page on a pinch
    const pos = (p) => { const r = el.getBoundingClientRect(); return [p.clientX - r.left, p.clientY - r.top]; };
    let mode = null, start = null, last = null, moved = 0, t0 = 0, pinched = false, samples = [], pinchD = 0, pinchC = null, mouse = null;
    const sample = (p) => { const now = performance.now(); samples.push([now, p[0], p[1]]); while (samples.length > 2 && now - samples[0][0] > 80) samples.shift(); };
    const begin = () => { this.stopMotion(); this.dragging = true; this.pendingFit = null; this.focus = null; };
    const release = () => {
      this.dragging = false;
      const z = samples[samples.length - 1], a = samples[0];
      if (samples.length > 1 && z[0] - a[0] > 0 && performance.now() - z[0] < 70) {
        this.vel = [(z[1] - a[1]) / (z[0] - a[0]), (z[2] - a[2]) / (z[0] - a[0])];
        const sp = Math.hypot(...this.vel); if (sp > 3) this.vel = this.vel.map((q) => q * 3 / sp);
      }
      samples = []; this.requestDraw();
    };
    const tap = (p) => { if (this.onTap && this.view) { const [u, v] = this.toSite(...p); this.onTap(u, v, this.stallAt(u, v)); } };

    el.addEventListener('touchstart', (e) => {
      const ts = e.touches;
      if (ts.length === 1) {
        mode = grab ? 'pan' : null; start = last = pos(ts[0]); moved = 0; t0 = performance.now(); pinched = false; samples = []; sample(start);
        if (grab) begin(); else { this.stopMotion(); this.requestDraw(); }
      } else if (ts.length === 2) {
        e.preventDefault(); begin(); mode = 'pinch'; pinched = true; samples = [];
        const a = pos(ts[0]), b = pos(ts[1]); pinchD = Math.hypot(a[0] - b[0], a[1] - b[1]); pinchC = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      }
    }, { passive: false });
    el.addEventListener('touchmove', (e) => {
      if (!this.view || mode === 'page') return;
      const ts = e.touches;
      if (mode === 'pinch') {
        if (ts.length < 2) return;
        e.preventDefault();
        const a = pos(ts[0]), b = pos(ts[1]), d = Math.hypot(a[0] - b[0], a[1] - b[1]), c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        this.panBy(c[0] - pinchC[0], c[1] - pinchC[1]);
        if (pinchD > 0) this.pinch(c[0], c[1], d / pinchD);
        pinchD = d; pinchC = c; sample(c); this.requestDraw(); return;
      }
      if (ts.length !== 1) return;
      const p = pos(ts[0]);
      if (!mode) {                                                    // page maps: the first real move decides
        const dx = p[0] - start[0], dy = p[1] - start[1];
        if (Math.hypot(dx, dy) < 7) return;
        if (Math.abs(dy) > Math.abs(dx)) { mode = 'page'; this.showHint(); return; }
        mode = 'pan'; begin();
      }
      e.preventDefault();
      moved += Math.hypot(p[0] - last[0], p[1] - last[1]);
      this.panBy(p[0] - last[0], p[1] - last[1]); last = p; sample(p); this.requestDraw();
    }, { passive: false });
    const end = (e) => {
      const ts = e.touches;
      if (mode === 'pinch' && ts.length === 1) { mode = 'pan'; last = pos(ts[0]); samples = []; sample(last); return; }   // keep moving with the finger left
      if (ts.length) return;
      const isTap = e.type === 'touchend' && mode !== 'page' && !pinched && moved < 8 && performance.now() - t0 < 600;
      if (this.dragging) release();
      if (isTap) { if (e.cancelable) e.preventDefault(); tap(start); }
      mode = null;
    };
    el.addEventListener('touchend', end, { passive: false });
    el.addEventListener('touchcancel', end);

    // mouse and pen
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch' || e.button !== 0) return;
      el.setPointerCapture(e.pointerId); begin(); const p = pos(e);
      mouse = { start: p, last: p, moved: 0 }; samples = []; sample(p);
    });
    el.addEventListener('pointermove', (e) => {
      if (!mouse || e.pointerType === 'touch') return;
      const p = pos(e); mouse.moved += Math.hypot(p[0] - mouse.last[0], p[1] - mouse.last[1]);
      this.panBy(p[0] - mouse.last[0], p[1] - mouse.last[1]); mouse.last = p; sample(p); this.requestDraw();
    });
    const mup = (e) => { if (!mouse || e.pointerType === 'touch') return; const m = mouse; mouse = null; release(); if (e.type === 'pointerup' && m.moved < 6) tap(m.start); };
    el.addEventListener('pointerup', mup); el.addEventListener('pointercancel', mup);
    el.addEventListener('wheel', (e) => {
      if (!grab && !e.ctrlKey && !e.metaKey) return;                  // let the page scroll; a trackpad pinch arrives with ctrlKey
      e.preventDefault(); this.stopMotion(); this.pendingFit = null;
      const [x, y] = pos(e); this.zoomRaw(x, y, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
      this.view = this.clampTarget(this.view); this.requestDraw();
    }, { passive: false });
  }
  destroy() {
    this.ro.disconnect(); if (this.raf) cancelAnimationFrame(this.raf); this.raf = 0;
    if (window.__maps) window.__maps = window.__maps.filter((m) => m !== this);
  }
}

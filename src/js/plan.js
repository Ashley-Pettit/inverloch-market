// Draws the site map (photo plus stall bays) on a 2D canvas. Used by the map
// view, the AR mini-map, the share card and the ground of the 3D view.

export const C = {
  turf: '#2f5d33', turfDark: '#12331f', paint: '#ffffff', marker: '#ffd21f', ink: '#10201a', sea: '#0f6e8c', you: '#1976ff',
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
    if (o.group) { ctx.fillStyle = o.group.has(st.id) ? C.marker : 'rgba(18,51,31,.5)'; ctx.fill(); if (o.group.has(st.id)) { ctx.lineWidth = 2.5; ctx.strokeStyle = C.marker; ctx.stroke(); } continue; }
    ctx.fillStyle = near.has(st.id) ? 'rgba(15,110,140,.86)' : 'rgba(18,51,31,.62)'; ctx.fill();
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
export class MapView {
  constructor(canvas, model, opts = {}) {
    Object.assign(this, { canvas, model, opts, view: null, photo: null, extra: {}, onTap: null, locked: !!opts.locked });
    this.ctx = canvas.getContext('2d');
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    loadPhoto(model).then((p) => { this.photo = p; this.draw(); });
    this.bindGestures();
    this.resize();
  }
  resize() {
    const r = this.canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.w = r.width; this.h = r.height;
    this.canvas.width = Math.round(r.width * dpr); this.canvas.height = Math.round(r.height * dpr); this.dpr = dpr;
    if (this.pendingFit || !this.view) this.fit(this.pendingFit || this.model.bounds, this.pendingPad);
    this.draw();
  }
  fit(b, pad = 10) {
    this.pendingFit = b; this.pendingPad = pad;
    if (!this.w) return;
    this.view = fitView(b, this.w, this.h - (this.opts.insetBottom || 0), pad); this.draw();
  }
  centreOn(u, v, s) {
    if (!this.w) return;
    this.pendingFit = null;
    this.view = { s, ox: this.w / 2 - u * s, oy: this.h / 2 + v * s }; this.draw();
  }
  set(extra) { Object.assign(this.extra, extra); this.draw(); }
  // keep the photo covering the whole canvas, so there's never a blank strip past its edge
  clampView() {
    if (!this.opts.clamp || !this.view) return;
    const v = this.view, b = this.model.bounds, pw = (b.u1 - b.u0) * v.s, ph = (b.v1 - b.v0) * v.s;
    v.ox = pw >= this.w ? Math.min(-b.u0 * v.s, Math.max(this.w - b.u1 * v.s, v.ox)) : (this.w - pw) / 2 - b.u0 * v.s;
    v.oy = ph >= this.h ? Math.min(b.v1 * v.s, Math.max(this.h + b.v0 * v.s, v.oy)) : (this.h + ph) / 2 + b.v0 * v.s;
  }
  draw() {
    if (!this.view || !this.canvas.width) return;
    this.clampView();
    const c = this.ctx;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, this.w, this.h);
    c.fillStyle = C.turf; c.fillRect(0, 0, this.w, this.h);
    drawPlan(c, this.model, this.view, { photo: this.photo, bg: false, ...this.extra });
  }
  toSite(x, y) { return [(x - this.view.ox) / this.view.s, (this.view.oy - y) / this.view.s]; }
  stallAt(u, v) {
    return this.model.stalls.find((st) => {
      const du = u - st.u, dv = v - st.v;
      return Math.abs(du * st.r[0] + dv * st.r[1]) <= st.w / 2 && Math.abs(du * st.f[0] + dv * st.f[1]) <= st.d / 2;
    }) || null;
  }
  bindGestures() {
    const el = this.canvas, pts = new Map();
    let moved = 0, start = null;
    el.style.touchAction = this.opts.grab ? 'none' : 'pan-y';
    const pos = (e) => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    el.addEventListener('pointerdown', (e) => { el.setPointerCapture(e.pointerId); pts.set(e.pointerId, pos(e)); moved = 0; start = pos(e); });
    el.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId) || !this.view) return;
      const p = pos(e), prev = pts.get(e.pointerId);
      if (this.locked) { pts.set(e.pointerId, p); moved += Math.hypot(p[0] - prev[0], p[1] - prev[1]); return; }
      if (pts.size === 1 && this.opts.clamp && this.view.s * (this.model.bounds.u1 - this.model.bounds.u0) <= this.w + 1) { pts.set(e.pointerId, p); moved += Math.hypot(p[0] - prev[0], p[1] - prev[1]); return; }
      if (pts.size === 1) {
        this.view.ox += p[0] - prev[0]; this.view.oy += p[1] - prev[1]; moved += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
      } else if (pts.size === 2) {
        const other = [...pts.entries()].find(([id]) => id !== e.pointerId)[1];
        const d0 = Math.hypot(prev[0] - other[0], prev[1] - other[1]), d1 = Math.hypot(p[0] - other[0], p[1] - other[1]);
        if (d0 > 0) this.zoomAt((p[0] + other[0]) / 2, (p[1] + other[1]) / 2, d1 / d0);
        moved += 10;
      }
      pts.set(e.pointerId, p); this.pendingFit = null; this.draw();
    });
    const up = (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      if (moved < 8 && start && this.onTap && this.view) { const [u, v] = this.toSite(...start); this.onTap(u, v, this.stallAt(u, v)); }
    };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', (e) => pts.delete(e.pointerId));
    el.addEventListener('wheel', (e) => { if (this.locked) return; e.preventDefault(); const [x, y] = pos(e); this.zoomAt(x, y, Math.exp(-e.deltaY * 0.0015)); this.draw(); }, { passive: false });
  }
  zoomAt(x, y, k) {
    const v = this.view, b = this.model.bounds, floor = this.opts.clamp ? Math.max(this.w / (b.u1 - b.u0), this.h / (b.v1 - b.v0)) * 0.999 : 1.5;
    const s2 = Math.min(60, Math.max(floor, v.s * k)); k = s2 / v.s;
    v.ox = x - (x - v.ox) * k; v.oy = y - (y - v.oy) * k; v.s = s2; this.pendingFit = null;
  }
  destroy() { this.ro.disconnect(); }
}

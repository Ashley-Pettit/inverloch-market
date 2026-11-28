// Market model: turns market.json into stalls with geometry, in two frames.
//
//   Site frame  (u, v)  metres on the site map: u to the right, v up the page.
//   World frame (e, n)  metres east and north of the geo anchor.
//
// geo.bearing is the compass bearing of map-up, so the whole layout can be
// swung or shifted on site by changing three numbers (lat, lon, bearing).

export const DEG = Math.PI / 180;
export const norm360 = (a) => ((a % 360) + 360) % 360;
export const norm180 = (a) => { a = norm360(a); return a > 180 ? a - 360 : a; };
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export function makeGeo(lat0, lon0) {
  const p = lat0 * DEG;
  const mLat = 111132.92 - 559.82 * Math.cos(2 * p) + 1.175 * Math.cos(4 * p) - 0.0023 * Math.cos(6 * p);
  const mLon = 111412.84 * Math.cos(p) - 93.5 * Math.cos(3 * p) + 0.118 * Math.cos(5 * p);
  return {
    toEN: (lat, lon) => [(lon - lon0) * mLon, (lat - lat0) * mLat],
    toLL: (e, n) => [lat0 + n / mLat, lon0 + e / mLon],
  };
}

export function buildModel(data, geoOverride) {
  const g = { ...data.geo, ...(geoOverride || {}) };
  const B = (g.bearing || 0) * DEG;
  const cB = Math.cos(B), sB = Math.sin(B);
  const aU = g.anchorU || 0, aV = g.anchorV || 0;

  const toEN = (u, v) => { u -= aU; v -= aV; return [u * cB + v * sB, -u * sB + v * cB]; };
  const fromEN = (e, n) => [e * cB - n * sB + aU, e * sB + n * cB + aV];

  const stalls = data.stalls.map((s) => {
    const f = (s.face || 0) * DEG;
    const fx = Math.sin(f), fy = Math.cos(f);      // front normal, site frame
    const rx = Math.cos(f), ry = -Math.sin(f);     // stallholder's right, facing customers
    const hw = s.w / 2, hd = s.d / 2;
    const c = (a, b) => [s.u + rx * a + fx * b, s.v + ry * a + fy * b];
    return {
      ...s,
      id: String(s.id),
      f: [fx, fy], r: [rx, ry],
      corners: [c(-hw, hd), c(hw, hd), c(hw, -hd), c(-hw, -hd)], // front-left, front-right, back-right, back-left
      front: c(0, hd),
      bearing: norm360((s.face || 0) + (g.bearing || 0)),       // compass bearing the front faces
    };
  });
  const byId = new Map(stalls.map((s) => [s.id, s]));

  // Neighbours from the stallholder's point of view (standing in the stall, facing customers).
  for (const s of stalls) {
    const rel = (o) => {
      const du = o.u - s.u, dv = o.v - s.v;
      return [du * s.r[0] + dv * s.r[1], du * s.f[0] + dv * s.f[1]];
    };
    let left = null, right = null;
    for (const o of stalls) {
      if (o === s) continue;
      const [a, b] = rel(o);
      const gap = Math.hypot(a, b) - (s.w + o.w) / 2;
      if (gap > 2.6 || Math.abs(b) > Math.abs(a)) continue;      // must be beside, not in front or behind
      if (a > 0 && (!right || Math.hypot(...rel(right)) > Math.hypot(a, b))) right = o;
      if (a < 0 && (!left || Math.hypot(...rel(left)) > Math.hypot(a, b))) left = o;
    }
    s.nb = { left, right };
  }

  const b = data.site.bounds;
  return {
    data, market: data.market, geoCfg: g, geo: makeGeo(g.lat, g.lon),
    site: data.site, bounds: { u0: b[0], v0: b[1], u1: b[2], v1: b[3] },
    stalls, byId, toEN, fromEN,
    centreEN: toEN((b[0] + b[2]) / 2, (b[1] + b[3]) / 2),
    surveyed: !!g.surveyed,
  };
}

export const stallTitle = (s) => (s.name ? s.name : `Site ${s.id}`);
export const sizeText = (s) => {
  const r = (x) => { const q = Math.round(x * 2) / 2; return Number.isInteger(q) ? String(q) : q.toFixed(1); };
  return `${r(s.w)} m wide, ${r(s.d)} m deep`;
};

// Market days, each with its own hours and set-up time. Sunday markets run 8am to 1pm,
// or 9am to 1pm from May to August; set-up opens at 6am, or 7am from May to August.
export function marketDays(market) {
  return (market.dates || []).map((x) => {
    const o = typeof x === 'string' ? { date: x } : x;
    const [y, m, d] = o.date.split('-').map(Number);
    const winter = m >= 5 && m <= 8;
    return { date: new Date(y, m - 1, d), label: o.label || '', hours: o.hours || (winter ? '9am to 1pm' : '8am to 1pm'), setup: o.hours ? (o.setup || '') : (o.setup || (winter ? '7am' : '6am')) };
  });
}
export function nextMarket(market, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return marketDays(market).find((x) => x.date >= today) || null;
}
// "today", "tomorrow", or the date written out
export function dayWord(dt, now = new Date(), long = true) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diff = Math.round((dt - today) / 86400000);
  if (diff === 0) return 'today';
  if (diff === 1) return 'tomorrow';
  return dt.toLocaleDateString('en-AU', long ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric', month: 'short' });
}

export function nextMarketDate(market, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const n = nextMarket(market, now);
  return n && n.date >= today ? n.date : null;
}
export const formatDate = (dt) => (dt ? dt.toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' }) : '');

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Bounds of a stall plus its neighbours, for framing the map.
export function neighbourhoodBounds(s, pad = 6) {
  const pts = [...s.corners];
  for (const o of Object.values(s.nb)) if (o) pts.push(...o.corners);
  let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
  for (const [u, v] of pts) { u0 = Math.min(u0, u); v0 = Math.min(v0, v); u1 = Math.max(u1, u); v1 = Math.max(v1, v); }
  return { u0: u0 - pad, v0: v0 - pad, u1: u1 + pad, v1: v1 + pad };
}

// Best-fit lat/lon/bearing from surveyed points: [{u, v, e, n}] with e/n measured against the current anchor.
export function solveSurvey(model, pts) {
  const n = pts.length, wt = (p) => (p.w > 0 ? p.w : 1), W = pts.reduce((a, p) => a + wt(p), 0);   // steadier points count for more
  const mu = pts.reduce((a, p) => a + p.u * wt(p), 0) / W, mv = pts.reduce((a, p) => a + p.v * wt(p), 0) / W;
  const me = pts.reduce((a, p) => a + p.e * wt(p), 0) / W, mn = pts.reduce((a, p) => a + p.n * wt(p), 0) / W;
  let sc = 0, ss = 0, dp = 0, dq = 0;
  for (const p of pts) {
    const u = p.u - mu, v = p.v - mv, e = p.e - me, nn = p.n - mn, k = wt(p);
    sc += k * (e * u + nn * v); ss += k * (e * v - nn * u);
    dp += k * Math.hypot(u, v); dq += k * Math.hypot(e, nn);
  }
  const B = Math.atan2(ss, sc), c = Math.cos(B), s = Math.sin(B);
  const g = model.geoCfg;
  const au = g.anchorU - mu, av = g.anchorV - mv;
  const [lat, lon] = model.geo.toLL(me + au * c + av * s, mn - au * s + av * c);
  let err = 0; const res = [];
  for (const p of pts) {
    const u = p.u - mu, v = p.v - mv, d = Math.hypot(u * c + v * s - (p.e - me), -u * s + v * c - (p.n - mn));
    res.push(d); err += d * d;
  }
  return { lat: +lat.toFixed(7), lon: +lon.toFixed(7), bearing: +norm360(B / DEG).toFixed(1) % 360, rms: Math.sqrt(err / n), scale: dp ? dq / dp : 1, res };
}

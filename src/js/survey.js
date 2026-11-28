// Full-screen site survey for the phone. Stand on painted line ends, tap each one on the map,
// record about 15 seconds of GPS, and the app works out where the site map sits on the ground.
import { MapView } from './plan.js';
import { GpsTrack, Orientation, store } from './sensors.js';
import { solveSurvey, buildModel, esc, norm360 } from './model.js';
import { icon, openSheet, closeSheet, copyText, toast, locationHelp } from './ui.js';
import { hasKey, publishGeo } from './publish.js';

const secs = (cal) => window.__surveySeconds || (cal ? 10 : 15);
// today's date in Melbourne, so a phone's calibration lasts for the market day only
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' });
const fmtDist = (d) => (d < 950 ? `${Math.round(d)} m` : `${(d / 1000).toFixed(d < 9500 ? 1 : 0)} km`);
let active = null;
export const closeSurvey = () => active && active.close();

// calibrate: true runs the short version for one phone on the day: the three preferred markers, in order
export function openSurvey(model, { onUse, onClose, rootUrl, motion, calibrate = false } = {}) {
  const cal = !!calibrate, KEY = cal ? 'calib' : 'survey', T = cal ? 'Calibrate this phone' : 'Site survey';
  if (active) return active;
  const el = document.createElement('div');
  el.className = 'survey'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', T);
  el.innerHTML = `
    <div class="sv-mapbox">
      <canvas class="sv-map" aria-label="Site map. Tap the dot you are standing on."></canvas>
      <div class="sv-top">
        <button class="v-btn" type="button" data-sv="close">Close</button>
        <div class="v-title sv-title">${icon('locate', 18)}<span>${T}</span></div>
        <div class="v-gps" data-q="ok">GPS…</div>
      </div>
      <button class="sv-me" type="button" data-sv="me" aria-label="Show where I am">${icon('locate', 22)}</button>
    </div>
    <div class="sv-panel">
      <div class="sv-step" role="status"></div>
      <div class="sv-sel"></div>
      <button class="btn btn-primary sv-rec" type="button" data-sv="rec" disabled>Record this point</button>
      <div class="sv-prog" hidden>
        <div class="sv-bar"><i></i></div>
        <div class="sv-prog-row"><span class="sv-left"></span><button class="btn" type="button" data-sv="cancel">Cancel</button></div>
      </div>
      <div class="sv-fit" hidden></div>
      <ol class="sv-pts"></ol>
      <div class="sv-actions" hidden>
        <button class="btn btn-primary" type="button" data-sv="result">See result</button>
        <button class="btn" type="button" data-sv="reset">Start over</button>
      </div>
    </div>`;
  document.body.appendChild(el);
  document.documentElement.classList.add('viewer-open');
  const $ = (s) => el.querySelector(s);

  // ---------- the dots: every painted line end and corner on the site map
  const maxIdx = {};
  for (const p of model.site.pegs || []) { const r = p.id[0], i = +p.id.slice(1); maxIdx[r] = Math.max(maxIdx[r] || 0, i); }
  const near = (u, v) => { let b = null, d = 1e9; for (const s of model.stalls) { const x = Math.hypot(s.u - u, s.v - v); if (x < d) { d = x; b = s; } } return b; };
  const pegs = (model.site.pegs || []).map((p) => {
    const i = +p.id.slice(1), end = i === 0 || i === maxIdx[p.id[0]], s = near(p.u, p.v);
    return { ...p, label: `${end ? 'Line end' : 'Corner'} by site ${s ? s.id : '?'}` };
  });
  // permanent features that don't move when the lines are repainted: the best points of all
  for (const f of model.site.fixed || []) if (!f.painted) pegs.push({ ...f, fixed: true });   // a painted marker moves with the paint
  if (cal) { pegs.length = 0; for (const f of model.site.fixed || []) if (f.cal) pegs.push({ ...f, fixed: true }); pegs.sort((a, b) => a.cal - b.cal); }
  const nextMarker = () => pegs.find((p) => !pts.some((q) => q.peg === p.id)) || null;
  const pick = (p) => (p ? { u: p.u, v: p.v, label: p.label, peg: p.id, find: p.find, cal: p.cal } : null);

  // ---------- state, kept on this phone so a reload doesn't lose points
  const saved = store.get(KEY);
  let pts = saved && Array.isArray(saved.pts) ? saved.pts.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.u) && p.t && Date.now() - p.t < (cal ? 4 : 12) * 3600e3) : [];
  let sel = null, rec = null, here = null, heading = null, framed = false, wake = null, closed = false;
  if (cal) sel = pick(nextMarker());
  const save = () => store.set(KEY, { pts, t: Date.now() });

  const map = new MapView($('.sv-map'), model, { grab: true, controls: true, wrapClass: 'sv-wrap' });
  map.extra = { landmarks: true };
  map.fit(model.bounds, 0);

  const gps = new GpsTrack(model.geo);
  const ori = new Orientation();
  const decl = model.geoCfg.declination || 0;

  function paint() {
    const pins = [];
    for (const p of pegs) if (!pts.some((q) => q.peg === p.id)) pins.push(p.fixed ? { u: p.u, v: p.v, r: cal ? 16 : 13, fill: '#f7c100', stroke: '#001f5c', text: cal ? String(p.cal) : '' } : { u: p.u, v: p.v, r: 11, fill: '#fff', stroke: '#14201a' });
    const r = fit();
    pts.forEach((q, i) => pins.push({ u: q.u, v: q.v, r: 15, fill: r && r.bad === i ? '#b3261e' : '#0b6b88', stroke: '#fff', ink: '#fff', text: String(i + 1) }));
    if (sel) pins.push({ u: sel.u, v: sel.v, r: 17, fill: '#ffd21f', stroke: '#14201a' });
    map.set({ pins, labels: true, user: here ? { ...here, heading } : null, link: sel && here ? [here, sel] : null });
  }

  // ---------- GPS
  function onSiteDist() {
    if (!gps.est) return null;
    return Math.hypot(gps.est.e - model.centreEN[0], gps.est.n - model.centreEN[1]);
  }
  gps.start((t) => {
    const [u, v] = model.fromEN(t.est.e, t.est.n);
    here = { u, v, acc: t.raw.acc };
    const chip = $('.v-gps'), a = t.raw.acc;
    chip.textContent = `GPS ±${fmtDist(a)}`; chip.dataset.q = a <= 6 ? 'good' : a <= 12 ? 'ok' : 'poor';
    if (rec) rec.fixes.push({ lat: t.raw.lat, lon: t.raw.lon, acc: t.raw.acc });
    if (!framed && t.acc <= 40 && onSiteDist() <= (model.geoCfg.radius || 400)) { framed = true; map.centreOn(u, v, Math.max(map.minScale(), map.w / 45), true); }
    paint(); update();
  }, (err) => {
    if (err !== 'denied' && gps.raw) return;                           // a passing hiccup: the watch restarts itself
    $('.v-gps').textContent = err === 'denied' ? 'No GPS' : 'GPS…'; $('.v-gps').dataset.q = 'poor';
    step(err === 'denied' ? `Location is switched off for this page. ${locationHelp()} Then open the survey again.` : 'Still finding you. Stand in the open and give it a moment.');
  });

  // ---------- compass, for the little direction cone on your dot
  ori.start();
  Promise.resolve(motion).catch(() => {});
  const headTimer = setInterval(() => {
    let h = null;
    if (ori.kind === 'ios' && ori.compass != null) h = ori.compass + decl;
    else if (ori.kind === 'abs') h = 360 - ori.alpha + decl;
    if (h == null) return;
    h = norm360(h - (model.geoCfg.bearing || 0));
    if (heading == null || Math.abs(((h - heading + 540) % 360) - 180) > 3) { heading = h; if (here) paint(); }
  }, 200);

  // ---------- keep the screen on while surveying
  const lock = async () => { try { if (!wake && navigator.wakeLock && !document.hidden) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } } catch (e) { /* not supported */ } };
  const onVis = () => { if (!document.hidden) lock(); };
  document.addEventListener('visibilitychange', onVis); lock();

  // ---------- picking a dot
  map.onTap = (u, v) => {
    if (rec) return;
    let best = null, bd = 36 / map.view.s;                          // a generous 36 px finger radius
    for (const p of pegs) { const d = Math.hypot(p.u - u, p.v - v); if (d < bd) { bd = d; best = p; } }
    if (cal && !best) return;
    sel = best ? pick(best) : { u, v, label: 'Your own spot', peg: null };
    if (navigator.vibrate) navigator.vibrate(15);
    if (here && Math.hypot(here.u - sel.u, here.v - sel.v) > 6) {
      const pad = 6; map.fit({ u0: Math.min(here.u, sel.u) - pad, v0: Math.min(here.v, sel.v) - pad, u1: Math.max(here.u, sel.u) + pad, v1: Math.max(here.v, sel.v) + pad }, 24, true);
    }
    paint(); update();
  };

  // ---------- recording
  let tick = 0;
  function record() {
    if (!sel || rec) return;
    rec = { t0: performance.now(), fixes: [] };
    if (gps.raw && performance.now() - gps.raw.t < 3000) rec.fixes.push({ lat: gps.raw.lat, lon: gps.raw.lon, acc: gps.raw.acc });
    tick = setInterval(progress, 150); progress(); update();
  }
  function progress() {
    if (!rec) return;
    const k = Math.min(1, (performance.now() - rec.t0) / (secs(cal) * 1000));
    $('.sv-bar i').style.width = `${(k * 100).toFixed(1)}%`;
    $('.sv-left').textContent = `Hold still. ${Math.ceil(secs(cal) * (1 - k))} s to go, ${rec.fixes.length} readings`;
    if (k >= 1) finish();
  }
  function finish() {
    clearInterval(tick); const r = rec; rec = null;
    if (!r.fixes.length) { toast('No GPS readings came in. Stand in the open and try again.'); update(); return; }
    let w = 0, lat = 0, lon = 0;
    for (const f of r.fixes) { const k = 1 / (f.acc * f.acc); w += k; lat += f.lat * k; lon += f.lon * k; }
    const acc = r.fixes.reduce((a, f) => a + f.acc, 0) / r.fixes.length;
    pts.push({ u: sel.u, v: sel.v, label: sel.label, peg: sel.peg, lat: lat / w, lon: lon / w, acc: +acc.toFixed(1), n: r.fixes.length, t: Date.now() });
    save(); sel = cal ? pick(nextMarker()) : null;
    if (navigator.vibrate) navigator.vibrate([40, 60, 40]);
    toast(`Point ${pts.length} saved`);
    paint(); update();
    if (pts.length === 3) setTimeout(() => { if (!closed && fit() && fit().quality !== 'poor') showResult(); }, 600);
  }
  function cancel() { clearInterval(tick); rec = null; update(); }

  // ---------- the fit
  function fit() {
    if (pts.length < 2) return null;
    const P = pts.map((p) => { const [e, n] = model.geo.toEN(p.lat, p.lon); return { u: p.u, v: p.v, e, n, w: (p.n || 1) / Math.max(p.acc || 5, 2) ** 2 }; });
    const r = solveSurvey(model, P);
    // with 4 or more points, one that sits well away from the rest is probably the wrong dot or a bad reading
    r.bad = -1;
    if (pts.length >= 4) {
      const sorted = [...r.res].sort((a, b) => a - b), mid = sorted[Math.floor(sorted.length / 2)], worst = Math.max(...r.res);
      if (worst > 3 && worst > 2 * mid) r.bad = r.res.indexOf(worst);
    }
    let spread = 0;
    for (const a of pts) for (const b of pts) spread = Math.max(spread, Math.hypot(a.u - b.u, a.v - b.v));
    const scaleOff = Math.abs(r.scale - 1);
    r.quality = r.rms <= 1.5 && scaleOff <= 0.06 && spread >= 30 ? 'good' : r.rms <= 3 && scaleOff <= 0.1 && spread >= 20 ? 'ok' : 'poor';
    r.spread = spread; r.scaleOff = scaleOff;
    return r;
  }
  function fitWords(r) {
    const why = r.spread < 20 ? ' Your points are close together, so pick one further away.' : r.scaleOff > 0.1 ? ' The distances don\'t match the map, so check each dot was the right one.' : '';
    const odd = r.bad >= 0 ? ` Point ${r.bad + 1} is ${r.res[r.bad].toFixed(1)} m out. Remove it to tighten the fit.` : '';
    return `${r.quality === 'good' ? 'Good fit' : r.quality === 'ok' ? 'OK fit' : 'Not a good fit yet'}: ${r.rms.toFixed(1)} m across ${pts.length} points.${why}${odd}`;
  }

  // ---------- the screen
  function step(text) { $('.sv-step').textContent = text; }
  function update() {
    const R = model.geoCfg.radius || 400, d = onSiteDist(), a = gps.est ? gps.acc : null, ra = gps.raw ? gps.raw.acc : null, n = pts.length;
    const NEAR = 10, dSel = sel && here ? Math.hypot(here.u - sel.u, here.v - sel.v) : null;
    const far = d != null && d - a > R, sharp = ra != null && ra <= 10, onSite = d != null && d <= R && sharp;
    if (rec) step('Recording. Keep the phone still and stay right on the spot.');
    else if (!gps.est) step(gps.error ? $('.sv-step').textContent : 'Please stand still in the open for GPS to connect.');
    else if (far) step(`You're about ${fmtDist(d)} from ${model.market.venue}. Go there to record points. You can still look around the map.`);
    else if (!sharp) step(`Please stand still in the open for GPS to connect. It's within about ${fmtDist(ra)} so far and needs to be within 10 m.`);
    else if (cal && n >= 3) step('All three done. Tap See result to use it for today.');
    else if (cal && sel) step(`Marker ${sel.cal} of 3. ${sel.find || ''} ${dSel != null && dSel > NEAR ? 'Follow the dashed line there.' : 'Hold the phone still on the spot, then tap Record.'}`);
    else if (sel && dSel != null && dSel > NEAR) step('Walk to the yellow dot, following the dashed line. The blue dot is you.');
    else if (sel) step('Stand right on that spot, hold the phone still, then tap Record.');
    else if (n === 0) step('Point 1 of 3. Walk to a dot and tap it on the map. Gold dots (the steps and a picnic slab) never move, so use them when you can. White dots are painted line ends.');
    else if (n === 1) step('Point 2 of 3. Pick a dot well away from the first, ideally across the market.');
    else if (n === 2) step('Point 3 of 3. One more, away from the other two, makes it much more reliable.');
    else step('That\'s enough points. Tap See result, or add more to tighten it.');

    const selBox = $('.sv-sel');
    if (sel) {
      let way = '';
      if (dSel != null && dSel > NEAR && heading != null) {
        const rel = ((Math.atan2(sel.u - here.u, sel.v - here.v) / Math.PI * 180 - heading) % 360 + 540) % 360 - 180;
        way = Math.abs(rel) <= 30 ? ', straight ahead' : Math.abs(rel) >= 140 ? ', behind you' : rel > 0 ? ', on your right' : ', on your left';
      }
      selBox.innerHTML = `<b>${esc(sel.label)}</b><span class="${dSel != null && dSel > NEAR ? 'warn' : ''}">${dSel == null ? 'Waiting for GPS' : dSel > NEAR ? `About ${Math.round(dSel)} m away${way}` : dSel < 3 ? "You're on it" : `GPS says about ${Math.round(dSel)} m. Stand right on the dot.`}</span>`;
    } else selBox.innerHTML = `<b>${n ? `Tap the next dot you'll stand on` : `Tap the dot you're standing on`}</b><span>Pinch or use + and − to zoom</span>`;

    const btn = $('.sv-rec');
    btn.hidden = !!rec; $('.sv-prog').hidden = !rec;
    const away = dSel != null && dSel > NEAR;
    btn.disabled = !sel || !gps.raw || !onSite || away;
    btn.textContent = far ? `Go to ${model.market.venue} to record` : gps.est && !sharp ? 'Waiting for GPS to connect' : away ? 'Walk to the yellow dot first' : !sel ? 'Tap a dot on the map' : `${cal && sel ? `Record marker ${sel.cal}` : `Record point ${n + 1}`}`;

    const r = fit(), off = (i) => (r && n >= 3 ? `, ${r.res[i] < 0.95 ? 'fits within 1 m' : `${r.res[i].toFixed(1)} m out`}` : '');
    $('.sv-pts').innerHTML = pts.map((p, i) => `<li class="sv-pt${r && r.bad === i ? ' bad' : ''}"><span class="n">${i + 1}</span><span><b>${esc(p.label)}</b><small>${p.n} readings, about ±${p.acc} m${off(i)}</small></span>
      <button type="button" class="sv-rm" data-i="${i}" aria-label="Remove point ${i + 1}">${icon('x', 20)}</button></li>`).join('');
    const fb = $('.sv-fit');
    fb.hidden = !r;
    if (r) { fb.innerHTML = `${esc(fitWords(r))}${r.bad >= 0 ? `<button class="btn sv-drop" type="button" data-i="${r.bad}">Remove point ${r.bad + 1}</button>` : ''}`; fb.dataset.q = r.quality; }
    $('.sv-actions').hidden = n === 0;
    $('[data-sv="result"]').hidden = n < 2;
  }

  // ---------- result
  function showResult() {
    const r = fit(); if (!r) return;
    const next = buildModel(model.data, { lat: r.lat, lon: r.lon, bearing: r.bearing });
    let sum = 0, most = 0;
    for (const s of model.stalls) {
      const [e1, n1] = model.toEN(s.u, s.v), [e2, n2] = next.toEN(s.u, s.v), ll = next.geo.toLL(e2, n2), [e3, n3] = model.geo.toEN(...ll);
      const d = Math.hypot(e3 - e1, n3 - n1); sum += d; most = Math.max(most, d);
    }
    const turn = Math.abs(((r.bearing - (model.geoCfg.bearing || 0) + 540) % 360) - 180);
    const numbers = `"lat": ${r.lat}, "lon": ${r.lon}, "bearing": ${r.bearing}, "surveyed": true`;
    const link = `${rootUrl}?geo=${r.lat},${r.lon},${r.bearing}`;
    const canPub = hasKey() && !!store.get('admin'), poor = r.quality === 'poor';
    if (cal) {                                           // one phone, one day: no publishing, nothing to share
      openSheet('Phone calibrated', `
        <div class="sv-score" data-q="${r.quality}"><b>${r.rms.toFixed(1)} m</b><span>${fitWords(r)}</span></div>
        <p>For this phone today, the stalls move ${sum / model.stalls.length < 1 ? 'less than 1 m' : `about ${Math.round(sum / model.stalls.length)} m`} on average and turn ${turn.toFixed(1)}°. It wears off at midnight.</p>
        <button class="btn btn-primary btn-big btn-full" type="button" data-r="use"${poor ? ' disabled' : ''}>${poor ? 'Redo a marker first' : 'Use it on this phone today'}</button>
        <div class="actions"><button class="btn" type="button" data-r="more">Redo a marker</button></div>
        <p class="fine">${poor ? 'One marker reads well away from the others. Remove it from the list and record it again.' : 'Everyone else is unaffected. This only lines up your phone with today\'s GPS.'}</p>`, (sh) => {
        sh.querySelector('[data-r="use"]').onclick = () => { closeSheet(); close(); onUse && onUse(r, null, today()); };
        sh.querySelector('[data-r="more"]').onclick = closeSheet;
      });
      return;
    }
    openSheet('Survey result', `
      <div class="sv-score" data-q="${r.quality}"><b>${r.rms.toFixed(1)} m</b><span>${fitWords(r)}</span></div>
      <p>Using this moves the stalls ${sum / model.stalls.length < 1 ? 'less than 1 m' : `about ${Math.round(sum / model.stalls.length)} m`} on average (${most < 1 ? 'under 1' : Math.round(most)} m at most) and turns them ${turn.toFixed(1)}°.</p>
      ${canPub ? `<button class="btn btn-primary btn-big btn-full" type="button" data-r="pub"${poor ? ' disabled' : ''}>${poor ? 'Add another point before publishing' : 'Publish for everyone'}</button>
      <button class="btn btn-full" type="button" data-r="use">Use it on this phone only</button>`
    : '<button class="btn btn-primary btn-big btn-full" type="button" data-r="use">Use it on this phone</button>'}
      <div class="actions">
        ${navigator.share ? '<button class="btn" type="button" data-r="share">' + icon('share') + '<span>Share result</span></button>' : ''}
        <button class="btn" type="button" data-r="copy">Copy the numbers</button>
        <button class="btn" type="button" data-r="link">Copy surveyed link</button>
        <button class="btn" type="button" data-r="more">Add another point</button>
      </div>
      <p class="fine">${canPub ? 'Publishing updates the live app for everyone in about a minute.' : 'To publish it for everyone from this phone, set up publishing in Organiser tools (admin tools on). Or send the numbers to whoever looks after the app.'}</p>
      <p class="mono">${esc(numbers)}</p>`, (sh) => {
      sh.querySelector('[data-r="use"]').onclick = () => { closeSheet(); close(); onUse && onUse(r); };
      const pb = sh.querySelector('[data-r="pub"]');
      if (pb) pb.onclick = async () => {
        if (!pb.dataset.armed) {
          pb.dataset.armed = '1'; pb.textContent = 'Tap again to publish for everyone';
          setTimeout(() => { if (pb.isConnected && pb.dataset.armed === '1') { delete pb.dataset.armed; pb.textContent = 'Publish for everyone'; } }, 5000);
          return;
        }
        if (pb.dataset.armed !== '1') return;
        pb.dataset.armed = '2'; pb.disabled = true; pb.textContent = 'Publishing…';
        try { const res = await publishGeo(r, pts.length); closeSheet(); close(); onUse && onUse(r, res); }
        catch (e) { pb.disabled = false; delete pb.dataset.armed; pb.textContent = 'Publish for everyone'; toast(e.message, 9000); }
      };
      sh.querySelector('[data-r="copy"]').onclick = () => copyText(numbers, 'Numbers copied');
      sh.querySelector('[data-r="link"]').onclick = () => copyText(link, 'Surveyed link copied');
      sh.querySelector('[data-r="more"]').onclick = closeSheet;
      const s2 = sh.querySelector('[data-r="share"]');
      if (s2) s2.onclick = async () => { try { await navigator.share({ title: 'Inverloch Farmers Market site survey', text: `Inverloch Farmers Market site survey: ${numbers}. Fit ${r.rms.toFixed(1)} m across ${pts.length} points.`, url: link }); } catch (e) { /* cancelled */ } };
    });
  }

  // ---------- buttons
  let armed = null;
  el.addEventListener('click', (e) => {
    const drop = e.target.closest('.sv-drop');
    if (drop) { const i = +drop.dataset.i; pts.splice(i, 1); save(); paint(); update(); toast(`Point ${i + 1} removed`); return; }
    const rm = e.target.closest('.sv-rm');
    if (rm) {
      const i = +rm.dataset.i;
      if (armed === i) { pts.splice(i, 1); save(); armed = null; if (cal) sel = pick(nextMarker()); paint(); update(); toast('Point removed'); return; }
      armed = i; rm.classList.add('armed'); rm.innerHTML = 'Remove?'; setTimeout(() => { if (armed === i) { armed = null; update(); } }, 4000); return;
    }
    const b = e.target.closest('[data-sv]'); if (!b) return;
    const a = b.dataset.sv;
    if (a === 'close') close();
    if (a === 'rec') record();
    if (a === 'cancel') cancel();
    if (a === 'result') showResult();
    if (a === 'me' && here) map.centreOn(here.u, here.v, Math.max(map.view.s, map.w / 45), true);
    if (a === 'me' && !here) toast('Still finding you. Stand in the open for a moment.');
    if (a === 'reset') {
      if (b.dataset.armed) { pts = []; sel = null; save(); delete b.dataset.armed; b.textContent = 'Start over'; paint(); update(); return; }
      b.dataset.armed = '1'; b.textContent = 'Tap again to clear'; setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.textContent = 'Start over'; } }, 4000);
    }
  });

  function close() {
    if (closed) return; closed = true;
    clearInterval(tick); clearInterval(headTimer); gps.stop(); ori.stop(); map.destroy();
    document.removeEventListener('visibilitychange', onVis);
    if (wake) wake.release().catch(() => {});
    el.remove(); document.documentElement.classList.remove('viewer-open');
    active = null; onClose && onClose();
  }
  paint(); update();
  $('[data-sv="close"]').focus({ preventScroll: true });
  active = { close, get pts() { return pts; }, map, gps };
  window.__survey = active;
  return active;
}

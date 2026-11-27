import { buildModel, stallTitle, sizeText, nextMarketDate, formatDate, esc, neighbourhoodBounds, solveSurvey } from './model.js';
import { MapView } from './plan.js';
import { grabPermissions, GpsTrack, store } from './sensors.js';
import { stallUrl, rootUrl, makeShareCard, canvasFile, nativeShare, qrCanvas } from './share.js';

const app = document.getElementById('app');
const html = document.documentElement;
let data, model, geoParam = null, viewer = null, cleanup = [];

function toast(msg, ms = 4200) {
  let t = document.querySelector('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('on');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), ms);
}
const marketLine = () => {
  const d = nextMarketDate(model.market);
  return `${esc(model.market.venue)}, Inverloch.${d ? ` Next market ${esc(formatDate(d))}, ${esc(model.market.hours)}.` : ''}`;
};
const footer = () => `<footer class="foot">
  <a href="${esc(model.market.info)}" rel="noopener">Market details on the Lions Club page</a>
  <a href="#organiser">Organiser tools</a>
  <p>${esc(model.market.mapCredit || '')}. Stall finder version <span class="ver">${esc(html.dataset.version || 'dev')}</span></p>
</footer>`;

function applyGeo() {
  const near = (o) => o && Math.abs(o.lat - data.geo.lat) < 0.02 && Math.abs(o.lon - data.geo.lon) < 0.02 && Number.isFinite(o.bearing);
  const m = (new URLSearchParams(location.search).get('geo') || '').match(/^(-?\d+\.\d+),(-?\d+\.\d+),(-?\d+(?:\.\d+)?)$/);
  let ov = m ? { lat: +m[1], lon: +m[2], bearing: +m[3] } : null;
  if (near(ov)) store.set('geo', ov, true); else ov = store.get('geo') || store.get('geo', true);
  if (!near(ov)) ov = null;
  geoParam = ov ? `${ov.lat},${ov.lon},${ov.bearing}` : null;
  model = buildModel(data, ov ? { ...ov, surveyed: true } : null);
}

async function boot() {
  try {
    const res = await fetch('data/market.json');
    data = await res.json();
  } catch (e) {
    app.innerHTML = '<main class="page"><h1>The site map did not load</h1><p>Check your connection, then reload the page.</p></main>';
    return;
  }
  applyGeo();
  window.addEventListener('hashchange', route);
  window.addEventListener('popstate', () => { if (viewer && !(history.state && history.state.viewer)) viewer.close(); });
  route();
}

function route() {
  if (viewer) viewer.close();
  cleanup.forEach((f) => f()); cleanup = [];
  const h = decodeURIComponent(location.hash.replace(/^#/, ''));
  let id = null;
  if (h.startsWith('site-')) id = h.slice(5);
  else if (!h) id = html.dataset.stall || new URLSearchParams(location.search).get('s');
  window.scrollTo(0, 0);
  if (id && model.byId.has(id)) return stallView(model.byId.get(id));
  if (h === 'organiser') return organiserView();
  return finderView();
}

// ------------------------------------------------------------------ finder
function finderView() {
  document.title = `Find your stall | ${model.market.short}`;
  const named = model.stalls.some((s) => s.name);
  const mine = store.get('mySite');
  const last = mine && model.byId.get(String(mine));
  app.innerHTML = `<main class="page">
    <header class="mast">
      <p class="mast-market">${esc(model.market.short)}</p>
      <h1>Find your stall site</h1>
      <p class="mast-sub">${marketLine()}</p>
    </header>
    <ol class="steps">
      <li>Pick your site number.</li>
      <li>See it on the site map.</li>
      <li>Follow the arrow with your camera.</li>
    </ol>
    ${last ? `<a class="again" href="#site-${esc(last.id)}"><span class="bay bay-s">${esc(last.id)}</span><span>Back to ${esc(stallTitle(last))}</span></a>` : ''}
    <section class="pick">
      <label for="q">${named ? 'Site number or stall name' : 'Your site number'}</label>
      <div class="pick-row">
        <input id="q" ${named ? '' : 'inputmode="numeric" pattern="[0-9]*"'} autocomplete="off" placeholder="${named ? 'e.g. 23 or honey' : 'e.g. 23'}">
        <button class="btn btn-primary" type="button" id="go" disabled>Show my site</button>
      </div>
      <p class="fine" id="qhelp">Or tap your number below.</p>
      <div class="bays" role="list">${model.stalls.map((s) => `<a role="listitem" class="bay" href="#site-${esc(s.id)}" data-id="${esc(s.id)}" ${s.name ? `title="${esc(s.name)}"` : ''}>${esc(s.id)}${s.name ? `<small>${esc(s.name)}</small>` : ''}</a>`).join('')}</div>
    </section>
    <section>
      <h2>The whole market</h2>
      <canvas class="map map-wide" aria-label="Site map of the market with every stall site numbered"></canvas>
      <p class="fine">Tap a site on the map to open it. Pinch to zoom.</p>
    </section>
    ${footer()}
  </main>`;
  const q = app.querySelector('#q'), go = app.querySelector('#go'), bays = [...app.querySelectorAll('.bays .bay')];
  let hit = null;
  const filter = () => {
    const t = q.value.trim().toLowerCase();
    let shown = 0;
    for (const b of bays) {
      const s = model.byId.get(b.dataset.id);
      const ok = !t || s.id.startsWith(t) || (s.name && s.name.toLowerCase().includes(t));
      b.classList.toggle('off', !ok); if (ok) shown++;
    }
    hit = model.byId.get(t) || (shown === 1 ? model.byId.get(bays.find((b) => !b.classList.contains('off')).dataset.id) : null);
    go.disabled = !hit;
    go.textContent = hit ? `Show site ${hit.id}` : 'Show my site';
    app.querySelector('#qhelp').textContent = t && !shown ? `No site matches "${q.value.trim()}". Sites run from 1 to ${model.stalls.length}.` : 'Or tap your number below.';
  };
  q.addEventListener('input', filter);
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter' && hit) location.hash = `site-${hit.id}`; });
  go.addEventListener('click', () => { if (hit) location.hash = `site-${hit.id}`; });
  const map = new MapView(app.querySelector('.map'), model);
  map.fit(model.bounds, 0);
  map.onTap = (u, v, st) => { if (st) location.hash = `site-${st.id}`; };
  cleanup.push(() => map.destroy());
}

// ------------------------------------------------------------------ one stall
function stallView(s) {
  document.title = `${stallTitle(s)} | ${model.market.short}`;
  store.set('mySite', s.id);
  const nb = s.nb;
  const nbRow = (label, o) => `<li><span>${label}</span>${o ? `<a href="#site-${esc(o.id)}"><span class="bay bay-s">${esc(o.id)}</span>${o.name ? esc(o.name) : `Site ${esc(o.id)}`}</a>` : '<em>No stall, open ground</em>'}</li>`;
  const url = stallUrl(s, geoParam);
  app.innerHTML = `<main class="page">
    <nav class="crumb"><a href="#find">All sites</a></nav>
    <header class="hero">
      <div class="bay bay-xl" aria-hidden="true">${esc(s.id)}</div>
      <div>
        <p class="mast-market">${esc(model.market.short)}</p>
        <h1>${esc(stallTitle(s))}</h1>
        <p class="hero-sub">${s.name ? `Site ${esc(s.id)}. ` : ''}About ${sizeText(s)}. Your front edge is the painted line.</p>
      </div>
    </header>
    <div class="actions">
      <button class="btn btn-primary btn-big" type="button" data-act="ar">Find it with my camera</button>
      <button class="btn btn-big" type="button" data-act="3d">See it in 3D</button>
    </div>
    <p class="fine">Your phone will ask to use the camera, motion and location. Nothing is recorded or sent anywhere.</p>
    <section>
      <h2>Where it is</h2>
      <canvas class="map" aria-label="Site map with site ${esc(s.id)} marked in yellow"></canvas>
      <div class="map-tools">
        <button class="btn" type="button" data-act="locate">Show where I am</button>
        <button class="btn" type="button" data-act="zoom">Show the whole market</button>
      </div>
      <p class="fine" id="loc-status" role="status"></p>
      ${s.est ? '<p class="fine">The pegs for this site are hard to see on the site map, so its edges here are a best estimate. Go by the painted line on the day.</p>' : ''}
    </section>
    <section>
      <h2>Your neighbours</h2>
      <ul class="nb">${nbRow('On your left', nb.left)}${nbRow('On your right', nb.right)}</ul>
      <p class="fine">Left and right are from inside your stall, facing your customers.</p>
    </section>
    ${(model.market.setup || []).length ? `<section><h2>Setting up</h2><ul class="facts">${model.market.setup.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
      <p class="fine"><a href="${esc(model.market.info)}" rel="noopener">Check the Lions Club market page</a> for the latest details.</p></section>` : ''}
    <section>
      <h2>Tell your customers</h2>
      <p>Share a link and picture so people can walk straight to you.</p>
      <div class="card-wrap"><div class="card-ph">Making your share picture</div></div>
      <div class="actions actions-3">
        <button class="btn btn-primary" type="button" data-act="share">Share</button>
        <button class="btn" type="button" data-act="copy">Copy link</button>
        <a class="btn" data-act="save" download="site-${esc(s.id)}.png" aria-disabled="true">Save picture</a>
      </div>
      <p class="mono">${esc(url)}</p>
    </section>
    ${footer()}
  </main>`;

  const map = new MapView(app.querySelector('.map'), model);
  map.extra = { target: s };
  let wide = false;
  const frame = () => map.fit(wide ? model.bounds : neighbourhoodBounds(s, 9), wide ? 0 : 6);
  frame();
  map.onTap = (u, v, st) => { if (st && st !== s) location.hash = `site-${st.id}`; };
  cleanup.push(() => map.destroy());

  let file = null, alive = true, track = null;
  cleanup.push(() => { alive = false; if (track) track.stop(); });
  const tEN = model.toEN(s.u, s.v), locStatus = app.querySelector('#loc-status');
  function locate(b) {
    if (track) { track.stop(); track = null; map.set({ user: null }); b.textContent = 'Show where I am'; locStatus.textContent = ''; return; }
    b.textContent = 'Finding you'; b.disabled = true;
    let first = true;
    track = new GpsTrack(model.geo);
    track.start((t) => {
      const [u, v] = model.fromEN(t.est.e, t.est.n), d = Math.hypot(t.est.e - tEN[0], t.est.n - tEN[1]);
      const onSite = d <= (model.geoCfg.radius || 300);
      map.set({ user: onSite ? { u, v, acc: t.raw.acc } : null });
      locStatus.textContent = onSite ? `You're about ${Math.round(d)} m from your site. GPS is good to about ${Math.round(t.raw.acc)} m here.`
        : `You're about ${d < 950 ? `${Math.round(d)} m` : `${(d / 1000).toFixed(d < 9500 ? 1 : 0)} km`} from ${model.market.venue}, so you're off this map. Try again when you arrive.`;
      if (first) {
        first = false; b.disabled = false; b.textContent = 'Hide where I am';
        if (onSite) { const pad = 8; map.fit({ u0: Math.min(u, s.u) - pad, v0: Math.min(v, s.v) - pad, u1: Math.max(u, s.u) + pad, v1: Math.max(v, s.v) + pad }, 6); }
      }
    }, (err) => {
      locStatus.textContent = err === 'denied' ? 'Location is switched off for this page. Allow it in your browser settings, then try again.' : "Your phone can't get a GPS fix yet. Stand in the open and try again.";
      if (first) { track.stop(); track = null; b.disabled = false; b.textContent = 'Show where I am'; }
    });
  }
  makeShareCard(model, s, url).then(async (cv) => {
    if (!alive) return;
    file = await canvasFile(cv, `site-${s.id}.png`);
    const src = file ? URL.createObjectURL(file) : cv.toDataURL('image/png');
    const wrap = app.querySelector('.card-wrap');
    if (!wrap) return;
    wrap.innerHTML = `<img class="card" src="${src}" width="1080" height="1350" alt="Share picture: find us at site ${esc(s.id)}, with a map and a QR code">`;
    const save = app.querySelector('[data-act="save"]'); save.href = src; save.removeAttribute('aria-disabled');
  }).catch(() => { const w = app.querySelector('.card-wrap'); if (w) w.innerHTML = '<p class="fine">The share picture could not be made on this phone. The link still works.</p>'; });

  app.querySelector('main').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const act = b.dataset.act;
    if (act === 'ar' || act === '3d') launch(s, act, b);
    if (act === 'zoom') { wide = !wide; b.textContent = wide ? 'Zoom in on my site' : 'Show the whole market'; frame(); }
    if (act === 'locate') locate(b);
    if (act === 'copy') copy(url, 'Link copied');
    if (act === 'share') {
      const r = await nativeShare(model, s, url, file);
      if (r === 'unsupported') copy(url, "Sharing isn't available in this browser, so the link has been copied instead");
    }
  });
}

async function copy(text, okMsg) {
  try { await navigator.clipboard.writeText(text); toast(okMsg); }
  catch (e) { toast('Could not copy. Press and hold the link to copy it.'); }
}

async function launch(stall, mode, btn) {
  const perms = mode === 'ar' ? grabPermissions() : null;   // must start inside the tap
  btn.disabled = true;
  try {
    const { openViewer } = await import('./viewer.js');
    viewer = openViewer(model, stall, mode, perms, { onClose() { viewer = null; if (history.state && history.state.viewer) history.back(); } });
    try { history.pushState({ viewer: 1 }, ''); } catch (e) { /* fine without it */ }   // so the phone's back button closes the camera view
  } catch (e) {
    if (perms) perms.camera.then((st) => st.getTracks().forEach((t) => t.stop())).catch(() => {});
    toast('The 3D view could not start on this phone. The map above still shows your site.', 7000);
  }
  btn.disabled = false;
}

// ------------------------------------------------------------------ organiser tools
function organiserView() {
  document.title = `Organiser tools | ${model.market.short}`;
  const g = model.geoCfg, root = rootUrl();
  app.innerHTML = `<main class="page">
    <nav class="crumb"><a href="#find">All sites</a></nav>
    <header class="mast"><p class="mast-market">${esc(model.market.short)}</p><h1>Organiser tools</h1></header>
    <section>
      <h2>Entry QR code</h2>
      <p>Print it for the gate, or send it to stallholders. It opens the stall finder.</p>
      <div class="qr-box"></div>
      <p class="mono">${esc(root)}</p>
      <a class="btn" data-act="saveqr" download="stall-finder-qr.png">Save QR picture</a>
    </section>
    <section>
      <h2>Site survey</h2>
      <p>Do this once on site so the camera view sits on the real ground. Stand on a line end or corner, tap that dot on the map, then record. Three dots spread well apart is plenty.</p>
      <canvas class="map map-wide" aria-label="Site map with survey points"></canvas>
      <p class="status" id="sv-status" role="status">Tap the white dot you're standing on.</p>
      <button class="btn btn-primary" type="button" id="sv-rec" disabled>Record my GPS here</button>
      <ol class="sv-list" id="sv-list"></ol>
      <div id="sv-out" hidden></div>
    </section>
    <section>
      <h2>Position in use</h2>
      <p class="mono">lat ${g.lat}, lon ${g.lon}, map-up bearing ${g.bearing}°</p>
      <p class="fine">${model.surveyed ? 'Set by a site survey.' : 'Lined up against satellite imagery, which is good to a few metres. A site survey below will tighten it.'}</p>
      ${store.get('geo') ? '<button class="btn" type="button" id="sv-clear">Forget the survey saved on this phone</button>' : ''}
    </section>
    ${footer()}
  </main>`;
  const qc = qrCanvas(root, 720); qc.className = 'qr';
  app.querySelector('.qr-box').appendChild(qc);
  app.querySelector('[data-act="saveqr"]').href = qc.toDataURL('image/png');
  const clr = app.querySelector('#sv-clear');
  if (clr) clr.onclick = () => {
    if (clr.dataset.armed) { store.del('geo'); store.del('geo', true); applyGeo(); toast('Survey forgotten on this phone'); route(); return; }
    clr.dataset.armed = '1'; clr.textContent = 'Tap again to forget the survey'; clr.classList.add('btn-danger');
    setTimeout(() => { if (clr.isConnected) { delete clr.dataset.armed; clr.textContent = 'Forget the survey saved on this phone'; clr.classList.remove('btn-danger'); } }, 5000);
  };

  const map = new MapView(app.querySelector('.map'), model);
  const status = app.querySelector('#sv-status'), rec = app.querySelector('#sv-rec'), list = app.querySelector('#sv-list'), out = app.querySelector('#sv-out');
  const pegs = model.site.pegs || [], done = [];
  let sel = null, gps = null, busy = false;
  const paint = () => map.set({ labels: false, landmarks: false, pins: [
    ...pegs.map((p) => ({ u: p.u, v: p.v, r: 5 })),
    ...(sel ? [{ u: sel.u, v: sel.v, r: 9, fill: '#ffd21f' }] : []),
    ...done.map((p, i) => ({ u: p.u, v: p.v, r: 10, fill: '#0f6e8c', stroke: '#fff', ink: '#fff', text: String(i + 1) })),
  ] });
  map.fit(model.bounds, 0); paint();
  map.onTap = (u, v) => {
    if (busy) return;
    let best = null, bd = 5;
    for (const p of pegs) { const d = Math.hypot(p.u - u, p.v - v); if (d < bd) { bd = d; best = p; } }
    sel = best ? { u: best.u, v: best.v } : { u, v };
    rec.disabled = false; status.textContent = best ? 'Dot chosen. Stand right on it, then record.' : 'Free point chosen. Stand right on it, then record.';
    paint();
  };
  rec.onclick = () => {
    if (!sel || busy) return;
    busy = true; rec.disabled = true;
    if (!gps) { gps = new GpsTrack(model.geo); gps.start(null, (err) => { status.textContent = err === 'denied' ? 'Location is switched off for this page. Allow it, then try again.' : 'No GPS fix yet. Stand in the open and try again.'; }); cleanup.push(() => gps.stop()); }
    const fixes = []; let seen = gps.fixes; const t0 = Date.now();
    const tick = setInterval(() => {
      if (gps.fixes !== seen && gps.raw) { seen = gps.fixes; fixes.push({ ...gps.raw }); }
      const left = Math.max(0, 15 - Math.round((Date.now() - t0) / 1000));
      if (!gps.error) status.textContent = `Hold still. Recording, ${left} seconds to go (${fixes.length} readings).`;
      if (left > 0) return;
      clearInterval(tick); busy = false;
      if (!fixes.length && gps.raw && performance.now() - gps.raw.t < 30000) fixes.push({ ...gps.raw });   // phone was standing still, no new reading needed
      if (!fixes.length) { status.textContent = 'No GPS reading yet. Stand in the open and try again.'; rec.disabled = false; return; }
      let w = 0, e = 0, n = 0; for (const f of fixes) { const k = 1 / (f.acc * f.acc); w += k; e += f.e * k; n += f.n * k; }
      const acc = fixes.reduce((a, f) => a + f.acc, 0) / fixes.length;
      done.push({ ...sel, e: e / w, n: n / w, acc }); sel = null;
      list.insertAdjacentHTML('beforeend', `<li>Point ${done.length}: ${fixes.length} readings, about ±${acc.toFixed(1)} m</li>`);
      status.textContent = done.length < 2 ? 'Saved. Now walk to a dot well away from this one.' : 'Saved. Add another point, or use the result below.';
      paint(); if (done.length >= 2) solve();
    }, 500);
    cleanup.push(() => clearInterval(tick));
  };
  function solve() {
    const r = solveSurvey(model, done), param = `${r.lat},${r.lon},${r.bearing}`;
    const link = `${root}?geo=${param}`;
    out.hidden = false;
    out.innerHTML = `<h3>Survey result</h3>
      <p class="mono" id="sv-text">"lat": ${r.lat}, "lon": ${r.lon}, "bearing": ${r.bearing}, "surveyed": true</p>
      <p class="fine">Fit error ${r.rms.toFixed(1)} m across ${done.length} points${Math.abs(r.scale - 1) > 0.08 ? `. Distances are out by ${Math.round(Math.abs(r.scale - 1) * 100)}%, so re-check which dots were used` : ''}.</p>
      <div class="actions"><button class="btn btn-primary" type="button" id="sv-use">Use it on this phone</button><button class="btn" type="button" id="sv-copy">Copy the numbers</button><button class="btn" type="button" id="sv-link">Copy a surveyed link</button></div>`;
    out.querySelector('#sv-use').onclick = () => { store.set('geo', { lat: r.lat, lon: r.lon, bearing: r.bearing }); applyGeo(); toast('Survey saved on this phone'); route(); };
    out.querySelector('#sv-copy').onclick = () => copy(out.querySelector('#sv-text').textContent, 'Numbers copied');
    out.querySelector('#sv-link').onclick = () => copy(link, 'Surveyed link copied');
  }
  cleanup.push(() => map.destroy());
}

boot();

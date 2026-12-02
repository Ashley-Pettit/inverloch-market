import { buildModel, stallTitle, sizeText, nextMarket, dayWord, formatDate, esc, neighbourhoodBounds, solveSurvey } from './model.js';
import { MapView, drawPlan, fitView, loadPhoto } from './plan.js';
import { grabPermissions, GpsTrack, store } from './sensors.js';
import { openSurvey, closeSurvey, today } from './survey.js';
import { hasKey, saveKey, forgetKey, KEY_URL } from './publish.js';
import { rootUrl, makeShareCard, canvasFile, nativeShare, qrCanvas, shareText } from './share.js';
import { icon, toast, copyText, initUI, setShare, openShare, calendarFile, saveFile, directionsUrl, locationHelp } from './ui.js';

const app = document.getElementById('app');
const html = document.documentElement;
const params = new URLSearchParams(location.search);
const clean = (t) => String(t || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
const PAGE_STALL = html.dataset.stall || params.get('s') || decodeURIComponent((location.pathname.match(/\/[sv]\/([^/]+)\/?$/) || [])[1] || '');
const PAGE_NAME = clean(params.get('n'));
const VISITOR = params.has('visit') || html.dataset.visit === '1' || /\/v\/[^/]+\/?$/.test(location.pathname);   // a customer opening a stall's shared link
if (PAGE_NAME && PAGE_STALL && !VISITOR) store.set('myName', { id: PAGE_STALL, name: PAGE_NAME });
const ver = () => html.dataset.version || 'dev';
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
let data, model, geoParam = null, viewer = null, cleanup = [], scrollToShare = false;

// Sites that share a painted line sit together on the ground, so the list is grouped the same way.
const GROUPS = [['A'], ['B'], ['C', 'D', 'E', 'F'], ['H', 'I', 'J'], ['G'], ['K', 'L', 'M', 'N']];
function siteGroups() {
  const used = new Set(), out = [];
  for (const rows of GROUPS) { const g = model.stalls.filter((x) => rows.includes(x.row)); if (g.length) { out.push(g); g.forEach((x) => used.add(x.id)); } }
  const rest = model.stalls.filter((x) => !used.has(x.id)); if (rest.length) out.push(rest);
  return out;
}

function nextLine(short) {
  const nm = nextMarket(model.market); if (!nm) return '';
  const w = dayWord(nm.date, new Date(), !short);
  if (w === 'today') return `${nm.label || 'The market'} is on today, ${nm.hours}`;
  return `${nm.label || 'Next market'} ${w}, ${nm.hours}`;
}
const footer = (visitor, onOrg) => `<footer class="foot">
  ${visitor ? `<a href="${esc(rootUrl())}">Got a stall? Find your own site</a>` : ''}
  <a href="${esc(model.market.info)}" rel="noopener">Market details on the Lions Club page</a>
  ${visitor || onOrg ? '' : '<a href="#organiser">Organiser tools</a>'}
  <a href="#" data-ui="about">About this app</a>
  <p>${esc(model.market.name)}, run by the Lions Club of Inverloch. ${esc(model.market.mapCredit || '')}. App version <span class="ver">${esc(ver())}</span></p>
</footer>`;
const orgCard = () => `<a class="org-card" href="#organiser">${icon('tools', 26)}<span><b>Organiser tools</b>
  <small>Mark out the lines, walk the market in 3D, the weekly survey, and links for stallholders</small></span>${icon('go')}</a>`;
function linkFor(s, name, visit) {
  const q = [];
  if (geoParam) q.push(`geo=${geoParam}`);
  if (name) q.push(`n=${encodeURIComponent(name)}`);
  return `${rootUrl()}${visit ? 'v' : 's'}/${encodeURIComponent(s.id)}/${q.length ? `?${q.join('&')}` : ''}`;   // v/ pages carry the customer preview
}

function applyGeo() {
  const near = (o) => o && Math.abs(o.lat - data.geo.lat) < 0.02 && Math.abs(o.lon - data.geo.lon) < 0.02 && Number.isFinite(o.bearing);
  const m = (params.get('geo') || '').match(/^(-?\d+\.\d+),(-?\d+\.\d+),(-?\d+(?:\.\d+)?)$/);
  let ov = m ? { lat: +m[1], lon: +m[2], bearing: +m[3] } : null;
  if (near(ov)) store.set('geo', ov, true);
  else {
    const mine = store.get('geo');                                    // a published survey only bridges the minute until the live app catches up
    if (mine && mine.pub && Date.now() - (mine.t || 0) > 2 * 3600e3) store.del('geo');
    if (mine && mine.day && mine.day !== today()) store.del('geo');   // a phone calibration lasts for the day it was done
    ov = store.get('geo') || store.get('geo', true);
  }
  if (!near(ov)) ov = null;
  geoParam = ov ? `${ov.lat},${ov.lon},${ov.bearing}` : null;
  model = buildModel(data, ov ? { ...ov, surveyed: true } : null);
  const mine = store.get('myName');
  for (const s of model.stalls) {
    s.officialName = s.name || '';
    if (s.name) continue;
    if (PAGE_NAME && s.id === PAGE_STALL) s.name = PAGE_NAME;
    else if (mine && mine.id === s.id) s.name = clean(mine.name);
  }
}

// GitHub Pages lets phones keep a page for ten minutes. If a newer release is out, reload once to get it.
let lastCheck = 0;
async function checkVersion() {
  if (ver() === 'dev' || Date.now() - lastCheck < 30000) return;
  lastCheck = Date.now();
  try {
    const r = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return;
    const { v } = await r.json();
    if (!v || v === ver() || store.get('reloadedFor', true) === v) return;
    store.set('reloadedFor', v, true);
    if (viewer || location.hash === '#organiser') { toast('A newer version is ready. Reload the page to get it.', 6000); return; }
    const u = new URL(location.href); u.searchParams.set('r', v); location.replace(u.href);
  } catch (e) { /* offline: keep going with this copy */ }
}

async function boot() {
  try {
    const res = await fetch(`data/market.json?v=${encodeURIComponent(ver())}`);
    data = await res.json();
  } catch (e) {
    app.innerHTML = '<main class="page"><section><h1>The site map did not load</h1><p>Check your connection, then reload the page.</p></section></main>';
    return;
  }
  applyGeo();
  initUI({ market: model.market, version: ver(), rootUrl: rootUrl() });
  window.addEventListener('hashchange', route);
  window.addEventListener('popstate', () => { if (viewer && !(history.state && history.state.viewer)) viewer.close(); if (!(history.state && history.state.survey)) closeSurvey(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkVersion(); });
  window.addEventListener('pageshow', (e) => { if (e.persisted) checkVersion(); });
  route();
  checkVersion();
}

function route() {
  if (viewer) viewer.close();
  closeSurvey();
  cleanup.forEach((f) => f()); cleanup = [];
  const h = decodeURIComponent(location.hash.replace(/^#/, ''));
  let id = null;
  if (h.startsWith('site-')) id = h.slice(5);
  else if (!h) id = PAGE_STALL || null;
  if (!scrollToShare) window.scrollTo(0, 0);
  if (id && model.byId.has(id)) return stallView(model.byId.get(id));
  if (h === 'organiser') return organiserView();
  if (h === 'walk') { finderView(); openWalkView(); return; }
  return finderView();
}

// ------------------------------------------------------------------ 3D walk (#walk)
let walkBack = false;                                   // opened from a button in the app, so Close can go back
document.addEventListener('click', (e) => { if (e.target.closest('a[href$="#walk"]')) walkBack = true; }, true);
async function openWalkView() {
  try {
    const { openWalk } = await import('./walk.js');
    if (location.hash !== '#walk' || viewer) return;
    viewer = openWalk(model, { onClose() {
      viewer = null;
      if (location.hash === '#walk') { if (walkBack) history.back(); else { history.replaceState(null, '', '#find'); route(); } }
      walkBack = false;
    } });
  } catch (e) { console.error(e); toast('The 3D view could not start on this phone.', 6000); }
}

// ------------------------------------------------------------------ finder
function finderView() {
  document.title = `Find your stall | ${model.market.short}`;
  const named = model.stalls.some((s) => s.name);
  const mine = store.get('mySite');
  const last = mine && model.byId.get(String(mine));
  const groups = siteGroups(), when = nextLine(true);
  const chip = (x) => `<a class="bay" href="#site-${esc(x.id)}" data-id="${esc(x.id)}" ${x.name ? `title="${esc(x.name)}"` : ''}>${esc(x.id)}${x.name ? `<small>${esc(x.name)}</small>` : ''}</a>`;
  app.innerHTML = `<main class="page">
    <header class="banner">
      <p class="banner-kicker">${esc(model.market.name)}</p>
      <h1>Find your stall site</h1>
      <p class="banner-sub">${esc(model.market.venue)}, Inverloch. Run by the Lions Club of Inverloch.</p>
      ${when ? `<p class="chip">${esc(when)}</p>` : ''}
    </header>
    ${store.get('admin') ? orgCard() : ''}
    ${last ? `<a class="again" href="#site-${esc(last.id)}"><span class="bay bay-s">${esc(last.id)}</span><span class="again-t"><small>Last time</small>${esc(stallTitle(last))}</span>${icon('go')}</a>` : ''}
    <section class="pick">
      <label for="q">${named ? 'Site number or stall name' : 'What\'s your site number?'}</label>
      <div class="pick-row">
        <input id="q" ${named ? '' : 'inputmode="numeric" pattern="[0-9]*"'} autocomplete="off" enterkeyhint="go" placeholder="${named ? 'e.g. 23 or honey' : 'e.g. 23'}">
        <button class="btn btn-primary" type="button" id="go" disabled>Show my site</button>
      </div>
      <p class="fine" id="qhelp">The Lions send your site number when they confirm your stall.</p>
    </section>
    <section>
      <h2>All ${model.stalls.length} sites</h2>
      <p class="fine lead">Grouped the way they sit on the ground. Tap a group to see its sites.</p>
      ${groups.map((g, i) => `<details class="group">
        <summary class="group-head"><canvas class="thumb" data-g="${i}" aria-hidden="true"></canvas><span class="gh-t"><h3>Sites ${esc(g[0].id)} to ${esc(g[g.length - 1].id)}</h3><small>${g.length} sites</small></span><span class="chev" aria-hidden="true"></span></summary>
        <div class="bays" role="list">${g.map(chip).join('')}</div>
      </details>`).join('')}
    </section>
    <section>
      <h2>The whole market</h2>
      <canvas class="map map-wide" aria-label="Site map of the market with every stall site numbered"></canvas>
      <p class="fine">Tap a site on the map to open it. Pinch to zoom.</p>
      <a class="btn btn-full walk-btn" href="#walk">${icon('cube')}<span>Walk around the market in 3D</span></a>
    </section>
    <section><details class="fold"><summary><h2>How it works</h2><span class="chev" aria-hidden="true"></span></summary>
      <ol class="steps"><li>Pick your site number.</li><li>See it on the site map.</li><li>Follow the arrow with your phone camera.</li></ol>
    </details></section>
    ${store.get('admin') ? '' : `<section><h2>Running the market?</h2>${orgCard()}</section>`}
    ${footer(false)}
  </main>`;
  setShare({ url: rootUrl(), title: `${model.market.short}: find your stall site`, text: `Find your stall site at the ${model.market.short}, ${model.market.venue}.`, image: 'og/market.jpg', sheetTitle: 'Share the app' });
  loadPhoto(model).then((photo) => {
    app.querySelectorAll('canvas.thumb').forEach((cv) => {
      const w = 132, h = Math.round(w * (model.bounds.v1 - model.bounds.v0) / (model.bounds.u1 - model.bounds.u0)), d = Math.min(window.devicePixelRatio || 1, 3);
      cv.width = w * d; cv.height = h * d; cv.style.width = `${w}px`; cv.style.height = `${h}px`;
      const g = cv.getContext('2d'); g.scale(d, d);
      drawPlan(g, model, fitView(model.bounds, w, h), { photo, labels: false, landmarks: false, group: new Set(groups[+cv.dataset.g].map((x) => x.id)) });
    });
  });
  const q = app.querySelector('#q'), go = app.querySelector('#go'), help = app.querySelector('#qhelp'), bays = [...app.querySelectorAll('.bays .bay')];
  const helpText = help.textContent;
  let hit = null;
  const filter = () => {
    const t = q.value.trim().toLowerCase();
    let shown = 0;
    for (const b of bays) {
      const s = model.byId.get(b.dataset.id);
      const ok = !t || s.id.startsWith(t) || (s.name && s.name.toLowerCase().includes(t));
      b.classList.toggle('off', !ok); if (ok) shown++;
    }
    app.querySelectorAll('.group').forEach((g) => {
      const any = !!g.querySelector('.bay:not(.off)');
      if (t && g.dataset.was == null) g.dataset.was = g.open ? '1' : '';
      g.hidden = !!t && !any;
      if (t) g.open = any;
      else if (g.dataset.was != null) { g.open = g.dataset.was === '1'; delete g.dataset.was; }
    });
    hit = model.byId.get(t) || (shown === 1 ? model.byId.get(bays.find((b) => !b.classList.contains('off')).dataset.id) : null);
    go.disabled = !hit;
    go.textContent = hit ? `Show site ${hit.id}` : 'Show my site';
    help.textContent = t && !shown ? `There's no site ${q.value.trim()}. Sites run from 1 to ${model.stalls.length}.` : helpText;
    help.classList.toggle('warn', !!t && !shown);
  };
  q.addEventListener('input', filter);
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter' && hit) location.hash = `site-${hit.id}`; });
  go.addEventListener('click', () => { if (hit) location.hash = `site-${hit.id}`; });
  const map = new MapView(app.querySelector('.map'), model, { controls: true });
  map.fit(model.bounds, 0);
  map.onTap = (u, v, st) => { if (st) location.hash = `site-${st.id}`; };
  cleanup.push(() => map.destroy());
}

// ------------------------------------------------------------------ one stall
function stallView(s) {
  const visitor = VISITOR;
  document.title = `${stallTitle(s)} | ${model.market.short}`;
  if (!visitor) store.set('mySite', s.id);
  const nb = s.nb, nm = nextMarket(model.market);
  const url = linkFor(s, s.officialName ? '' : s.name, true);
  const tile = (o, label) => (o
    ? `<a class="nbt" href="#site-${esc(o.id)}"><span class="nbt-n">${esc(o.id)}</span><small>${label}</small>${o.name ? `<em>${esc(o.name)}</em>` : ''}</a>`
    : `<div class="nbt empty"><span class="nbt-n"></span><small>${label}</small><em>Open ground</em></div>`);
  const setup = [];
  if (nm) {
    const w = dayWord(nm.date);
    setup.push(nm.setup ? `Set-up opens at ${nm.setup} ${w === 'today' || w === 'tomorrow' ? w : `on ${w}`}.` : `Check the set-up time for the ${(nm.label || 'next market').toLowerCase()} with the market contact.`);
  } else if (model.market.setupRule) setup.push(model.market.setupRule);
  setup.push(...(model.market.setup || []));
  const ll = model.market.venueLatLon || [model.geoCfg.lat, model.geoCfg.lon];
  const dayButtons = `<div class="actions">
      ${nm ? `<button class="btn" type="button" data-act="cal">${icon('cal')}<span>Add to calendar</span></button>` : ''}
      <a class="btn" href="${esc(directionsUrl(ll[0], ll[1], `${model.market.venue}, Inverloch`))}" target="_blank" rel="noopener">${icon('car')}<span>Directions</span></a>
    </div>`;
  const ct = model.market.contact || {};
  const contactLine = ct.phone ? `<p class="fine">Lost on the day? Call the market manager, ${esc(ct.name)}, on <a href="tel:${esc(ct.phone.replace(/\s/g, ''))}">${esc(ct.phone)}</a>. <a href="${esc(model.market.info)}" rel="noopener">Lions Club market page</a></p>` : '';
  const stallholder = `
    <section>
      <h2>Your neighbours</h2>
      <div class="nbrow">${tile(nb.left, 'On your left')}<div class="nbt you"><span class="nbt-n">${esc(s.id)}</span><small>You</small></div>${tile(nb.right, 'On your right')}</div>
      <p class="fine">As you stand in your stall, facing your customers.</p>
    </section>
    <section>
      <h2>Setting up</h2>
      <ul class="facts">${setup.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
      ${dayButtons}
      ${contactLine}
    </section>
    <section id="share">
      <h2>Tell your customers</h2>
      <p>Share a link and picture so people can walk straight to your stall.</p>
      ${s.officialName ? '' : `<label class="field" for="nm">Stall name for the picture</label>
      <div class="pick-row"><input id="nm" maxlength="40" autocomplete="off" enterkeyhint="done" placeholder="e.g. Glade Honey" value="${esc(s.name || '')}">
        <button class="btn" type="button" data-act="name">${s.name ? 'Update' : 'Add name'}</button></div>`}
      <div class="card-wrap"><div class="card-ph">Making your share picture</div></div>
      <div class="actions actions-3">
        <button class="btn btn-primary" type="button" data-act="share">${icon('share')}<span>Share</span></button>
        <button class="btn" type="button" data-act="copy">Copy link</button>
        <a class="btn" data-act="save" download="site-${esc(s.id)}.png" aria-disabled="true">Save picture</a>
      </div>
      <p class="mono">${esc(url)}</p>
    </section>`;
  const visiting = `
    <section>
      <h2>Market day</h2>
      <ul class="facts">
        <li>${nm ? esc(`${nm.label || 'Next market'}: ${cap(dayWord(nm.date))}, ${nm.hours}`) : 'Check the Lions Club page for the next date.'}</li>
        <li>${esc(model.market.venue)}, on The Esplanade, Inverloch.</li>
      </ul>
      ${dayButtons}
    </section>
    <section>
      <h2>Share this stall</h2>
      <div class="actions"><button class="btn btn-primary" type="button" data-act="sharesheet">${icon('share')}<span>Share</span></button><button class="btn" type="button" data-act="copy">Copy link</button></div>
    </section>`;
  app.innerHTML = `<main class="page">
    <nav class="crumb"><a href="#find">All sites</a></nav>
    <section class="hero-card">
      <canvas class="map hero-map" aria-label="Site map with site ${esc(s.id)} marked in gold"></canvas>
      <div class="hero">
        <div class="bay bay-xl" aria-hidden="true">${esc(s.id)}</div>
        <div>
          <p class="mast-market">${visitor ? 'Find this stall' : esc(model.market.short)}</p>
          <h1>${esc(stallTitle(s))}</h1>
        </div>
      </div>
      <p class="hero-sub">${visitor ? `${s.name ? `Site ${esc(s.id)} at the ` : 'At the '}${esc(model.market.short)}, ${esc(model.market.venue)}.` : `${s.name ? `Site ${esc(s.id)}. ` : ''}About ${sizeText(s)}. The painted line is your front edge.`}</p>
      <button class="btn btn-primary btn-big btn-wide" type="button" data-act="ar">${icon('camera')}<span>${visitor ? 'Walk me there' : 'Find it with my camera'}</span></button>
      <div class="tools3 two">
        <button class="btn btn-quiet" type="button" data-act="locate">${icon('locate')}<span>Locate me</span></button>
        <button class="btn btn-quiet" type="button" data-act="zoom">${icon('expand')}<span>Whole market</span></button>
      </div>
      <p class="fine status-line" id="loc-status" role="status" hidden></p>
      <p class="fine">Your phone will ask to use the camera, motion and location. Nothing is recorded or sent anywhere.</p>
      ${s.est && !visitor ? '<p class="fine">The pegs for this site are hard to see on the Lions site map, so its edges here are a best estimate. Go by the painted line on the day.</p>' : ''}
    </section>
    ${visitor ? visiting : stallholder}
    ${footer(visitor)}
  </main>`;

  const map = new MapView(app.querySelector('.hero-map'), model, { insetBottom: 46, controls: true });
  map.extra = { target: s };
  let wide = false;
  const b0 = model.bounds;
  const frame = (anim) => (wide ? map.centreOn(s.u, (b0.v0 + b0.v1) / 2, map.h / (b0.v1 - b0.v0), anim) : map.fit(neighbourhoodBounds(s, 9), 6, anim));
  frame(false);
  map.onTap = (u, v, st) => { if (st && st !== s) location.hash = `site-${st.id}`; };
  cleanup.push(() => map.destroy());

  let file = null, alive = true, track = null;
  setShare({ url, title: `${stallTitle(s)}, ${model.market.short}`, text: shareText(model, s), image: `og/v${s.id}.jpg`, file: () => file, sheetTitle: visitor ? 'Share this stall' : `Share site ${s.id}` });
  cleanup.push(() => { alive = false; if (track) track.stop(); });
  const tEN = model.toEN(s.u, s.v), locStatus = app.querySelector('#loc-status');
  const label = (b, t) => { b.querySelector('span').textContent = t; };
  function locate(b) {
    if (track) { track.stop(); track = null; map.set({ user: null }); label(b, 'Locate me'); locStatus.hidden = true; return; }
    label(b, 'Finding you'); b.disabled = true; locStatus.hidden = false; locStatus.textContent = 'Looking for a GPS fix.';
    let first = true;
    track = new GpsTrack(model.geo);
    let fitted = false;
    const km = (d) => (d < 950 ? `${Math.round(d)} m` : `${(d / 1000).toFixed(d < 9500 ? 1 : 0)} km`);
    track.start((t) => {
      const [u, v] = model.fromEN(t.est.e, t.est.n), d = Math.hypot(t.est.e - tEN[0], t.est.n - tEN[1]), a = t.acc, R = model.geoCfg.radius || 400;
      if (first) { first = false; b.disabled = false; label(b, 'Hide me'); }
      if (d - a > R) { map.set({ user: null }); locStatus.textContent = `You're about ${km(d)} away, so you're off this map. Try again when you get to ${model.market.venue}.`; return; }
      map.set({ user: d <= R ? { u, v, acc: a } : null });
      const ra = t.raw ? t.raw.acc : a;
      if (ra > 10) { locStatus.textContent = `Please stand still in the open for GPS to connect. It's within about ${km(ra)} so far.`; return; }
      locStatus.textContent = `You're about ${Math.round(d)} m from site ${s.id}. GPS is good to about ${Math.round(a)} m here.`;
      if (!fitted) { fitted = true; const pad = 8; map.fit({ u0: Math.min(u, s.u) - pad, v0: Math.min(v, s.v) - pad, u1: Math.max(u, s.u) + pad, v1: Math.max(v, s.v) + pad }, 6, true); }
    }, (err) => {
      if (err !== 'denied' && track && track.raw) return;            // a passing hiccup: the watch restarts itself
      locStatus.textContent = err === 'denied' ? `Location is switched off for this page. ${locationHelp()}` : "Still finding you. Stand in the open and give it a moment.";
      if (err !== 'denied') return;
      if (first) { track.stop(); track = null; b.disabled = false; label(b, 'Locate me'); }
    });
  }

  if (!visitor) {
    makeShareCard(model, s, url).then(async (cv) => {
      if (!alive) return;
      file = await canvasFile(cv, `site-${s.id}.png`);
      const src = file ? URL.createObjectURL(file) : cv.toDataURL('image/png');
      const wrap = app.querySelector('.card-wrap');
      if (!wrap) return;
      wrap.innerHTML = `<img class="card" src="${src}" width="1080" height="1350" alt="Share picture: find us at site ${esc(s.id)}, with a map and a QR code">`;
      const save = app.querySelector('[data-act="save"]'); save.href = src; save.removeAttribute('aria-disabled');
      if (scrollToShare) { scrollToShare = false; app.querySelector('#share').scrollIntoView({ block: 'start' }); }
    }).catch(() => { const w = app.querySelector('.card-wrap'); if (w) w.innerHTML = '<p class="fine">The share picture could not be made on this phone. The link still works.</p>'; });
    const nmIn = app.querySelector('#nm');
    if (nmIn) nmIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); setName(nmIn.value); } });
  }
  function setName(v) {
    v = clean(v);
    if (v) store.set('myName', { id: s.id, name: v }); else store.del('myName');
    toast(v ? 'Name added to your picture and link' : 'Name taken off your picture');
    applyGeo(); scrollToShare = true; route();
  }

  app.querySelector('main').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const act = b.dataset.act;
    if (act === 'ar') launch(s, act, b);
    if (act === 'zoom') { wide = !wide; label(b, wide ? 'My site' : 'Whole market'); frame(true); }
    if (act === 'locate') locate(b);
    if (act === 'cal' && nm) {
      saveFile(calendarFile(model.market, nm, visitor
        ? { title: `${s.name || `Site ${s.id}`} at the ${model.market.short}`, url, site: '' }
        : { title: `${nm.label || 'Market day'}: site ${s.id}`, url: linkFor(s, s.officialName ? '' : s.name, false), site: s.id, setup: true }));
      toast(visitor ? 'Calendar event made. Open it to add it.' : 'Calendar event made, with a reminder the evening before.');
    }
    if (act === 'name') setName(app.querySelector('#nm').value);
    if (act === 'copy') copy(url, 'Link copied');
    if (act === 'sharesheet') openShare();
    if (act === 'share') {
      const r = await nativeShare(model, s, url, file);
      if (r === 'unsupported') copy(url, "Sharing isn't available in this browser, so the link has been copied instead");
    }
  });
}

const copy = copyText;

async function launch(stall, mode, btn, extra = {}) {
  const perms = grabPermissions();   // must start inside the tap
  btn.disabled = true;
  try {
    const { openViewer } = await import('./viewer.js');
    viewer = openViewer(model, stall, mode, perms, { visitor: VISITOR, ...extra, onClose() { viewer = null; if (history.state && history.state.viewer) history.back(); } });
    try { history.pushState({ viewer: 1 }, ''); } catch (e) { /* fine without it */ }   // so the phone's back button closes the camera view
  } catch (e) {
    if (perms) perms.camera.then((st) => st.getTracks().forEach((t) => t.stop())).catch(() => {});
    toast('The camera view could not start on this phone. The map still shows your site.', 7000);
  }
  btn.disabled = false;
}

// ------------------------------------------------------------------ organiser tools
function organiserView() {
  document.title = `Organiser tools | ${model.market.short}`;
  const g = model.geoCfg, root = rootUrl(), svN = ((store.get('survey') || {}).pts || []).length;
  const calToday = (() => { const x = store.get('geo'); return x && x.day === today() ? x : null; })();
  app.innerHTML = `<main class="page">
    <nav class="crumb"><a href="#find">All sites</a></nav>
    <header class="mast"><p class="mast-market">${esc(model.market.short)}</p><h1>Organiser tools</h1></header>
    ${store.get('admin') ? '' : `<section class="sv-card">
      <h2>Admin tools are off on this phone</h2>
      <p>Turn them on to mark out the lines, walk the market in 3D, line up the camera view and publish the weekly survey.</p>
      <button class="btn btn-primary btn-big btn-full" type="button" data-act="adm-on">Turn admin tools on</button>
    </section>`}
    ${store.get('admin') ? `<section class="sv-card">
      <h2>Walk the market in 3D</h2>
      <p>Walk between the rows with an example gazebo on every site. Good for planning and showing people the layout.</p>
      <a class="btn btn-primary btn-big btn-full" href="#walk">${icon('cube')}<span>Walk the market</span></a>
    </section>` : ''}
    ${store.get('admin') ? `<section class="sv-card">
      <h2>Calibrate this phone for today</h2>
      <p>Phone GPS drifts from day to day. Stand on three markers that never move and the camera view on this phone lines up with today's GPS. About two minutes, and it wears off at midnight.</p>
      <ol class="steps">${(model.site.fixed || []).filter((f) => f.cal).sort((a, b) => a.cal - b.cal).map((f) => `<li>${esc(f.label)}</li>`).join('')}</ol>
      ${calToday ? `<p class="status-line">${icon('tick')} Calibrated today, fit ${calToday.rms != null ? `${calToday.rms.toFixed(1)} m` : 'saved'}.</p>` : ''}
      <button class="btn btn-primary btn-big btn-full" type="button" data-act="calib">${icon('locate')}<span>${calToday ? 'Calibrate again' : 'Calibrate this phone'}</span></button>
      ${calToday ? '<button class="btn btn-full" type="button" data-act="calib-clear">Stop using today\'s calibration</button>' : ''}
    </section>` : ''}
    ${store.get('admin') ? `<section class="sv-card">
      <h2>Mark out the lines</h2>
      <p>A camera view for painting: it shows every row line, the tick at each site boundary, the pegs and the site numbers on the grass.</p>
      <button class="btn btn-primary btn-big btn-full" type="button" data-act="paint">${icon('camera')}<span>Open the line marking camera</span></button>
      <p class="fine">If the pink lines look off, tap Calibrate in the camera and mark 2 or 3 pegs, line ends or ticks you can see: that sets where you are, which way you face and how high you hold the phone. Off everywhere, every time? Calibrate this phone for today first (above). GPS drifts as you walk, so calibrate again in the camera every 30 m or so.</p>
    </section>` : ''}
    <section>
      <h2>Send a stallholder their site</h2>
      <p>Pick the site and type the stall's name. Their link opens straight to that site, with their name on it.</p>
      <div class="form2">
        <div><label class="field" for="lk-site">Site</label><select id="lk-site">${model.stalls.map((x) => `<option value="${esc(x.id)}">Site ${esc(x.id)}</option>`).join('')}</select></div>
        <div><label class="field" for="lk-name">Stall name</label><input id="lk-name" maxlength="40" autocomplete="off" placeholder="e.g. Glade Honey"></div>
      </div>
      <div class="lk-out"><div class="lk-card" aria-label="Picture that goes with the link"></div>
        <div class="lk-side"><p class="mono" id="lk-url"></p>
          <div class="actions"><button class="btn btn-primary" type="button" id="lk-share">${icon('share')}<span>Share link and picture</span></button>
          <button class="btn" type="button" id="lk-copy">Copy link</button><a class="btn" id="lk-save" download="site.png">Save picture</a></div></div>
      </div>
      <p class="fine">The link preview shows a close-up map of their site. The picture adds their name, the date and a QR code, handy for email or print.</p>
    </section>
    <section>
      <details class="fold"><summary><h2>Entry QR code</h2><span class="chev" aria-hidden="true"></span></summary>
      <p>Print it for the gate, or send it to stallholders. It opens the app.</p>
      <div class="qr-box"></div>
      <p class="mono">${esc(root)}</p>
      <div class="actions"><a class="btn" data-act="saveqr" download="inverloch-market-qr.png">Save QR picture</a><a class="btn" href="poster.png" download="inverloch-market-poster.png">Save A4 poster</a></div>
    </details></section>
    <section class="sv-card">
      <h2>Site survey</h2>
      <p>Do this each week once the lines are painted, so the camera view sits right on them. It takes about five minutes.</p>
      <ol class="steps"><li>Stand on a painted line end and tap it on the map.</li><li>Hold still while it records for 15 seconds.</li><li>Do that at three ends, spread across the market.</li><li>${store.get('admin') && hasKey() ? 'Tap Publish for everyone.' : 'Use it on this phone, or send the numbers to whoever looks after the app.'}</li></ol>
      <button class="btn btn-primary btn-big btn-full" type="button" data-act="survey">${icon('locate')}<span>${svN ? 'Carry on with today\'s survey' : 'Start this week\'s survey'}</span></button>
      ${svN ? `<p class="fine">${svN} point${svN > 1 ? 's' : ''} saved on this phone so far.</p>` : ''}
    </section>
    <section>
      <details class="fold"><summary><h2>Position in use</h2><span class="chev" aria-hidden="true"></span></summary>
      <p class="mono">lat ${g.lat}, lon ${g.lon}, map-up bearing ${g.bearing}°</p>
      <p class="fine">${model.surveyed ? 'Set by a site survey.' : 'Lined up against satellite imagery, which is good to a few metres. A site survey will tighten it.'}</p>
      ${store.get('geo') ? '<button class="btn" type="button" id="sv-clear">Forget the survey saved on this phone</button>' : ''}
    </details></section>
    <section>
      <details class="fold"><summary><h2>Admin tools on this phone</h2><span class="chev" aria-hidden="true"></span></summary>
      <p>${store.get('admin') ? 'On. This phone has the organiser tools above: the line marking camera (with Fix my spot and Calibrate), the 3D walk and publishing.' : 'Off. Turn this on to unlock the line marking camera, the 3D walk and publishing on this phone.'}</p>
      <button class="btn${store.get('admin') ? '' : ' btn-primary'}" type="button" id="adm">${store.get('admin') ? 'Turn admin tools off' : 'Turn admin tools on'}</button>
    </details></section>
    ${store.get('admin') ? `<section id="pub">
      <details class="fold"><summary><h2>Publish from this phone</h2><span class="chev" aria-hidden="true"></span></summary>
      ${hasKey() ? `<p>Set up. Survey results can be published for everyone with one tap.</p>
      <button class="btn" type="button" id="key-del">Remove the GitHub key</button>`
    : `<p>One-time setup so this phone can publish survey results for everyone.</p>
      <ol class="steps"><li>Open <a href="${KEY_URL}" target="_blank" rel="noopener">GitHub's new key page</a> and sign in.</li>
      <li>Name it Inverloch Farmers Market and pick the longest expiry.</li>
      <li>Under Repository access, pick Only select repositories, then inverloch-market.</li>
      <li>Under Permissions, set Contents to Read and write.</li>
      <li>Tap Generate token, copy it and paste it here.</li></ol>
      <div class="form2 one"><div><label class="field" for="key-in">GitHub key</label><input id="key-in" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="github_pat_…"></div></div>
      <button class="btn btn-primary btn-full key-save" type="button" id="key-save">Save the key</button>
      <p class="fine">The key stays on this phone only and can only change this app.</p>`}
    </details></section>` : ''}
    ${footer(false, true)}
  </main>`;

  setShare({ url: root, title: `${model.market.short}: find your stall site`, text: `Find your stall site at the ${model.market.short}.`, image: 'og/market.jpg', sheetTitle: 'Share the app' });
  const lkSite = app.querySelector('#lk-site'), lkName = app.querySelector('#lk-name'), lkUrl = app.querySelector('#lk-url'), lkCard = app.querySelector('.lk-card'), lkSave = app.querySelector('#lk-save');
  const lkLink = () => linkFor(model.byId.get(lkSite.value), clean(lkName.value), false);
  let lkT = 0, lkFile = null, lkGen = 0;
  // the picture is made ahead of time, so tapping Share can hand it straight to the phone
  const lkPaint = async () => {
    const u = lkLink(), st = model.byId.get(lkSite.value), n = clean(lkName.value), my = ++lkGen;
    lkUrl.textContent = u; lkFile = null; lkSave.removeAttribute('href');
    const cv = await makeShareCard(model, st, u, { who: 'stallholder', name: n });
    if (my !== lkGen || !lkCard.isConnected) return;
    cv.className = 'lk-pic'; lkCard.replaceChildren(cv);
    const fname = `site-${st.id}${n ? `-${n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}` : ''}.png`;
    lkSave.href = cv.toDataURL('image/png'); lkSave.download = fname;
    lkFile = await canvasFile(cv, fname);
  };
  lkSite.addEventListener('change', lkPaint);
  lkName.addEventListener('input', () => { clearTimeout(lkT); lkT = setTimeout(lkPaint, 250); });
  app.querySelector('#lk-copy').addEventListener('click', () => copy(lkLink(), 'Link copied'));
  app.querySelector('#lk-share').addEventListener('click', async () => {
    const st = model.byId.get(lkSite.value), n = clean(lkName.value);
    const nm = nextMarket(model.market);
    const text = `${n ? `${n}, your` : 'Your'} site at the ${model.market.short}${nm ? ` on ${formatDate(nm.date)}` : ''} is site ${st.id}${nm && nm.setup ? `. Set up from ${nm.setup}` : ''}. This link shows you where it is and walks you to it with your phone camera:`;
    if (!navigator.share) { copy(lkLink(), "Sharing isn't available here, so the link has been copied instead"); return; }
    const withPic = lkFile && navigator.canShare && navigator.canShare({ files: [lkFile] });
    try {
      // with a picture, the link goes in the message itself: some apps drop a separate link when a picture comes too
      await navigator.share(withPic ? { title: `Site ${st.id}`, text: `${text} ${lkLink()}`, files: [lkFile] } : { title: `Site ${st.id}`, text, url: lkLink() });
    } catch (e) { /* cancelled */ }
  });
  lkPaint();

  const qc = qrCanvas(root, 720); qc.className = 'qr';
  app.querySelector('.qr-box').appendChild(qc);
  app.querySelector('[data-act="saveqr"]').href = qc.toDataURL('image/png');
  const clr = app.querySelector('#sv-clear');
  if (clr) clr.onclick = () => {
    if (clr.dataset.armed) { store.del('geo'); store.del('geo', true); applyGeo(); toast('Survey forgotten on this phone'); route(); return; }
    clr.dataset.armed = '1'; clr.textContent = 'Tap again to forget the survey'; clr.classList.add('btn-danger');
    setTimeout(() => { if (clr.isConnected) { delete clr.dataset.armed; clr.textContent = 'Forget the survey saved on this phone'; clr.classList.remove('btn-danger'); } }, 5000);
  };

  const ks = app.querySelector('#key-save');
  if (ks) ks.onclick = async () => {
    ks.disabled = true; ks.textContent = 'Checking the key…';
    try { await saveKey(app.querySelector('#key-in').value); toast('Publishing is set up on this phone'); route(); }
    catch (e) { toast(e.message, 9000); ks.disabled = false; ks.textContent = 'Save the key'; }
  };
  const kd = app.querySelector('#key-del');
  if (kd) kd.onclick = () => {
    if (kd.dataset.armed) { forgetKey(); toast('GitHub key removed from this phone'); route(); return; }
    kd.dataset.armed = '1'; kd.textContent = 'Tap again to remove the key'; kd.classList.add('btn-danger');
    setTimeout(() => { if (kd.isConnected) { delete kd.dataset.armed; kd.textContent = 'Remove the GitHub key'; kd.classList.remove('btn-danger'); } }, 5000);
  };
  const on = app.querySelector('[data-act="adm-on"]');
  if (on) on.onclick = () => { store.set('admin', 1); toast('Admin tools on for this phone'); route(); window.scrollTo(0, 0); };
  const pb = app.querySelector('[data-act="paint"]');
  if (pb) pb.addEventListener('click', () => launch(null, 'ar', pb, { paint: true, visitor: false }));
  app.querySelector('#adm').addEventListener('click', () => {
    const on = !store.get('admin');
    if (on) store.set('admin', 1); else store.del('admin');
    toast(on ? 'Admin tools on for this phone' : 'Admin tools off for this phone'); route();
  });
  const cb = app.querySelector('[data-act="calib"]');
  if (cb) cb.addEventListener('click', () => {
    const D = window.DeviceOrientationEvent;
    const motion = D && typeof D.requestPermission === 'function' ? D.requestPermission().catch(() => 'denied') : null;
    openSurvey(model, { rootUrl: root, motion, calibrate: true,
      onUse(r, _pub, day) {
        store.set('geo', { lat: r.lat, lon: r.lon, bearing: r.bearing, day, rms: +r.rms.toFixed(2) }); store.del('calib');
        applyGeo(); toast('This phone is calibrated for today. The camera views use it.', 6000); route();
      },
      onClose() { if (history.state && history.state.survey) history.back(); if (location.hash === '#organiser') route(); } });
    try { history.pushState({ survey: 1 }, ''); } catch (e) { /* fine without it */ }
  });
  const cc = app.querySelector('[data-act="calib-clear"]');
  if (cc) cc.onclick = () => { store.del('geo'); applyGeo(); toast('Back to the published position'); route(); };
  app.querySelector('[data-act="survey"]').addEventListener('click', () => {
    const D = window.DeviceOrientationEvent;                        // iPhones only allow the compass from inside a tap
    const motion = D && typeof D.requestPermission === 'function' ? D.requestPermission().catch(() => 'denied') : null;
    openSurvey(model, { rootUrl: root, motion,
      onUse(r, pub) {
        store.set('geo', { lat: r.lat, lon: r.lon, bearing: r.bearing, ...(pub ? { pub: pub.version || 'same', t: Date.now() } : {}) }); applyGeo();
        toast(!pub ? 'Survey saved on this phone. The camera view now uses it.' : pub.same ? 'Already published. Nothing needed changing.' : `Published. Version ${pub.version} goes live for everyone in about a minute.`, pub ? 9000 : 4000);
        route();
      },
      onClose() { if (history.state && history.state.survey) history.back(); if (location.hash === '#organiser') route(); } });
    try { history.pushState({ survey: 1 }, ''); } catch (e) { /* fine without it */ }
  });
}

boot();
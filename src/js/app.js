import { buildModel, stallTitle, sizeText, nextMarket, dayWord, formatDate, esc, neighbourhoodBounds, solveSurvey } from './model.js';
import { MapView, drawPlan, fitView, loadPhoto } from './plan.js';
import { grabPermissions, GpsTrack, store } from './sensors.js';
import { rootUrl, makeShareCard, canvasFile, nativeShare, qrCanvas, shareText } from './share.js';
import { icon, toast, copyText, initUI, setShare, openShare, calendarFile, saveFile, directionsUrl } from './ui.js';

const app = document.getElementById('app');
const html = document.documentElement;
const params = new URLSearchParams(location.search);
const clean = (t) => String(t || '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
const PAGE_STALL = html.dataset.stall || params.get('s') || decodeURIComponent((location.pathname.match(/\/s\/([^/]+)\/?$/) || [])[1] || '');
const PAGE_NAME = clean(params.get('n'));
const VISITOR = params.has('visit');                       // a customer opening a stall's shared link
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
  <a href="#" data-ui="about">About Stall Finder</a>
  <p>${esc(model.market.mapCredit || '')}. Stall finder version <span class="ver">${esc(ver())}</span></p>
</footer>`;
function linkFor(s, name, visit) {
  const q = [];
  if (geoParam) q.push(`geo=${geoParam}`);
  if (visit) q.push('visit');
  if (name) q.push(`n=${encodeURIComponent(name)}`);
  return `${rootUrl()}s/${encodeURIComponent(s.id)}/${q.length ? `?${q.join('&')}` : ''}`;
}

function applyGeo() {
  const near = (o) => o && Math.abs(o.lat - data.geo.lat) < 0.02 && Math.abs(o.lon - data.geo.lon) < 0.02 && Number.isFinite(o.bearing);
  const m = (params.get('geo') || '').match(/^(-?\d+\.\d+),(-?\d+\.\d+),(-?\d+(?:\.\d+)?)$/);
  let ov = m ? { lat: +m[1], lon: +m[2], bearing: +m[3] } : null;
  if (near(ov)) store.set('geo', ov, true); else ov = store.get('geo') || store.get('geo', true);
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
  window.addEventListener('popstate', () => { if (viewer && !(history.state && history.state.viewer)) viewer.close(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkVersion(); });
  window.addEventListener('pageshow', (e) => { if (e.persisted) checkVersion(); });
  route();
  checkVersion();
}

function route() {
  if (viewer) viewer.close();
  cleanup.forEach((f) => f()); cleanup = [];
  const h = decodeURIComponent(location.hash.replace(/^#/, ''));
  let id = null;
  if (h.startsWith('site-')) id = h.slice(5);
  else if (!h) id = PAGE_STALL || null;
  if (!scrollToShare) window.scrollTo(0, 0);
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
  const groups = siteGroups(), when = nextLine(true);
  const chip = (x) => `<a class="bay" href="#site-${esc(x.id)}" data-id="${esc(x.id)}" ${x.name ? `title="${esc(x.name)}"` : ''}>${esc(x.id)}${x.name ? `<small>${esc(x.name)}</small>` : ''}</a>`;
  app.innerHTML = `<main class="page">
    <header class="banner">
      <h1>Find your stall site</h1>
      <p class="banner-sub">${esc(model.market.short)}, ${esc(model.market.venue)}</p>
      ${when ? `<p class="chip">${esc(when)}</p>` : ''}
    </header>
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
      <p class="fine lead">Grouped the way they sit on the ground. The gold patch shows where each group is.</p>
      ${groups.map((g, i) => `<div class="group">
        <div class="group-head"><canvas class="thumb" data-g="${i}" aria-hidden="true"></canvas><h3>Sites ${esc(g[0].id)} to ${esc(g[g.length - 1].id)}</h3></div>
        <div class="bays" role="list">${g.map(chip).join('')}</div>
      </div>`).join('')}
    </section>
    <section>
      <h2>The whole market</h2>
      <canvas class="map map-wide" aria-label="Site map of the market with every stall site numbered"></canvas>
      <p class="fine">Tap a site on the map to open it. Pinch to zoom.</p>
    </section>
    <section>
      <h2>How it works</h2>
      <ol class="steps"><li>Pick your site number.</li><li>See it on the site map and in 3D.</li><li>Follow the arrow with your phone camera.</li></ol>
    </section>
    ${footer(false)}
  </main>`;
  setShare({ url: rootUrl(), title: `Stall Finder: ${model.market.short}`, text: `Find your stall site at the ${model.market.short}, ${model.market.venue}.`, image: 'og/market.jpg', sheetTitle: 'Share Stall Finder' });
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
    app.querySelectorAll('.group').forEach((g) => { g.hidden = !!t && !g.querySelector('.bay:not(.off)'); });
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
      <div class="tools3">
        <button class="btn btn-quiet" type="button" data-act="3d">${icon('cube')}<span>View in 3D</span></button>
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
  setShare({ url, title: `${stallTitle(s)}, ${model.market.short}`, text: shareText(model, s), image: `og/${s.id}.jpg`, file: () => file, sheetTitle: visitor ? 'Share this stall' : `Share site ${s.id}` });
  cleanup.push(() => { alive = false; if (track) track.stop(); });
  const tEN = model.toEN(s.u, s.v), locStatus = app.querySelector('#loc-status');
  const label = (b, t) => { b.querySelector('span').textContent = t; };
  function locate(b) {
    if (track) { track.stop(); track = null; map.set({ user: null }); label(b, 'Locate me'); locStatus.hidden = true; return; }
    label(b, 'Finding you'); b.disabled = true; locStatus.hidden = false; locStatus.textContent = 'Looking for a GPS fix.';
    let first = true;
    track = new GpsTrack(model.geo);
    track.start((t) => {
      const [u, v] = model.fromEN(t.est.e, t.est.n), d = Math.hypot(t.est.e - tEN[0], t.est.n - tEN[1]);
      const onSite = d <= (model.geoCfg.radius || 300);
      map.set({ user: onSite ? { u, v, acc: t.raw.acc } : null });
      locStatus.textContent = onSite ? `You're about ${Math.round(d)} m from site ${s.id}. GPS is good to about ${Math.round(t.raw.acc)} m here.`
        : `You're about ${d < 950 ? `${Math.round(d)} m` : `${(d / 1000).toFixed(d < 9500 ? 1 : 0)} km`} away, so you're off this map. Try again when you get to ${model.market.venue}.`;
      if (first) {
        first = false; b.disabled = false; label(b, 'Hide me');
        if (onSite) { const pad = 8; map.fit({ u0: Math.min(u, s.u) - pad, v0: Math.min(v, s.v) - pad, u1: Math.max(u, s.u) + pad, v1: Math.max(v, s.v) + pad }, 6, true); }
      }
    }, (err) => {
      locStatus.textContent = err === 'denied' ? 'Location is switched off for this page. Allow it in your browser settings, then try again.' : "Your phone can't get a GPS fix yet. Stand in the open and try again.";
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
    if (act === 'ar' || act === '3d') launch(s, act, b);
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

async function launch(stall, mode, btn) {
  const perms = mode === 'ar' ? grabPermissions() : null;   // must start inside the tap
  btn.disabled = true;
  try {
    const { openViewer } = await import('./viewer.js');
    viewer = openViewer(model, stall, mode, perms, { visitor: VISITOR, onClose() { viewer = null; if (history.state && history.state.viewer) history.back(); } });
    try { history.pushState({ viewer: 1 }, ''); } catch (e) { /* fine without it */ }   // so the phone's back button closes the camera view
  } catch (e) {
    if (perms) perms.camera.then((st) => st.getTracks().forEach((t) => t.stop())).catch(() => {});
    toast('The 3D view could not start on this phone. The map still shows your site.', 7000);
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
      <h2>Send a stallholder their site</h2>
      <p>Pick the site and type the stall's name. Their link opens straight to that site, with their name on it.</p>
      <div class="form2">
        <div><label class="field" for="lk-site">Site</label><select id="lk-site">${model.stalls.map((x) => `<option value="${esc(x.id)}">Site ${esc(x.id)}</option>`).join('')}</select></div>
        <div><label class="field" for="lk-name">Stall name</label><input id="lk-name" maxlength="40" autocomplete="off" placeholder="e.g. Glade Honey"></div>
      </div>
      <div class="lk-out"><div class="lk-qr"></div>
        <div class="lk-side"><p class="mono" id="lk-url"></p>
          <div class="actions"><button class="btn btn-primary" type="button" id="lk-copy">Copy link</button><button class="btn" type="button" id="lk-share">${icon('share')}<span>Share</span></button></div></div>
      </div>
    </section>
    <section>
      <h2>Entry QR code</h2>
      <p>Print it for the gate, or send it to stallholders. It opens the stall finder.</p>
      <div class="qr-box"></div>
      <p class="mono">${esc(root)}</p>
      <div class="actions"><a class="btn" data-act="saveqr" download="stall-finder-qr.png">Save QR picture</a><a class="btn" href="poster.png" download="stall-finder-poster.png">Save A4 poster</a></div>
    </section>
    <section>
      <h2>Site survey</h2>
      <p>Optional. Do this on site to make the camera view sit tighter on the real ground. Stand on a line end or corner, tap that dot on the map, then record. Three dots spread well apart is plenty.</p>
      <canvas class="map map-wide" aria-label="Site map with survey points"></canvas>
      <p class="status" id="sv-status" role="status">Tap the white dot you're standing on.</p>
      <button class="btn btn-primary" type="button" id="sv-rec" disabled>Record my GPS here</button>
      <ol class="sv-list" id="sv-list"></ol>
      <div id="sv-out" hidden></div>
    </section>
    <section>
      <h2>Position in use</h2>
      <p class="mono">lat ${g.lat}, lon ${g.lon}, map-up bearing ${g.bearing}°</p>
      <p class="fine">${model.surveyed ? 'Set by a site survey.' : 'Lined up against satellite imagery, which is good to a few metres. A site survey will tighten it.'}</p>
      ${store.get('geo') ? '<button class="btn" type="button" id="sv-clear">Forget the survey saved on this phone</button>' : ''}
    </section>
    ${footer(false, true)}
  </main>`;

  setShare({ url: root, title: `Stall Finder: ${model.market.short}`, text: `Find your stall site at the ${model.market.short}.`, image: 'og/market.jpg', sheetTitle: 'Share Stall Finder' });
  const lkSite = app.querySelector('#lk-site'), lkName = app.querySelector('#lk-name'), lkUrl = app.querySelector('#lk-url'), lkQr = app.querySelector('.lk-qr');
  const lkLink = () => linkFor(model.byId.get(lkSite.value), clean(lkName.value), false);
  let lkT = 0;
  const lkPaint = () => { const u = lkLink(); lkUrl.textContent = u; lkQr.innerHTML = ''; const c = qrCanvas(u, 360); c.className = 'qr-s'; lkQr.appendChild(c); };
  lkSite.addEventListener('change', lkPaint);
  lkName.addEventListener('input', () => { clearTimeout(lkT); lkT = setTimeout(lkPaint, 250); });
  app.querySelector('#lk-copy').addEventListener('click', () => copy(lkLink(), 'Link copied'));
  app.querySelector('#lk-share').addEventListener('click', async () => {
    const st = model.byId.get(lkSite.value), n = clean(lkName.value);
    const text = `${n ? `${n}, your` : 'Your'} site at the ${model.market.short} is site ${st.id}. This link shows you where it is.`;
    if (!navigator.share) { copy(lkLink(), "Sharing isn't available here, so the link has been copied instead"); return; }
    try { await navigator.share({ title: `Site ${st.id}`, text, url: lkLink() }); } catch (e) { /* cancelled */ }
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

  const map = new MapView(app.querySelector('.map'), model, { controls: true });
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
      if (!fixes.length && gps.raw && performance.now() - gps.raw.t < 30000) fixes.push({ ...gps.raw });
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
    out.hidden = false;
    out.innerHTML = `<h3>Survey result</h3>
      <p class="mono" id="sv-text">"lat": ${r.lat}, "lon": ${r.lon}, "bearing": ${r.bearing}, "surveyed": true</p>
      <p class="fine">Fit error ${r.rms.toFixed(1)} m across ${done.length} points${Math.abs(r.scale - 1) > 0.08 ? `. Distances are out by ${Math.round(Math.abs(r.scale - 1) * 100)}%, so re-check which dots were used` : ''}.</p>
      <div class="actions"><button class="btn btn-primary" type="button" id="sv-use">Use it on this phone</button><button class="btn" type="button" id="sv-copy">Copy the numbers</button><button class="btn" type="button" id="sv-link">Copy a surveyed link</button></div>`;
    out.querySelector('#sv-use').onclick = () => { store.set('geo', { lat: r.lat, lon: r.lon, bearing: r.bearing }); applyGeo(); toast('Survey saved on this phone'); route(); };
    out.querySelector('#sv-copy').onclick = () => copy(out.querySelector('#sv-text').textContent, 'Numbers copied');
    out.querySelector('#sv-link').onclick = () => copy(`${root}?geo=${param}`, 'Surveyed link copied');
  }
  cleanup.push(() => map.destroy());
}

boot();

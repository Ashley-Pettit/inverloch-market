// App chrome shared by every screen: top bar, bottom sheets, menu, Share, Get the app, About,
// calendar files, directions, and the offline service worker.
import { esc } from './model.js';
import { qrCanvas } from './share.js';

const ICONS = {
  pin: '<path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  cube: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/>',
  locate: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  share: '<path d="M12 15V4M8 8l4-4 4 4M5 13v6h14v-6"/>',
  go: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  tools: '<path d="M14.5 6.5a4 4 0 0 0-5.3 5.3L4 17l3 3 5.2-5.2a4 4 0 0 0 5.3-5.3l-2.6 2.6-2.4-.6-.6-2.4z"/>',
  out: '<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>',
  cal: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  car: '<path d="M5 16V11l2-5h10l2 5v5M5 16h14M5 16v2M19 16v2"/><circle cx="8.5" cy="13" r=".6"/><circle cx="15.5" cy="13" r=".6"/>',
  tick: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  call: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1z"/>',
  dots: '<circle cx="12" cy="5" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="12" cy="19" r="1.2"/>',
  hdots: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
  plus: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 8v8M8 12h8"/>',
};
export const icon = (n, w = 20) => `<svg class="ic" viewBox="0 0 24 24" width="${w}" height="${w}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n]}</svg>`;
export const MARK = '<svg class="mark" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9" fill="#00338d"/><path d="M5 14.5 16 6.5l11 8z" fill="#fff"/><rect x="5" y="14.5" width="22" height="3.6" rx="0.8" fill="#f7c100"/><path d="M7.4 18.1v7.4M24.6 18.1v7.4M4.5 25.5h23" stroke="#fff" stroke-width="2" stroke-linecap="round"/><rect x="11" y="21" width="10" height="2.6" rx="0.6" fill="#fff" opacity=".9"/></svg>';

const ua = navigator.userAgent;
const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isAndroid = /Android/.test(ua);
export const device = isIOS ? { os: 'ios', browser: /CriOS/.test(ua) ? 'Chrome' : /FxiOS/.test(ua) ? 'Firefox' : /EdgiOS/.test(ua) ? 'Edge' : 'Safari' }
  : isAndroid ? { os: 'android', browser: /SamsungBrowser/.test(ua) ? 'Samsung' : 'Chrome' } : { os: 'desktop', browser: '' };
// Where to switch location on for this browser, in plain words.
export function locationHelp() {
  if (device.os === 'ios') return `In iPhone Settings, go to Privacy & Security, Location Services, ${device.browser === 'Safari' ? 'Safari Websites' : device.browser}. Choose While Using the App and turn on Precise Location.`;
  if (device.os === 'android') return `In your phone's Settings, turn Location on, and allow location for ${device.browser === 'Samsung' ? 'Samsung Internet' : 'Chrome'}.`;
  return 'Allow location for this page in your browser.';
}
export const standalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
const inFrame = (() => { try { return window.self !== window.top; } catch (e) { return true; } })();
let installEvt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; });
window.addEventListener('appinstalled', () => { installEvt = null; toast('Inverloch Farmers Market is on your home screen'); });

let ctx = { market: null, version: 'dev', rootUrl: '' };
let shareTarget = null;

export function toast(msg, ms = 4200) {
  let t = document.querySelector('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('on');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), ms);
}
export async function copyText(text, okMsg) {
  try { await navigator.clipboard.writeText(text); toast(okMsg); }
  catch (e) { toast('Could not copy. Press and hold the link to copy it.'); }
}

// ------------------------------------------------------------------ top bar
export function initUI(c) {
  ctx = { ...ctx, ...c };
  const bar = document.createElement('header');
  bar.className = 'topbar';
  bar.innerHTML = `<a class="tb-home" href="./#find" aria-label="Inverloch Farmers Market, all sites">${MARK}<span>Inverloch Farmers Market</span></a>
    <div class="tb-actions">
      <button class="tb-btn" type="button" id="tb-share" aria-label="Share">${icon('share', 22)}</button>
      <button class="tb-btn" type="button" id="tb-menu" aria-label="Menu" aria-haspopup="dialog">${icon('menu', 22)}</button>
    </div>`;
  document.body.prepend(bar);
  bar.querySelector('#tb-share').addEventListener('click', () => openShare());
  bar.querySelector('#tb-menu').addEventListener('click', openMenu);
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-ui]'); if (!a) return;
    e.preventDefault();
    ({ share: () => openShare(), install: openInstall, about: openAbout, menu: openMenu })[a.dataset.ui]?.();
  });
  registerWorker();
}
export function setShare(t) { shareTarget = t; }

// ------------------------------------------------------------------ bottom sheet
let sheetEl = null, scrimEl = null, lastFocus = null, closing = 0;
function ensureSheet() {
  if (sheetEl) return;
  scrimEl = document.createElement('div'); scrimEl.className = 'scrim'; scrimEl.hidden = true;
  sheetEl = document.createElement('div'); sheetEl.className = 'sheet'; sheetEl.hidden = true;
  sheetEl.setAttribute('role', 'dialog'); sheetEl.setAttribute('aria-modal', 'true'); sheetEl.setAttribute('aria-labelledby', 'sheet-title'); sheetEl.tabIndex = -1;
  document.body.append(scrimEl, sheetEl);
  scrimEl.addEventListener('click', closeSheet);
  document.addEventListener('keydown', (e) => {
    if (sheetEl.hidden) return;
    if (e.key === 'Escape') closeSheet();
    if (e.key === 'Tab') {                                       // keep focus inside the sheet
      const f = [...sheetEl.querySelectorAll('button, a[href], input, select, [tabindex="0"]')].filter((x) => !x.disabled && x.offsetParent);
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  });
  // drag the sheet down to close it
  let y0 = null, dy = 0;
  sheetEl.addEventListener('touchstart', (e) => { y0 = sheetEl.scrollTop <= 0 && e.touches.length === 1 ? e.touches[0].clientY : null; dy = 0; }, { passive: true });
  sheetEl.addEventListener('touchmove', (e) => {
    if (y0 == null) return;
    dy = e.touches[0].clientY - y0;
    if (dy > 0 && sheetEl.scrollTop <= 0) { sheetEl.style.transition = 'none'; sheetEl.style.transform = `translateY(${dy}px)`; }
    else if (dy < -6) { y0 = null; sheetEl.style.transition = ''; sheetEl.style.transform = ''; }
  }, { passive: true });
  const end = () => { if (y0 == null) return; sheetEl.style.transition = ''; sheetEl.style.transform = ''; if (dy > 90) closeSheet(); y0 = null; };
  sheetEl.addEventListener('touchend', end, { passive: true }); sheetEl.addEventListener('touchcancel', end, { passive: true });
}
export function openSheet(title, body, after) {
  ensureSheet(); clearTimeout(closing);
  lastFocus = document.activeElement;
  sheetEl.innerHTML = `<div class="grab" aria-hidden="true"></div>
    <div class="sh-head"><h2 id="sheet-title">${title}</h2><button class="sh-x" type="button" aria-label="Close">${icon('x', 22)}</button></div>
    <div class="sh-body">${body}</div>`;
  sheetEl.querySelector('.sh-x').addEventListener('click', closeSheet);
  scrimEl.hidden = false; sheetEl.hidden = false;
  document.documentElement.classList.add('sheet-open');
  requestAnimationFrame(() => { scrimEl.classList.add('on'); sheetEl.classList.add('on'); });
  setTimeout(() => sheetEl.focus({ preventScroll: true }), 30);
  if (after) after(sheetEl);
}
export function closeSheet() {
  if (!sheetEl || sheetEl.hidden) return;
  scrimEl.classList.remove('on'); sheetEl.classList.remove('on');
  document.documentElement.classList.remove('sheet-open');
  closing = setTimeout(() => { sheetEl.hidden = true; scrimEl.hidden = true; sheetEl.innerHTML = ''; }, 220);
  if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
}

// ------------------------------------------------------------------ menu
function openMenu() {
  const row = (ic, label, attr, sub = '') => `<li><a class="mrow" ${attr}>${icon(ic)}<span><b>${label}</b>${sub ? `<small>${sub}</small>` : ''}</span></a></li>`;
  const app = standalone()
    ? `<li><div class="mrow done">${icon('tick')}<span><b>You're using the app</b><small>It's on your home screen</small></span></div></li>`
    : row('phone', 'Get the app', 'href="#" data-ui="install"', 'Add it to your home screen. Works with no signal.');
  openSheet('Menu', `<ul class="mlist">
      ${row('share', 'Share the app', 'href="#" data-ui="share"', 'Send the link, or show the QR code')}
      ${app}
      ${row('cube', 'Walk the market in 3D', 'href="./#walk" data-close', 'Look around the layout, with an example stall on every site')}
      ${row('info', 'About', 'href="#" data-ui="about"', 'Where the map comes from, and your privacy')}
      ${row('tools', 'Organiser tools', 'href="./#organiser" data-close', 'Links for stallholders, QR poster, site survey')}
      ${row('out', 'Lions Club market page', `href="${esc(ctx.market.info)}" rel="noopener" target="_blank" data-close`, 'Dates, fees and applications')}
    </ul>
    <p class="fine center">App version <span class="ver">${esc(ctx.version)}</span></p>`, (el) => {
    el.querySelectorAll('[data-close]').forEach((a) => a.addEventListener('click', () => closeSheet()));
  });
}

// ------------------------------------------------------------------ share
export function openShare(t = shareTarget) {
  if (!t) return;
  const url = t.url, host = url.replace(/^https?:\/\//, '').replace(/[?#].*$/, '').replace(/\/$/, '');
  const canShare = typeof navigator.share === 'function';
  openSheet(esc(t.sheetTitle || 'Share'), `
    <div class="share-prev">${t.image ? `<img src="${esc(t.image)}" alt="" width="1200" height="630">` : ''}<div><b>${esc(t.title)}</b><span>${esc(host)}</span></div></div>
    <div class="linkbox"><input type="text" readonly value="${esc(url)}" aria-label="Link"><button class="btn" type="button" data-s="copy">${icon('copy', 18)}<span>Copy</span></button></div>
    ${canShare ? `<button class="btn btn-primary btn-big btn-full" type="button" data-s="share">${icon('share')}<span>Share</span></button>` : ''}
    <div class="qr-row"><div class="qr-slot"></div><p><b>Show this code</b>Someone next to you can scan it with their phone camera to open the same page.</p></div>`, (el) => {
    const c = qrCanvas(url, 480); c.className = 'qr-m'; c.setAttribute('aria-label', 'QR code for the link'); c.setAttribute('role', 'img');
    el.querySelector('.qr-slot').appendChild(c);
    const input = el.querySelector('input'); input.addEventListener('focus', () => input.select());
    el.querySelector('[data-s="copy"]').addEventListener('click', () => copyText(url, 'Link copied'));
    const sh = el.querySelector('[data-s="share"]');
    if (sh) sh.addEventListener('click', async () => {
      const data = { title: t.title, text: t.text, url };
      const file = t.file ? t.file() : null;
      try {
        if (file && navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ ...data, files: [file] });
        else await navigator.share(data);
        closeSheet();
      } catch (e) { if (e && e.name !== 'AbortError') copyText(url, "Sharing isn't available here, so the link has been copied instead"); }
    });
  });
}

// ------------------------------------------------------------------ get the app
function openInstall() {
  const K = { share: icon('share', 16), plus: icon('plus', 16), dots: icon('dots', 16), more: icon('hdots', 16) };
  let body;
  const lead = '<p>Add Inverloch Farmers Market to your home screen and it opens full screen from its own icon. Once it has opened once, the map and the camera view still work with no signal at The Glade.</p>';
  if (standalone()) body = `<div class="ok-line">${icon('tick')} You're using the app</div>`;
  else if (inFrame) {
    body = `${lead}<p>Open the link in Safari (iPhone) or Chrome (Android), then add it from there.</p>
      <div class="linkbox"><input type="text" readonly value="${esc(ctx.rootUrl)}" aria-label="Link"><button class="btn" type="button" data-s="copy">${icon('copy', 18)}<span>Copy</span></button></div>`;
  } else if (installEvt) {
    body = `${lead}<button class="btn btn-primary btn-big btn-full" type="button" data-s="install">${icon('phone')}<span>Install the app</span></button>`;
  } else if (device.os === 'ios') {
    const first = device.browser === 'Safari'
      ? `<li>Tap the Share button ${K.share} at the bottom of Safari.<small>On newer iPhones it's inside the ${K.more} button.</small></li>`
      : `<li>Tap the Share button ${K.share} in ${device.browser}'s address bar or menu.<small>If there's no Add to Home Screen option, open the page in Safari instead.</small></li>`;
    body = `${lead}<ol class="isteps">${first}<li>Scroll down and tap <b>Add to Home Screen</b> ${K.plus}</li><li>Tap <b>Add</b>. The Inverloch Farmers Market icon is now on your home screen.</li></ol>`;
  } else if (device.os === 'android') {
    body = device.browser === 'Samsung'
      ? `${lead}<ol class="isteps"><li>Tap the menu <b>☰</b> at the bottom right.</li><li>Tap <b>Add page to</b>, then <b>Home screen</b>.</li><li>Tap <b>Add</b>.</li></ol>`
      : `${lead}<ol class="isteps"><li>Tap the menu ${K.dots} at the top right of Chrome.</li><li>Tap <b>Add to Home screen</b> or <b>Install app</b>.</li><li>Tap <b>Install</b>. Inverloch Farmers Market opens full screen, like any other app.</li></ol>`;
  } else {
    body = `${lead}<div class="qr-row"><div class="qr-slot"></div><p><b>Open it on your phone</b>Point your phone's camera at this code, then tap Menu and Get the app there.</p></div>`;
  }
  openSheet('Get the app', `<div class="appcard">${MARK}<div><b>Inverloch Farmers Market</b><span>Find your stall site</span></div></div>${body}`, (el) => {
    const slot = el.querySelector('.qr-slot'); if (slot) { const c = qrCanvas(ctx.rootUrl, 480); c.className = 'qr-m'; slot.appendChild(c); }
    const cp = el.querySelector('[data-s="copy"]'); if (cp) cp.addEventListener('click', () => copyText(ctx.rootUrl, 'Link copied'));
    const ib = el.querySelector('[data-s="install"]');
    if (ib) ib.addEventListener('click', async () => { const ev = installEvt; installEvt = null; ev.prompt(); try { await ev.userChoice; } catch (e) { /* ignore */ } closeSheet(); });
  });
}

// ------------------------------------------------------------------ about
function openAbout() {
  const m = ctx.market, c = m.contact || {};
  openSheet('About this app', `<div class="prose">
    <p>This app shows stallholders at the ${esc(m.name)} where their site is at ${esc(m.venue)}: on the site map and through the phone camera.</p>
    <h3>Where the map comes from</h3>
    <p>The Lions Club's site map from August 2026, lined up with satellite imagery. Positions are good to a few metres, so the painted line on the grass is always the final word.</p>
    <h3>Your privacy</h3>
    <p>The camera, motion and location stay on your phone. Nothing is recorded or sent anywhere. This phone only remembers the last site you opened and any stall name you add.</p>
    ${c.name ? `<h3>Questions about your site</h3>
    <p>Market enquiries: ${esc(c.name)}${c.phone ? `, <a href="tel:${esc(c.phone.replace(/\s/g, ''))}">${esc(c.phone)}</a>` : ''}${c.email ? `, <a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : ''}.</p>` : ''}
    <p><a href="${esc(m.info)}" rel="noopener" target="_blank">Market details on the Lions Club page</a></p>
    <p class="fine">App version <span class="ver">${esc(ctx.version)}</span></p>
  </div>`);
}

// ------------------------------------------------------------------ market day helpers
function melbourneUTC(y, mo, d, h, mi) {
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'Australia/Melbourne', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  let t = Date.UTC(y, mo - 1, d, h, mi) - 10 * 3600000;
  for (let i = 0; i < 2; i++) {
    const p = Object.fromEntries(fmt.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    const shown = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute);
    t += Date.UTC(y, mo - 1, d, h, mi) - shown;
  }
  return new Date(t);
}
const clock = (s) => { const m = String(s || '').match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i); if (!m) return null; let h = +m[1] % 12; if (/pm/i.test(m[3])) h += 12; return [h, +(m[2] || 0)]; };
const stamp = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const icsText = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');

// An .ics calendar file for a market day. For stallholders it starts at set-up and reminds them the evening before.
export function calendarFile(market, day, { title, url, site, setup }) {
  const [open, close] = String(day.hours).split(/\s+to\s+/);
  const from = clock(setup && day.setup ? day.setup : open) || [8, 0], to = clock(close) || [13, 0];
  const y = day.date.getFullYear(), mo = day.date.getMonth() + 1, d = day.date.getDate();
  const start = melbourneUTC(y, mo, d, ...from), end = melbourneUTC(y, mo, d, ...to);
  const desc = [site ? `Your site: ${site}. ` : '', setup && day.setup ? `Set-up opens ${day.setup}. Market ${day.hours}. ` : `Market ${day.hours}. `, url ? `Find it: ${url}` : ''].join('');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Stall Finder//Inverloch//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    `UID:${stamp(start)}-${site || 'visit'}@stall-finder`, `DTSTAMP:${stamp(new Date())}`, `DTSTART:${stamp(start)}`, `DTEND:${stamp(end)}`,
    `SUMMARY:${icsText(title)}`, `LOCATION:${icsText(`${market.venue}, ${market.address}`)}`, `DESCRIPTION:${icsText(desc)}`, url ? `URL:${url}` : '',
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(title)}`, `TRIGGER:${setup ? '-PT12H' : '-PT1H'}`, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].filter(Boolean);
  return new File([lines.join('\r\n') + '\r\n'], 'market-day.ics', { type: 'text/calendar' });
}
export function saveFile(file) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
}
export function directionsUrl(lat, lon, label) {
  return isIOS ? `https://maps.apple.com/?daddr=${lat},${lon}&q=${encodeURIComponent(label)}&dirflg=d`
    : `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`;
}

// ------------------------------------------------------------------ offline
function registerWorker() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext || inFrame || ctx.version === 'dev') return;
  const go = () => navigator.serviceWorker.register('sw.js').catch(() => { /* the app still works online */ });
  if (document.readyState === 'complete') setTimeout(go, 1500); else window.addEventListener('load', () => setTimeout(go, 1500));   // after the page has settled
}

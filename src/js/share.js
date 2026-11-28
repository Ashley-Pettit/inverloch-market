// Share links, QR codes and the share card image.
import qrcode from '../vendor/qrcode.js';
import { drawPlan, fitView, loadPhoto, C, STENCIL, TEXT } from './plan.js';
import { stallTitle, nextMarket, formatDate, neighbourhoodBounds } from './model.js';

// The public address of the stall finder (stamped in at build time), or wherever this copy is running.
export const rootUrl = () => {
  if (document.documentElement.dataset.site) return document.documentElement.dataset.site;
  try { return new URL('.', document.baseURI).href; } catch (e) { return location.href.split(/[?#]/)[0]; }
};
export function stallUrl(stall, geoParam) {
  return `${rootUrl()}s/${encodeURIComponent(stall.id)}/${geoParam ? `?geo=${geoParam}` : ''}`;
}

export function drawQr(ctx, text, x, y, size, quiet = 4) {
  const qr = qrcode(0, 'M'); qr.addData(text); qr.make();
  const n = qr.getModuleCount(), cell = size / (n + quiet * 2);
  ctx.fillStyle = '#fff'; ctx.fillRect(x, y, size, size);
  ctx.fillStyle = '#10201a';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (qr.isDark(r, c)) ctx.fillRect(x + (c + quiet) * cell, y + (r + quiet) * cell, Math.ceil(cell), Math.ceil(cell));
  }
}
export function qrCanvas(text, size = 720) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  drawQr(c.getContext('2d'), text, 0, 0, size);
  return c;
}

// The picture that goes with a shared link. who: 'visitor' (a stall telling customers where it is)
// or 'stallholder' (the organisers sending a stall its site). name: the stall's name, if known.
export async function makeShareCard(model, stall, url, { who = 'visitor', name = stall.name } = {}) {
  await Promise.all([document.fonts.load(`800 100px ${STENCIL}`), document.fonts.load(`700 40px ${TEXT}`), document.fonts.load(`400 40px ${TEXT}`)]).catch(() => {});
  const photo = await loadPhoto(model);
  const W = 1080, H = 1350, M = 64, mine = who === 'stallholder';
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  g.fillStyle = C.turfDark; g.fillRect(0, 0, W, H);
  const fit = (text, weight, size, max, family = TEXT) => { do { g.font = `${weight} ${size}px ${family}`; size -= 2; } while (size > 20 && g.measureText(text).width > max); };

  // painted bay with the site number
  const bx = M, by = 64, bw = 300, bh = 240;
  g.fillStyle = '#1f5a36'; g.beginPath(); if (g.roundRect) g.roundRect(bx, by, bw, bh, 40); else g.rect(bx, by, bw, bh); g.fill();
  g.fillStyle = C.marker; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `800 ${stall.id.length > 2 ? 120 : 160}px ${STENCIL}`; g.fillText(stall.id, bx + bw / 2, by + bh / 2 + 6);

  // words beside it
  const tx = bx + bw + 40, tw = W - tx - M;
  g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  const top = mine ? (name ? `${name}, your site is` : 'Your stall site is') : 'Find us at';
  g.fillStyle = '#fff'; fit(top, 700, 50, tw); g.fillText(top, tx, by + 70);
  g.fillStyle = C.marker; fit(`Site ${stall.id}`, 800, 110, tw, STENCIL); g.fillText(`Site ${stall.id}`, tx, by + 184);
  const sub = mine ? `About ${Math.round(stall.w)} by ${Math.round(stall.d)} m` : (name || '');
  if (sub) { g.fillStyle = '#fff'; fit(sub, 700, 40, tw); g.fillText(sub, tx, by + 238); }
  const nm = nextMarket(model.market);
  g.fillStyle = '#fff'; fit(model.market.short || model.market.name, 700, 44, W - 2 * M); g.fillText(model.market.short || model.market.name, M, 392);
  const when = nm ? `${formatDate(nm.date)}, ${mine && nm.setup ? `set up from ${nm.setup}` : nm.hours}` : '';
  g.fillStyle = 'rgba(255,255,255,.86)'; fit(`${model.market.venue}, Inverloch${when ? `. ${when}` : ''}`, 400, 34, W - 2 * M);
  g.fillText(`${model.market.venue}, Inverloch${when ? `. ${when}` : ''}`, M, 440);

  // close-up map of the site and its neighbours, with the whole market as a small inset
  const mx = M, my = 486, mw = W - 2 * M, mh = 520;
  const mc = document.createElement('canvas'); mc.width = mw; mc.height = mh;
  const nb = neighbourhoodBounds(stall, 9), B = model.bounds;
  const span = Math.max(nb.u1 - nb.u0, (nb.v1 - nb.v0) * mw / mh, 30), half = span / 2, halfV = half * mh / mw;
  const keep = (c, lo, hi, h) => (hi - lo > 2 * h ? Math.min(Math.max(c, lo + h), hi - h) : (lo + hi) / 2);   // stay on the photo
  const cu = keep((nb.u0 + nb.u1) / 2, B.u0, B.u1, half), cvv = keep((nb.v0 + nb.v1) / 2, B.v0, B.v1, halfV);
  const zb = { u0: cu - half, u1: cu + half, v0: cvv - halfV, v1: cvv + halfV };
  const zv = fitView(zb, mw, mh, 0);
  drawPlan(mc.getContext('2d'), model, zv, { photo, target: stall, labels: true, landmarks: false });
  const box = (x, y, w, h, r) => { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); };
  g.save(); box(mx, my, mw, mh, 18); g.clip(); g.drawImage(mc, mx, my); g.restore();
  g.lineWidth = 6; g.strokeStyle = '#fff'; box(mx, my, mw, mh, 18); g.stroke();
  const px = mx + zv.ox + stall.u * zv.s, py = my + zv.oy - stall.v * zv.s;
  g.beginPath(); g.arc(px, py, Math.max(stall.w, 3) * zv.s * 0.95, 0, 7); g.lineWidth = 8; g.strokeStyle = C.marker; g.stroke();
  const iw = 250, ih = Math.round(iw * (model.bounds.v1 - model.bounds.v0) / (model.bounds.u1 - model.bounds.u0)), ix = mx + mw - iw - 18, iy = my + mh - ih - 18;
  const ic = document.createElement('canvas'); ic.width = iw; ic.height = ih;
  const iv = fitView(model.bounds, iw, ih, 0);
  drawPlan(ic.getContext('2d'), model, iv, { photo, target: stall, labels: false, landmarks: false });
  g.fillStyle = '#fff'; box(ix - 5, iy - 5, iw + 10, ih + 10, 10); g.fill(); g.drawImage(ic, ix, iy);
  g.beginPath(); g.arc(ix + iv.ox + stall.u * iv.s, iy + iv.oy - stall.v * iv.s, 12, 0, 7); g.lineWidth = 4; g.strokeStyle = C.marker; g.stroke();

  // QR and what it does
  const qy = my + mh + 40, qs = H - qy - 52;
  drawQr(g, url, M, qy, qs, 3);
  const cx = M + qs + 40, cw = W - cx - M;
  g.fillStyle = '#fff'; g.textAlign = 'left';
  const [l1, l2] = mine ? ['Scan to find your', 'site with your camera'] : ['Scan for the way', 'to our stall'];
  fit(l1, 700, 48, cw); g.fillText(l1, cx, qy + 70); fit(l2, 700, 48, cw); g.fillText(l2, cx, qy + 130);
  g.font = `400 28px ${TEXT}`; g.fillStyle = 'rgba(255,255,255,.8)';
  fit(url.replace(/^https?:\/\//, '').replace(/\?.*$/, ''), 400, 28, cw); g.fillText(url.replace(/^https?:\/\//, '').replace(/\?.*$/, ''), cx, qy + qs - 14);
  return cv;
}

export const canvasFile = (canvas, name) => new Promise((res) => canvas.toBlob((b) => res(b ? new File([b], name, { type: 'image/png' }) : null), 'image/png'));

export function shareText(model, stall) {
  const nm = nextMarket(model.market);
  return `${stall.name ? `${stall.name} is` : "We're"} at site ${stall.id} at the ${model.market.short || model.market.name}, ${model.market.venue}${nm ? `, ${formatDate(nm.date)}` : ''}. Here's the way to ${stall.name ? 'the' : 'our'} stall.`;
}

// Must be called straight from a tap, with the file already made.
export async function nativeShare(model, stall, url, file) {
  const data = { title: `${stallTitle(stall)}, ${model.market.short || model.market.name}`, text: shareText(model, stall), url };
  if (!navigator.share) return 'unsupported';
  try {
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ ...data, files: [file] });
    else await navigator.share(data);
    return 'shared';
  } catch (e) { return e && e.name === 'AbortError' ? 'cancelled' : 'unsupported'; }
}

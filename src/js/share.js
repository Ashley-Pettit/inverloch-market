// Share links, QR codes and the share card image.
import qrcode from '../vendor/qrcode.js';
import { drawPlan, fitView, loadPhoto, C, STENCIL, TEXT } from './plan.js';
import { stallTitle, nextMarket, formatDate } from './model.js';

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

export async function makeShareCard(model, stall, url) {
  await Promise.all([document.fonts.load(`800 100px ${STENCIL}`), document.fonts.load(`700 40px ${TEXT}`), document.fonts.load(`400 40px ${TEXT}`)]).catch(() => {});
  const photo = await loadPhoto(model);
  const W = 1080, H = 1350, M = 64;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  g.fillStyle = C.turfDark; g.fillRect(0, 0, W, H);

  // painted bay with the site number
  const bx = M, by = 70, bw = 380, bh = 300;
  g.fillStyle = '#1f5a36'; g.beginPath(); if (g.roundRect) g.roundRect(bx, by, bw, bh, 48); else g.rect(bx, by, bw, bh); g.fill();
  g.fillStyle = C.marker; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `800 ${stall.id.length > 2 ? 150 : 190}px ${STENCIL}`; g.fillText(stall.id, bx + bw / 2, by + bh / 2 + 8);

  // words
  const tx = bx + bw + 44, tw = W - tx - M;
  g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.fillStyle = '#fff';
  g.font = `700 60px ${TEXT}`; g.fillText('Find us at', tx, by + 78, tw);
  g.fillStyle = C.marker; g.font = `800 104px ${STENCIL}`; g.fillText(`Site ${stall.id}`, tx, by + 190, tw);
  g.fillStyle = '#fff'; g.font = `700 40px ${TEXT}`;
  if (stall.name) g.fillText(stall.name, tx, by + 258, tw);
  const nm = nextMarket(model.market);
  g.font = `700 44px ${TEXT}`; g.fillText(model.market.short || model.market.name, M, 458, W - 2 * M);
  g.font = `400 36px ${TEXT}`; g.fillStyle = 'rgba(255,255,255,.86)';
  g.fillText(`${model.market.venue}, Inverloch${nm ? `. ${formatDate(nm.date)}, ${nm.hours}` : ''}`, M, 510, W - 2 * M);

  // map
  const mx = M, my = 560, mw = W - 2 * M, mh = Math.round(mw * (model.bounds.v1 - model.bounds.v0) / (model.bounds.u1 - model.bounds.u0));
  const mc = document.createElement('canvas'); mc.width = mw; mc.height = mh;
  drawPlan(mc.getContext('2d'), model, fitView(model.bounds, mw, mh), { photo, target: stall, labels: false, landmarks: false });
  const box = () => { g.beginPath(); if (g.roundRect) g.roundRect(mx, my, mw, mh, 18); else g.rect(mx, my, mw, mh); };
  g.save(); box(); g.clip(); g.drawImage(mc, mx, my); g.restore();
  g.lineWidth = 6; g.strokeStyle = '#fff'; box(); g.stroke();
  // pointer to the site on the map
  const v = fitView(model.bounds, mw, mh), px = mx + v.ox + stall.u * v.s, py = my + v.oy - stall.v * v.s;
  g.beginPath(); g.arc(px, py, 34, 0, 7); g.lineWidth = 8; g.strokeStyle = C.marker; g.stroke();

  // QR and call to action
  const qy = my + mh + 44, qs = H - qy - 56;
  drawQr(g, url, M, qy, qs, 3);
  g.fillStyle = '#fff'; g.textAlign = 'left'; g.font = `700 50px ${TEXT}`;
  const cx = M + qs + 40, cw = W - cx - M;
  g.fillText('Scan for the way', cx, qy + 70, cw); g.fillText('to our stall', cx, qy + 132, cw);
  g.font = `400 30px ${TEXT}`; g.fillStyle = 'rgba(255,255,255,.8)';
  g.fillText(url.replace(/^https?:\/\//, '').replace(/\?.*$/, ''), cx, qy + qs - 16, cw);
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

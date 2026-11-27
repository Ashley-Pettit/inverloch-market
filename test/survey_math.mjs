import fs from 'node:fs';
import { buildModel, solveSurvey } from '../src/js/model.js';
const data = JSON.parse(fs.readFileSync(new URL('../src/data/market.json', import.meta.url)));
const guess = buildModel(data);                                   // what the app ships with (rough)
// pretend the real ground is 23 m east, 9 m south of the guess and swung 17 degrees
const truthLL = guess.geo.toLL(23, -9);
const truth = buildModel(data, { lat: truthLL[0], lon: truthLL[1], bearing: 17 });
const rnd = (() => { let s = 7; return () => { s = (s * 16807) % 2147483647; return s / 2147483647 - 0.5; }; })();
for (const noise of [0, 3]) {
  const pts = ['B0', 'J0', 'D1', 'K2'].map((id) => {
    const p = data.site.pegs.find((x) => x.id === id);
    const [e, n] = truth.toEN(p.u, p.v);                          // true metres from the true anchor
    const [lat, lon] = truth.geo.toLL(e + rnd() * 2 * noise, n + rnd() * 2 * noise);   // what the phone's GPS would report
    const [ge, gn] = guess.geo.toEN(lat, lon);                    // measured against the app's current anchor
    return { u: p.u, v: p.v, e: ge, n: gn };
  });
  const r = solveSurvey(guess, pts);
  const fixed = buildModel(data, r);
  // how far is each stall from where it truly is, after applying the survey?
  let worst = 0;
  for (const s of truth.stalls) {
    const [te, tn] = truth.toEN(s.u, s.v), tl = truth.geo.toLL(te, tn);
    const [fe, fn] = fixed.toEN(s.u, s.v), fl = fixed.geo.toLL(fe, fn);
    const d = Math.hypot(...truth.geo.toEN(fl[0], fl[1]).map((x, i) => x - [te, tn][i]));
    worst = Math.max(worst, d);
  }
  console.log(`GPS noise ±${noise} m -> bearing ${r.bearing} (true 17), fit ${r.rms.toFixed(2)} m, scale ${r.scale.toFixed(3)}, worst stall error ${worst.toFixed(2)} m`);
}
const s = guess.byId.get('23');
console.log('site 23 neighbours:', s.nb.left && s.nb.left.id, s.nb.right && s.nb.right.id, '| round trip', guess.fromEN(...guess.toEN(40, 20)).map((x) => x.toFixed(3)).join(','));
console.log('no neighbours:', guess.stalls.filter((x) => !x.nb.left && !x.nb.right).map((x) => x.id).join(' '));

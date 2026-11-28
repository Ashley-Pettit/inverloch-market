// The park around the market in 3D for the walk-around: trees and scrub, the Soundshell, the two
// picnic shelters, picnic tables, bins, the exercise gear and the Esplanade.
// Positions are pixels on the Lions' August 2026 site plan (2048 px across), as traced for the
// independent map at https://inverloch-market-map.ben-john-pettit.chatgpt.site/ . They line up with our
// site map because it is the same plan. Sizes are in metres. Treat it all as illustrative, not a survey.
import * as THREE from '../vendor/three.module.min.js';
import { DEG } from './model.js';

const TREES = [[31,45,7],[128,148,4],[316,153,9],[486,472,11],[618,480,8],[238,547,8],[108,517,7],[117,667,9],[242,794,10],[429,755,7],[558,830,10],[742,926,9],[947,848,6],[1019,895,8],[1100,889,8],[1180,857,7],[1310,892,9],[1414,868,7],[1540,921,8],[1708,902,9],[1867,820,10],[2000,777,10],[2054,351,5],[1950,7,8],[1771,77,5],[1004,59,5],[155,20,4],[2077,640,5],[1578,647,2.7],[706,644,3.1]];
const YOUNG = [[796,-45,2.75],[884,-55,2.88],[968,-66,2.5],[1540,-8,2.7],[1589,2,3.15],[1649,10,2.55],[1925,233,2.35]];
const PICNIC = [[1654,651,.09],[1753,784,-.08],[1994,757,.01],[833,-82,.28],[980,-106,.09],[440,-51,.1],[737,-57,-.07],[1742,773,.38]];
const BINS = [[660,164,2],[1988,765,2],[1394,-91,1]];
const ESPLANADE = [[1720,-350],[1890,-147],[1979,23],[2084,164],[2240,263],[2410,341]];

function rand(seed) { let s = seed >>> 0; return () => { s = (s + 0x9e3779b9) >>> 0; let t = s ^ (s >>> 16); t = Math.imul(t, 0x85ebca6b); t ^= t >>> 13; t = Math.imul(t, 0xc2b2ae35); return ((t ^ (t >>> 16)) >>> 0) / 4294967296; }; }

export function addScenery(scene, model, keep) {
  const bd = model.bounds, k = (bd.u1 - bd.u0) / 2048;
  // everything is built in site-map metres (x along the map, z = minus "up the map"), then the group is
  // turned and placed the same way the stalls are, so it all lines up
  const root = new THREE.Group();
  const o = model.toEN(0, 0); root.position.set(o[0], 0, -o[1]); root.rotation.y = -(model.geoCfg.bearing || 0) * DEG;
  scene.add(root);
  const L = (x, y) => [bd.u0 + x * k, -(bd.v1 - y * k)];

  const mats = new Map();
  const mat = (c, extra = {}) => { const key = c + JSON.stringify(extra); if (!mats.has(key)) mats.set(key, keep(new THREE.MeshLambertMaterial({ color: c, ...extra }))); return mats.get(key); };
  const boxG = keep(new THREE.BoxGeometry(1, 1, 1));
  const shade = (m) => { m.castShadow = true; m.receiveShadow = true; return m; };
  const box = (parent, c, x, y, z, sx, sy, sz, ry = 0, rz = 0) => {
    const m = shade(new THREE.Mesh(boxG, typeof c === 'number' ? mat(c) : c)); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.rotation.set(0, ry, rz); parent.add(m); return m;
  };
  const spot = (x, y, angle = 0) => { const [lx, lz] = L(x, y), g = new THREE.Group(); g.position.set(lx, 0, lz); g.rotation.y = angle; root.add(g); return g; };
  const C = { concrete: 0xa9aca3, dark: 0x414c47, wood: 0x7a5d48, steel: 0x9aa09c, roof: 0xb7bfbd, post: 0xdfe3dc, asphalt: 0x50595b, walk: 0xbdb7a6 };

  // ---- trees and scrub: a trunk and a few leafy blobs each, all in two instanced meshes
  const trunks = [], leaves = [];
  const greens = [0x516a45, 0x6c8054, 0x7e8b61, 0x476145, 0x849373], scrub = [0x425734, 0x364c36, 0x526648, 0x626b4e, 0x4b664b];
  function tree(x, y, tall, seed) {
    const r = rand(seed), [lx, lz] = L(x, y), size = tall * 0.26;
    trunks.push([lx, tall * 0.35, lz, 0.2 + tall * 0.025, tall * 0.7, 0.2 + tall * 0.022]);
    for (let j = 0; j < 6; j++) {
      const a = r() * 6.283, rr = j ? size * (0.3 + r() * 0.6) : 0, big = size * (0.6 + r() * 0.5);
      leaves.push([lx + Math.cos(a) * rr, (0.6 + r() * 0.24) * tall, lz + Math.sin(a) * rr, big, big * (0.65 + r() * 0.45), big, greens[Math.floor(r() * greens.length)]]);
    }
  }
  for (const [x, y, t] of TREES) tree(x, y, t, x * 7 + y * 311);
  for (const [x, y, t] of YOUNG) tree(x, y, t, x * 13 + y * 7);
  const R = rand(446289);
  for (let i = 0; i < 59; i++) { const x = -170 + R() * 2430, y = 914 + R() * 135; if (x > 1440 && x < 1590) continue; tree(x, y, 3.8 + R() * 4.5, 30242 + i * 12); }
  for (let i = 0; i < 26; i++) { const x = -30 + R() * 255, y = 420 + R() * 530; if (Math.abs(x - (155 + (y - 300) * 0.29)) < 42) continue; tree(x, y, 2.7 + R() * 4.9, 1214 + i * 11); }
  const S = rand(784123);
  for (let i = 0; i < 205; i++) {                       // coastal scrub along the south edge, leaving the track openings clear
    const x = -120 + S() * 2325, y = 876 + S() * 195;
    if ((x > 1430 && x < 1598) || (x > 147 && x < 377 && y < 1015) || (x > 1100 && x < 1370 && y < 894)) continue;
    const [lx, lz] = L(x, y), r = 1 + S() * 1.7; leaves.push([lx, r * 0.6, lz, r * 1.2, r * 0.9, r, scrub[i % scrub.length]]);
  }
  for (let i = 0; i < 70; i++) {
    const x = -122 + S() * 305, y = 450 + S() * 430; if (Math.abs(x - (155 + (y - 300) * 0.29)) < 55) continue;
    const [lx, lz] = L(x, y), r = 0.6 + S() * 1.7; leaves.push([lx, r * 0.58, lz, r * 1.2, r * 0.85, r, scrub[i % scrub.length]]);
  }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(), col = new THREE.Color();
  const stemG = keep(new THREE.CylinderGeometry(0.45, 1, 1, 7)), blobG = keep(new THREE.IcosahedronGeometry(1, 1));
  const ts = shade(new THREE.InstancedMesh(stemG, mat(0x706458), trunks.length));
  trunks.forEach(([x, y, z, a, b, c], i) => ts.setMatrixAt(i, m4.compose(v.set(x, y, z), q.identity(), s.set(a, b, c))));
  const ls = shade(new THREE.InstancedMesh(blobG, mat(0xffffff, { flatShading: true }), leaves.length));
  leaves.forEach(([x, y, z, a, b, c, h], i) => { q.setFromAxisAngle(v.set(0, 1, 0), (i * 2.399) % 6.283); ls.setMatrixAt(i, m4.compose(v.set(x, y, z), q, s.set(a, b, c))); ls.setColorAt(i, col.setHex(h)); });
  root.add(ts, ls);

  // ---- the Soundshell: a curved steel shell over a raised stage, opening towards the market
  {
    const g = spot(1244, 704, -0.015);
    const ap = keep(new THREE.CircleGeometry(1, 40, 0, Math.PI)); ap.rotateX(-Math.PI / 2);
    const apron = new THREE.Mesh(ap, mat(C.concrete)); apron.scale.set(7.2, 1, 3.4); apron.position.set(0, 0.2, -3.1); apron.rotation.y = Math.PI; apron.receiveShadow = true; g.add(apron);
    box(g, C.concrete, 0, 0.1, 1.05, 13, 0.2, 8.3);                            // stage
    box(g, C.dark, 0, 1.8, 4.7, 9, 3.2, 0.34);                                 // back wall
    const rows = 40, cols = 28, pos = [], idx = [];
    for (let j = 0; j <= rows; j++) {
      const t = j / rows, w = 6.96 + (6.38 - 6.96) * t, z = -4.9 + (5.38 + 4.9) * t, hgt = 6.29 + (2.73 - 6.29) * t;
      for (let i = 0; i <= cols; i++) { const a = (i / cols) * Math.PI; pos.push(w * Math.cos(a), 0.36 + hgt * Math.sin(a), z - (1 - t) * Math.sin(a) * 1.2); }
      if (j) for (let i = 0; i < cols; i++) { const p = (j - 1) * (cols + 1) + i; idx.push(p, p + cols + 1, p + 1, p + 1, p + cols + 1, p + cols + 2); }
    }
    const sg = keep(new THREE.BufferGeometry()); sg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); sg.setIndex(idx); sg.computeVertexNormals();
    g.add(shade(new THREE.Mesh(sg, mat(0xb8bdb6, { side: THREE.DoubleSide }))));
    for (const x of [-6.6, 6.6]) for (const z of [-3.8, 3.8]) box(g, C.concrete, x, 0.15, z, 0.6, 0.3, 0.66);
  }

  // ---- the two picnic shelters: stone by the western sites, timber posts past the Soundshell
  function shelter(x, y, w, d, angle, stone) {
    const g = spot(x, y, angle), rise = stone ? 0.8 : 0.9, eave = 2.54;
    box(g, C.concrete, 0, 0.04, 0, w + 0.22, 0.09, d + 0.24);
    if (stone) {
      const stoneC = [0x998073, 0xaf8975, 0x87766b, 0x937f72];
      for (const px of [-w * 0.435, w * 0.435]) for (const pz of [-d * 0.44, -d * 0.15, d * 0.15, d * 0.44]) box(g, stoneC[Math.abs(Math.round(px * pz)) % 4], px, eave / 2, pz, 0.5, eave, 0.52);
      box(g, stoneC[1], 0, 0.55, -d * 0.44, w * 0.88, 1.1, 0.35); box(g, stoneC[2], -w * 0.435, 0.55, 0, 0.36, 1.1, d * 0.88);
    } else {
      for (const px of [-w * 0.43, w * 0.43]) for (const pz of [-d * 0.44, 0, d * 0.44]) box(g, C.wood, px, eave / 2, pz, 0.19, eave, 0.19);
    }
    const len = Math.hypot(w / 2, rise), tilt = Math.atan2(rise, w / 2);
    for (const sg of [-1, 1]) box(g, C.roof, sg * w * 0.25, eave + rise / 2, 0, len + 0.3, 0.1, d + 0.56, 0, -sg * tilt);
    box(g, C.post, 0, eave + rise, 0, 0.08, 0.09, d + 0.55);
    for (const pz of [-d * 0.25, d * 0.25]) {                                  // tables inside
      box(g, C.wood, 0, 0.78, pz, w * 0.42, 0.09, 0.69);
      for (const dz of [-0.59, 0.59]) box(g, C.wood, 0, 0.45, pz + dz, w * 0.46, 0.11, 0.23);
      for (const px of [-0.7, 0.7]) box(g, C.dark, px, 0.4, pz, 0.13, 0.77, 0.75);
    }
  }
  shelter(592, 240, 6.05, 9.29, -0.15, true);
  shelter(2005, 602, 8.6, 7.1, -0.49, false);

  // ---- picnic tables on their concrete slabs
  for (const [x, y, a] of PICNIC) {
    const g = spot(x, y, a);
    box(g, C.concrete, 0, 0.05, 0, 2.9, 0.11, 2.45);
    for (const z of [-0.66, 0.66]) { box(g, C.dark, 0, 0.33, z, 1.52, 0.52, 0.1); box(g, C.wood, 0, 0.49, z, 1.95, 0.13, 0.24); }
    for (const px of [-0.63, 0.63]) box(g, C.dark, px, 0.41, 0, 0.13, 0.76, 0.13);
    for (let i = 0; i < 4; i++) box(g, C.wood, 0, 0.82, (i - 1.5) * 0.16, 1.96, 0.075, 0.14);
  }

  // ---- bins, and the exercise gear near the western sites
  for (const [x, y, n] of BINS) {
    const g = spot(x, y);
    for (let i = 0; i < n; i++) { box(g, 0x3e544a, i * 0.64, 0.45, 0, 0.49, 0.89, 0.54); box(g, i % 2 ? 0xca9739 : 0xa64e41, i * 0.64, 0.91, 0.01, 0.54, 0.08, 0.57); }
  }
  {
    const g = spot(333, 428, -0.04);
    box(g, 0x425d87, 0, 0.05, 0, 5.7, 0.1, 5.7);
    for (const px of [-1.49, 1.49]) for (const pz of [-1.26, 1.26]) box(g, C.steel, px, 1.08, pz, 0.12, 2.15, 0.12);
    for (const px of [-1.44, 1.44]) box(g, 0x425d87, px, 1.35, 0, 0.1, 1.38, 2.25);
  }

  // ---- the Esplanade along the north-east edge
  {
    const pts = ESPLANADE.map(([x, y]) => L(x, y)), pos = [];
    const strip = (w, y, off = 0) => {
      const out = [];
      for (let i = 1; i < pts.length; i++) {
        const [ax, az] = pts[i - 1], [bx, bz] = pts[i], len = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / len, nz = (bx - ax) / len;
        const a0 = [ax + nx * (off - w / 2), az + nz * (off - w / 2)], a1 = [ax + nx * (off + w / 2), az + nz * (off + w / 2)];
        const b0 = [bx + nx * (off - w / 2), bz + nz * (off - w / 2)], b1 = [bx + nx * (off + w / 2), bz + nz * (off + w / 2)];
        for (const p of [a0, a1, b1, a0, b1, b0]) out.push(p[0], y, p[1]);
      }
      const geo = keep(new THREE.BufferGeometry()); geo.setAttribute('position', new THREE.Float32BufferAttribute(out, 3)); geo.computeVertexNormals();
      return geo;
    };
    const road = new THREE.Mesh(strip(10.3, 0.03), mat(C.asphalt, { side: THREE.DoubleSide })); road.receiveShadow = true;
    const path = new THREE.Mesh(strip(2.3, 0.05, 6.3), mat(C.walk, { side: THREE.DoubleSide })); path.receiveShadow = true;
    const line = new THREE.Mesh(strip(0.12, 0.04), mat(0xded8bc, { side: THREE.DoubleSide }));
    root.add(road, path, line);
  }
  return root;
}

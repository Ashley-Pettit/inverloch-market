// The 3D scene: stall footprints on the ground, example stalls (switchable), labels,
// and the gold beacon over your own site. World axes: x east, y up, z south.
import * as THREE from '../vendor/three.module.min.js';
import { DEG, clamp } from './model.js';
import { drawPlan, fitView, C, STENCIL, TEXT } from './plan.js';

export { THREE };

const EAVE = 2.1, PEAK = 0.95, Y = new THREE.Vector3(0, 1, 0);

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function rr(g, x, y, w, h, r) { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); }

function labelSprite(text, sub, your) {
  const W = sub ? 512 : 192, H = sub ? 192 : 128;
  const tex = canvasTex(W, H, (g) => {
    rr(g, 4, 4, W - 8, H - 8, 26); g.fillStyle = your ? C.marker : 'rgba(16,32,26,.88)'; g.fill();
    g.lineWidth = 6; g.strokeStyle = your ? C.ink : '#fff'; g.stroke();
    g.fillStyle = your ? C.ink : '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    if (sub) {
      g.font = `700 44px ${TEXT}`; g.fillText(sub, W / 2, 54, W - 40);
      g.font = `800 78px ${STENCIL}`; g.fillText(text, W / 2, 126, W - 40);
    } else { g.font = `800 76px ${STENCIL}`; g.fillText(text, W / 2, H / 2 + 4, W - 24); }
  });
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, depthWrite: false, transparent: true }));
  sp.renderOrder = your ? 12 : 10; sp.userData.aspect = W / H;
  return sp;
}

export function createWorld(model, target, mode, opts = {}) {
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x4a5a4a, 1.2));
  const sun = new THREE.DirectionalLight(0xffffff, 0.9); sun.position.set(40, 80, 30); scene.add(sun);
  const ar = mode === 'ar';
  const P = (u, v, y = 0) => { const [e, n] = model.toEN(u, v); return new THREE.Vector3(e, y, -n); };
  const disposables = [];
  const keep = (x) => { disposables.push(x); return x; };

  // ---- painted lines: every stall footprint as thin strips on the ground
  function strips(stalls, width, y, pick) {
    const pos = [];
    const edge = (a, b) => {
      const d = b.clone().sub(a).normalize(), p = new THREE.Vector3(-d.z, 0, d.x).multiplyScalar(width / 2);
      const q = [a.clone().sub(p), a.clone().add(p), b.clone().add(p), b.clone().sub(p)];
      for (const i of [0, 1, 2, 0, 2, 3]) pos.push(q[i].x, y, q[i].z);
    };
    for (const st of stalls) {
      const c = st.corners.map(([u, v]) => P(u, v));
      (pick || [0, 1, 2, 3]).forEach((i) => edge(c[i], c[(i + 1) % 4]));
    }
    const g = keep(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    return g;
  }
  const basic = (color, opacity = 1) => keep(new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, side: THREE.DoubleSide, depthWrite: false }));
  const others = model.stalls.filter((s) => s !== target);
  scene.add(new THREE.Mesh(strips(others, 0.09, 0.03), basic(0xffffff, 0.95)));

  // ---- gazebo mock-ups (instanced)
  const roofG = keep(new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1, true)); roofG.rotateY(Math.PI / 4);
  const valG = keep(new THREE.CylinderGeometry(Math.SQRT1_2, Math.SQRT1_2, 1, 4, 1, true)); valG.rotateY(Math.PI / 4);
  const boxG = keep(new THREE.BoxGeometry(1, 1, 1));
  const lam = (color, opacity) => keep(new THREE.MeshLambertMaterial({ color, flatShading: true, side: THREE.DoubleSide, transparent: opacity < 1, opacity }));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v3 = new THREE.Vector3(), sc = new THREE.Vector3();
  const place = (mesh, i, st, lx, ly, lz, sx, sy, sz) => {
    const th = Math.PI - st.bearing * DEG;
    q.setFromAxisAngle(Y, th);
    v3.set(lx, 0, lz).applyAxisAngle(Y, th).add(P(st.u, st.v)); v3.y = ly;
    mesh.setMatrixAt(i, m4.compose(v3, q, sc.set(sx, sy, sz)));
  };
  function gazebos(stalls, roofColor, valColor, opacity) {
    const n = stalls.length; if (!n) return;
    const roof = new THREE.InstancedMesh(roofG, lam(roofColor, opacity), n);
    const val = new THREE.InstancedMesh(valG, lam(valColor, opacity), n);
    const legs = new THREE.InstancedMesh(boxG, lam(0xdfe4e0, opacity), n * 4);
    const table = new THREE.InstancedMesh(boxG, lam(0xf4f1e6, opacity), n);
    stalls.forEach((st, i) => {
      place(roof, i, st, 0, EAVE + PEAK / 2, 0, st.w + 0.08, PEAK, st.d + 0.08);
      place(val, i, st, 0, EAVE - 0.14, 0, st.w + 0.08, 0.28, st.d + 0.08);
      let k = 0;
      for (const a of [-1, 1]) for (const b of [-1, 1]) place(legs, i * 4 + k++, st, a * (st.w / 2 - 0.06), EAVE / 2, b * (st.d / 2 - 0.06), 0.06, EAVE, 0.06);
      place(table, i, st, 0, 0.38, st.d / 2 - 0.65, Math.min(Math.max(st.w - 0.9, 1.2), 2.4), 0.76, 0.7);
    });
    scene.add(roof, val, legs, table);
  }
  const nbIds = new Set(target ? Object.values(target.nb).filter(Boolean).map((s) => s.id) : []);

  // ---- example stalls: what a market day looks like on every other site (switchable)
  const ex = new THREE.Group(); scene.add(ex);
  const TYPES = [
    { sign: 'Fruit & veg', val: 0x2f7d3a, cloth: 0xf4f1e6, goods: [0xe8742a, 0xd63b2f, 0x6aa84f, 0xf2c230] },
    { sign: 'Bakery', val: 0x9a5b2c, cloth: 0xf6e7c8, goods: [0xb7793a, 0xd9a35b, 0x8c4f22] },
    { sign: 'Flowers', val: 0xd6457f, cloth: 0xffffff, goods: [0xf06fa0, 0xffd23f, 0xb05fd6, 0xff8fb1] },
    { sign: 'Local honey', val: 0xd99a12, cloth: 0xfff6dc, goods: [0xf0b21c, 0xe39b0b, 0xffc93c] },
    { sign: 'Coffee', val: 0x3d2a20, cloth: 0xe9e2d6, goods: [0x5a3a26, 0xffffff, 0x2b1d15] },
    { sign: 'Plants', val: 0x4f8a3c, cloth: 0xdfe8d4, goods: [0x3f8f3a, 0x6fbf4a, 0x2f6b2e, 0xc9683a] },
    { sign: 'Eggs & cheese', val: 0x2a6fb5, cloth: 0xffffff, goods: [0xf3e2a9, 0xffd65a, 0xfff8e6] },
    { sign: 'Crafts', val: 0x7a4fb0, cloth: 0xf4f1e6, goods: [0x3aa6a0, 0xe85d75, 0xf2c230, 0x7a4fb0] },
  ];
  const typeOf = (st) => { let h = 7; for (const ch of String(st.id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return TYPES[h % TYPES.length]; };
  const signG = keep(new THREE.PlaneGeometry(1, 1));
  const exRecs = [];                                  // per example stall: where it is and its instance slots, to hide the one you're standing in
  (function examples(stalls) {
    const n = stalls.length; if (!n) return;
    const col = new THREE.Color();
    const inst = (geo, mat, count) => { const m = new THREE.InstancedMesh(geo, mat, count); ex.add(m); return m; };
    const roof = inst(roofG, lam(0xffffff, 1), n), val = inst(valG, lam(0xffffff, 1), n);
    const legs = inst(boxG, lam(0xdfe4e0, 1), n * 4), table = inst(boxG, lam(0xffffff, 1), n), goods = inst(boxG, lam(0xffffff, 1), n * 4);
    const byType = new Map();
    stalls.forEach((st, i) => {
      const t = typeOf(st);
      const rec = { c: P(st.u, st.v), r: Math.hypot(st.w, st.d) / 2 + 1.2, hid: false, parts: [[roof, i], [val, i], [table, i]] };
      for (let j = 0; j < 4; j++) rec.parts.push([legs, i * 4 + j], [goods, i * 4 + j]);
      exRecs.push(rec);
      place(roof, i, st, 0, EAVE + PEAK / 2, 0, st.w + 0.08, PEAK, st.d + 0.08); roof.setColorAt(i, col.setHex(i % 3 === 0 ? t.val : 0xffffff));
      place(val, i, st, 0, EAVE - 0.14, 0, st.w + 0.08, 0.28, st.d + 0.08); val.setColorAt(i, col.setHex(t.val));
      let k = 0;
      for (const a of [-1, 1]) for (const b of [-1, 1]) place(legs, i * 4 + k++, st, a * (st.w / 2 - 0.06), EAVE / 2, b * (st.d / 2 - 0.06), 0.06, EAVE, 0.06);
      const tw = Math.min(Math.max(st.w - 0.9, 1.2), 2.4);
      place(table, i, st, 0, 0.38, st.d / 2 - 0.65, tw, 0.76, 0.7); table.setColorAt(i, col.setHex(t.cloth));
      for (let j = 0; j < 4; j++) {
        const gw = tw / 4 - 0.08, gh = 0.14 + ((i + j * 3) % 4) * 0.05;
        place(goods, i * 4 + j, st, -tw / 2 + tw / 8 + j * tw / 4, 0.76 + gh / 2, st.d / 2 - 0.68, gw, gh, 0.46);
        goods.setColorAt(i * 4 + j, col.setHex(t.goods[(i + j) % t.goods.length]));
      }
      if (!byType.has(t)) byType.set(t, []); byType.get(t).push([st, rec]);
    });
    for (const [t, list] of byType) {
      const tex = keep(canvasTex(512, 96, (g, W, H) => {
        g.fillStyle = '#' + t.val.toString(16).padStart(6, '0'); g.fillRect(0, 0, W, H);
        g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `800 56px ${TEXT}`; g.fillText(t.sign, W / 2, H / 2 + 3, W - 30);
      }));
      const sign = inst(signG, keep(new THREE.MeshBasicMaterial({ map: tex })), list.length);
      list.forEach(([st, rec], i) => { place(sign, i, st, 0, EAVE - 0.14, st.d / 2 + 0.06, Math.min(st.w, 3) * 0.86, 0.26, 1); rec.parts.push([sign, i]); });
    }
    ex.children.forEach((m) => { m.userData.full = m.instanceMatrix.array.slice(); });
  })(others);

  // ---- number labels: above the roofs with the examples on, near the ground without
  const labels = [];
  for (const st of others) {
    const nb = nbIds.has(st.id);
    const sp = labelSprite(st.id, nb && st.name ? st.name : null, false);
    sp.position.copy(P(st.u, st.v)); sp.userData.nb = nb;
    sp.userData.k = nb ? 1.25 : ar ? 0.62 : 1; labels.push(sp); scene.add(sp);
  }
  function setExamples(on) {
    ex.visible = on;
    for (const sp of labels) sp.position.y = on ? EAVE + PEAK + (sp.userData.nb ? 0.9 : 0.6) : (sp.userData.nb ? 1.4 : 1.1);
  }
  setExamples(true);

  // ---- your site
  let arrow = null, beacon = null, yourLabel = null, guide = null, floorMat = null, fade = [];
  const tFront = new THREE.Vector3(), tCentre = new THREE.Vector3();
  if (target) {
    tCentre.copy(P(target.u, target.v));
    tFront.copy(P(target.front[0] + target.f[0] * 1.2, target.front[1] + target.f[1] * 1.2));
    scene.add(new THREE.Mesh(strips([target], 0.2, 0.04), basic(0xffd21f)));
    scene.add(new THREE.Mesh(strips([target], 0.24, 0.05, [0]), basic(0xffffff)));
    const grp = new THREE.Group(); grp.position.copy(tCentre); grp.rotation.y = Math.PI - target.bearing * DEG; scene.add(grp);
    const add = (geo, mat, x, y, z, sx = 1, sy = 1, sz = 1) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); grp.add(m); return m; };
    const gold = lam(0xffd21f, ar ? 0.9 : 1), legM = lam(0x10201a, 1), tableM = lam(0xf4f1e6, ar ? 0.9 : 1), w = target.w, d = target.d;
    if (ar) fade = [[gold, 0.9], [legM, 1], [tableM, 0.9]];
    add(roofG, gold, 0, EAVE + PEAK / 2, 0, w + 0.08, PEAK, d + 0.08);
    add(valG, gold, 0, EAVE - 0.14, 0, w + 0.08, 0.28, d + 0.08);
    for (const a of [-1, 1]) for (const b of [-1, 1]) add(boxG, legM, a * (w / 2 - 0.06), EAVE / 2, b * (d / 2 - 0.06), 0.07, EAVE, 0.07);
    add(boxG, tableM, 0, 0.38, d / 2 - 0.65, Math.min(Math.max(w - 0.9, 1.2), 2.4), 0.76, 0.7);
    floorMat = basic(0xffd21f, 0.3);
    const floor = add(keep(new THREE.PlaneGeometry(1, 1)), floorMat, 0, 0.02, 0, w, d, 1); floor.rotation.x = -Math.PI / 2;
    const signTex = keep(canvasTex(512, 96, (g, W, H) => {
      g.fillStyle = C.ink; g.fillRect(0, 0, W, H); g.fillStyle = C.marker; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `800 62px ${STENCIL}`; g.fillText(`SITE ${target.id}`, W / 2, H / 2 + 4, W - 30);
    }));
    add(keep(new THREE.PlaneGeometry(1, 1)), keep(new THREE.MeshBasicMaterial({ map: signTex })), 0, EAVE - 0.14, d / 2 + 0.06, Math.min(w, 3) * 0.86, 0.26, 1);
    const frontTex = keep(canvasTex(512, 128, (g, W, H) => {
      g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `800 88px ${STENCIL}`;
      g.lineWidth = 10; g.strokeStyle = 'rgba(16,32,26,.9)'; g.strokeText('FRONT', W / 2, H / 2 + 8); g.fillText('FRONT', W / 2, H / 2 + 8);
    }));
    const fg = keep(new THREE.PlaneGeometry(2.2, 0.55)); fg.rotateX(-Math.PI / 2);
    add(fg, keep(new THREE.MeshBasicMaterial({ map: frontTex, transparent: true, depthWrite: false })), 0, 0.05, d / 2 + 0.55);

    const grad = keep(canvasTex(8, 128, (g, W, H) => { const l = g.createLinearGradient(0, 0, 0, H); l.addColorStop(0, 'rgba(255,255,255,0)'); l.addColorStop(1, 'rgba(255,255,255,1)'); g.fillStyle = l; g.fillRect(0, 0, W, H); }));
    beacon = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.4, 0.4, 18, 20, 1, true)),
      keep(new THREE.MeshBasicMaterial({ color: 0xffd21f, map: grad, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false })));
    beacon.position.copy(tCentre).setY(EAVE + PEAK + 9); scene.add(beacon);
    const ag = keep(new THREE.ConeGeometry(0.5, 1, 4)); ag.rotateX(Math.PI);
    arrow = new THREE.Mesh(ag, lam(0xffd21f, 1)); arrow.position.copy(tCentre); scene.add(arrow);
    yourLabel = labelSprite(`Site ${target.id}`, target.name || (opts.visitor ? 'This stall' : 'Your site'), true);
    yourLabel.position.copy(tCentre).setY(EAVE + PEAK + 2.6); yourLabel.userData.k = 2; scene.add(yourLabel);

    if (ar) {
      const chev = keep(canvasTex(128, 128, (g) => {
        g.strokeStyle = '#ffd21f'; g.lineWidth = 26; g.lineCap = 'round'; g.lineJoin = 'round';
        g.beginPath(); g.moveTo(22, 92); g.lineTo(64, 40); g.lineTo(106, 92); g.stroke();
      }));
      const cg = keep(new THREE.PlaneGeometry(0.95, 0.95)); cg.rotateX(-Math.PI / 2);
      guide = new THREE.InstancedMesh(cg, keep(new THREE.MeshBasicMaterial({ map: chev, transparent: true, depthWrite: false })), 36);
      guide.frustumCulled = false; scene.add(guide);
    }
  }

  // ---- ground for the 3D view (the camera shows the real ground in AR)
  if (!ar) {
    scene.fog = new THREE.Fog(0xcfe6ee, 90, 260);
    const b = model.bounds, cv = document.createElement('canvas');
    cv.width = 2048; cv.height = Math.round(2048 * (b.v1 - b.v0) / (b.u1 - b.u0));
    const tex = keep(new THREE.CanvasTexture(cv)); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const paint = (photo) => { drawPlan(cv.getContext('2d'), model, fitView(b, cv.width, cv.height), { photo, labels: false, landmarks: false, bg: C.turf }); tex.needsUpdate = true; };
    paint(null);
    const c = [[b.u0, b.v0], [b.u1, b.v0], [b.u1, b.v1], [b.u0, b.v1]].map(([u, v]) => P(u, v));
    const g = keep(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 1, 2, 0, 2, 3].flatMap((i) => [c[i].x, 0, c[i].z]), 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2));
    scene.add(new THREE.Mesh(g, keep(new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }))));
    const big = new THREE.Mesh(keep(new THREE.PlaneGeometry(900, 900)), keep(new THREE.MeshBasicMaterial({ color: 0x356f43 })));
    big.rotation.x = -Math.PI / 2; big.position.y = -0.05; scene.add(big);
    scene.userData.paintGround = paint;
  }

  const dir = new THREE.Vector3(), p = new THREE.Vector3(), qq = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), zero = new THREE.Vector3(0, 0, 0);
  function update(t, cam) {
    if (ex.visible) {
      for (const r of exRecs) {
        const near = Math.hypot(r.c.x - cam.position.x, r.c.z - cam.position.z) < r.r;
        if (near === r.hid) continue;
        r.hid = near;
        for (const [m, i] of r.parts) {
          const a = m.instanceMatrix.array;
          if (near) a.fill(0, i * 16, i * 16 + 16); else a.set(m.userData.full.subarray(i * 16, i * 16 + 16), i * 16);
          m.instanceMatrix.needsUpdate = true;
        }
      }
    }
    for (const sp of labels) {
      const dist = sp.position.distanceTo(cam.position), h = clamp(dist * 0.036, 0.42, 3.2) * sp.userData.k;
      sp.scale.set(h * sp.userData.aspect, h, 1);
      sp.visible = dist < (ar ? 45 : 400);
    }
    if (!target) return;
    const dist = tCentre.distanceTo(cam.position);
    const h = clamp(dist * 0.075, 1.3, 9); yourLabel.scale.set(h * yourLabel.userData.aspect, h, 1);
    yourLabel.position.y = EAVE + PEAK + 1.5 + h * 0.75;
    arrow.position.y = EAVE + PEAK + 0.75 + Math.sin(t * 3) * 0.18; arrow.rotation.y = t * 1.2;
    beacon.material.opacity = 0.55 + 0.2 * Math.sin(t * 2.2);
    floorMat.opacity = 0.26 + 0.1 * Math.sin(t * 2.2);
    // up close the mock-up thins out so the ground outline is what you line up with
    const k = clamp((dist - 3) / 5, 0.12, 1);
    for (const [m, base] of fade) { m.transparent = true; m.opacity = base * k; m.depthWrite = k > 0.6; }
    if (fade.length) { arrow.visible = dist > 5; beacon.visible = dist > 8; }
    if (guide) {
      dir.set(tFront.x - cam.position.x, 0, tFront.z - cam.position.z);
      const len = dir.length(); dir.normalize();
      qq.setFromAxisAngle(Y, Math.atan2(-dir.x, -dir.z));
      const step = 1.5, off = (t * 1.1) % step;
      for (let i = 0; i < guide.count; i++) {
        const dd = 2.2 + off + i * step;
        if (dd < len - 0.3) { p.set(cam.position.x + dir.x * dd, 0.06, cam.position.z + dir.z * dd); guide.setMatrixAt(i, m4.compose(p, qq, one)); }
        else guide.setMatrixAt(i, m4.compose(zero, qq, zero));
      }
      guide.instanceMatrix.needsUpdate = true;
    }
  }
  return {
    scene, update, setExamples, P, tCentre, tFront,
    dispose() { disposables.forEach((x) => x.dispose && x.dispose()); labels.concat(yourLabel || []).forEach((s) => { s.material.map.dispose(); s.material.dispose(); }); },
  };
}

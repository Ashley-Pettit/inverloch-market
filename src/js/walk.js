// Walk around the market in 3D: the site map on the ground, an example gazebo on every site.
// Phone: the stick at bottom left walks (up and down) and turns (left and right); drag anywhere else to look,
// and the view follows your finger. Computer: arrow keys or W A S D, and drag with the mouse.
import { THREE, createWorld } from './world.js';
import { MapView, loadPhoto } from './plan.js';
import { DEG, clamp, esc, norm360 } from './model.js';
import { store } from './sensors.js';
import { addScenery } from './scenery.js';

const EYE = 1.65;

export function openWalk(model, hooks = {}) {
  const el = document.createElement('div');
  el.className = 'viewer walk'; el.dataset.mode = '3d';
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Walk around the market in 3D');
  el.innerHTML = `
    <canvas class="v-gl"></canvas>
    <div class="v-drag"></div>
    <div class="w-stick" aria-hidden="true"><b class="w-up">▲</b><b class="w-l">◀</b><b class="w-r">▶</b><i></i></div>
    <div class="v-top">
      <button class="v-btn v-close" type="button">Close</button>
      <div class="v-title"><span class="v-name">Walk the market</span></div>
    </div>
    <div class="v-note" hidden></div>
    <button class="v-mini w-mini" type="button" aria-label="Map of the market. Tap it to jump there."><canvas></canvas></button>
    <div class="v-bar">
      <button class="v-btn" type="button" data-act="go">Go to a site</button>
      <button class="v-btn" type="button" data-act="air">View from above</button>
      <button class="v-btn" type="button" data-act="ex"></button>
    </div>
    <div class="v-sheet" hidden></div>`;
  document.body.appendChild(el);
  document.documentElement.classList.add('viewer-open');
  const $ = (s) => el.querySelector(s);
  const canvas = $('.v-gl'), drag = $('.v-drag'), stick = $('.w-stick'), note = $('.v-note'), sheet = $('.v-sheet'), mini = $('.w-mini');

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 900);
  const world = createWorld(model, null, '3d', { shadows: true });
  const mine = [], keep = (x) => { mine.push(x); return x; };
  addScenery(world.scene, model, keep);
  // a soft sky: pale blue overhead fading to haze at the horizon
  const sky = document.createElement('canvas'); sky.width = 4; sky.height = 256;
  { const g = sky.getContext('2d'), l = g.createLinearGradient(0, 0, 0, 256); l.addColorStop(0, '#7fb0de'); l.addColorStop(0.55, '#bcd8ec'); l.addColorStop(1, '#e4eef2'); g.fillStyle = l; g.fillRect(0, 0, 4, 256); }
  const skyTex = keep(new THREE.CanvasTexture(sky)); skyTex.colorSpace = THREE.SRGBColorSpace;
  world.scene.background = skyTex;
  world.scene.fog = new THREE.Fog(0xdde9ef, 110, 330);
  loadPhoto(model).then((p) => { if (p && world.scene.userData.paintGround) world.scene.userData.paintGround(p); });

  // where you can walk: the site map plus a margin
  const box = [[model.bounds.u0, model.bounds.v0], [model.bounds.u1, model.bounds.v0], [model.bounds.u1, model.bounds.v1], [model.bounds.u0, model.bounds.v1]].map(([u, v]) => model.toEN(u, v));
  const lim = { e0: Math.min(...box.map((b) => b[0])) - 25, e1: Math.max(...box.map((b) => b[0])) + 25, n0: Math.min(...box.map((b) => b[1])) - 25, n1: Math.max(...box.map((b) => b[1])) + 25 };

  // start on the gravel path between the rows, looking along the long row towards the Soundshell
  const kk = (model.bounds.u1 - model.bounds.u0) / 2048, start = model.toEN(model.bounds.u0 + 768 * kk, model.bounds.v1 - 425 * kk);
  const look = model.byId.get('50') ? model.toEN(model.byId.get('50').u, model.byId.get('50').v) : model.centreEN;
  const S = { e: start[0], n: start[1], yaw: norm360(Math.atan2(look[0] - start[0], look[1] - start[1]) / DEG), pitch: -6, move: [0, 0], keys: new Set(), closed: false, air: false, h: EYE };
  function setAir(on) {
    S.air = on; S.pitch = on ? -52 : -6;
    const b = $('[data-act="air"]'); b.textContent = on ? 'Back to the ground' : 'View from above'; b.setAttribute('aria-pressed', String(on));
    if (on) { const y = S.yaw * DEG; S.e -= Math.sin(y) * 22; S.n -= Math.cos(y) * 22; }   // step back so what you were looking at stays in view
  }
  const ex0 = store.get('walkExamples');
  let examples = ex0 == null ? true : !!ex0;
  function showExamples(on) {
    examples = on; world.setExamples(on);
    const b = $('[data-act="ex"]'); b.textContent = on ? 'Hide example stalls' : 'Show example stalls'; b.setAttribute('aria-pressed', String(on));
  }
  showExamples(examples);

  let noteT = 0;
  function say(t, ms = 6000) { note.textContent = t; note.hidden = false; clearTimeout(noteT); noteT = setTimeout(() => { note.hidden = true; }, ms); }
  const touchy = matchMedia('(pointer: coarse)').matches;
  say(touchy ? 'Push the stick to walk and turn. Drag anywhere else to look around.' : 'Arrow keys or W A S D to walk and turn. Drag to look around.', 7000);

  function goTo(st) {
    const [e, n] = model.toEN(st.front[0] + st.f[0] * 9, st.front[1] + st.f[1] * 9);
    S.e = e; S.n = n; S.yaw = norm360(st.bearing + 180); if (S.air) setAir(false); S.pitch = -5;
  }

  function resize() {
    const W = el.clientWidth, H = el.clientHeight; if (!W || !H) return;
    renderer.setSize(W, H, false); camera.aspect = W / H; camera.fov = W < H ? 68 : 52; camera.updateProjectionMatrix();
  }
  resize(); window.addEventListener('resize', resize);

  // ---------- thumb stick on the left, look on the right (touch); drag to look with a mouse
  const roles = new Map();
  const home = () => { stick.style.left = '86px'; stick.style.top = `${el.clientHeight - 214}px`; stick.classList.remove('on'); stick.firstElementChild.style.transform = ''; };
  home();
  drag.addEventListener('pointerdown', (e) => {
    drag.setPointerCapture(e.pointerId);
    // the stick lives in the bottom-left corner; a touch anywhere there grabs it
    const walkSide = e.pointerType !== 'mouse' && e.clientX < el.clientWidth * 0.5 && e.clientY > el.clientHeight * 0.5 && ![...roles.values()].some((r) => r.kind === 'stick');
    if (walkSide) { roles.set(e.pointerId, { kind: 'stick', x0: e.clientX, y0: e.clientY }); stick.style.left = `${e.clientX}px`; stick.style.top = `${e.clientY}px`; stick.classList.add('on'); }
    else roles.set(e.pointerId, { kind: 'look', x: e.clientX, y: e.clientY });
  });
  drag.addEventListener('pointermove', (e) => {
    const r = roles.get(e.pointerId); if (!r) return;
    if (r.kind === 'stick') {
      let dx = e.clientX - r.x0, dy = e.clientY - r.y0; const len = Math.hypot(dx, dy), max = 56;
      if (len > max) { dx *= max / len; dy *= max / len; }
      stick.firstElementChild.style.transform = `translate(${dx}px, ${dy}px)`;
      S.move = [dx / max, -dy / max];
    } else {
      S.yaw = norm360(S.yaw + (e.clientX - r.x) * 0.3); S.pitch = clamp(S.pitch - (e.clientY - r.y) * 0.22, -75, 60);   // the view follows your finger
      r.x = e.clientX; r.y = e.clientY;
    }
  });
  const lift = (e) => { const r = roles.get(e.pointerId); roles.delete(e.pointerId); if (r && r.kind === 'stick') { S.move = [0, 0]; home(); } };
  drag.addEventListener('pointerup', lift); drag.addEventListener('pointercancel', lift);
  const KEYS = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'tl', KeyD: 'tr', ArrowLeft: 'tl', ArrowRight: 'tr', KeyQ: 'l', KeyE: 'r' };
  const kd = (e) => { if (e.key === 'Escape') { close(); return; } const k = KEYS[e.code]; if (k && !sheet.contains(e.target)) { S.keys.add(k); e.preventDefault(); } };
  const ku = (e) => { const k = KEYS[e.code]; if (k) S.keys.delete(k); };
  window.addEventListener('keydown', kd); window.addEventListener('keyup', ku);

  // ---------- the little map: shows where you are, tap it to jump there
  const miniMap = new MapView(mini.querySelector('canvas'), model, { locked: true });
  miniMap.extra = { labels: false, landmarks: false };
  miniMap.fit(model.bounds, 3);
  mini.addEventListener('click', (e) => {
    const r = mini.querySelector('canvas').getBoundingClientRect(), v = miniMap.view; if (!v) return;
    const u = (e.clientX - r.left - v.ox) / v.s, vv = (v.oy - (e.clientY - r.top)) / v.s;
    [S.e, S.n] = model.toEN(u, vv);
  });

  // ---------- go to a site
  function openGo() {
    sheet.innerHTML = `<h2>Go to a site</h2>
      <div class="pick-row"><input class="w-q" inputmode="numeric" pattern="[0-9]*" autocomplete="off" enterkeyhint="go" placeholder="Site number" aria-label="Site number">
      <button class="btn btn-primary" type="button" data-s="go">Go</button></div>
      <div class="v-row one"><button class="btn" type="button" data-s="cancel">Cancel</button></div>`;
    sheet.hidden = false;
    const q = sheet.querySelector('.w-q');
    const go = () => {
      const st = model.byId.get(String(q.value).trim().replace(/^0+(?=\d)/, ''));
      if (!st) { q.setCustomValidity('No site with that number'); q.reportValidity(); return; }
      sheet.hidden = true; goTo(st); say(`Site ${st.id} is in front of you.`, 4000);
    };
    q.addEventListener('input', () => q.setCustomValidity(''));
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    sheet.querySelector('[data-s="go"]').onclick = go;
    sheet.querySelector('[data-s="cancel"]').onclick = () => { sheet.hidden = true; };
    setTimeout(() => q.focus(), 50);
  }
  el.querySelector('.v-bar').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'go') openGo();
    if (b.dataset.act === 'air') setAir(!S.air);
    if (b.dataset.act === 'ex') { showExamples(!examples); store.set('walkExamples', examples); }
  });

  // ---------- loop
  let last = performance.now(), raf = 0, miniT = 0;
  function frame(now) {
    if (S.closed) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, 0.1); last = now;
    // stick: up and down walk, left and right turn (a little dead zone so walking straight stays straight)
    const turn = Math.abs(S.move[0]) > 0.15 ? (S.move[0] - Math.sign(S.move[0]) * 0.15) / 0.85 : 0;
    S.yaw = norm360(S.yaw + turn * 85 * dt);
    let sx = 0, sy = Math.abs(S.move[1]) > 0.12 ? S.move[1] : 0;
    if (S.keys.has('f')) sy = 1; if (S.keys.has('b')) sy = -1; if (S.keys.has('l')) sx = -1; if (S.keys.has('r')) sx = 1;
    if (S.keys.has('tl')) S.yaw = norm360(S.yaw - 90 * dt); if (S.keys.has('tr')) S.yaw = norm360(S.yaw + 90 * dt);
    const len = Math.hypot(sx, sy);
    if (len > 0.04) {                                     // up to 3.2 m/s at full stick, a brisk walk
      const k = Math.min(1, len) / len, mx = sx * k, my = sy * k, y = S.yaw * DEG;
      const v = S.air ? 15.6 : 4.2;                       // m/s at full stick; fly faster from above
      S.e = clamp(S.e + (Math.sin(y) * my + Math.cos(y) * mx) * v * dt, lim.e0, lim.e1);
      S.n = clamp(S.n + (Math.cos(y) * my - Math.sin(y) * mx) * v * dt, lim.n0, lim.n1);
    }
    S.h += ((S.air ? 34 : EYE) - S.h) * (1 - Math.exp(-dt / 0.45));
    camera.position.set(S.e, S.h, -S.n);
    camera.rotation.set(S.pitch * DEG, -S.yaw * DEG, 0, 'YXZ');
    world.setLabelRange(S.h > 10 ? 400 : 40);          // on the ground, only nearby numbers, so the far ones don't pile up
    world.update(now / 1000, camera);
    renderer.render(world.scene, camera);
    if (now - miniT > 200) {
      miniT = now;
      const [u, v] = model.fromEN(S.e, S.n);
      miniMap.set({ user: { u, v, heading: S.yaw - (model.geoCfg.bearing || 0) } });
    }
  }
  raf = requestAnimationFrame(frame);

  function close() {
    if (S.closed) return; S.closed = true;
    cancelAnimationFrame(raf); window.removeEventListener('resize', resize);
    window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku);
    miniMap.destroy(); world.dispose(); mine.forEach((x) => x.dispose && x.dispose()); renderer.dispose();
    el.remove(); document.documentElement.classList.remove('viewer-open');
    delete window.__walk;
    hooks.onClose && hooks.onClose();
  }
  $('.v-close').addEventListener('click', close);
  $('.v-close').focus({ preventScroll: true });
  window.__walk = { S, camera, world, goTo, close };
  return { close };
}

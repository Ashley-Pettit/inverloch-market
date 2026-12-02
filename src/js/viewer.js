// Full-screen camera view: virtual stalls drawn over the live camera (AR only).
import { THREE, createWorld } from './world.js';
import { DEG, norm180, norm360, clamp, stallTitle, esc } from './model.js';
import { MapView, loadPhoto } from './plan.js';
import { Orientation, GpsTrack, Steps, grabPermissions, store } from './sensors.js';
import { locationHelp } from './ui.js';

const EYE = 1.55;
const fmtDist = (d) => (d < 950 ? `${Math.round(d)} m` : `${(d / 1000).toFixed(d < 9500 ? 1 : 0)} km`);

export function openViewer(model, stall, mode, perms, hooks = {}) {
  const paint = !!hooks.paint;                                          // organisers marking out the lines: no single stall
  const ref = stall || model.stalls.find((s) => !s.est) || model.stalls[0];
  const fronts = model.stalls.map((s) => [model.toEN(...s.corners[0]), model.toEN(...s.corners[1]), s]);
  const el = document.createElement('div');
  el.className = 'viewer'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', paint ? 'Line marking camera' : `Camera view of ${stallTitle(stall)}`);
  el.innerHTML = `
    <video class="v-cam" playsinline muted autoplay></video>
    <canvas class="v-gl"></canvas>
    <div class="v-drag"></div>
    <div class="v-aim" aria-hidden="true"><i></i><span>Put this on a real peg or tick</span></div>
    <div class="v-badges" role="group" aria-label="Which one it is"></div>
    <div class="v-top">
      <button class="v-btn v-close" type="button">Close</button>
      <div class="v-title">${paint ? '<span class="v-name">Mark out the lines</span>' : `<span class="v-bay">${esc(stall.id)}</span><span class="v-name">${esc(stallTitle(stall))}</span>`}</div>
      <div class="v-gps" hidden></div>
    </div>
    <div class="v-guide" hidden>
      <div class="v-arrow"><svg viewBox="0 0 48 48" width="48" height="48" aria-hidden="true"><path d="M24 4 40 42 24 33 8 42Z" fill="#ffd21f" stroke="#10201a" stroke-width="3" stroke-linejoin="round"/></svg></div>
      <div class="v-read"><div class="v-dist"></div><div class="v-hint"></div></div>
    </div>
    <div class="v-note" hidden></div>
    <div class="v-weak" role="status" hidden>Please stand still in the open for GPS to connect.</div>
    <button class="v-mini" type="button" aria-label="Open the map to fix my spot" hidden><canvas></canvas></button>
    <div class="v-bar">
      <button class="v-btn" type="button" data-act="line">Calibrate</button>
      <button class="v-btn" type="button" data-act="spot">Fix my spot</button>
      <button class="v-btn" type="button" data-act="ex" aria-pressed="true"></button>
    </div>
    <div class="v-sheet" hidden></div>`;
  document.body.appendChild(el);
  document.documentElement.classList.add('viewer-open');
  const $ = (s) => el.querySelector(s);
  const video = $('.v-cam'), canvas = $('.v-gl'), drag = $('.v-drag'), sheet = $('.v-sheet');
  const guide = $('.v-guide'), note = $('.v-note'), gpsChip = $('.v-gps'), mini = $('.v-mini');

  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 700);
  camera.position.set(0, EYE, 0);

  const ori = new Orientation();
  const steps = new Steps();
  const gps = new GpsTrack(model.geo);
  gps.motion = () => steps.state;
  const decl = model.geoCfg.declination || 0;
  const calKey = `cal:${model.market.id}`;
  const admin = paint;                     // Line it up, Fix my spot and Tap where I am belong to the organisers' line marking camera
  const GOOD = 10;                                        // metres: GPS has to be at least this good to place the stalls
  const weak = $('.v-weak');
  const exSaved = store.get('examples');
  let examples = paint ? false : exSaved == null ? !hooks.visitor : !!exSaved;      // pretend stalls on the other sites
  if (paint) $('[data-act="ex"]').hidden = true;
  function showExamples(on) {
    examples = on; if (world && world.setExamples) world.setExamples(on);
    const b = $('[data-act="ex"]'); b.textContent = on ? 'Hide example stalls' : 'Show example stalls'; b.setAttribute('aria-pressed', String(on));
  }
  if (!admin) { mini.setAttribute('aria-label', 'Map of where you are'); mini.tabIndex = -1; mini.classList.add('static'); }
  const S = {
    mode: null, pose: 'wait', t0: performance.now(), heading: 0, raw: 0, yawFix: null, practiceRot: 0, practice: null,
    cal: { trim: 0, off: [0, 0] }, eye: EYE, placed: false, hold: false, lined: false, locked: false, drift: [0, 0], prevBase: null, fixT: null, look: { yaw: 0, pitch: -8 }, orbit: { yaw: 0, pitch: 28, dist: 16, auto: true },
    lining: false, stream: null, arrived: false, compassTold: false, calm: window.matchMedia('(prefers-reduced-motion: reduce)').matches, camFov: (store.get('camFov') || 68), base: null, closed: false,
  };
  let world = null, miniMap = null, spotMap = null, wake = null, noteTimer = 0;
  const want = new THREE.Vector3(), qGoal = new THREE.Quaternion(), qDev = new THREE.Quaternion(), qYaw = new THREE.Quaternion(), Yax = new THREE.Vector3(0, 1, 0);
  const zee = new THREE.Vector3(0, 0, 1), eul = new THREE.Euler(), q0 = new THREE.Quaternion(), q1 = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
  const fwd = new THREE.Vector3(), up = new THREE.Vector3();
  let tEN = model.toEN(ref.u, ref.v);
  function nearestLine(pe, pn) {                       // closest point on any row line, in metres east/north
    let best = null;
    for (const [a, b, s] of fronts) {
      const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1;
      const t = clamp(((pe - a[0]) * dx + (pn - a[1]) * dy) / L2, 0, 1), e = a[0] + dx * t, n = a[1] + dy * t, d = Math.hypot(pe - e, pn - n);
      if (!best || d < best.d) best = { e, n, d, s };
    }
    return best;
  }

  function say(html, ms = 9000) {
    note.innerHTML = html; note.hidden = false;
    clearTimeout(noteTimer); if (ms) noteTimer = setTimeout(() => { note.hidden = true; }, ms);
  }
  function headingOf(qt) {
    fwd.set(0, 0, -1).applyQuaternion(qt); up.set(0, 1, 0).applyQuaternion(qt);
    const x = fwd.x + up.x, z = fwd.z + up.z;
    return Math.hypot(x, z) < 0.3 ? null : norm360(Math.atan2(x, -z) / DEG);
  }
  // size the camera picture ourselves ("cover"): some iPhone browsers ignore object-fit on a live camera
  // and draw it small in the middle, and the picture's size can change after it starts
  const seen = { vw: 0, vh: 0, W: 0, H: 0 };
  function fitVideo(W, H) {
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw || !vh) return;
    const k = Math.max(W / vw, H / vh), w = Math.ceil(vw * k), h = Math.ceil(vh * k);
    Object.assign(video.style, { width: `${w}px`, height: `${h}px`, left: `${Math.floor((W - w) / 2)}px`, top: `${Math.floor((H - h) / 2)}px`, right: 'auto', bottom: 'auto' });
  }
  function resize() {
    const W = el.clientWidth, H = el.clientHeight;
    if (!W || !H) return;
    Object.assign(seen, { vw: video.videoWidth, vh: video.videoHeight, W, H });
    fitVideo(W, H);
    renderer.setSize(W, H, false); camera.aspect = W / H;
    let vf = W < H ? 62 : 46;
    if (S.mode === 'ar' && video.videoWidth) {
      const vw = video.videoWidth, vh = video.videoHeight;
      const f = (Math.max(vw, vh) / 2) / Math.tan((S.camFov * DEG) / 2);   // focal length in video pixels
      vf = (2 * Math.atan(H / 2 / (f * Math.max(W / vw, H / vh)))) / DEG;  // the video is shown "cover" style
    }
    camera.fov = vf; camera.updateProjectionMatrix();
  }
  const hfov = () => 2 * Math.atan(Math.tan((camera.fov * DEG) / 2) * camera.aspect) / DEG;

  // ---------- mode switching
  function setMode(m) {
    S.mode = m; el.dataset.mode = m;
    if (world) world.dispose();
    world = createWorld(model, paint ? null : stall, m, { visitor: !!hooks.visitor, paint }); showExamples(examples);
    if (m === '3d' && !S.told3d) { S.told3d = true; say('Drag to look around. Pinch to zoom.', 5000); }
    if (m === '3d') loadPhoto(model).then((p) => { if (p && world && world.scene.userData.paintGround) world.scene.userData.paintGround(p); });
    $('[data-act="line"]').hidden = $('[data-act="spot"]').hidden = m !== 'ar' || !admin;
    guide.hidden = m !== 'ar'; mini.hidden = m !== 'ar' || S.pose === 'wait'; gpsChip.hidden = m !== 'ar';
    sheet.hidden = true; S.lining = false; el.classList.remove('lining');
    resize();
  }

  async function startAR(p) {
    setMode('ar');
    ori.start(); steps.start();
    try {
      const stream = await p.camera;
      if (S.closed) { stream.getTracks().forEach((t) => t.stop()); return; }
      S.stream = stream; video.srcObject = stream;
      video.addEventListener('loadedmetadata', resize); video.addEventListener('resize', resize); video.addEventListener('playing', resize);
      await video.play().catch(() => {});
      resize();
      // ask for location only after the camera prompt is answered: two prompts at once can lose one on iPhones
      S.t0 = performance.now(); gps.start(null, () => {});
    } catch (e) {
      stopSensors(); noCamera();
      return;
    }
    const motion = await p.motion;
    setTimeout(() => {                                    // only complain if the phone really is sending nothing
      if (S.closed || S.mode !== 'ar') return;
      if (ori.kind === 'rel') { say(admin ? "This phone isn't giving a compass direction. Use <b>Calibrate</b> to swing the stalls into place."
        : "This phone isn't giving a compass direction, so the stalls may face the wrong way. Go by the map and the numbers on the grass.", 12000); return; }
      if (ori.kind) return;
      say(motion === 'denied' ? 'Motion access is off, so drag the picture to look around. Reload the page and allow motion to fix that.'
        : 'No motion sensor found, so drag the picture to look around.', 12000);
    }, 2500);
    try { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } catch (e) { /* not supported */ }
    const saved = admin && store.get(calKey, true);
    if (saved && Date.now() - saved.t < 45 * 60000) { S.cal = { trim: saved.trim, off: saved.off }; S.eye = clamp(saved.eye || EYE, 0.9, 2); S.calLoaded = true; S.hold = true; }
  }
  function stopSensors() {
    ori.stop(); steps.stop(); gps.stop();
    if (S.stream) S.stream.getTracks().forEach((t) => t.stop());
    S.stream = null; video.srcObject = null;
    if (wake) { wake.release().catch(() => {}); wake = null; }
  }

  // ---------- where am I: real GPS at the market, placed by hand, or practice mode anywhere else
  const RADIUS = model.geoCfg.radius || 400;
  function goReal() {
    if (S.asked) closeSheet();
    S.pose = 'real'; S.placed = false; mini.hidden = false;
    if (!store.get(tipsKey)) coach();
    else if (admin && !S.calLoaded) say('Lines look off? Calibrate on 2 pegs or ticks you can see. <button class="v-go" type="button" data-go="cal">Calibrate</button>', 9000);
  }
  function decide() {
    if (S.pose !== 'wait' && S.pose !== 'manual') return;
    if (gps.est) {
      const a = gps.acc, ra = gps.raw ? gps.raw.acc : Infinity, d = Math.hypot(gps.est.e - model.centreEN[0], gps.est.n - model.centreEN[1]);
      if (S.pose === 'manual') {                                     // placed by hand: hand over to GPS once it's good
        if (ra <= GOOD && d <= RADIUS) { S.pose = 'real'; S.placed = false; S.cal.off = [0, 0]; say('GPS found. The stalls now follow you as you walk.', 6000); }
        return;
      }
      if (d - a > RADIUS) { if (S.asked !== 'far') { S.asked = 'far'; askPractice(`You're about ${fmtDist(d)} from ${esc(model.market.venue)}.`); } return; }
      if (d <= RADIUS && ra <= GOOD) { goReal(); return; }
    }
    if (S.pose === 'manual' || S.asked) return;
    if (gps.error === 'denied' || performance.now() - S.t0 > 12000) { S.asked = 'nofix'; askHelp(); }
  }
  function askHelp() {
    const denied = gps.error === 'denied';
    sheet.innerHTML = `<h2>${denied ? 'Location is off' : 'Waiting for GPS'}</h2>
      <p>${denied ? 'Location is switched off for this page.' : `Please stand still in the open for GPS to connect.${gps.raw ? ` It's within about ${fmtDist(gps.raw.acc)} so far and needs to be within ${GOOD} m.` : ''}`}</p>
      <ul class="v-help">${denied ? '' : '<li>Step out from under trees and roofs. It usually takes under a minute.</li>'}<li>${esc(locationHelp())}</li></ul>
      <div class="v-row${admin ? '' : ' one'}">${admin ? '<button class="btn btn-primary" type="button" data-s="manual">Tap where I am</button>' : ''}
      <button class="btn${admin ? '' : ' btn-primary'}" type="button" data-s="wait">${denied ? 'Try again' : 'Keep waiting'}</button></div>
      <div class="v-row"><button class="btn btn-quiet" type="button" data-s="practice">Practice mode</button><button class="btn btn-quiet" type="button" data-s="close">Close</button></div>`;
    sheet.hidden = false;
    if (admin) sheet.querySelector('[data-s="manual"]').onclick = () => { closeSheet(); openSpot(); };
    sheet.querySelector('[data-s="wait"]').onclick = () => {
      closeSheet(); S.asked = null; S.t0 = performance.now() + 8000;
      if (denied) { gps.stop(); gps.error = null; gps.start(null, () => {}); }
    };
    sheet.querySelector('[data-s="practice"]').onclick = () => { closeSheet(); startPractice(); };
    sheet.querySelector('[data-s="close"]').onclick = close;
  }
  function askPractice(why) {
    sheet.innerHTML = `<h2>Try practice mode</h2>
      <p>${why} Practice mode drops the market around you, with ${paint ? 'the lines' : `site ${esc(stall.id)}`} about 15 metres ahead. Stand still and look around to try it out.</p>
      <div class="v-row"><button class="btn btn-primary" type="button" data-s="practice">Start practice mode</button>
      <button class="btn" type="button" data-s="close">Close</button></div>`;
    sheet.hidden = false;
    sheet.querySelector('[data-s="practice"]').onclick = () => { sheet.hidden = true; startPractice(); };
    sheet.querySelector('[data-s="close"]').onclick = close;
  }
  function noCamera() {
    sheet.innerHTML = `<h2>Camera is off</h2>
      <p>Allow the camera for this page, or open the link in Safari or Chrome.</p>
      <div class="v-row"><button class="btn btn-primary" type="button" data-s="again">Try again</button><button class="btn" type="button" data-s="close">Close</button></div>`;
    sheet.hidden = false;
    sheet.querySelector('[data-s="again"]').onclick = () => { closeSheet(); S.pose = 'wait'; S.asked = null; startAR(grabPermissions()); };
    sheet.querySelector('[data-s="close"]').onclick = close;
  }
  function startPractice() {
    const u = ref.front[0] + ref.f[0] * 13 + ref.r[0] * 2.5, v = ref.front[1] + ref.f[1] * 13 + ref.r[1] * 2.5;
    const p0 = model.toEN(u, v), rEN = model.toEN(ref.u, ref.v);
    const brg = norm360(Math.atan2(rEN[0] - p0[0], rEN[1] - p0[1]) / DEG);
    S.cal = { trim: 0, off: [0, 0] }; S.calLoaded = false;
    S.practiceRot = norm180(brg - S.raw);
    S.practice = { p0, g0: gps.est ? [gps.est.e, gps.est.n] : null };
    S.pose = 'practice'; S.placed = false; mini.hidden = false;
    say('Practice mode. The stalls here are a rehearsal, not your real site.', 7000);
    if (!store.get(tipsKey)) coach();
  }
  const tipsKey = paint ? 'paintTips' : 'arTips';
  function coach() {
    if (paint) {
      sheet.innerHTML = `<h2>Marking out the lines</h2>
        <ol class="v-tips"><li>Pink lines are what to paint: the line along each row, a tick at every site boundary, and posts at line ends and corners. Orange is a best guess.</li>
        <li>Tap <b>Calibrate</b>. Aim the + at a peg, an old line end or a tick you can see and tap <b>Mark</b>. Then do 1 or 2 more, a few metres apart.</li>
        <li>Walk the pink line and paint over it. The lines stay put while you stand still. Calibrate again every 30 m or so, as GPS drifts.</li>
        <li>No pegs in sight? Tap <b>Fix my spot</b> and tap where you are on the map.</li></ol>
        <div class="v-row one"><button class="btn btn-primary" type="button" data-s="go">Start marking</button></div>`;
      sheet.hidden = false;
      sheet.querySelector('[data-s="go"]').onclick = () => { store.set(tipsKey, 1); closeSheet(); };
      return;
    }
    sheet.innerHTML = `<h2>How this works</h2>
      <ol class="v-tips"><li>Hold your phone up and look around. ${hooks.visitor ? 'The stall you want' : 'Your site'} is the gold one.</li>
      <li>Follow the arrow and the distance at the bottom.</li>
      <li>The other stalls are only examples. Tap <b>Hide example stalls</b> to see just the lines.</li>
      <li>${admin ? 'Stalls sitting off the painted lines? Tap Calibrate and mark 2 or 3 pegs or line ends you can see.' : 'The numbers painted on the grass are always the final word.'}</li></ol>
      <div class="v-row one"><button class="btn btn-primary" type="button" data-s="go">Start looking</button></div>`;
    sheet.hidden = false;
    sheet.querySelector('[data-s="go"]').onclick = () => { store.set(tipsKey, 1); closeSheet(); };
  }

  // ---------- camera pose
  function poseAR(dt) {
    if (ori.kind) {
      const o = ((screen.orientation && screen.orientation.angle) || window.orientation || 0) * DEG;
      eul.set(ori.beta * DEG, ori.alpha * DEG, -ori.gamma * DEG, 'YXZ');
      qDev.setFromEuler(eul).multiply(q1).multiply(q0.setFromAxisAngle(zee, -o));
      // where north is, as a turn added to the gyro: the compass's say, settled quickly at first and then smoothed hard, so
      // its jitter doesn't wobble the stalls. Once lined up on things on the ground, the compass is ignored (the gyro holds it).
      let d = null;
      if (ori.kind === 'ios' && ori.compass != null) { const h = headingOf(qDev); if (h != null && !(ori.compassAcc < 0)) d = norm180(ori.compass - h); }
      else if (ori.kind === 'abs') d = ori.yawGap || 0;
      if (d != null && !S.locked) {
        const now = performance.now();
        if (S.fixT == null) { S.fixT = now; S.yawFix = d; }
        else S.yawFix += norm180(d - S.yawFix) * (1 - Math.exp(-dt / (now - S.fixT < 2500 ? 0.2 : 2.5)));
      } else if (S.yawFix == null) S.yawFix = 0;
      const north = (S.yawFix || 0) + (ori.kind === 'rel' ? 0 : decl);       // phone compasses read magnetic north
      qYaw.setFromAxisAngle(Yax, -north * DEG);
      const h0 = headingOf(qYaw.clone().multiply(qDev)); if (h0 != null) S.raw = h0;
      qYaw.setFromAxisAngle(Yax, -(north + S.cal.trim + S.practiceRot) * DEG);
      qGoal.copy(qYaw).multiply(qDev);
      if (!S.aimed) { camera.quaternion.copy(qGoal); S.aimed = true; } else camera.quaternion.slerp(qGoal, 1 - Math.exp(-dt / 0.07));
    } else {                                                                 // no motion sensor: drag to look
      S.raw = norm360(S.look.yaw);
      eul.set(S.look.pitch * DEG, -(S.look.yaw + S.cal.trim + S.practiceRot) * DEG, 0, 'YXZ');
      camera.quaternion.setFromEuler(eul);
    }
    const h = headingOf(camera.quaternion); if (h != null) S.heading = h;

    let base = null;
    if (S.pose === 'real' && gps.est) base = [gps.est.e, gps.est.n];
    else if (S.pose === 'practice') base = [...S.practice.p0];
    else if (S.pose === 'manual') base = [...S.manual];
    S.base = base;
    // lined up (organisers): standing still, the lines stay exactly where they are, whatever the GPS does; walking, they
    // follow the GPS as before. If the GPS has wandered well away meanwhile, let go and say so.
    if (base && S.pose === 'real' && S.hold && S.prevBase && steps.state === 'still' && !(gps.raw && gps.raw.speed > 0.6)) {
      const dx = base[0] - S.prevBase[0], dy = base[1] - S.prevBase[1];
      S.cal.off[0] -= dx; S.cal.off[1] -= dy; S.drift[0] += dx; S.drift[1] += dy;
      if (Math.hypot(S.drift[0], S.drift[1]) > Math.max(15, 3 * (gps.acc || 5))) {
        S.hold = S.lined = S.locked = false; S.drift = [0, 0];
        say('The GPS has moved a fair way since you calibrated. Tap <b>Calibrate</b> and mark pegs or line ends again.', 9000);
      }
    }
    S.prevBase = base ? [...base] : null;
    if (base) {
      want.set(base[0] + S.cal.off[0], S.eye, -(base[1] + S.cal.off[1]));
      if (!S.placed) { camera.position.copy(want); S.placed = true; } else camera.position.lerp(want, 1 - Math.exp(-dt / 0.4));
    }
  }
  function pose3D(dt) {
    const o = S.orbit;
    if (o.auto && !S.calm) o.yaw += dt * 9;
    if (!ptrs.size && (o.vy || o.vp)) {
      o.yaw += o.vy * dt * 1000; o.pitch = clamp(o.pitch + o.vp * dt * 1000, 4, 88);
      const k = Math.exp(-dt / 0.35); o.vy *= k; o.vp *= k; if (Math.abs(o.vy) + Math.abs(o.vp) < 0.002) o.vy = o.vp = 0;
    }
    const yaw = (ref.bearing + 25 + o.yaw) * DEG, pitch = o.pitch * DEG;
    const c = world.tCentre;
    camera.position.set(c.x + Math.sin(yaw) * Math.cos(pitch) * o.dist, 1.2 + Math.sin(pitch) * o.dist, c.z - Math.cos(yaw) * Math.cos(pitch) * o.dist);
    camera.lookAt(c.x, 1.3, c.z);
  }

  // ---------- heads-up display
  let hudT = 0, miniT = 0;
  function hud(now) {
    if (now - hudT < 120) return; hudT = now;
    if (video.videoWidth !== seen.vw || video.videoHeight !== seen.vh || el.clientWidth !== seen.W || el.clientHeight !== seen.H) resize();
    if (S.mode !== 'ar') return;
    if (S.pose === 'wait') {
      guide.classList.add('waiting'); $('.v-dist').textContent = 'Finding you';
      $('.v-hint').textContent = 'Please stand still in the open for GPS to connect.';
      weak.hidden = true;
      gpsChip.textContent = gps.raw ? `GPS ±${fmtDist(gps.raw.acc)}` : 'GPS…'; gpsChip.dataset.q = gps.raw ? 'poor' : 'ok'; return;
    }
    guide.classList.remove('waiting');
    const pe = camera.position.x, pn = -camera.position.z;
    const line = paint ? nearestLine(pe, pn) : null;
    if (line) tEN = [line.e, line.n];
    const dist = Math.hypot(tEN[0] - pe, tEN[1] - pn);
    const rel = norm180(Math.atan2(tEN[0] - pe, tEN[1] - pn) / DEG - S.heading);
    const way = Math.abs(rel) <= 25 ? 'Straight ahead' : Math.abs(rel) > 140 ? 'Behind you' : rel > 0 ? 'On your right' : 'On your left';
    $('.v-arrow').style.transform = `rotate(${rel.toFixed(0)}deg)`;
    if (ori.kind === 'ios' && ori.compassAcc > 30 && !S.compassTold) { S.compassTold = true; say('The compass is unsure. Wave your phone in a figure 8 to settle it.', 7000); }
    if (line) {
      const on = dist < 0.3;
      $('.v-dist').textContent = dist < 10 ? `${dist.toFixed(1)} m` : fmtDist(dist);
      $('.v-hint').textContent = on ? `On the line at site ${line.s.id}` : `${way}: the line at site ${line.s.id}${line.s.est ? ' (best guess)' : ''}`;
      guide.classList.toggle('here', on);
    } else {
      $('.v-dist').textContent = fmtDist(dist);
      const here = dist < Math.max(4, stall.w * 0.8);
      if (here && !S.arrived && navigator.vibrate) navigator.vibrate(80);
      S.arrived = here;
      $('.v-hint').textContent = here ? (hooks.visitor ? "You're there." : "You're here. Check for your number painted on the grass, then match the gold outline to the line.") : way;
      guide.classList.toggle('here', here);
    }
    if (S.pose === 'practice') { gpsChip.textContent = 'Practice'; gpsChip.dataset.q = 'ok'; }
    else if (S.pose === 'manual') { gpsChip.textContent = 'Set by hand'; gpsChip.dataset.q = 'ok'; }
    else if (S.lined && gps.raw && gps.raw.acc <= GOOD) { gpsChip.textContent = 'Calibrated'; gpsChip.dataset.q = 'good'; }
    else if (gps.raw) { const a = gps.raw.acc; gpsChip.textContent = `GPS ±${Math.round(a)} m`; gpsChip.dataset.q = a <= 6 ? 'good' : a <= GOOD ? 'ok' : 'poor'; }
    weak.hidden = !(S.pose === 'real' && (!gps.raw || gps.raw.acc > GOOD || now - gps.raw.t > 20000));
    if (now - miniT > 260 && !mini.hidden) {
      miniT = now;
      if (!miniMap) miniMap = new MapView(mini.querySelector('canvas'), model, { locked: true });
      const [u, v] = model.fromEN(pe, pn);
      miniMap.extra = { target: paint ? null : stall, labels: false, landmarks: false, user: { u, v, heading: S.heading - (model.geoCfg.bearing || 0) } };
      miniMap.centreOn(u, v, 3.4);
    }
  }

  // ---------- render loop
  let last = performance.now(), raf = 0;
  function frame(now) {
    if (S.closed) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, 0.1); last = now;
    if (S.mode === 'ar') { decide(); poseAR(dt); drawRings(now); } else pose3D(dt);
    if (M.pending) placeBadges();
    world.update(S.calm ? 0 : now / 1000, camera);
    if (S.mode === 'ar' && S.pose === 'wait') renderer.clear(); else renderer.render(world.scene, camera);
    hud(now);
  }

  // ---------- dragging: look around (3D), line up (AR)
  const ptrs = new Map(); let axis = null, travelled = 0;
  let lastMove = 0;
  // ---------- pivot for Line it up: tap the ground to pick the spot the lines turn around
  const ray = new THREE.Raycaster(), ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hitV = new THREE.Vector3();
  const pegEN = [...(model.site.pegs || []), ...(model.site.fixed || [])].map((p) => model.toEN(p.u, p.v));
  let pivotMesh = null;
  function setPivot(x, y) {
    const r = el.getBoundingClientRect();
    camera.updateMatrixWorld();
    ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), camera);
    if (!ray.ray.intersectPlane(ground, hitV) || hitV.distanceTo(camera.position) > 60) { say('Tap on the ground to set the pivot.', 3000); return; }
    let q = [hitV.x, -hitV.z], bd = 1.5, snap = null;                     // snap to a line end or corner if you tapped near one
    for (const c of [...fronts.flatMap(([a, b]) => [a, b]), ...pegEN]) { const d = Math.hypot(c[0] - q[0], c[1] - q[1]); if (d < bd) { bd = d; snap = c; } }
    if (snap) q = [...snap];
    S.pivot = q;
    if (!pivotMesh) {
      const g = new THREE.RingGeometry(0.28, 0.42, 32); g.rotateX(-Math.PI / 2);
      pivotMesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xffd21f, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide }));
      pivotMesh.renderOrder = 5;
    }
    pivotMesh.position.set(q[0], 0.06, -q[1]); if (world && pivotMesh.parent !== world.scene) world.scene.add(pivotMesh);
    pivotMesh.visible = true;
    if (navigator.vibrate) navigator.vibrate(15);
    const hint = sheet.querySelector('.v-pivot'); if (hint) hint.textContent = snap ? 'Pinned to a line end. Drag sideways to turn.' : 'Pinned. Drag sideways to turn.';
  }
  function clearPivot() { S.pivot = null; if (pivotMesh) pivotMesh.visible = false; }
  // turn the lines by dd degrees: around the pivot if there is one (it stays put), otherwise around you
  function turnBy(dd) {
    if (S.pivot && S.base) {
      const C = [S.base[0] + S.cal.off[0], S.base[1] + S.cal.off[1]], Q = S.pivot, r = -dd * DEG;
      const vx = Q[0] - C[0], vy = Q[1] - C[1];
      const nx = vx * Math.cos(r) - vy * Math.sin(r), ny = vx * Math.sin(r) + vy * Math.cos(r);
      S.cal.off[0] += Q[0] - nx - C[0]; S.cal.off[1] += Q[1] - ny - C[1]; S.placed = false;
    }
    S.cal.trim += dd;
  }

  // ---------- Line it up on things you can see: aim the + at a peg, a line end or a tick on the grass and tap Mark.
  // The first one moves you so it sits right where you aimed. A second, a few metres away, also turns you and, from how far
  // apart the two looked, sets how high you hold the phone. A third makes it a best fit and says how well they agree. Pegs
  // and ticks sit a few metres apart, about as far as the GPS can be out, so when more than one could be it, you tap the one.
  const known = (() => {
    const out = [], near = (list, en) => list.find((k) => Math.hypot(k.en[0] - en[0], k.en[1] - en[1]) < 0.4);
    // name: for the list; ref: the same, inside a sentence. The first name for a spot wins (a marker, then a peg, then a tick)
    const add = (en, name, ref) => { if (!near(out, en)) out.push({ en, name, ref: ref || `the ${name.charAt(0).toLowerCase()}${name.slice(1)}` }); };
    for (const f of model.site.fixed || []) add(model.toEN(f.u, f.v), f.label);
    for (const p of model.site.pegs || []) add(model.toEN(p.u, p.v), `Peg ${p.id}`, `peg ${p.id}`);
    const ticks = [];
    for (const s of model.stalls) {
      if (s.est) continue;                                                                // a best guess isn't painted yet
      for (const c of [s.corners[0], s.corners[1]]) { const en = model.toEN(...c), t = near(ticks, en); if (t) t.ids.push(s.id); else ticks.push({ en, ids: [s.id] }); }
    }
    for (const t of ticks) { const ids = t.ids.sort((a, b) => a - b); add(t.en, ids.length > 1 ? `Tick between sites ${ids[0]} and ${ids[1]}` : `Line end at site ${ids[0]}`); }
    return out;
  })();
  const M = { marks: [], pending: null, flash: null, before: null, note: null, done: 0 };   // note: { h, p, warn }: what just happened
  const fmtM = (d) => (d < 9.95 ? `${d.toFixed(1)} m` : `${Math.round(d)} m`);
  // where the + meets the ground. Calibrating, the + sits in the middle of the camera you can see (below the top bar, above the sheet)
  const aimRow = () => {
    const H = el.clientHeight; if (!S.lining || sheet.hidden) return H / 2;
    const r = el.getBoundingClientRect(), t = $('.v-top').getBoundingClientRect().bottom - r.top, b = sheet.getBoundingClientRect().top - r.top;
    return Math.max(t + 40, Math.min(H / 2, (t + b) / 2));
  };
  let aimLast = -1;
  function placeAim() { const y = Math.round(aimRow()); if (y !== aimLast) { aimLast = y; $('.v-aim').style.top = `${y}px`; } }
  function aimAt() {
    camera.updateMatrixWorld();
    ray.setFromCamera(new THREE.Vector2(0, 1 - (2 * aimRow()) / (el.clientHeight || 1)), camera);
    if (!ray.ray.intersectPlane(ground, hitV)) return null;
    return Math.hypot(hitV.x - camera.position.x, hitV.z - camera.position.z) > 40 ? null : [hitV.x, -hitV.z];
  }
  // the best turn, stretch and shift taking where things were seen (o) to where they are (t), east/north metres. th is
  // anticlockwise. Two is exact; three or more is a least-squares fit, and err says how well they agree.
  function fitN(pairs) {
    const n = pairs.length; let oe = 0, on = 0, te = 0, tn = 0;
    for (const p of pairs) { oe += p.o[0] / n; on += p.o[1] / n; te += p.t[0] / n; tn += p.t[1] / n; }
    let a = 0, b = 0, q = 0;
    for (const p of pairs) { const u0 = p.o[0] - oe, u1 = p.o[1] - on, v0 = p.t[0] - te, v1 = p.t[1] - tn; a += u0 * v0 + u1 * v1; b += u0 * v1 - u1 * v0; q += u0 * u0 + u1 * u1; }
    const th = Math.atan2(b, a); let sc = q ? Math.hypot(a, b) / q : 1; if (!(sc > 0.75 && sc < 1.35)) sc = 1;
    const c = Math.cos(th), sn = Math.sin(th), to = (p) => [te + sc * ((p[0] - oe) * c - (p[1] - on) * sn), tn + sc * ((p[0] - oe) * sn + (p[1] - on) * c)];
    let err = 0; for (const p of pairs) { const r = to(p.o); err = Math.max(err, Math.hypot(r[0] - p.t[0], r[1] - p.t[1])); }
    return { th, sc, to, err };
  }
  const calSave = () => { if (S.pose === 'real') store.set(calKey, { ...S.cal, eye: S.eye, t: Date.now() }, true); };
  function apply(f, C) {
    const [e, n] = f.to(C);
    S.cal.off = [e - S.base[0], n - S.base[1]];
    if (f.th) { S.cal.trim -= f.th / DEG; S.locked = true; }
    if (f.sc !== 1) S.eye = clamp(S.eye * f.sc, 0.9, 2);
    S.placed = false; S.hold = true; S.drift = [0, 0]; calSave();
  }
  function refuse(note) {
    const b = M.before; M.marks = []; M.pending = null; M.before = null;
    if (b) { S.cal = b.cal; S.eye = b.eye; S.hold = b.hold; S.lined = b.lined; S.locked = b.locked; S.placed = false; calSave(); }
    M.note = note; pickList(); calRender();
  }
  function mark() {
    if (!S.base) { M.note = { h: 'Waiting for GPS', p: 'Stand still in the open for a moment. Or tap Fix my spot and tap where you are on the map.', warn: true }; calRender(); return; }
    const hit = aimAt();
    if (!hit) { M.note = { h: 'Point the + at the ground', p: 'Tilt the phone down so the + sits right on a peg, a line end or a tick.', warn: true }; calRender(); return; }
    if (!M.marks.length) M.before = { cal: { trim: S.cal.trim, off: [...S.cal.off] }, eye: S.eye, hold: S.hold, lined: S.lined, locked: S.locked };
    S.hold = true; S.drift = [0, 0];                                                     // stay put while marking
    const R = M.marks.length ? 4 : clamp((gps.acc || 5) * 2, 6, 25);
    const c = known.map((k) => ({ k, d: Math.hypot(k.en[0] - hit[0], k.en[1] - hit[1]) }))
      .filter((q) => q.d <= R && !M.marks.some((m) => m.k === q.k)).sort((a, b) => a.d - b.d);
    if (!c.length) { M.note = { h: 'Nothing on the map there', p: `No peg, line end or tick within ${Math.round(R)} m of the +. Try another one.`, warn: true }; calRender(); return; }
    if (c.length === 1) { pair(hit, c[0].k); return; }
    M.pending = { o: hit, cands: c.slice(0, 4) }; M.note = null;
    pickList(); calRender();
  }
  function pair(o, k) {
    M.pending = null; pickList(); aimOk();
    const C = [camera.position.x, -camera.position.z];
    M.marks.push({ o: [...o], k });
    if (M.marks.length === 1) {
      const de = k.en[0] - o[0], dn = k.en[1] - o[1];
      apply({ th: 0, sc: 1, to: (p) => [p[0] + de, p[1] + dn] }, C); M.marks[0].o = [...k.en];
      // one already helps: it fixes where you are, so it counts as calibrated; a second, ideally, also fixes which way you face
      // (Ash, 3 December 2026: "even one point should be able to slightly improve the gps with at least one more being ideal")
      M.flash = { at: performance.now(), ks: [k] }; S.lined = true; M.done = 1;
      M.note = { h: 'Calibrated on one ✓', p: `Got ${k.ref}, so it knows where you are. A second one, 3 m or more away, also sets which way you face. Or tap Done.` }; calRender();
      return;
    }
    const last = M.marks[M.marks.length - 1];
    if (M.marks.slice(0, -1).some((m) => Math.hypot(m.k.en[0] - last.k.en[0], m.k.en[1] - last.k.en[1]) < 2.5)) { M.marks.pop(); M.note = { h: 'Too close to the last one', p: 'Pick one at least 3 m from the one you marked.', warn: true }; calRender(); return; }
    const f = fitN(M.marks.map((m) => ({ o: m.o, t: m.k.en })));
    if (Math.abs(f.th / DEG) > 40) { refuse({ h: "Those don't fit together", p: 'Start again with other ones.', warn: true }); return; }
    apply(f, C); S.lined = true;
    for (const m of M.marks) m.o = f.to(m.o);
    M.flash = { at: performance.now(), ks: M.marks.map((m) => m.k) };
    M.done = M.marks.length;
    if (M.marks.length === 2) M.note = { h: 'Calibrated ✓', p: 'A third one, away from the other two, makes it even closer. Or tap Done.' };
    else M.note = f.err > 1.5 ? { h: 'Calibrated, roughly', p: `The ${M.marks.length} disagree by up to ${fmtM(f.err)}: one may not be where the map has it. Start again with others if the lines look off.`, warn: true }
      : { h: 'Calibrated ✓', p: `The ${M.marks.length} agree to within ${fmtM(f.err)}. The lines stay put while you stand still.` };
    if (M.marks.length >= 3) { M.marks = []; M.before = null; }
    calRender();
  }
  function side(o, k) {
    const h = S.heading * DEG, fe = Math.sin(h), fn = Math.cos(h), e = k.en[0] - o[0], n = k.en[1] - o[1], d = Math.hypot(e, n), r = e * fn - n * fe, f = e * fe + n * fn;
    return d < 0.5 ? 'right there' : `${fmtM(d)} ${Math.abs(r) >= Math.abs(f) ? (r > 0 ? 'right' : 'left') : f > 0 ? 'further' : 'nearer'}`;
  }
  function pickList() {
    const box = sheet.querySelector('.v-pick'); if (!box) return;
    box.hidden = !M.pending;
    box.innerHTML = M.pending ? M.pending.cands.map((q, i) => `<button type="button" data-pick="${i}" aria-label="${i + 1}: ${esc(q.k.name)}, ${esc(side(M.pending.o, q.k))}"><b>${i + 1}</b><span>${esc(q.k.name)}<small>${esc(side(M.pending.o, q.k))}</small></span></button>`).join('') : '';
    badgeBox.innerHTML = M.pending ? M.pending.cands.map((q, i) => `<button type="button" data-pick="${i}" aria-label="It's ${esc(q.k.ref)}, number ${i + 1}">${i + 1}</button>`).join('') : '';
  }
  // the sheet says one thing at a time: a heading for what to do next, a line under it, dots for how many are marked (two, and a
  // hollow third for extra), and one main button
  function calRender() {
    const H = sheet.querySelector('.v-calH'); if (!H) return;
    let h, p, warn = false;
    if (M.pending) { h = 'Which one is it?'; p = 'A few are drawn near there. Tap its number on the camera, or here.'; }
    else if (M.note) ({ h, p, warn = false } = M.note);
    else if (S.lined) { h = 'Calibrated ✓'; p = 'The lines stay put while you stand still. To redo it, point the + at another peg or tick.'; }
    else { h = 'Point the + at a peg'; p = 'Or a line end or a tick you can see on the grass. Stand still while you mark.'; }
    H.textContent = h; const P = sheet.querySelector('.v-cal'); P.textContent = p; P.classList.toggle('bad', warn);
    const n = S.lined && !M.marks.length && !M.pending ? M.done || 1 : M.marks.length;
    const dots = sheet.querySelector('.v-dots');
    dots.innerHTML = [0, 1, 2].map((i) => `<i class="${i < n ? 'on' : ''}${i === 2 ? ' opt' : ''}"></i>`).join('');
    dots.setAttribute('aria-label', `${Math.min(n, 3)} marked`);
    const lined = S.lined && !M.pending, mk = sheet.querySelector('[data-s="mark"]');
    mk.hidden = !!M.pending; mk.classList.toggle('btn-primary', !lined); mk.textContent = lined && M.marks.length === 1 ? 'Mark a 2nd one' : lined && M.marks.length === 2 ? 'Mark a 3rd one' : 'Mark this spot';
    sheet.querySelector('[data-s="finish"]').hidden = !lined; sheet.querySelector('[data-s="close"]').hidden = lined;
    el.classList.toggle('asking', !!M.pending);
    placeAim();
  }
  // the + flashes green with a tick when one is marked
  let aimOkT = 0;
  function aimOk() { const a = $('.v-aim'); a.classList.add('ok'); clearTimeout(aimOkT); aimOkT = setTimeout(() => a.classList.remove('ok'), 900); if (navigator.vibrate) navigator.vibrate(20); }
  // numbers on the drawn ones it could be, kept over them as the view moves; tap one to say it's that one
  const badgeBox = $('.v-badges');
  function placeBadges() {
    if (!M.pending || !S.lining) return;
    const W = el.clientWidth, Hh = el.clientHeight; camera.updateMatrixWorld();
    M.pending.cands.forEach((q, i) => {
      const b = badgeBox.children[i]; if (!b) return;
      const v = new THREE.Vector3(q.k.en[0], 0.1, -q.k.en[1]).project(camera), x = ((v.x + 1) / 2) * W, y = ((1 - v.y) / 2) * Hh;
      b.style.display = v.z > 1 || x < 16 || x > W - 16 || y < 70 || y > Hh - 10 ? 'none' : '';
      b.style.transform = `translate(${(x - 22).toFixed(1)}px, ${(y - 52).toFixed(1)}px)`;
    });
  }
  badgeBox.addEventListener('click', (e) => { const b = e.target.closest('[data-pick]'); if (b && M.pending) { const q = M.pending.cands[+b.dataset.pick]; if (q) pair(M.pending.o, q.k); } });
  // a tap on the camera while it's asking: the drawn one nearest the tap
  function tapPick(x, y) {
    const r = el.getBoundingClientRect(); let best = null;
    camera.updateMatrixWorld();
    for (const q of M.pending.cands) {
      const v = new THREE.Vector3(q.k.en[0], 0, -q.k.en[1]).project(camera); if (v.z > 1) continue;
      const g = Math.hypot(r.left + ((v.x + 1) / 2) * r.width - x, r.top + ((1 - v.y) / 2) * r.height - y);
      if (g < 48 && (!best || g < best.g)) best = { g, k: q.k };
    }
    if (best) pair(M.pending.o, best.k);
  }
  // rings on the ground while marking: yellow for the ones it could be, white where you aimed, green for the ones marked
  const rings = [];
  function ringAt(i, en, color, r) {
    let m = rings[i];
    if (!m) {
      const g = new THREE.RingGeometry(0.72, 1, 40); g.rotateX(-Math.PI / 2);
      m = rings[i] = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide }));
      m.renderOrder = 6;
    }
    if (world && m.parent !== world.scene) world.scene.add(m);
    m.material.color.setHex(color); m.scale.setScalar(r); m.position.set(en[0], 0.07, -en[1]); m.visible = true;
  }
  function drawRings(now) {
    let i = 0;
    if (S.lining && M.pending) { ringAt(i++, M.pending.o, 0xffffff, 0.22); for (const q of M.pending.cands) ringAt(i++, q.k.en, 0xffd21f, 0.5); }
    else if (M.flash && now - M.flash.at < 4000) for (const k of M.flash.ks) ringAt(i++, k.en, 0x51d07a, 0.45);
    for (; i < rings.length; i++) rings[i].visible = false;
  }
  let downAt = 0, downXY = [0, 0];
  drag.addEventListener('pointerdown', (e) => { downAt = performance.now(); downXY = [e.clientX, e.clientY]; drag.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY]); axis = null; travelled = 0; S.orbit.auto = false; S.orbit.vy = S.orbit.vp = 0; lastMove = performance.now(); });
  drag.addEventListener('pointermove', (e) => {
    const prev = ptrs.get(e.pointerId); if (!prev) return;
    const dx = e.clientX - prev[0], dy = e.clientY - prev[1];
    if (ptrs.size === 2 && S.mode === '3d') {
      const o = [...ptrs.entries()].find(([id]) => id !== e.pointerId)[1];
      const d0 = Math.hypot(prev[0] - o[0], prev[1] - o[1]), d1 = Math.hypot(e.clientX - o[0], e.clientY - o[1]);
      if (d0 > 0) S.orbit.dist = clamp(S.orbit.dist * d0 / d1, 5, 70);
    } else if (S.mode === '3d') {
      S.orbit.yaw -= dx * 0.35; S.orbit.pitch = clamp(S.orbit.pitch + dy * 0.25, 4, 88);
      const now = performance.now(), gap = Math.max(8, now - lastMove); lastMove = now;
      S.orbit.vy = (-dx * 0.35) / gap; S.orbit.vp = (dy * 0.25) / gap;
    } else if (S.lining) {
      travelled += Math.abs(dx) + Math.abs(dy);
      if (!axis && travelled > 10) axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
      if (axis === 'x') { turnBy(-dx * hfov() / el.clientWidth); S.locked = true; }
      if (axis === 'y') { const h = S.heading * DEG; S.cal.off[0] += Math.sin(h) * dy * 0.03; S.cal.off[1] += Math.cos(h) * dy * 0.03; }
      if (axis) { S.hold = true; S.drift = [0, 0]; }
    } else if (!ori.kind) {
      S.look.yaw -= dx * hfov() / el.clientWidth; S.look.pitch = clamp(S.look.pitch + dy * 0.12, -80, 80);
    }
    ptrs.set(e.pointerId, [e.clientX, e.clientY]);
  });
  const lift = (e) => {
    ptrs.delete(e.pointerId);
    if (S.lining && !ptrs.size && travelled < 8 && performance.now() - downAt < 450 && e.type === 'pointerup') { if (M.pending) tapPick(downXY[0], downXY[1]); else setPivot(downXY[0], downXY[1]); } if (performance.now() - lastMove > 70 || ptrs.size) S.orbit.vy = S.orbit.vp = 0; if (S.lining) calSave(); };
  drag.addEventListener('pointerup', lift); drag.addEventListener('pointercancel', lift);
  drag.addEventListener('wheel', (e) => { if (S.mode === '3d') { e.preventDefault(); S.orbit.auto = false; S.orbit.dist = clamp(S.orbit.dist * Math.exp(e.deltaY * 0.0012), 5, 70); } }, { passive: false });

  // ---------- sheets
  const HAND = 'Tap a spot on the camera to pin it, then drag sideways to turn, or up and down to slide.';
  function openLine() {
    S.lining = true; el.classList.add('lining'); M.marks = []; M.pending = null; M.before = null; M.note = null; note.hidden = true;
    sheet.innerHTML = `<div class="v-calTop"><span class="v-kick">Calibrate</span><span class="v-dots" role="img"></span>
        <button class="v-chip" type="button" data-s="close">Close</button></div>
      <h2 class="v-calH" aria-live="polite"></h2>
      <p class="v-cal" aria-live="polite"></p>
      <div class="v-pick" role="group" aria-label="Which one you aimed at" hidden></div>
      <div class="v-row one"><button class="btn btn-primary" type="button" data-s="finish" hidden>Done</button><button class="btn btn-primary" type="button" data-s="mark">Mark this spot</button></div>
      <div class="v-calFoot"><button class="v-link" type="button" data-s="hand" aria-expanded="false">Fine-tune by hand</button><button class="v-link" type="button" data-s="reset">Start again</button></div>
      <p class="v-pivot" hidden>${S.pivot ? 'Pinned. Drag sideways to turn.' : HAND}</p>`;
    sheet.hidden = false; sheet.classList.add('low');
    sheet.querySelector('[data-s="mark"]').onclick = mark;
    sheet.querySelector('.v-pick').onclick = (e) => { const b = e.target.closest('[data-pick]'); if (b && M.pending) { const q = M.pending.cands[+b.dataset.pick]; if (q) pair(M.pending.o, q.k); } };
    sheet.querySelector('[data-s="hand"]').onclick = (e) => { const h = sheet.querySelector('.v-pivot'), open = h.hidden; h.hidden = !open; e.currentTarget.setAttribute('aria-expanded', String(open)); placeAim(); };
    sheet.querySelector('[data-s="reset"]').onclick = () => {
      S.cal = { trim: 0, off: [0, 0] }; S.eye = EYE; S.placed = false; S.hold = S.lined = S.locked = false; S.drift = [0, 0];
      M.marks = []; M.pending = null; M.before = null; M.note = null; M.done = 0; pickList(); store.del(calKey, true); clearPivot();
      sheet.querySelector('.v-pivot').textContent = HAND; calRender();
    };
    sheet.querySelector('[data-s="finish"]').onclick = closeSheet;
    sheet.querySelector('[data-s="close"]').onclick = closeSheet;
    calRender();
  }
  function openSpot() {
    const byHand = S.pose === 'wait' || S.pose === 'manual';
    sheet.innerHTML = `<h2>${byHand ? 'Where are you?' : 'Fix my spot'}</h2><p>${byHand
      ? 'Tap where you\'re standing. The stalls show from there. Walking won\'t move you until GPS comes back.'
      : 'Tap the map where you\'re standing right now. A line end or a path corner works best.'}</p>
      <canvas class="v-spot"></canvas>
      <div class="v-row"><button class="btn btn-primary" type="button" data-s="done">Use this spot</button></div>`;
    sheet.hidden = false; sheet.classList.add('tall');
    spotMap = new MapView(sheet.querySelector('canvas'), model, { grab: true, controls: true, wrapClass: 'v-spot-wrap' });
    const [u, v] = byHand && !S.manual ? [ref.front[0] + ref.f[0] * 10, ref.front[1] + ref.f[1] * 10] : model.fromEN(camera.position.x, -camera.position.z);
    spotMap.extra = { target: paint ? null : stall, user: byHand && !S.manual ? null : { u, v, heading: S.heading - (model.geoCfg.bearing || 0) } };
    spotMap.fit({ u0: u - 22, v0: v - 22, u1: u + 22, v1: v + 22 });
    const done = sheet.querySelector('[data-s="done"]');
    if (byHand && !S.manual) done.disabled = true;
    spotMap.onTap = (tu, tv) => {
      const [e, n] = model.toEN(tu, tv);
      if (S.pose === 'wait' || S.pose === 'manual') {
        S.manual = [e, n]; S.cal.off = [0, 0]; S.pose = 'manual'; S.placed = false; mini.hidden = false; done.disabled = false;
      } else if (S.base) {
        S.cal.off = [e - S.base[0], n - S.base[1]]; S.placed = false; S.hold = true; S.drift = [0, 0];
        calSave();
      } else return;
      spotMap.set({ user: { u: tu, v: tv, heading: S.heading - (model.geoCfg.bearing || 0) } });
    };
    done.onclick = () => { closeSheet(); if (S.pose === 'manual' && !store.get(tipsKey)) coach(); };
  }
  function closeSheet() {
    if (S.lining) { clearPivot(); M.pending = null; if (M.marks.length === 1) M.marks = []; badgeBox.innerHTML = ''; el.classList.remove('asking'); aimLast = -1; $('.v-aim').style.top = ''; }
    sheet.hidden = true; sheet.className = 'v-sheet'; S.lining = false; el.classList.remove('lining');
    if (spotMap) { spotMap.destroy(); spotMap = null; }
  }

  el.querySelector('.v-bar').addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]'); if (!act) return;
    if (act.dataset.act === 'line') openLine();
    if (act.dataset.act === 'spot') openSpot();
    if (act.dataset.act === 'ex') { showExamples(!examples); store.set('examples', examples); }
  });
  mini.addEventListener('click', () => { if (admin) openSpot(); });
  note.addEventListener('click', (e) => { if (e.target.closest('[data-go="cal"]')) { note.hidden = true; openLine(); } });
  function close() {
    if (S.closed) return; S.closed = true;
    cancelAnimationFrame(raf); stopSensors(); window.removeEventListener('resize', resize); document.removeEventListener('visibilitychange', wake_up);
    if (miniMap) miniMap.destroy(); if (spotMap) spotMap.destroy();
    if (world) world.dispose(); renderer.dispose();
    el.remove(); document.documentElement.classList.remove('viewer-open');
    delete window.__viewer;
    hooks.onClose && hooks.onClose();
  }
  $('.v-close').addEventListener('click', close);
  window.addEventListener('resize', resize);
  async function wake_up() {
    if (S.closed || document.hidden || S.mode !== 'ar') return;
    const dead = !S.stream || S.stream.getVideoTracks().every((t) => t.readyState === 'ended');
    if (dead) {
      try {
        const st = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
        if (S.closed || S.mode !== 'ar') { st.getTracks().forEach((t) => t.stop()); return; }
        S.stream = st; video.srcObject = st;
      } catch (e) { say('The camera stopped. Close this view and open it again.', 0); return; }
    }
    video.play().catch(() => {}); resize();
    if (!wake && navigator.wakeLock) { try { wake = await navigator.wakeLock.request('screen'); } catch (e) { /* not supported */ } }
  }
  document.addEventListener('visibilitychange', wake_up);

  startAR(perms || grabPermissions());
  raf = requestAnimationFrame(frame);
  $('.v-close').focus({ preventScroll: true });
  window.__viewer = { S, admin, setPivot, turnBy, known, steps, mark, aimAt, asking: () => !!M.pending,
    // tests: mark as if the + had landed on o (east/north), then pick the candidate nearest t if it asks
    markSeen(o, t) { const keep = aimAt; aimAt = () => [...o]; try { mark(); } finally { aimAt = keep; }
      if (M.pending && t) { const q = M.pending.cands.slice().sort((a, b) => Math.hypot(a.k.en[0] - t[0], a.k.en[1] - t[1]) - Math.hypot(b.k.en[0] - t[0], b.k.en[1] - t[1]))[0]; pair(M.pending.o, q.k); } },
    note: () => `${(sheet.querySelector('.v-calH') || {}).textContent || ''} ${(sheet.querySelector('.v-cal') || {}).textContent || ''}`, get examples() { return examples; }, camera, gps, ori, model, stall, close, startPractice, get world() { return world; } };
  return { close };
}

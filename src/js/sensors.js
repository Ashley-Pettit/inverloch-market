// Phone sensors: permission prompts, compass/gyro orientation and smoothed GPS.
// No 3D code in here, so it loads fast and the permission calls can run inside
// the tap that opens the camera (iOS needs that).

export function grabPermissions() {
  const out = {};
  out.motion = (async () => {
    try {
      const D = window.DeviceOrientationEvent;
      if (D && typeof D.requestPermission === 'function') return await D.requestPermission();
      return D ? 'granted' : 'unsupported';
    } catch (e) { return 'denied'; }
  })();
  out.camera = (async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('no-camera-api');
    return navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
  })();
  out.camera.catch(() => {});
  return out;
}

const wrap180 = (a) => { a = ((a % 360) + 360) % 360; return a > 180 ? a - 360 : a; };

// Which way the phone points. The gyro's own reading (smooth, but its north is anywhere) leads, and the compass only says
// where north is: an iPhone's webkitCompassHeading, or on Android the gap between the absolute (compass) events and the
// gyro's own ones (yawGap: degrees to add to the gyro's heading). The camera view smooths that gap hard, so compass jitter
// near cars and metal doesn't wobble the stalls. A browser with only absolute events gets them as they are (yawGap 0).
export class Orientation {
  constructor() { this.kind = null; this.alpha = 0; this.beta = 90; this.gamma = 0; this.compass = null; this.compassAcc = null; this.t = 0; this.yawGap = 0; this.relT = -1e9; this.absT = -1e9; }
  start() {
    this._onAbs = (e) => {
      if (e.alpha == null) return;
      const now = performance.now(); this.absT = now;
      if (now - this.relT > 400) { this.yawGap = 0; this._set(e, 'abs'); }          // no gyro events of their own: use these as they are
      else { this.yawGap = wrap180(this.alpha - e.alpha); this.kind = 'abs'; }        // the gyro leads; the compass sets north
    };
    this._onRel = (e) => {
      if (e.alpha == null) return;
      const now = performance.now();
      if (typeof e.webkitCompassHeading === 'number' && !Number.isNaN(e.webkitCompassHeading)) {
        this.compass = e.webkitCompassHeading; this.compassAcc = e.webkitCompassAccuracy; this._set(e, 'ios'); return;
      }
      if (e.absolute === true) { if (now - this.absT > 400) { this.yawGap = 0; this._set(e, 'abs'); } return; }
      this.relT = now; this._set(e, now - this.absT < 1500 ? 'abs' : 'rel');
    };
    window.addEventListener('deviceorientationabsolute', this._onAbs);
    window.addEventListener('deviceorientation', this._onRel);
  }
  _set(e, kind) { this.alpha = e.alpha; this.beta = e.beta; this.gamma = e.gamma; this.kind = kind; this.t = performance.now(); }
  stop() { window.removeEventListener('deviceorientationabsolute', this._onAbs); window.removeEventListener('deviceorientation', this._onRel); }
}

// Steps, from the phone's motion: whether you're walking or standing still. Standing still lets the GPS settle, and once
// an organiser has lined the camera up, keeps the lines exactly where they are. state is null with no motion sensor.
export class Steps {
  constructor() { this.lp = 0; this.up = false; this.last = -1e9; this.seen = false; this.n = 0; }
  start() {
    this._on = (e) => {
      const a = e.acceleration; let m;
      if (a && a.x != null) m = Math.hypot(a.x, a.y, a.z);
      else { const g = e.accelerationIncludingGravity; if (!g || g.x == null) return; m = Math.abs(Math.hypot(g.x, g.y, g.z) - 9.81); }
      this.seen = true; this.lp = this.lp * 0.75 + m * 0.25;
      const now = performance.now();
      if (!this.up && this.lp > 1.2 && now - this.last > 330) { this.up = true; this.last = now; this.n++; }
      else if (this.up && this.lp < 0.5) this.up = false;
    };
    window.addEventListener('devicemotion', this._on, { passive: true });
  }
  get state() { return !this.seen ? null : performance.now() - this.last < 2500 ? 'walking' : 'still'; }
  stop() { window.removeEventListener('devicemotion', this._on); }
}

// GPS with a simple accuracy-weighted filter. Positions are metres east/north of the market anchor.
//
// Phones can be slow to give a first GPS fix, so this asks for a quick rough fix from Wi-Fi or the phone
// network first, then keeps a precise watch running with no time limit. If the GPS goes quiet or
// errors, the watch restarts itself.
export class GpsTrack {
  constructor(geo) { this.geo = geo; this.raw = null; this.est = null; this.var = 0; this.error = null; this.fixes = 0; this.id = null; this.on = false; }
  start(onFix, onError) {
    this.onFix = onFix; this.onError = onError; this.on = true; this.startedAt = performance.now();
    if (!navigator.geolocation) { this.error = 'unsupported'; onError && onError(this.error); return; }
    navigator.geolocation.getCurrentPosition((p) => this.take(p), () => {}, { enableHighAccuracy: false, maximumAge: 60000, timeout: 10000 });
    this.watch();
    this.kick = setInterval(() => {                                  // quiet for too long: start the watch again
      if (!this.on || this.error === 'denied') return;
      if (!this.raw || performance.now() - this.raw.t > 15000) { this.unwatch(); this.watch(); }
    }, 12000);
  }
  watch() {
    this.id = navigator.geolocation.watchPosition((p) => this.take(p), (err) => {
      if (err.code === 1) { this.error = 'denied'; this.onError && this.onError('denied'); this.unwatch(); return; }
      this.error = 'unavailable'; this.onError && this.onError('unavailable');
      this.unwatch(); clearTimeout(this.retry); this.retry = setTimeout(() => { if (this.on && this.id == null) this.watch(); }, 2500);
    }, { enableHighAccuracy: true, maximumAge: 3000 });
  }
  unwatch() { if (this.id != null) navigator.geolocation.clearWatch(this.id); this.id = null; }
  take(p) {
    if (!this.on) return;
    const [e, n] = this.geo.toEN(p.coords.latitude, p.coords.longitude);
    const acc = Math.max(p.coords.accuracy || 10, 1.5), t = performance.now();
    if (this.raw && acc > this.raw.acc * 4 && t - this.raw.t < 20000) return;       // ignore a rough fix once precise ones are coming in
    this.raw = { e, n, acc, t, lat: p.coords.latitude, lon: p.coords.longitude, speed: p.coords.speed || 0 };
    if (!this.est) { this.est = { e, n }; this.var = acc * acc; }
    else {
      const dt = Math.min((t - this.lastT) / 1000, 5), st = this.motion ? this.motion() : null;   // 'walking', 'still' or null (no sensor)
      const moving = (p.coords.speed || 0) > 0.6 || st === 'walking';
      this.var += ((moving ? 2.2 : st === 'still' ? 0.35 : 0.6) * dt) ** 2;     // standing still: the fixes average out
      const k = this.var / (this.var + acc * acc);
      this.est.e += k * (e - this.est.e); this.est.n += k * (n - this.est.n); this.var *= 1 - k;
    }
    this.lastT = t; this.fixes++; this.error = null;
    this.onFix && this.onFix(this);
  }
  get acc() { return this.raw ? Math.max(Math.sqrt(this.var), this.raw.acc * 0.6) : null; }
  stop() { this.on = false; this.unwatch(); clearInterval(this.kick); clearTimeout(this.retry); }
}

export const store = {
  get(k, session) { try { const v = (session ? sessionStorage : localStorage).getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } },
  set(k, v, session) { try { (session ? sessionStorage : localStorage).setItem(k, JSON.stringify(v)); } catch (e) { /* storage can be blocked */ } },
  del(k, session) { try { (session ? sessionStorage : localStorage).removeItem(k); } catch (e) { /* ignore */ } },
};

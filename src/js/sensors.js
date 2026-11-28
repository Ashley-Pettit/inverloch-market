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

export class Orientation {
  constructor() { this.kind = null; this.alpha = 0; this.beta = 90; this.gamma = 0; this.compass = null; this.compassAcc = null; this.t = 0; this._abs = false; }
  start() {
    this._onAbs = (e) => { if (e.alpha == null) return; this._abs = true; this._set(e, 'abs'); };
    this._onRel = (e) => {
      if (e.alpha == null) return;
      if (typeof e.webkitCompassHeading === 'number' && !Number.isNaN(e.webkitCompassHeading)) {
        this.compass = e.webkitCompassHeading; this.compassAcc = e.webkitCompassAccuracy; this._set(e, 'ios');
      } else if (!this._abs) { this._set(e, e.absolute === true ? 'abs' : 'rel'); }
    };
    window.addEventListener('deviceorientationabsolute', this._onAbs);
    window.addEventListener('deviceorientation', this._onRel);
  }
  _set(e, kind) { this.alpha = e.alpha; this.beta = e.beta; this.gamma = e.gamma; this.kind = kind; this.t = performance.now(); }
  stop() { window.removeEventListener('deviceorientationabsolute', this._onAbs); window.removeEventListener('deviceorientation', this._onRel); }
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
    this.raw = { e, n, acc, t, lat: p.coords.latitude, lon: p.coords.longitude };
    if (!this.est) { this.est = { e, n }; this.var = acc * acc; }
    else {
      const dt = Math.min((t - this.lastT) / 1000, 5);
      const moving = (p.coords.speed || 0) > 0.6;
      this.var += ((moving ? 2.2 : 0.6) * dt) ** 2;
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

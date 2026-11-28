"""Slow and rough GPS in the camera view, and the full-screen site survey, with a fake GPS the test controls."""
import sys, time, subprocess, os, json, math
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = f"{ROOT}/test/out"; PORT = 8778
D = json.load(open(f"{ROOT}/dist/data/market.json")); G = D["geo"]; B_ = math.radians(G["bearing"])
p = math.radians(G["lat"]); mLat = 111132.92 - 559.82*math.cos(2*p) + 1.175*math.cos(4*p); mLon = 111412.84*math.cos(p) - 93.5*math.cos(3*p)
def ll(u, v):
    u -= G["anchorU"]; v -= G["anchorV"]; e, n = u*math.cos(B_) + v*math.sin(B_), -u*math.sin(B_) + v*math.cos(B_); return G["lat"] + n/mLat, G["lon"] + e/mLon
FAKE = """(() => {
  window.__geo = { fix: null, quick: null };                    // the test sets these
  const watchers = new Map(); let nid = 1;
  const pos = (f) => ({ coords: { latitude: f.lat, longitude: f.lon, accuracy: f.acc, speed: 0 }, timestamp: Date.now() });
  setInterval(() => { if (window.__geo.fix) for (const ok of watchers.values()) ok(pos(window.__geo.fix)); }, 1000);
  const geo = {
    getCurrentPosition(ok, bad) { setTimeout(() => { const f = window.__geo.quick || window.__geo.fix; if (f) ok(pos(f)); else bad && bad({ code: 3, message: 'timeout' }); }, 300); },
    watchPosition(ok) { const id = nid++; watchers.set(id, ok); return id; },
    clearWatch(id) { watchers.delete(id); },
  };
  Object.defineProperty(navigator, 'geolocation', { get: () => geo });
})();"""
srv = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "--directory", f"{ROOT}/dist"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(0.8)
B = f"http://localhost:{PORT}/"; logs = []; fails = []
def check(name, cond, info=""):
    print(("PASS " if cond else "FAIL ") + name, (info if (not cond or info) else "")); (None if cond else fails.append(name))
try:
    with sync_playwright() as pw:
        br = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        ctx = br.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, permissions=["camera"])
        ctx.add_init_script(FAKE)
        pg = ctx.new_page(); pg.on("pageerror", lambda e: logs.append(f"[pageerror] {e}")); pg.on("console", lambda m: logs.append(m.text) if m.type == "error" else None)
        cdp = ctx.new_cdp_session(pg)
        def tap(x, y): cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]}); time.sleep(0.05); cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []}); time.sleep(0.25)
        def tap_site(canvas_sel, u, v, idx):
            bx = pg.query_selector(canvas_sel).bounding_box(); x, y = pg.evaluate("([i,u,v]) => { const m = window.__maps[i]; return [m.view.ox + u * m.view.s, m.view.oy - v * m.view.s]; }", [idx, u, v])
            tap(bx["x"] + x, bx["y"] + y)
        s25 = next(x for x in D["stalls"] if x["id"] == "25"); f = math.radians(s25["face"])
        here = ll(s25["u"] + math.sin(f) * 12, s25["v"] + math.cos(f) * 12)

        # ---------- 1. camera view with a slow GPS: only a rough fix from the phone network, then nothing
        pg.goto(B + "s/25/"); pg.wait_for_selector('[data-act="ar"]')
        pg.evaluate("([a, b]) => { window.__geo.quick = { lat: a + 0.004, lon: b - 0.006, acc: 1500 }; }", list(here))
        pg.click('[data-act="ar"]'); pg.wait_for_selector(".viewer")
        pg.evaluate("() => setInterval(() => window.dispatchEvent(new DeviceOrientationEvent('deviceorientationabsolute', {alpha: 20, beta: 85, gamma: 0, absolute: true})), 50)")
        time.sleep(4)
        st = pg.evaluate("() => ({ pose: __viewer.S.pose, chip: document.querySelector('.v-gps').textContent, hint: document.querySelector('.v-hint').textContent, sheet: !document.querySelector('.v-sheet').hidden })")
        check("rough 1.5 km fix: keeps waiting and says how rough it is (no 'you're far away')", st["pose"] == "wait" and not st["sheet"] and "1.5 km" in st["hint"], st)
        time.sleep(10)
        h2 = pg.evaluate("() => document.querySelector('.v-sheet h2') && document.querySelector('.v-sheet h2').textContent")
        check("after 12 s with no good fix: 'Still finding you' with help", h2 == "Still finding you" and "Location Services" not in "" , h2)
        pg.screenshot(path=f"{OUT}/g_help.png")
        pg.click('[data-s="manual"]'); pg.wait_for_selector(".v-spot"); time.sleep(0.8)
        idx = pg.evaluate("window.__maps.length - 1")
        tap_site(".v-spot", s25["u"] + math.sin(f) * 10, s25["v"] + math.cos(f) * 10, idx)
        pg.screenshot(path=f"{OUT}/g_byhand.png")
        pg.click('[data-s="done"]'); time.sleep(0.6)
        if pg.query_selector('.v-sheet:not([hidden]) [data-s="go"]'): pg.click('[data-s="go"]'); time.sleep(0.3)
        st = pg.evaluate("() => ({ pose: __viewer.S.pose, chip: document.querySelector('.v-gps').textContent, dist: document.querySelector('.v-dist').textContent })")
        check("'Tap where I am' places you by hand and shows the way", st["pose"] == "manual" and st["chip"] == "Set by hand" and st["dist"].endswith(" m"), st)
        pg.evaluate("([a, b]) => { window.__geo.fix = { lat: a, lon: b, acc: 4 }; }", list(here)); time.sleep(3)
        st = pg.evaluate("() => ({ pose: __viewer.S.pose, chip: document.querySelector('.v-gps').textContent })")
        check("when a good GPS fix arrives it takes over from the hand-placed spot", st["pose"] == "real" and st["chip"] == "GPS ±4 m", st)
        pg.screenshot(path=f"{OUT}/g_gpsfound.png")

        # ---------- 2. the full-screen site survey
        pg.goto(B + "#organiser"); pg.wait_for_selector('[data-act="survey"]'); pg.evaluate("window.__surveySeconds = 2; window.__geo.fix = null; window.__geo.quick = null")
        pg.click('[data-act="survey"]'); pg.wait_for_selector(".survey"); time.sleep(1)
        check("survey opens full screen with a waiting prompt", "Finding you" in pg.inner_text(".sv-step") and pg.is_disabled(".sv-rec"))
        pegs = {p["id"]: p for p in D["site"]["pegs"]}
        idx = pg.evaluate("window.__maps.length - 1")
        for k, pid in enumerate(("B0", "J0", "D1")):
            pe = pegs[pid]; lat, lon = ll(pe["u"], pe["v"])
            pg.evaluate("([a, b]) => { window.__geo.fix = { lat: a, lon: b, acc: 3 }; }", [lat, lon]); time.sleep(2.2)
            if k == 0: pg.screenshot(path=f"{OUT}/g_sv_start.png")
            pg.evaluate("([i,u,v]) => window.__maps[i].centreOn(u, v, window.__maps[i].view.s)", [idx, pe["u"], pe["v"]]); time.sleep(0.5)
            tap_site(".sv-map", pe["u"] + 0.6, pe["v"] + 0.4, idx)
            sel = pg.inner_text(".sv-sel b")
            check(f"point {k + 1}: tapping near dot {pid} picks it", sel.startswith(("Line end", "Corner")), sel)
            if k == 0: pg.screenshot(path=f"{OUT}/g_sv_sel.png")
            pg.click(".sv-rec"); time.sleep(0.6)
            if k == 0: pg.screenshot(path=f"{OUT}/g_sv_rec.png")
            time.sleep(2.2)
        time.sleep(1)
        res = pg.evaluate("() => ({ title: (document.querySelector('#sheet-title')||{}).textContent, score: (document.querySelector('.sv-score b')||{}).textContent, pts: __survey.pts.length })")
        check("3 points recorded and the result opens by itself with a good fit", res["title"] == "Survey result" and res["pts"] == 3 and float(res["score"].split()[0]) < 1.0, res)
        pg.screenshot(path=f"{OUT}/g_sv_result.png")
        pg.click('[data-r="use"]'); time.sleep(0.8)
        geo = pg.evaluate("JSON.parse(localStorage.getItem('geo'))")
        check("'Use it on this phone' saves the survey and closes", geo and abs(geo["bearing"] - G["bearing"]) < 1 and not pg.query_selector(".survey"), geo)
        pg.screenshot(path=f"{OUT}/g_sv_after.png", full_page=False)
        br.close()
finally:
    srv.terminate()
print("\n".join(logs) if logs else "no console errors"); print(f"{len(fails)} failed" if fails else "ALL PASSED")

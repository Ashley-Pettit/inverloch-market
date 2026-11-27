import sys, json, time, subprocess, os, math
from playwright.sync_api import sync_playwright
OUT = "/home/claude/inverloch-market/test/out"; os.makedirs(OUT, exist_ok=True)
PORT = 8766
D = json.load(open("/home/claude/inverloch-market/dist/data/market.json")); G = D["geo"]
p = math.radians(G["lat"])
mLat = 111132.92 - 559.82*math.cos(2*p) + 1.175*math.cos(4*p) - 0.0023*math.cos(6*p)
mLon = 111412.84*math.cos(p) - 93.5*math.cos(3*p) + 0.118*math.cos(5*p)
B = math.radians(G["bearing"])
def en(u, v):
    u -= G["anchorU"]; v -= G["anchorV"]; return u * math.cos(B) + v * math.sin(B), -u * math.sin(B) + v * math.cos(B)
def ll(u, v):   # site metres -> lat/lon
    e, n = en(u, v); return G["lat"] + n / mLat, G["lon"] + e / mLon
S = {s["id"]: s for s in D["stalls"]}
def stand(sid, out=15.0, side=0.0):
    s = S[sid]; f = math.radians(s["face"]); fx, fy, rx, ry = math.sin(f), math.cos(f), math.cos(f), -math.sin(f)
    u = s["u"] + fx * (s["d"] / 2 + out) + rx * side; v = s["v"] + fy * (s["d"] / 2 + out) + ry * side
    (e0, n0), (e1, n1) = en(u, v), en(s["u"], s["v"]); brg = math.degrees(math.atan2(e1 - e0, n1 - n0)) % 360
    return u, v, brg
srv = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "--directory", "/home/claude/inverloch-market/dist"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(0.8); BASE = f"http://localhost:{PORT}/"; logs = []
PROBE = """() => { const V = window.__viewer; if (!V) return null; const c = V.world.tCentre.clone(); c.y = 1.2; c.project(V.camera);
  return { pose: V.S.pose, mode: V.S.mode, heading: +V.S.heading.toFixed(1), kind: V.ori.kind, e: +V.camera.position.x.toFixed(2), n: +(-V.camera.position.z).toFixed(2),
           ndc: [+c.x.toFixed(2), +c.y.toFixed(2), +c.z.toFixed(3)], fov: +V.camera.fov.toFixed(1), dist: document.querySelector('.v-dist').textContent, hint: document.querySelector('.v-hint').textContent,
           gps: document.querySelector('.v-gps').textContent, sheet: !document.querySelector('.v-sheet').hidden, video: document.querySelector('.v-cam').videoWidth }; }"""
ABS = "(a) => window.__ori = setInterval(() => window.dispatchEvent(new DeviceOrientationEvent('deviceorientationabsolute', {alpha: a[0], beta: a[1], gamma: 0, absolute: true})), 50)"
IOS = "(a) => window.__ori = setInterval(() => { const e = new DeviceOrientationEvent('deviceorientation', {alpha: a[0], beta: a[1], gamma: 0, absolute: false}); Object.defineProperty(e, 'webkitCompassHeading', {value: a[2]}); Object.defineProperty(e, 'webkitCompassAccuracy', {value: 10}); window.dispatchEvent(e); }, 50)"
try:
    with sync_playwright() as pw:
        br = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist",
                               "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        def run(name, sid, lat, lon, orient, steps=()):
            ctx = br.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True,
                                 permissions=["geolocation", "camera"], geolocation={"latitude": lat, "longitude": lon, "accuracy": 4})
            pg = ctx.new_page()
            pg.on("console", lambda m: logs.append(f"[{name}:{m.type}] {m.text}") if m.type == "error" else None)
            pg.on("pageerror", lambda e: logs.append(f"[{name}:pageerror] {e}"))
            pg.goto(BASE + f"s/{sid}/"); pg.wait_for_selector('[data-act="ar"]')
            pg.click('[data-act="ar"]'); pg.wait_for_selector(".viewer")
            if orient: pg.evaluate(orient[0], orient[1])
            pg.wait_for_timeout(3500)
            for s in steps: s(pg)
            r = pg.evaluate(PROBE); print(name, json.dumps(r))
            pg.screenshot(path=f"{OUT}/ar_{name}.png"); ctx.close(); return r
        # 1. at the market, Android-style absolute compass, 15 m out from site 50, looking straight at it
        u, v, brg = stand("50"); lat, lon = ll(u, v)
        run("abs_facing", "50", lat, lon, (ABS, [(360 - (brg - 12)) % 360, 88]))
        # 2. same spot, turned 90 degrees to the right: site should be off-screen to the left
        run("abs_right90", "50", lat, lon, (ABS, [(360 - (brg + 90 - 12)) % 360, 88]))
        # 3. iPhone-style: relative alpha with an arbitrary offset, compass heading supplied separately
        u, v, brg = stand("12", 20, 4); lat, lon = ll(u, v)
        run("ios_facing", "12", lat, lon, (IOS, [137.0, 85, (brg - 12) % 360]))
        # 4. far from the market: practice prompt, then practice mode
        run("practice", "23", -27.53, 153.02, (ABS, [40, 88]), steps=[lambda pg: (pg.screenshot(path=f"{OUT}/ar_practice_prompt.png"), pg.click('[data-s="practice"]'), pg.wait_for_timeout(1500))])
        # 5. right on the site
        u, v, brg = stand("7", 1.0); lat, lon = ll(u, v)
        run("arrived", "7", lat, lon, (ABS, [(360 - (brg - 12)) % 360, 70]))
        br.close()
finally:
    srv.terminate()
print("\n".join(logs) if logs else "no console errors")

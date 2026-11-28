"""UX checks: sideways overflow, small tap targets, and screenshots at phone and desktop widths."""
import sys, json, time, subprocess, os, math
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = f"{ROOT}/test/out"; os.makedirs(OUT, exist_ok=True); PORT = 8771
D = json.load(open(f"{ROOT}/dist/data/market.json")); G = D["geo"]; B = math.radians(G["bearing"])
p = math.radians(G["lat"]); mLat = 111132.92 - 559.82*math.cos(2*p) + 1.175*math.cos(4*p); mLon = 111412.84*math.cos(p) - 93.5*math.cos(3*p)
def ll(u, v):
    u -= G["anchorU"]; v -= G["anchorV"]; e, n = u*math.cos(B) + v*math.sin(B), -u*math.sin(B) + v*math.cos(B); return G["lat"] + n/mLat, G["lon"] + e/mLon
s = next(x for x in D["stalls"] if x["id"] == "50"); f = math.radians(s["face"]); lat, lon = ll(s["u"] + math.sin(f)*18 + 6, s["v"] + math.cos(f)*18)
CHECK = """() => { const small = [...document.querySelectorAll('a, button, input')].filter(e => e.offsetParent && !e.closest('.bays')).map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), (e.innerText || e.placeholder || e.getAttribute('aria-label') || '').trim().slice(0, 28)]; }).filter(x => x[1] < 44 || x[0] < 44);
  return { overflow: document.scrollingElement.scrollWidth - innerWidth, small }; }"""
srv = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "--directory", f"{ROOT}/dist"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(0.8)
BASE = f"http://localhost:{PORT}/"; logs = []
try:
    with sync_playwright() as pw:
        br = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        for name, vp, mobile in (("375", {"width": 375, "height": 812}, True), ("1280", {"width": 1280, "height": 800}, False)):
            ctx = br.new_context(viewport=vp, device_scale_factor=2 if mobile else 1, is_mobile=mobile, has_touch=mobile, permissions=["geolocation", "camera"], geolocation={"latitude": lat, "longitude": lon, "accuracy": 5})
            pg = ctx.new_page(); pg.on("pageerror", lambda e: logs.append(f"[pageerror] {e}")); pg.on("console", lambda m: logs.append(m.text) if m.type == "error" else None)
            pg.goto(BASE); pg.wait_for_selector(".bays .bay", state="attached"); pg.wait_for_timeout(700)
            print(name, "finder", json.dumps(pg.evaluate(CHECK))); pg.screenshot(path=f"{OUT}/ux_{name}_finder.png")
            pg.goto(BASE + "s/50/"); pg.wait_for_selector("img.card", timeout=15000); pg.wait_for_timeout(500)
            print(name, "stall", json.dumps(pg.evaluate(CHECK)))
            pg.click('[data-act="locate"]'); pg.wait_for_timeout(1800)
            print(name, "locate:", pg.inner_text("#loc-status"), "|", pg.inner_text('[data-act="locate"]'))
            pg.screenshot(path=f"{OUT}/ux_{name}_stall.png")
            pg.goto(BASE + "#organiser"); pg.wait_for_selector(".qr"); pg.wait_for_timeout(400); print(name, "organiser", json.dumps(pg.evaluate(CHECK)))
            if mobile:
                pg.goto(BASE + "s/50/"); pg.wait_for_selector('[data-act="ar"]'); pg.click('[data-act="ar"]'); pg.wait_for_selector(".viewer")
                pg.evaluate("() => setInterval(() => window.dispatchEvent(new DeviceOrientationEvent('deviceorientationabsolute', {alpha: 20, beta: 85, gamma: 0, absolute: true})), 50)")
                pg.wait_for_timeout(3000); pg.screenshot(path=f"{OUT}/ux_375_ar_tips.png")
                print("tips sheet shown:", pg.inner_text(".v-sheet h2")); pg.click('[data-s="go"]'); pg.wait_for_timeout(400)
                print("viewer", json.dumps(pg.evaluate("() => [...document.querySelectorAll('.viewer button')].filter(e => e.offsetParent).map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), e.innerText.trim().slice(0, 20)]; })")))
            ctx.close()
        br.close()
finally:
    srv.terminate()
print("\n".join(logs) if logs else "no console errors")

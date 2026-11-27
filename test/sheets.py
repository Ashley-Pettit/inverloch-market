import sys, json, time, subprocess, os, math
from playwright.sync_api import sync_playwright
OUT = "/home/claude/inverloch-market/test/out"; PORT = 8767
D = json.load(open("/home/claude/inverloch-market/dist/data/market.json")); G = D["geo"]
p = math.radians(G["lat"]); mLat = 111132.92 - 559.82*math.cos(2*p) + 1.175*math.cos(4*p); mLon = 111412.84*math.cos(p) - 93.5*math.cos(3*p)
s = next(x for x in D["stalls"] if x["id"] == "31"); f = math.radians(s["face"])
u, v = s["u"] + math.sin(f) * 9, s["v"] + math.cos(f) * 9
lat, lon = G["lat"] + (v - G["anchorV"]) / mLat, G["lon"] + (u - G["anchorU"]) / mLon
brg = math.degrees(math.atan2(s["u"] - u, s["v"] - v)) % 360
srv = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "--directory", "/home/claude/inverloch-market/dist"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(0.8); BASE = f"http://localhost:{PORT}/"; logs = []
try:
    with sync_playwright() as pw:
        br = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        ctx = br.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, permissions=["geolocation", "camera"], geolocation={"latitude": lat, "longitude": lon, "accuracy": 5})
        pg = ctx.new_page()
        pg.on("console", lambda m: logs.append(f"[{m.type}] {m.text}") if m.type == "error" else None); pg.on("pageerror", lambda e: logs.append(f"[pageerror] {e}"))
        pg.goto(BASE + "s/31/"); pg.wait_for_selector('[data-act="ar"]'); pg.click('[data-act="ar"]'); pg.wait_for_selector(".viewer")
        pg.evaluate("(a) => setInterval(() => window.dispatchEvent(new DeviceOrientationEvent('deviceorientationabsolute', {alpha: a, beta: 80, gamma: 0, absolute: true})), 50)", (360 - (brg - 12 + 14)) % 360)
        pg.wait_for_timeout(3000)
        h0 = pg.evaluate("window.__viewer.S.heading")
        pg.click('[data-act="line"]'); pg.wait_for_timeout(300)
        pg.mouse.move(200, 400); pg.mouse.down(); pg.mouse.move(140, 402, steps=6); pg.mouse.up(); pg.wait_for_timeout(300)
        cal = pg.evaluate("JSON.stringify(window.__viewer.S.cal)"); h1 = pg.evaluate("window.__viewer.S.heading")
        print("line-up drag 60px left: heading", round(h0, 1), "->", round(h1, 1), "cal", cal)
        pg.screenshot(path=f"{OUT}/ar_line.png")
        pg.click('[data-s="done"]'); pg.click('[data-act="spot"]'); pg.wait_for_timeout(700)
        box = pg.query_selector(".v-spot").bounding_box()
        pg.mouse.click(box["x"] + box["width"] / 2 + 30, box["y"] + box["height"] / 2 - 20); pg.wait_for_timeout(500)
        print("after fix-my-spot tap: cal", pg.evaluate("JSON.stringify(window.__viewer.S.cal)"))
        pg.screenshot(path=f"{OUT}/ar_spot.png")
        pg.click('[data-s="done"]'); pg.wait_for_timeout(300)
        pg.go_back(); pg.wait_for_timeout(400)
        print("back button closes viewer:", pg.query_selector(".viewer") is None, "| still on stall page:", pg.inner_text("h1"))
        pg.goto(BASE + "#organiser"); pg.wait_for_selector(".qr"); pg.wait_for_timeout(500)
        box = pg.query_selector(".map").bounding_box()
        # tap near the first peg of line B, record, then another peg
        def tap_peg(pid):
            pe = next(x for x in D["site"]["pegs"] if x["id"] == pid); b = D["site"]["bounds"]
            pg.mouse.click(box["x"] + pe["u"] / b[2] * box["width"], box["y"] + (1 - pe["v"] / b[3]) * box["height"]); return pe
        res = []
        for pid in ("B0", "J0", "D1"):
            pe = tap_peg(pid)
            ctx.set_geolocation({"latitude": G["lat"] + (pe["v"] - G["anchorV"]) / mLat, "longitude": G["lon"] + (pe["u"] - G["anchorU"]) / mLon, "accuracy": 3})
            pg.wait_for_timeout(300); pg.click("#sv-rec"); pg.wait_for_timeout(16500)
        print("survey result:", pg.inner_text("#sv-text"), "|", pg.inner_text("#sv-out .fine"))
        pg.screenshot(path=f"{OUT}/5_organiser.png", full_page=True)
        br.close()
finally:
    srv.terminate()
print("\n".join(logs) if logs else "no console errors")

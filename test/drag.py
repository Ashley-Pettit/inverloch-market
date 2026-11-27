"""Real touch gestures (via Chrome DevTools) on every map: drags past the edge, flicks, pinches, page scroll, taps."""
import sys, time, subprocess, os, json, math
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = f"{ROOT}/test/out"; PORT = 8774
srv = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "--directory", f"{ROOT}/dist"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(0.8)
B = f"http://localhost:{PORT}/"; logs = []; fails = []
STATE = """(i) => { const m = window.__maps[i]; const v = m.view, L = m.limits(), minS = m.minScale();
  const inside = v.ox >= L.x[0] - 0.6 && v.ox <= L.x[1] + 0.6 && v.oy >= L.y[0] - 0.6 && v.oy <= L.y[1] + 0.6 && v.s >= minS * 0.995;
  return { inside, s: +v.s.toFixed(2), minS: +minS.toFixed(2), ox: +v.ox.toFixed(1), oy: +v.oy.toFixed(1), L: [L.x.map(x => +x.toFixed(1)), L.y.map(y => +y.toFixed(1))], busy: !!m.raf || m.dragging }; }"""
def check(name, cond, info=""):
    print(("PASS " if cond else "FAIL ") + name, info); (None if cond else fails.append(name))
try:
    with sync_playwright() as pw:
        br = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        ctx = br.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, permissions=["geolocation", "camera"], geolocation={"latitude": -27.5, "longitude": 153.0, "accuracy": 5})
        pg = ctx.new_page(); pg.on("pageerror", lambda e: logs.append(f"[pageerror] {e}")); pg.on("console", lambda m: logs.append(m.text) if m.type == "error" else None)
        cdp = ctx.new_cdp_session(pg)
        def touch(kind, pts): cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [{"x": x, "y": y, "id": i} for i, (x, y) in enumerate(pts)]})
        def drag(x0, y0, x1, y1, steps=14, ms=12, hold=0):
            touch("touchStart", [(x0, y0)])
            for k in range(1, steps + 1): touch("touchMove", [(x0 + (x1 - x0) * k / steps, y0 + (y1 - y0) * k / steps)]); time.sleep(ms / 1000)
            if hold: time.sleep(hold)
            touch("touchEnd", [])
        def pinch(cx, cy, d0, d1, steps=14):
            p = lambda d: [(cx - d / 2, cy), (cx + d / 2, cy)]
            touch("touchStart", p(d0))
            for k in range(1, steps + 1): touch("touchMove", p(d0 + (d1 - d0) * k / steps)); time.sleep(0.012)
            touch("touchEnd", [])
        def settle(i, t=2.5):
            end = time.time() + t
            while time.time() < end:
                st = pg.evaluate(STATE, i)
                if not st["busy"]: return st
                time.sleep(0.05)
            return pg.evaluate(STATE, i)
        def box(sel): pg.query_selector(sel).scroll_into_view_if_needed(); time.sleep(0.2); return pg.query_selector(sel).bounding_box()

        # ---------- stall page hero map
        pg.goto(B + "s/45/"); pg.wait_for_selector(".hero-map"); pg.wait_for_timeout(900)
        bx = box(".hero-map"); cx, cy = bx["x"] + bx["width"] / 2, bx["y"] + bx["height"] / 2
        st0 = pg.evaluate(STATE, 0); check("hero map starts inside the photo", st0["inside"], st0)
        drag(cx - 150, cy, cx + 170, cy + 120, steps=10, ms=8)               # sideways flick, hard to the right
        mid = pg.evaluate(STATE, 0); st = settle(0)
        check("hero: sideways flick past the edge springs back", st["inside"], f"mid {mid['ox']} -> {st['ox']} limits {st['L']}")
        y0 = pg.evaluate("scrollY"); drag(cx, cy + 60, cx + 6, cy - 120, steps=10); time.sleep(0.6); y1 = pg.evaluate("scrollY")
        st2 = pg.evaluate(STATE, 0)
        check("hero: up-swipe on the map scrolls the page", y1 > y0 + 40, f"scrollY {y0} -> {y1}")
        check("hero: up-swipe leaves the map where it was", abs(st2["oy"] - st["oy"]) < 1 and abs(st2["ox"] - st["ox"]) < 1)
        pg.evaluate("window.scrollTo(0,0)"); time.sleep(0.3); bx = box(".hero-map"); cx, cy = bx["x"] + bx["width"] / 2, bx["y"] + bx["height"] / 2
        pinch(cx, cy, 240, 40); st = settle(0)
        check("hero: pinching way out stops at the whole photo", st["inside"] and abs(st["s"] - st["minS"]) < 0.05, st)
        pinch(cx, cy, 60, 200); time.sleep(0.2); drag(cx, cy, cx - 10, cy + 260, steps=10, ms=8); st = settle(0)
        check("hero: drag down hard after zooming in springs back", st["inside"], st)
        before = pg.evaluate(STATE, 0)["s"]; pg.click(".map-zoom button[aria-label='Zoom in']"); st = settle(0)
        check("hero: + button zooms in", st["s"] > before * 1.5 and st["inside"], f"{before} -> {st['s']}")
        for _ in range(4): pg.click(".map-zoom button[aria-label='Zoom out']"); time.sleep(0.4)
        st = settle(0); check("hero: - button stops at the whole photo", abs(st["s"] - st["minS"]) < 0.05 and st["inside"], st)
        pg.click('[data-act="zoom"]'); st = settle(0); check("hero: Whole market button stays inside", st["inside"], st)
        pg.screenshot(path=f"{OUT}/drag_hero.png", clip={"x": 0, "y": 0, "width": 390, "height": 520})

        # ---------- finder: whole market map, and a tap still opens a site
        pg.goto(B); pg.wait_for_selector(".map-wide"); pg.wait_for_timeout(700)
        idx = pg.evaluate("window.__maps.length - 1"); bx = box(".map-wide"); cx, cy = bx["x"] + bx["width"] / 2, bx["y"] + bx["height"] / 2
        drag(cx - 100, cy, cx + 200, cy + 40, steps=8, ms=8); st = settle(idx)
        check("finder map: drag at full view snaps back", st["inside"], st)
        pinch(cx, cy, 50, 220); time.sleep(0.2); drag(cx + 100, cy, cx - 260, cy, steps=8, ms=6); st = settle(idx)
        check("finder map: zoomed-in flick stops at the edge", st["inside"], st)
        pg.evaluate("window.__maps[%d].fit(window.__maps[%d].model.bounds, 0)" % (idx, idx)); settle(idx)
        s50 = pg.evaluate("(() => { const m = window.__maps[%d], s = m.model.byId.get('50'); return [m.view.ox + s.u * m.view.s, m.view.oy - s.v * m.view.s]; })()" % idx)
        bx = box(".map-wide"); touch("touchStart", [(bx["x"] + s50[0], bx["y"] + s50[1])]); time.sleep(0.05); touch("touchEnd", []); time.sleep(0.6)
        check("finder map: a tap on site 50 opens it", pg.evaluate("location.hash") == "#site-50", pg.evaluate("location.hash"))

        # ---------- camera view: Fix my spot map (the one in Ash's screenshot)
        pg.goto(B + "s/45/"); pg.wait_for_selector('[data-act="ar"]'); pg.click('[data-act="ar"]'); pg.wait_for_selector(".viewer")
        pg.evaluate("() => setInterval(() => window.dispatchEvent(new DeviceOrientationEvent('deviceorientationabsolute', {alpha: 30, beta: 85, gamma: 0, absolute: true})), 50)")
        pg.wait_for_selector('[data-s="practice"]', timeout=15000); pg.click('[data-s="practice"]'); time.sleep(0.6)
        if pg.query_selector('[data-s="go"]'): pg.click('[data-s="go"]'); time.sleep(0.3)
        pg.click('[data-act="spot"]'); pg.wait_for_selector(".v-spot"); time.sleep(0.8)
        idx = pg.evaluate("window.__maps.length - 1"); st = pg.evaluate(STATE, idx); check("spot map opens inside the photo", st["inside"], st)
        bx = pg.query_selector(".v-spot").bounding_box(); cx, cy = bx["x"] + bx["width"] / 2, bx["y"] + bx["height"] / 2
        drag(cx, cy - 150, cx + 20, cy + 230, steps=10, ms=8); mid = pg.evaluate(STATE, idx); st = settle(idx)
        check("spot map: dragging down hard springs back (Ash's bug)", st["inside"], f"stretched to oy {mid['oy']}, settled {st['oy']} within {st['L'][1]}")
        drag(cx + 140, cy, cx - 200, cy - 200, steps=8, ms=6); st = settle(idx); check("spot map: diagonal flick stops at the edge", st["inside"], st)
        pinch(cx, cy, 260, 30); st = settle(idx); check("spot map: pinch out stops at the whole photo", st["inside"] and abs(st["s"] - st["minS"]) < 0.05, st)
        u0 = pg.evaluate("JSON.stringify(window.__viewer.S.cal.off)"); touch("touchStart", [(cx, cy)]); time.sleep(0.05); touch("touchEnd", []); time.sleep(0.3)
        check("spot map: a tap still sets my spot", pg.evaluate("JSON.stringify(window.__viewer.S.cal.off)") != u0)
        pg.screenshot(path=f"{OUT}/drag_spot.png")
        br.close()
finally:
    srv.terminate()
print("\n".join(logs) if logs else "no console errors"); print(f"{len(fails)} failed" if fails else "ALL PASSED")

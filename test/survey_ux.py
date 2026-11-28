"""Survey screen: odd point flagged and removable, far dots locked until you walk there."""
import sys, time, math, os, json, random
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src=open(f'{ROOT}/test/gps.py').read(); __file__ = ROOT + '/test/gps.py'; exec(src[:src.index('try:')])
random.seed(3)
pegs = {p["id"]: p for p in D["site"]["pegs"]}
ids = ["B0", "J0", "D1", "A0", "C0", "E0", "F0"]
pts = []
for k, pid in enumerate(ids):
    pe = pegs[pid]; du, dv = random.gauss(0, 0.8), random.gauss(0, 0.8)
    if k == 3: du, dv = 5.5, -3.0
    lat, lon = ll(pe["u"] + du, pe["v"] + dv)
    pts.append({"u": pe["u"], "v": pe["v"], "label": f"Line end {pid}", "peg": pid, "lat": lat, "lon": lon, "acc": 4.2, "n": 16, "t": int(time.time()*1000)})
try:
    with sync_playwright() as pw:
        br = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        ctx = br.new_context(viewport={"width": 390, "height": 760}, device_scale_factor=2, is_mobile=True, has_touch=True)
        ctx.add_init_script(FAKE)
        pg = ctx.new_page(); pg.on("pageerror", lambda e: logs.append(f"[pageerror] {e}")); pg.on("console", lambda m: logs.append(m.text) if m.type == "error" else None)
        cdp = ctx.new_cdp_session(pg)
        def tap(x, y): cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]}); time.sleep(0.05); cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []}); time.sleep(0.3)
        pg.goto(B + "#organiser"); pg.wait_for_selector('[data-act="survey"]')
        pg.evaluate("(p) => localStorage.setItem('survey', JSON.stringify({pts: p, t: Date.now()}))", pts)
        me = pegs["G0"] if "G0" in pegs else pegs["B1"]
        pg.evaluate("([a, b]) => { window.__geo.fix = { lat: a, lon: b, acc: 4 }; }", list(ll(me["u"], me["v"])))
        pg.reload(); pg.wait_for_selector('[data-act="survey"]')
        pg.evaluate("([a, b]) => { window.__geo.fix = { lat: a, lon: b, acc: 4 }; }", list(ll(me["u"], me["v"])))
        pg.click('[data-act="survey"]'); pg.wait_for_selector(".survey"); pg.wait_for_timeout(3000)
        fit = pg.inner_text(".sv-fit"); bad = pg.evaluate("document.querySelectorAll('.sv-pt.bad').length")
        check("the odd point out is flagged and named", bad == 1 and "Point 4 is" in fit, fit)
        # tap a far dot
        tgt = pegs["J0"] if me is not pegs["J0"] else pegs["B0"]
        free = [p for p in D["site"]["pegs"] if p["id"] not in ids and math.hypot(p["u"]-me["u"], p["v"]-me["v"]) > 25]
        tgt = free[0]
        idx = pg.evaluate("window.__maps.length - 1")
        pg.evaluate("([i,u,v]) => window.__maps[i].centreOn(u, v, window.__maps[i].view.s)", [idx, tgt["u"], tgt["v"]]); pg.wait_for_timeout(500)
        bx = pg.query_selector(".sv-map").bounding_box(); x, y = pg.evaluate("([i,u,v]) => { const m = window.__maps[i]; return [m.view.ox + u * m.view.s, m.view.oy - v * m.view.s]; }", [idx, tgt["u"], tgt["v"]])
        tap(bx["x"] + x, bx["y"] + y); pg.wait_for_timeout(1200)
        s = pg.evaluate("() => ({btn: document.querySelector('.sv-rec').textContent, dis: document.querySelector('.sv-rec').disabled, step: document.querySelector('.sv-step').textContent, sel: document.querySelector('.sv-sel').textContent})")
        check("a far dot can't be recorded yet, and it says to walk there", s["dis"] and s["btn"] == "Walk to the yellow dot first" and "Walk to the yellow dot" in s["step"], s)
        pg.screenshot(path=f"{OUT}/sv_far.png")
        pg.evaluate("([a, b]) => { window.__geo.fix = { lat: a, lon: b, acc: 4 }; }", list(ll(tgt["u"]+0.5, tgt["v"]))); pg.wait_for_timeout(9000)
        s = pg.evaluate("() => ({btn: document.querySelector('.sv-rec').textContent, dis: document.querySelector('.sv-rec').disabled, sel: document.querySelector('.sv-sel').textContent})")
        pg.click(".sv-drop"); pg.wait_for_timeout(500); check("one tap removes the odd point", pg.evaluate("JSON.parse(localStorage.getItem(\"survey\")).pts.length") == 6 and not pg.query_selector(".sv-pt.bad"))
        check("once you're there, Record unlocks", not s["dis"] and s["btn"].startswith("Record point 8"), s)
        pg.screenshot(path=f"{OUT}/sv_near.png")
        br.close()
finally:
    srv.terminate()
print("\n".join(logs) if logs else "no console errors"); print(f"{len(fails)} failed" if fails else "ALL PASSED")

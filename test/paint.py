"""Line marking camera for organisers: opens with its tips, shows distance to the nearest row line."""
import sys, time, math, os
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src=open(f'{ROOT}/test/gps.py').read(); __file__ = ROOT + '/test/gps.py'; exec(src[:src.index('try:')])
try:
    with sync_playwright() as pw:
        br = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        ctx = br.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, permissions=["camera"])
        ctx.add_init_script(FAKE)
        pg = ctx.new_page(); pg.on("pageerror", lambda e: logs.append(f"[pageerror] {e}")); pg.on("console", lambda m: logs.append(m.text) if m.type == "error" else None)
        st = next(x for x in D["stalls"] if x["id"] == "44"); f = math.radians(st["face"])
        here = ll(st["u"] + math.sin(f) * 3.8, st["v"] + math.cos(f) * 3.8)       # 2.3 m in front of site 44's line
        brg = (st["face"] + 180 + G["bearing"]) % 360                                  # looking at the site
        pg.goto(B + "#organiser"); pg.wait_for_selector('[data-act="adm-on"]'); pg.click('[data-act="adm-on"]'); pg.wait_for_selector('[data-act="paint"]')
        pg.evaluate("([a,b]) => { window.__geo.fix = {lat:a, lon:b, acc:4}; }", list(here))
        pg.click('[data-act="paint"]'); pg.wait_for_selector(".viewer")
        pg.evaluate(f"() => setInterval(() => window.dispatchEvent(new DeviceOrientationEvent('deviceorientationabsolute', {{alpha: {(360-brg+12)%360}, beta: 70, gamma: 0, absolute: true}})), 50)")
        time.sleep(5)
        s = pg.evaluate("() => ({pose: __viewer.S.pose, title: document.querySelector('.v-title').textContent, dist: document.querySelector('.v-dist').textContent, hint: document.querySelector('.v-hint').textContent, coach: (document.querySelector('.v-sheet:not([hidden]) h2')||{}).textContent, ex: !document.querySelector('[data-act=ex]').hidden, line: !document.querySelector('[data-act=line]').hidden})")
        check("line marking camera opens with its own tips", s["title"] == "Mark out the lines" and s["coach"] == "Marking out the lines" and not s["ex"] and s["line"], s)
        pg.screenshot(path=f"{OUT}/paint_tips.png")
        pg.click('[data-s="go"]'); time.sleep(1)
        s = pg.evaluate("() => ({dist: document.querySelector('.v-dist').textContent, hint: document.querySelector('.v-hint').textContent})")
        check("shows how far to the nearest line and which site", s["dist"].endswith(" m") and "site 44" in s["hint"] and 1.8 < float(s["dist"].split()[0]) < 2.8, s)
        pg.screenshot(path=f"{OUT}/paint.png")
        on = ll(st["u"] + math.sin(f) * 1.55, st["v"] + math.cos(f) * 1.55)
        pg.evaluate("([a,b]) => { window.__geo.fix = {lat:a, lon:b, acc:4}; }", list(on)); time.sleep(22)
        s = pg.evaluate("() => ({dist: document.querySelector('.v-dist').textContent, hint: document.querySelector('.v-hint').textContent})")
        check("standing on the line says so", s["hint"].startswith("On the line"), s)
        br.close()
finally:
    srv.terminate()
print("\n".join(logs) if logs else "no console errors"); print(f"{len(fails)} failed" if fails else "ALL PASSED")

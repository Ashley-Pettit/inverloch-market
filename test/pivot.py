"""Line it up pivot: tap a line end to pin it, drag sideways, the pin stays put while the lines turn."""
import sys, time, math, os
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src=open(f'{ROOT}/test/gps.py').read(); __file__ = ROOT + '/test/gps.py'; exec(src[:src.index('try:')])
try:
    with sync_playwright() as pw:
        br = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        ctx = br.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, permissions=["camera"])
        ctx.add_init_script(FAKE)
        pg = ctx.new_page(); pg.on("pageerror", lambda e: logs.append(f"[pageerror] {e}")); pg.on("console", lambda m: logs.append(m.text) if m.type == "error" else None)
        cdp = ctx.new_cdp_session(pg)
        def tap(x, y): cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]}); time.sleep(0.05); cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []}); time.sleep(0.3)
        def swipe(x0, y0, x1, y1, n=12):
            cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x0, "y": y0}]})
            for k in range(1, n + 1): cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x0 + (x1 - x0) * k / n, "y": y0 + (y1 - y0) * k / n}]}); time.sleep(0.02)
            cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []}); time.sleep(0.2)
        st = next(x for x in D["stalls"] if x["id"] == "44"); f = math.radians(st["face"])
        here = ll(st["u"] + math.sin(f) * 6, st["v"] + math.cos(f) * 6)
        brg = (st["face"] + 180 + G["bearing"]) % 360
        pg.goto(B + "#organiser"); pg.wait_for_selector('[data-act="adm-on"]'); pg.evaluate("localStorage.setItem('paintTips','1')"); pg.click('[data-act="adm-on"]'); pg.wait_for_selector('[data-act="paint"]')
        pg.evaluate("([a,b]) => { window.__geo.fix = {lat:a, lon:b, acc:4}; }", list(here))
        pg.click('[data-act="paint"]'); pg.wait_for_selector(".viewer")
        pg.evaluate(f"() => setInterval(() => window.dispatchEvent(new DeviceOrientationEvent('deviceorientationabsolute', {{alpha: {(360-brg+12)%360}, beta: 72, gamma: 0, absolute: true}})), 50)")
        time.sleep(4)
        pg.click('[data-act="line"]'); time.sleep(0.5)
        PROJ = """(en) => { const v = __viewer; const p = new v.camera.position.constructor(en[0], 0, -en[1]); v.camera.updateMatrixWorld(); p.project(v.camera); return [ (p.x+1)/2*innerWidth, (1-p.y)/2*innerHeight ]; }"""
        # the front-left corner of site 44, as a pivot
        c = pg.evaluate("""() => { const v = __viewer, top = document.querySelector('.v-sheet').getBoundingClientRect().top; v.camera.updateMatrixWorld();
            let best = null; for (const s of v.model.stalls) for (const k of [0, 1]) { const en = v.model.toEN(...s.corners[k]); const p = new v.camera.position.constructor(en[0], 0, -en[1]).project(v.camera);
              const x = (p.x+1)/2*innerWidth, y = (1-p.y)/2*innerHeight; if (p.z < 1 && x > 40 && x < innerWidth - 40 && y > 90 && y < top - 20) { const d = Math.abs(x - innerWidth/2); if (!best || d < best.d) best = { d, en }; } }
            return best && best.en; }""")
        far = pg.evaluate("() => { const s = __viewer.model.stalls.find(x => x.id === '48'); return __viewer.model.toEN(...s.corners[1]); }")
        sx, sy = pg.evaluate(PROJ, c)
        print("corner on screen", sx, sy, pg.evaluate("() => document.querySelector('.v-sheet').getBoundingClientRect().top"))
        tap(sx + 6, sy + 4); time.sleep(0.4)
        piv = pg.evaluate("() => __viewer.S.pivot")
        check("tapping near a line end sets the pivot right on it", piv and abs(piv[0] - c[0]) < 1e-6 and abs(piv[1] - c[1]) < 1e-6, (piv, c))
        a0 = pg.evaluate(PROJ, c); b0 = pg.evaluate(PROJ, far)
        swipe(80, 300, 230, 300); time.sleep(1.2)
        a1 = pg.evaluate(PROJ, c); b1 = pg.evaluate(PROJ, far); trim = pg.evaluate("() => __viewer.S.cal.trim")
        moved_piv = math.hypot(a1[0]-a0[0], a1[1]-a0[1]); moved_far = math.hypot(b1[0]-b0[0], b1[1]-b0[1])
        # the pivot's place in the real world must not change: compare against the real-world frame (camera yaw undone)
        real = pg.evaluate("""(en) => { const v = __viewer, S = v.S; const C = [S.base[0] + S.cal.off[0], S.base[1] + S.cal.off[1]]; const t = S.cal.trim * Math.PI / 180;
            const dx = en[0] - C[0], dy = en[1] - C[1]; return [dx * Math.cos(t) - dy * Math.sin(t), dx * Math.sin(t) + dy * Math.cos(t)]; }""", c)
        check("dragging sideways turns the lines and the pivot stays put on screen", abs(trim) > 3 and moved_piv < 6 and moved_far > 25, dict(trim=round(trim,1), pivot_px=round(moved_piv,1), far_px=round(moved_far,1)))
        pg.screenshot(path=f"{OUT}/pivot.png")
        br.close()
finally:
    srv.terminate()
print("\n".join(logs) if logs else "no console errors"); print(f"{len(fails)} failed" if fails else "ALL PASSED")

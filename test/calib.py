"""Calibrate this phone for today: three preferred markers in order, a one-day override, then it expires."""
import os, json, time, math
__file__ = os.path.join(os.path.dirname(os.path.abspath(__file__)), "gps.py")
src = open(__file__).read(); exec(src[:src.index("try:")])
FIX = sorted([f for f in D["site"]["fixed"] if f.get("cal")], key=lambda f: f["cal"])
try:
    with sync_playwright() as pw:
        br = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        ctx = br.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        ctx.add_init_script(FAKE)
        pg = ctx.new_page(); pg.on("pageerror", lambda e: logs.append(f"[pageerror] {e}")); pg.on("console", lambda m: logs.append(m.text) if m.type == "error" else None)
        pg.goto(B + "#organiser"); pg.evaluate("localStorage.setItem('admin','1')"); pg.reload(); pg.wait_for_selector('[data-act="calib"]')
        steps = pg.eval_on_selector_all("section:has([data-act=calib]) .steps li", "e => e.map(x => x.textContent)")
        check("organiser: calibrate card lists the three markers in order", len(steps) == 3 and steps[0].startswith("Blue exercise mat") and "steps" in steps[1] and "slab" in steps[2], steps)
        pg.evaluate("window.__surveySeconds = 2")
        pg.click('[data-act="calib"]'); pg.wait_for_selector(".survey"); pg.wait_for_timeout(800)
        title = pg.inner_text(".sv-title"); first = pg.inner_text(".sv-sel b")
        check("opens straight on marker 1", title.strip() == "Calibrate this phone" and first.startswith("Blue exercise mat"), (title, first))
        for k, f in enumerate(FIX):
            lat, lon = ll(f["u"] + 2.0, f["v"] + 1.0)              # today this phone reads 2 m east, 1 m north
            pg.evaluate("([a, b]) => { window.__geo.fix = { lat: a, lon: b, acc: 4 }; }", [lat, lon])
            try: pg.wait_for_function("(k) => document.querySelector('.sv-rec').textContent === 'Record marker ' + k && !document.querySelector('.sv-rec').disabled", arg=k + 1, timeout=20000)
            except Exception: pass
            btn = pg.inner_text(".sv-rec")
            if k == 0: pg.screenshot(path=f"{OUT}/cal_1.png")
            check(f"marker {k + 1} is lined up and ready to record", btn == f"Record marker {k + 1}" and not pg.is_disabled(".sv-rec"), btn)
            pg.click(".sv-rec"); pg.wait_for_timeout(2900)
        pg.wait_for_timeout(1200)
        t = pg.evaluate("(document.querySelector('#sheet-title')||{}).textContent")
        check("after three markers the result opens", t == "Phone calibrated", t)
        pg.screenshot(path=f"{OUT}/cal_result.png")
        pg.click('[data-r="use"]'); pg.wait_for_timeout(800)
        geo = pg.evaluate("JSON.parse(localStorage.getItem('geo'))")
        today = pg.evaluate("new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' })")
        moved = geo and math.hypot((geo["lat"] - G["lat"]) * 111132, (geo["lon"] - G["lon"]) * 87000)
        check("saved for today only, shifted by about the phone's 2.2 m", geo and geo.get("day") == today and 1.5 < moved < 3, (geo, moved))
        check("card now says calibrated today", "Calibrated today" in pg.inner_text("section:has([data-act=calib])"))
        pg.evaluate("() => { const g = JSON.parse(localStorage.getItem('geo')); g.day = '2026-01-01'; localStorage.setItem('geo', JSON.stringify(g)); }")
        pg.reload(); pg.wait_for_selector('[data-act="calib"]')
        check("yesterday's calibration is dropped on the next open", pg.evaluate("localStorage.getItem('geo')") is None)
        br.close()
finally:
    srv.terminate()
print("\n".join(logs) if logs else "no console errors"); print(f"{len(fails)} failed" if fails else "ALL PASSED")

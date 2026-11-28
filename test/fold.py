"""Home page site groups and quieter organiser sections fold up; typing a number opens the right group."""
import os, time
__file__ = os.path.join(os.path.dirname(os.path.abspath(__file__)), "gps.py")
src = open(__file__).read(); exec(src[:src.index("try:")])
try:
    with sync_playwright() as pw:
        br = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        ctx = br.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = ctx.new_page(); pg.on("pageerror", lambda e: logs.append(f"[pageerror] {e}"))
        pg.goto(B); pg.wait_for_selector("details.group"); pg.wait_for_timeout(800)
        st = pg.evaluate("() => ({ n: document.querySelectorAll('details.group').length, open: document.querySelectorAll('details.group[open]').length })")
        check("home: every site group starts folded", st["n"] >= 5 and st["open"] == 0, st)
        pg.fill("#q", "23"); pg.wait_for_timeout(200)
        st = pg.evaluate("() => ({ open: [...document.querySelectorAll('details.group[open]')].map(g => g.querySelector('h3').textContent), shown: [...document.querySelectorAll('details.group:not([hidden])')].length })")
        check("typing 23 opens just the group with site 23", len(st["open"]) == 1 and st["shown"] == 1, st)
        pg.fill("#q", ""); pg.wait_for_timeout(200)
        st = pg.evaluate("() => ({ open: document.querySelectorAll('details.group[open]').length, hidden: document.querySelectorAll('details.group[hidden]').length })")
        check("clearing the box folds them back up", st["open"] == 0 and st["hidden"] == 0, st)
        pg.click("details.group summary"); pg.wait_for_timeout(200)
        check("tapping a group opens it", pg.evaluate("document.querySelector('details.group').open") and pg.is_visible("details.group .bay"))
        pg.screenshot(path=f"{OUT}/fold_home.png", full_page=True)
        pg.evaluate("localStorage.setItem('admin','1')"); pg.goto(B + "#organiser"); pg.wait_for_selector("details.fold")
        names = pg.evaluate("() => [...document.querySelectorAll('main details.fold')].map(d => d.querySelector('h2').textContent + (d.open ? ' (open)' : ''))")
        check("organiser: QR code, position, admin and publishing fold up", names == ["Entry QR code", "Position in use", "Admin tools on this phone", "Publish from this phone"], names)
        pg.screenshot(path=f"{OUT}/fold_org.png", full_page=True)
        br.close()
finally:
    srv.terminate()
print("\n".join(logs) if logs else "no console errors"); print(f"{len(fails)} failed" if fails else "ALL PASSED")

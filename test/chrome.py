"""App chrome: top bar, menu, share, get the app, about, calendar, directions, and working offline."""
import sys, time, subprocess, os, json, re
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = f"{ROOT}/test/out"; PORT = 8775
srv = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "--directory", f"{ROOT}/dist"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(0.8)
B = f"http://localhost:{PORT}/"; logs = []; fails = []
IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1"
def check(name, cond, info=""):
    print(("PASS " if cond else "FAIL ") + name, info if not cond or info else ""); (None if cond else fails.append(name))
try:
    with sync_playwright() as pw:
        br = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        ctx = br.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, user_agent=IPHONE, accept_downloads=True)
        pg = ctx.new_page(); pg.on("pageerror", lambda e: logs.append(f"[pageerror] {e}")); pg.on("console", lambda m: logs.append(m.text) if m.type == "error" else None)
        cdp = ctx.new_cdp_session(pg)
        pg.goto(B); pg.wait_for_selector(".topbar"); pg.wait_for_timeout(800)
        pg.screenshot(path=f"{OUT}/c_finder.png")
        # menu
        pg.click("#tb-menu"); pg.wait_for_selector(".sheet.on"); pg.wait_for_timeout(300)
        rows = pg.eval_on_selector_all(".mrow b", "e => e.map(x => x.textContent)")
        check("menu lists share, get the app, about, organiser, Lions page", rows == ["Share the app", "Get the app", "Walk the market in 3D", "About", "Organiser tools", "Lions Club market page"], rows)
        check("menu shows the version", pg.inner_text(".sheet .ver") == "test")
        pg.screenshot(path=f"{OUT}/c_menu.png")
        pg.keyboard.press("Escape"); pg.wait_for_timeout(350); check("Escape closes the sheet", not pg.is_visible(".sheet"))
        # share
        pg.click("#tb-share"); pg.wait_for_selector(".sheet.on .qr-m"); pg.wait_for_timeout(500)
        check("share sheet: link, preview, QR", pg.input_value(".linkbox input") == "https://ashley-pettit.github.io/inverloch-market/" and pg.is_visible(".share-prev img") and pg.is_visible(".qr-m"))
        pg.screenshot(path=f"{OUT}/c_share.png")
        # drag the sheet down to close
        bx = pg.query_selector(".sheet .grab").bounding_box(); x, y = bx["x"] + 20, bx["y"] + 4
        cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
        for k in range(1, 11): cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x, "y": y + k * 18}]}); time.sleep(0.01)
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []}); pg.wait_for_timeout(400)
        check("dragging the sheet down closes it", not pg.is_visible(".sheet"))
        # get the app (iPhone Safari steps)
        pg.click("#tb-menu"); pg.wait_for_selector(".sheet.on"); pg.click(".mrow:has-text('Get the app')"); pg.wait_for_timeout(400)
        steps = pg.inner_text(".isteps") if pg.query_selector(".isteps") else ""
        check("get the app: iPhone Safari steps", "bottom of Safari" in steps and "Add to Home Screen" in steps, steps[:80])
        pg.screenshot(path=f"{OUT}/c_install.png"); pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
        # about
        pg.click("#tb-menu"); pg.wait_for_selector(".sheet.on"); pg.click(".mrow:has-text('About')"); pg.wait_for_timeout(400)
        ab = pg.inner_text(".prose"); check("about: privacy, map source, market contact", "Nothing is recorded" in ab and "satellite" in ab and "0428 625 578" in ab)
        pg.screenshot(path=f"{OUT}/c_about.png"); pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
        # stall page: share target, calendar, directions
        pg.goto(B + "s/45/"); pg.wait_for_selector("img.card", timeout=15000); pg.wait_for_timeout(400)
        pg.click("#tb-share"); pg.wait_for_selector(".sheet.on"); pg.wait_for_timeout(300)
        check("stall page share: titled for the site, with its own picture", pg.inner_text("#sheet-title") == "Share site 45" and "og/v45.jpg" in pg.get_attribute(".share-prev img", "src") and pg.input_value(".linkbox input").endswith("/v/45/"))
        pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
        with pg.expect_download() as dl: pg.click('[data-act="cal"]')
        ics = open(dl.value.path()).read()
        start = re.search(r"DTSTART:(\S+)", ics).group(1); alarm = re.search(r"TRIGGER:(\S+)", ics).group(1)
        check("calendar: set-up 6am Melbourne time (19:00 UTC the day before), reminder the evening before", start == "20261128T190000Z" and alarm == "-PT12H", f"{start} {alarm}")
        check("calendar: site, place and link", "SUMMARY:Market day: site 45" in ics and "LOCATION:The Glade" in ics and "/s/45/" in ics)
        href = pg.get_attribute('a.btn:has-text("Directions")', "href"); check("directions open Apple Maps on iPhone", href.startswith("https://maps.apple.com/?daddr=-38.635"), href)
        pg.screenshot(path=f"{OUT}/c_stall.png", full_page=True)
        # offline: the worker saves the app, then the site still opens with no signal
        pg.goto(B); pg.wait_for_timeout(500)
        ok = pg.evaluate("Promise.race([navigator.serviceWorker.ready.then(r => !!r.active), new Promise(r => setTimeout(() => r(false), 12000))])"); time.sleep(1.5)
        cached = pg.evaluate("caches.keys().then(async k => { const c = await caches.open(k[0]); return (await c.keys()).length; })")
        check("offline worker installed and saved the app", ok and cached >= 15, f"cached {cached}")
        ctx.set_offline(True)
        pg.goto(B + "s/23/"); pg.wait_for_selector(".hero", timeout=10000); pg.wait_for_timeout(1200)
        check("offline: a stall page still opens with its map", pg.inner_text("h1") == "Site 23" and pg.evaluate("window.__maps.length > 0 && !!window.__maps[0].photo"))
        pg.click('[data-act="ar"]'); pg.wait_for_selector(".viewer", timeout=10000); pg.wait_for_timeout(1500)
        check("offline: the camera view still opens", pg.evaluate("!!window.__viewer && window.__viewer.S.mode === 'ar'"))
        ctx.set_offline(False)
        br.close()
finally:
    srv.terminate()
print("\n".join(logs) if logs else "no console errors"); print(f"{len(fails)} failed" if fails else "ALL PASSED")

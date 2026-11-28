"""Full-page phone screenshots of every screen, for eyeballing."""
import sys, time, subprocess, os, json
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = f"{ROOT}/test/out"; PORT = 8772
srv = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "--directory", f"{ROOT}/dist"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(0.8)
B = f"http://localhost:{PORT}/"; logs = []
try:
    with sync_playwright() as pw:
        br = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        ctx = br.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = ctx.new_page(); pg.on("pageerror", lambda e: logs.append(f"[pageerror] {e}")); pg.on("console", lambda m: logs.append(m.text) if m.type == "error" else None)
        pg.goto(B + "s/11/"); pg.wait_for_selector("img.card", timeout=15000); pg.wait_for_timeout(700); pg.screenshot(path=f"{OUT}/look_stall.png", full_page=True)
        pg.fill("#nm", "Glade Honey"); pg.click('[data-act="name"]'); pg.wait_for_selector("img.card", timeout=15000); pg.wait_for_timeout(800)
        print("after name: h1 =", pg.inner_text("h1"), "| link =", pg.inner_text(".mono"))
        pg.goto(B); pg.wait_for_selector(".bays .bay", state="attached"); pg.wait_for_timeout(1200); pg.screenshot(path=f"{OUT}/look_finder.png", full_page=True)
        pg.fill("#q", "99"); pg.wait_for_timeout(200); print("bad number help:", pg.inner_text("#qhelp"))
        pg.goto(B + "s/23/?visit&n=Bay%20Bakery"); pg.wait_for_selector(".hero"); pg.wait_for_timeout(900); pg.screenshot(path=f"{OUT}/look_visit.png", full_page=True)
        print("visitor h1:", pg.inner_text("h1"), "| ar button:", pg.inner_text('[data-act="ar"]'))
        pg.goto(B + "#organiser"); pg.wait_for_selector(".qr-s"); pg.fill("#lk-name", "Glade Honey"); pg.wait_for_timeout(500); pg.screenshot(path=f"{OUT}/look_org.png", full_page=True)
        print("organiser link:", pg.inner_text("#lk-url"))
        br.close()
finally:
    srv.terminate()
print("\n".join(logs) if logs else "no console errors")

import sys, json, time, subprocess, os
from playwright.sync_api import sync_playwright
OUT = "/home/claude/inverloch-market/test/out"; os.makedirs(OUT, exist_ok=True)
PORT = 8765
srv = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "--directory", "/home/claude/inverloch-market/dist"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(0.8)
BASE = f"http://localhost:{PORT}/"
logs = []
try:
    with sync_playwright() as p:
        br = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist",
                               "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        ctx = br.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = ctx.new_page()
        pg.on("console", lambda m: logs.append(f"[{m.type}] {m.text}") if m.type in ("error", "warning") else None)
        pg.on("pageerror", lambda e: logs.append(f"[pageerror] {e}"))
        pg.goto(BASE); pg.wait_for_selector(".bays .bay", state="attached"); pg.wait_for_timeout(900)
        pg.screenshot(path=f"{OUT}/1_finder.png", full_page=True)
        pg.fill("#q", "23"); pg.wait_for_timeout(200)
        pg.screenshot(path=f"{OUT}/2_finder_typed.png")
        pg.click("#go"); pg.wait_for_selector(".hero"); pg.wait_for_selector("img.card", timeout=15000); pg.wait_for_timeout(600)
        pg.screenshot(path=f"{OUT}/3_stall.png", full_page=True)
        pg.click('[data-act="ar"]'); pg.wait_for_selector(".viewer"); pg.wait_for_timeout(2500)
        pg.screenshot(path=f"{OUT}/4_ar.png")
        pg.click(".v-close"); pg.wait_for_timeout(300)
        print("after close, viewer present:", pg.query_selector(".viewer") is not None, "hash:", pg.evaluate("location.hash"))
        pg.goto(BASE + "s/44/"); pg.wait_for_selector(".hero"); pg.wait_for_timeout(500)
        print("deep link title:", pg.title(), "| h1:", pg.inner_text("h1"))
        pg.goto(BASE + "#organiser"); pg.wait_for_selector(".qr"); pg.wait_for_timeout(500)
        pg.screenshot(path=f"{OUT}/5_organiser.png", full_page=True)
        br.close()
finally:
    srv.terminate()
print("\n".join(logs) if logs else "no console errors")

"""Organiser publishing: save a GitHub key, run a survey, publish it. GitHub's API is faked."""
import os, json, base64, time, math
__file__ = os.path.join(os.path.dirname(os.path.abspath(__file__)), "gps.py")
src = open(__file__).read(); exec(src[:src.index("try:")])
TEXT = open(f"{ROOT}/src/data/market.json", encoding="utf-8").read()
puts = []
def api(route):
    req = route.request
    if req.headers.get("authorization", "") != "Bearer github_pat_" + "A1" * 20: return route.fulfill(status=401, body="{}")
    if req.method == "GET": return route.fulfill(status=200, content_type="application/json", body=json.dumps({"sha": "s1", "content": base64.encodebytes(TEXT.encode()).decode()}))
    puts.append(json.loads(req.post_data)); return route.fulfill(status=200, content_type="application/json", body=json.dumps({"commit": {"sha": "abcdef1234567"}}))
try:
    with sync_playwright() as pw:
        br = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        ctx = br.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        ctx.add_init_script(FAKE); ctx.route("https://api.github.com/**", api)
        pg = ctx.new_page(); pg.on("pageerror", lambda e: logs.append(f"[pageerror] {e}")); pg.on("console", lambda m: logs.append(m.text) if m.type == "error" else None)
        cdp = ctx.new_cdp_session(pg)
        def tap(x, y): cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]}); time.sleep(0.05); cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []}); time.sleep(0.25)
        def tap_site(sel, u, v, idx):
            bx = pg.query_selector(sel).bounding_box(); x, y = pg.evaluate("([i,u,v]) => { const m = window.__maps[i]; return [m.view.ox + u * m.view.s, m.view.oy - v * m.view.s]; }", [idx, u, v]); tap(bx["x"] + x, bx["y"] + y)
        pg.goto(B + "#organiser"); pg.wait_for_selector('[data-act="survey"]')
        check("publishing setup is hidden until admin tools are on", not pg.query_selector("#pub"))
        pg.click('[data-act="adm-on"]'); pg.wait_for_selector("#key-in", state="attached"); pg.click("details.fold:has(#key-in) summary")
        pg.fill("#key-in", "hello"); pg.click("#key-save"); time.sleep(0.5)
        check("a key that isn't a GitHub key is turned away", "doesn't look like a GitHub key" in pg.inner_text("body") and not pg.evaluate("localStorage.getItem('ghKey')"))
        pg.fill("#key-in", "github_pat_" + "B2" * 20); pg.click("#key-save"); pg.wait_for_timeout(1000)
        check("a key GitHub rejects is turned away", "didn't accept the key" in pg.inner_text("body") and not pg.evaluate("localStorage.getItem('ghKey')"))
        pg.fill("#key-in", "github_pat_" + "A1" * 20); pg.click("#key-save"); pg.wait_for_selector("#key-del", state="attached", timeout=5000)
        check("a good key is saved and the section says it's set up", "Set up." in pg.text_content("#pub"))
        pg.screenshot(path=f"{OUT}/p_setup.png")
        pg.evaluate("window.__surveySeconds = 2")
        pg.click('[data-act="survey"]'); pg.wait_for_selector(".survey"); time.sleep(1)
        pegs = {p["id"]: p for p in D["site"]["pegs"]}; idx = pg.evaluate("window.__maps.length - 1")
        for pid in ("B0", "J0", "D1"):
            pe = pegs[pid]; lat, lon = ll(pe["u"] + 0.8, pe["v"] - 0.5)    # the paint has moved a little this week
            pg.evaluate("([a, b]) => { window.__geo.fix = { lat: a, lon: b, acc: 3 }; }", [lat, lon]); time.sleep(2.2)
            pg.evaluate("([i,u,v]) => window.__maps[i].centreOn(u, v, window.__maps[i].view.s)", [idx, pe["u"], pe["v"]]); time.sleep(0.4)
            tap_site(".sv-map", pe["u"], pe["v"], idx); pg.click(".sv-rec"); time.sleep(2.9)
        time.sleep(1)
        btn = pg.inner_text('[data-r="pub"]'); check("result offers Publish for everyone", btn == "Publish for everyone", btn)
        pg.screenshot(path=f"{OUT}/p_result.png")
        pg.click('[data-r="pub"]'); time.sleep(0.3)
        check("first tap asks to confirm, nothing sent yet", pg.inner_text('[data-r="pub"]') == "Tap again to publish for everyone" and not puts)
        pg.click('[data-r="pub"]'); pg.wait_for_timeout(2000)
        ok = bool(puts)
        if ok:
            new = json.loads(base64.b64decode(puts[0]["content"]).decode()); old = json.loads(TEXT)
            g = new["geo"]; same_rest = {k: v for k, v in new.items() if k != "geo"} == {k: v for k, v in old.items() if k != "geo"}
            keys_same = {k for k in g} == {k for k in old["geo"]} and all(g[k] == old["geo"][k] for k in g if k not in ("lat", "lon", "bearing", "surveyed"))
            check("publishes only lat, lon and bearing, rest of the file untouched", same_rest and keys_same and puts[0]["sha"] == "s1" and puts[0]["branch"] == "main", (g, puts[0]["message"]))
            moved = math.hypot((g["lat"] - old["geo"]["lat"]) * 111132, (g["lon"] - old["geo"]["lon"]) * 87000)
            check("the published map moved by about the paint shift (0.9 m)", 0.5 < moved < 1.4, round(moved, 2))
        else: check("publish sent to GitHub", False)
        body = pg.inner_text("body"); geo = pg.evaluate("JSON.parse(localStorage.getItem('geo'))")
        check("says it's published with the version, and this phone uses it straight away", "Published. Version abcdef1" in body and geo and geo.get("pub") == "abcdef1" and not pg.query_selector(".survey"), geo)
        pg.screenshot(path=f"{OUT}/p_done.png")
        br.close()
finally:
    srv.terminate()
print("\n".join(logs) if logs else "no console errors"); print(f"{len(fails)} failed" if fails else "ALL PASSED")

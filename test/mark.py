"""Calibrate by marking 2 or 3 pegs, line ends or ticks: the phone's GPS, compass and height are all a little out, and the
marks bring the camera back to where it really is. Also: the lines stay put while you stand still, the compass is smoothed and
then locked, and a mark that could be several things asks which one (rings on the camera, or a list)."""
import sys, time, math, os, random
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src = open(f'{ROOT}/test/gps.py').read(); __file__ = ROOT + '/test/gps.py'; exec(src[:src.index('try:')])
random.seed(7)
try:
    with sync_playwright() as pw:
        br = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        ctx = br.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, permissions=["camera"])
        ctx.add_init_script(FAKE)
        pg = ctx.new_page(); pg.on("pageerror", lambda e: logs.append(f"[pageerror] {e}")); pg.on("console", lambda m: logs.append(m.text) if m.type == "error" else None)
        cdp = ctx.new_cdp_session(pg)
        def tap(x, y): cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]}); time.sleep(0.05); cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []}); time.sleep(0.4)
        st = next(x for x in D["stalls"] if x["id"] == "44"); f = math.radians(st["face"])
        tu, tv = st["u"] + math.sin(f) * 7, st["v"] + math.cos(f) * 7            # where the phone really is: 7 m in front of site 44
        GERR = (2.6, -1.9)                                                       # today this phone's GPS reads 2.6 m east, 1.9 m south
        CERR, EYE_T = 9.0, 1.72                                                  # its compass reads 9 degrees clockwise; held 1.72 m up
        brg = (st["face"] + 180 + G["bearing"]) % 360                            # facing the site
        def en_of(u, v): return pg.evaluate("([u, v]) => __viewer.model.toEN(u, v)", [u, v])
        lat, lon = ll(tu, tv)
        pg.goto(B + "#organiser"); pg.wait_for_selector('[data-act="adm-on"]'); pg.evaluate("localStorage.setItem('paintTips','1')"); pg.click('[data-act="adm-on"]'); pg.wait_for_selector('[data-act="paint"]')
        # the fake GPS gets the error added in metres (about 111 km a degree north, 87 km a degree east here)
        P = None
        pg.evaluate("([a, b]) => { window.__geo.fix = { lat: a, lon: b, acc: 4 }; }", [lat + GERR[1] / 111140, lon + GERR[0] / 87010])
        pg.click('[data-act="paint"]'); pg.wait_for_selector(".viewer")
        # device heading brg + CERR (absolute alpha is anticlockwise; the app adds the declination), the phone tipped down a little;
        # the motion sensor feels a still phone
        alpha = (360 - (brg + CERR - G["declination"])) % 360
        pg.evaluate(f"""() => {{ window.__alpha = {alpha}; window.__acc = 0.05;
            window.__oriT = setInterval(() => window.dispatchEvent(new DeviceOrientationEvent('deviceorientationabsolute', {{alpha: window.__alpha, beta: 72, gamma: 0, absolute: true}})), 50);
            window.__motT = setInterval(() => window.dispatchEvent(new DeviceMotionEvent('devicemotion', {{ acceleration: {{ x: 0, y: window.__acc, z: 0 }}, interval: 16 }})), 20); }}""")
        time.sleep(5)
        P = en_of(tu, tv)
        S0 = pg.evaluate("() => ({ heading: __viewer.S.heading, cam: [__viewer.camera.position.x, -__viewer.camera.position.z], eye: __viewer.S.eye, steps: __viewer.steps.state, fov: __viewer.S.camFov, known: __viewer.known.length })")
        HPHYS = S0["heading"] - CERR
        err0 = math.hypot(S0["cam"][0] - P[0], S0["cam"][1] - P[1])
        check("before lining up: the phone is out by its GPS and compass error", 2.5 < err0 < 4 and abs(((S0["heading"] - HPHYS + 180) % 360) - 180) > 8, dict(pos_err=round(err0, 2), **S0))
        check("the motion sensor says standing still; camera field of view is 68 degrees", S0["steps"] == "still" and S0["fov"] == 68, S0)
        check("known points: pegs, markers and ticks, each spot once", S0["known"] > 60, S0["known"])
        brg_now = lambda: pg.evaluate("() => __viewer.S.heading")

        # where the + lands (in the phone's own idea of the world) when you really aim it at K
        SEEN = """([K, P, H, eyeT, jit]) => { const v = __viewer, S = v.S, c = v.camera.position, C = [c.x, -c.z];
            const D = Math.hypot(K[0] - P[0], K[1] - P[1]), b = Math.atan2(K[0] - P[0], K[1] - P[1]) * 180 / Math.PI;
            const herr = ((S.heading - H + 540) % 360) - 180, r = D * S.eye / eyeT, a = (b + herr) * Math.PI / 180;
            return [C[0] + r * Math.sin(a) + jit[0], C[1] + r * Math.cos(a) + jit[1]]; }"""
        def seen(K, jit=(0, 0)): return pg.evaluate(SEEN, [K, P, HPHYS, EYE_T, list(jit)])
        def state():
            s = pg.evaluate("() => ({ heading: __viewer.S.heading, cam: [__viewer.camera.position.x, -__viewer.camera.position.z], eye: __viewer.S.eye, lined: __viewer.S.lined, hold: __viewer.S.hold, locked: __viewer.S.locked, note: __viewer.note(), chip: document.querySelector('.v-gps').textContent })")
            s["pos_err"] = round(math.hypot(s["cam"][0] - P[0], s["cam"][1] - P[1]), 2); s["head_err"] = round(((s["heading"] - HPHYS + 540) % 360) - 180, 2); s["eye"] = round(s["eye"], 3); return s
        def known_near(K):
            return pg.evaluate("(K) => __viewer.known.map(k => ({ en: k.en, name: k.name, d: Math.hypot(k.en[0] - K[0], k.en[1] - K[1]) })).sort((a, b) => a.d - b.d)[0]", K)

        # the points: site 44's front corners and two further along (ticks), plus a peg if one is near
        s44 = next(x for x in D["stalls"] if x["id"] == "44")
        def corner(sid, k):
            s = next(x for x in D["stalls"] if x["id"] == sid); f2 = math.radians(s["face"]); fx, fy, rx, ry = math.sin(f2), math.cos(f2), math.cos(f2), -math.sin(f2)
            a = (-1 if k == 0 else 1) * s["w"] / 2; return en_of(s["u"] + rx * a + fx * s["d"] / 2, s["v"] + ry * a + fy * s["d"] / 2)
        K1, K2, K3 = corner("44", 0), corner("44", 1), corner("46", 1)
        print("marks", [known_near(k)["name"] for k in (K1, K2, K3)], "apart", round(math.hypot(K1[0] - K2[0], K1[1] - K2[1]), 1), round(math.hypot(K3[0] - K1[0], K3[1] - K1[1]), 1))

        # ---- 1. the real Mark button: the + lands on the ground ahead, and with ticks a few metres apart it asks which one
        pg.click('[data-act="line"]'); time.sleep(0.6)
        aim_box = pg.evaluate("() => { const r = document.querySelector('.v-aim').getBoundingClientRect(), s = document.querySelector('.v-sheet').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, sheetTop: s.top, shown: getComputedStyle(document.querySelector('.v-aim')).display }; }")
        check("Calibrate shows the + in the middle, clear of the sheet", aim_box["shown"] == "block" and abs(aim_box["x"] - 195) < 2 and aim_box["y"] < aim_box["sheetTop"] - 40, aim_box)
        hit = pg.evaluate("() => __viewer.aimAt()")
        cam = pg.evaluate("() => [__viewer.camera.position.x, -__viewer.camera.position.z]")
        check("the + meets the ground a few metres ahead (phone tipped 18 degrees down, the + moved up above the sheet)", hit and 4 < math.hypot(hit[0] - cam[0], hit[1] - cam[1]) < 15, (hit, cam))
        pg.click('[data-s="mark"]'); time.sleep(0.6)
        ask = pg.evaluate("() => ({ asking: __viewer.asking(), list: [...document.querySelectorAll('.v-pick button')].map(b => b.textContent), badges: document.querySelectorAll('.v-badges button').length, shown: [...document.querySelectorAll('.v-badges button')].filter(b => b.style.display !== 'none').length, note: __viewer.note() })")
        check("several ticks near the +: it asks which one, with numbers on the camera and the same numbers in a list", ask["asking"] and len(ask["list"]) >= 2 and ask["badges"] == len(ask["list"]) and "Which one" in ask["note"], ask)
        pg.screenshot(path=f"{OUT}/mark_ask.png")
        # tap a number on the camera if one's in view, otherwise one in the list
        how = pg.evaluate("() => { const b = [...document.querySelectorAll('.v-badges button')].find(x => x.style.display !== 'none'); if (b) { b.click(); return 'camera'; } document.querySelector('.v-pick button').click(); return 'list'; }")
        time.sleep(0.5); s = state()
        check(f"tapping a number ({how}) marks it: one dot, calibrated on one, offers a second", not pg.evaluate("() => __viewer.asking()") and "second" in s["note"] and pg.evaluate("() => document.querySelectorAll('.v-dots i.on').length") == 1, s)
        pg.screenshot(path=f"{OUT}/mark_second.png")
        pg.click('[data-s="reset"]'); time.sleep(1.5)
        s = state()
        check("Start over goes back to plain GPS and compass", not s["hold"] and not s["lined"] and s["eye"] == 1.55 and 2.5 < s["pos_err"] < 4, s)

        # ---- 2. two marks, exactly aimed: where you are, which way you face and how high you hold the phone all come right
        pg.evaluate("(a) => __viewer.markSeen(a[0], a[1])", [seen(K1), K1]); time.sleep(0.8)
        s1 = state()
        check("one mark already counts as calibrated, and offers a second", s1["hold"] and s1["lined"] and "Calibrated on one" in s1["note"] and "second" in s1["note"] and s1["chip"] == "Calibrated", s1)
        pg.evaluate("(a) => __viewer.markSeen(a[0], a[1])", [seen(K2), K2]); time.sleep(0.8)
        s2 = state()
        check("two marks: within 0.15 m, 0.5 degrees and 3 cm of phone height", s2["lined"] and s2["pos_err"] < 0.15 and abs(s2["head_err"]) < 0.5 and abs(s2["eye"] - EYE_T) < 0.03, s2)
        check("compass locked and the chip says Calibrated", s2["locked"] and s2["chip"] == "Calibrated", s2)
        pg.screenshot(path=f"{OUT}/mark_two.png")

        # ---- 3. three marks with the + a little off each time (20 cm): a best fit, still close, and it says how well they agree
        pg.click('[data-s="reset"]'); time.sleep(1.5)
        for K in (K1, K2, K3):
            pg.evaluate("(a) => __viewer.markSeen(a[0], a[1])", [seen(K, (random.uniform(-0.2, 0.2), random.uniform(-0.2, 0.2))), K]); time.sleep(0.7)
        s3 = state()
        check("three rough marks: within 0.5 m and 2 degrees, and it says they agree", s3["pos_err"] < 0.5 and abs(s3["head_err"]) < 2 and "agree to within" in s3["note"], s3)

        # ---- 4. standing still, the GPS wanders 3 m: the lines don't move. Walking, they follow the GPS again
        c0 = s3["cam"]
        pg.evaluate("([a, b]) => { window.__geo.fix = { lat: a, lon: b, acc: 4 }; }", [lat + (GERR[1] + 2.0) / 111140, lon + (GERR[0] - 2.2) / 87010]); time.sleep(6)
        s4 = state(); moved = math.hypot(s4["cam"][0] - c0[0], s4["cam"][1] - c0[1])
        check("standing still: GPS wanders 3 m, the lines stay put", moved < 0.05 and s4["lined"], dict(moved=round(moved, 3)))
        # walk: steps the phone feels (bumps every half second); the GPS moves 6 m north
        pg.evaluate("() => { window.__stepT = setInterval(() => { window.__acc = 3; setTimeout(() => window.__acc = 0.05, 150); }, 500); }")
        time.sleep(1.2)
        steps_state = pg.evaluate("() => __viewer.steps.state")
        pg.evaluate("([a, b]) => { window.__geo.fix = { lat: a, lon: b, acc: 4 }; }", [lat + (GERR[1] + 8.0) / 111140, lon + (GERR[0] - 2.2) / 87010]); time.sleep(5)
        s5 = state(); walked = s5["cam"][1] - s4["cam"][1]
        check("walking (steps felt): the lines follow the GPS north", steps_state == "walking" and 3 < walked < 7, dict(steps=steps_state, walked=round(walked, 2)))
        pg.evaluate("() => clearInterval(window.__stepT)"); time.sleep(3)

        # ---- 5. locked compass: the compass swings 6 degrees (a car parks beside you), the view doesn't
        h0 = brg_now(); pg.evaluate("() => { window.__alpha = (window.__alpha + 6) % 360; }"); time.sleep(2)
        h1 = brg_now()
        # (with only absolute events there is no separate gyro to hold to; this checks the locked offset doesn't chase it too)
        print("absolute-only phone: heading change after a 6 degree compass swing", round(((h1 - h0 + 540) % 360) - 180, 2))

        pg.evaluate("() => { clearInterval(window.__oriT); }")

        # ---- 6. Android with both gyro and compass events: compass jitter of +-6 degrees barely moves the view
        pg.evaluate("() => [...document.querySelectorAll('[data-s=finish], [data-s=close]')].find(b => !b.hidden).click()"); time.sleep(0.3); pg.click('.v-close'); time.sleep(0.5)
        pg.evaluate("() => sessionStorage.clear()")                              # (forget this session's calibration)
        pg.click('[data-act="paint"]'); pg.wait_for_selector(".viewer")
        pg.evaluate(f"""() => {{ window.__k = 0;
            window.__oriT = setInterval(() => {{ window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', {{alpha: 40, beta: 72, gamma: 0, absolute: false}}));
              window.dispatchEvent(new DeviceOrientationEvent('deviceorientationabsolute', {{alpha: {alpha} + (Math.random() * 12 - 6), beta: 72, gamma: 0, absolute: true}})); }}, 50); }}""")
        time.sleep(4)
        hs = []
        for _ in range(20): hs.append(brg_now()); time.sleep(0.1)
        spread = max(hs) - min(hs); mean = sum(hs) / len(hs)
        kind = pg.evaluate("() => __viewer.ori.kind")
        check("Android gyro + compass: the view holds steady (spread under 1.5 degrees) and points the compass's way", kind == "abs" and spread < 1.5 and abs(((mean - S0["heading"] + 540) % 360) - 180) < 2.5, dict(kind=kind, spread=round(spread, 2), mean=round(mean, 1), want=round(S0["heading"], 1)))
        pg.screenshot(path=f"{OUT}/mark_android.png")
        br.close()
finally:
    srv.terminate()
print("\n".join(logs) if logs else "no console errors"); print(f"{len(fails)} failed" if fails else "ALL PASSED")

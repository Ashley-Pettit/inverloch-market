"""Builds the static site into an output folder.

  python3 build.py OUT --site-url https://example.github.io/inverloch-market/ --version abc1234

Copies src/, stamps the version, and writes one page per stall site under
s/<number>/ with its own link-preview title and picture, plus the entry QR
code and a printable poster.
"""
import argparse, json, math, os, re, shutil, sys
from PIL import Image, ImageDraw, ImageFont
import segno

HERE = os.path.dirname(os.path.abspath(__file__))
ap = argparse.ArgumentParser()
ap.add_argument("out"); ap.add_argument("--site-url", default=""); ap.add_argument("--version", default="dev")
a = ap.parse_args()
OUT, SITE = a.out, (a.site_url.rstrip("/") + "/" if a.site_url else "")

if os.path.exists(OUT): shutil.rmtree(OUT)
shutil.copytree(os.path.join(HERE, "src"), OUT)
data = json.load(open(os.path.join(OUT, "data/market.json")))
mk, stalls, b = data["market"], data["stalls"], data["site"]["bounds"]

F = lambda name, size: ImageFont.truetype(os.path.join(HERE, "tools/fonts", name + ".ttf"), size)
TURF9, TURF7, TURF5, MARK, INK, WHITE = "#001f5c", "#00338d", "#2f6b3f", "#f7c100", "#0f1b33", "#ffffff"   # Lions navy, Lions blue, grass, Lions gold
photo = Image.open(os.path.join(OUT, data["site"]["photo"]["src"])).convert("RGB")

def corners(s):
    f = math.radians(s["face"]); fx, fy, rx, ry = math.sin(f), math.cos(f), math.cos(f), -math.sin(f)
    return [(s["u"] + rx * x * s["w"] / 2 + fx * y * s["d"] / 2, s["v"] + ry * x * s["w"] / 2 + fy * y * s["d"] / 2) for x, y in ((-1, 1), (1, 1), (1, -1), (-1, -1))]

def plan(w, target=None):
    """Site map picture w pixels wide, with every bay drawn and the target in yellow."""
    k = w / (b[2] - b[0]); h = round((b[3] - b[1]) * k)
    im = photo.resize((w, h), Image.LANCZOS).convert("RGBA")
    ov = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(ov)
    xy = lambda p: ((p[0] - b[0]) * k, h - (p[1] - b[1]) * k)
    for s in stalls:
        pts = [xy(p) for p in corners(s)]
        if target and s["id"] == target["id"]: continue
        d.polygon(pts, fill=(0, 31, 92, 170), outline=(255, 255, 255, 240))
    if target:
        pts = [xy(p) for p in corners(target)]
        d.polygon(pts, fill=(255, 210, 31, 255), outline=(16, 32, 26, 255))
        cx, cy = xy((target["u"], target["v"])); r = max(16, w * 0.03)
        d.ellipse((cx - r, cy - r, cx + r, cy + r), outline=(255, 210, 31, 255), width=max(3, w // 180))
    return Image.alpha_composite(im, ov).convert("RGB")

def bay(d, x, y, w, h, text, lw=10):
    d.rounded_rectangle((x, y, x + w, y + h), radius=int(h * 0.16), fill=TURF7)
    f = F("Jakarta-800", int(h * (0.5 if len(text) > 2 else 0.6)))
    d.text((x + w / 2, y + h / 2), text, font=f, fill=MARK, anchor="mm")

# the mark: a market gazebo (white roof, Lions gold valance) on Lions blue. App icons, previews and poster
def icon(size, rounded=False, inset=1.0, path=None):
    k = 4; S = size * k; im = Image.new("RGBA", (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    if rounded: d.rounded_rectangle((0, 0, S - 1, S - 1), radius=int(S * 0.22), fill=TURF7)
    else: d.rectangle((0, 0, S, S), fill=TURF7)
    u = S / 32 * inset; o = S / 2 - 16 * u
    P = lambda x, y: (o + x * u, o + y * u)
    d.polygon([P(5, 14.5), P(16, 6.5), P(27, 14.5)], fill=WHITE)                       # gazebo roof
    d.rounded_rectangle((*P(5, 14.5), *P(27, 18.1)), radius=int(0.8 * u), fill=MARK)    # gold valance
    w = int(2.0 * u)
    for a_, b_ in (((7.4, 18.1), (7.4, 25.5)), ((24.6, 18.1), (24.6, 25.5)), ((4.5, 25.5), (27.5, 25.5))): d.line([P(*a_), P(*b_)], fill=WHITE, width=w)
    for x_, y_ in ((7.4, 25.5), (24.6, 25.5), (4.5, 25.5), (27.5, 25.5)): cx, cy = P(x_, y_); d.ellipse((cx - w / 2, cy - w / 2, cx + w / 2, cy + w / 2), fill=WHITE)
    d.rounded_rectangle((*P(11, 21), *P(21, 23.6)), radius=int(0.6 * u), fill=WHITE)   # counter
    im = im.resize((size, size), Image.LANCZOS)
    if path: im.save(os.path.join(OUT, path))
    return im

def zoom(w, h, target, span=34):
    """Close-up of the site map around one site: the site in gold with its number, its neighbours numbered."""
    k = w / span; hs = h / k                                     # metres shown across and down
    u0 = min(max(target["u"] - span / 2, b[0]), b[2] - span); v0 = min(max(target["v"] - hs / 2, b[1]), b[3] - hs)
    PW, PH = photo.size; ku = PW / (b[2] - b[0])
    box = (round((u0 - b[0]) * ku), round(PH - (v0 + hs - b[1]) * ku), round((u0 + span - b[0]) * ku), round(PH - (v0 - b[1]) * ku))
    base = Image.new("RGB", (box[2] - box[0], box[3] - box[1]), TURF5)
    base.paste(photo.crop((max(box[0], 0), max(box[1], 0), min(box[2], PW), min(box[3], PH))), (max(-box[0], 0), max(-box[1], 0)))
    im = base.resize((w, h), Image.LANCZOS).convert("RGBA")
    ov = Image.new("RGBA", (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(ov)
    xy = lambda p: ((p[0] - u0) * k, h - (p[1] - v0) * k)
    num = F("Jakarta-800", max(18, int(k * 1.25)))
    for s in stalls:
        pts = [xy(p) for p in corners(s)]
        if all(x < -50 or x > w + 50 or y < -50 or y > h + 50 for x, y in pts): continue
        me = s["id"] == target["id"]
        d.polygon(pts, fill=(247, 193, 0, 255) if me else (0, 31, 92, 180), outline=(16, 32, 26, 255) if me else (255, 255, 255, 235))
        cx, cy = xy((s["u"], s["v"]))
        d.text((cx, cy), s["id"], font=num, fill=INK if me else WHITE, anchor="mm")
    cx, cy = xy((target["u"], target["v"])); r = max(target["w"], 3) * k * 0.95
    d.ellipse((cx - r, cy - r, cx + r, cy + r), outline=(255, 210, 31, 255), width=max(4, w // 140))
    return Image.alpha_composite(im, ov).convert("RGB")

def fit_text(d, text, font_name, size, max_w):
    while size > 18 and d.textlength(text, font=F(font_name, size)) > max_w: size -= 2
    return F(font_name, size)

def og(path, target=None, visitor=False):
    W, H = 1200, 630
    im = Image.new("RGB", (W, H), TURF9); d = ImageDraw.Draw(im)
    if not target:
        mw = 660; pm = plan(mw); mx, my = W - mw - 48, (H - pm.height) // 2 + 40
        im.paste(pm, (mx, my)); d.rectangle((mx - 3, my - 3, mx + mw + 2, my + pm.height + 2), outline=WHITE, width=5)
        d.text((mx, my - 20), f"{mk['venue']}, Inverloch", font=F("Jakarta-600", 30), fill=WHITE, anchor="ls")
        m_ = icon(170, rounded=True); im.paste(m_, (48, 56), m_)
        tw = mx - 48 - 30
        d.text((48, 318), "Inverloch", font=F("Jakarta-800", 58), fill=WHITE, anchor="ls")
        d.text((48, 384), "Farmers Market", font=fit_text(d, "Farmers Market", "Jakarta-800", 58, tw), fill=WHITE, anchor="ls")
        d.text((48, 466), "Find your stall site", font=fit_text(d, "Find your stall site", "Jakarta-800", 46, tw), fill=MARK, anchor="ls")
        d.text((48, 560), "Run by the Lions Club", font=F("Jakarta-600", 28), fill=(206, 218, 240), anchor="ls")
        d.text((48, 596), "of Inverloch", font=F("Jakarta-600", 28), fill=(206, 218, 240), anchor="ls")
        im.save(path, quality=84, optimize=True); return
    # close-up map on the right with the whole market as a small inset
    mw, mh, mx, my = 620, 534, W - 620 - 40, 48
    im.paste(zoom(mw, mh, target), (mx, my))
    inset = plan(214, target); ix, iy = mx + mw - inset.width - 14, my + mh - inset.height - 14
    d.rectangle((ix - 4, iy - 4, ix + inset.width + 3, iy + inset.height + 3), fill=WHITE); im.paste(inset, (ix, iy))
    d.rectangle((mx - 3, my - 3, mx + mw + 2, my + mh + 2), outline=WHITE, width=5)
    tw = mx - 48 - 36
    bay(d, 48, 48, 236, 180, target["id"])
    if visitor:
        d.text((48, 312), "Find us at", font=F("Jakarta-600", 44), fill=WHITE, anchor="ls")
        d.text((48, 400), f"Site {target['id']}", font=fit_text(d, f"Site {target['id']}", "Jakarta-800", 88, tw), fill=MARK, anchor="ls")
        if target.get("name"): d.text((48, 452), target["name"][:26], font=fit_text(d, target["name"][:26], "Jakarta-600", 34, tw), fill=WHITE, anchor="ls")
        d.text((48, 520), "Tap for a map and the way", font=F("Jakarta-600", 26), fill=(206, 218, 240), anchor="ls")
        d.text((48, 554), "to the stall.", font=F("Jakarta-600", 26), fill=(206, 218, 240), anchor="ls")
    else:
        d.text((48, 304), "Your stall site", font=fit_text(d, "Your stall site", "Jakarta-800", 52, tw), fill=WHITE, anchor="ls")
        d.text((48, 396), f"Site {target['id']}", font=fit_text(d, f"Site {target['id']}", "Jakarta-800", 88, tw), fill=MARK, anchor="ls")
        d.text((48, 450), f"About {target['w']:.0f} by {target['d']:.0f} m. The painted", font=F("Jakarta-600", 26), fill=(206, 218, 240), anchor="ls")
        d.text((48, 484), "line is your front edge.", font=F("Jakarta-600", 26), fill=(206, 218, 240), anchor="ls")
    m_ = icon(44, rounded=True); im.paste(m_, (48, 566), m_)
    d.text((104, 600), mk["short"], font=fit_text(d, mk["short"], "Jakarta-600", 28, tw - 56), fill=WHITE, anchor="ls")
    im.save(path, quality=82, optimize=True)

os.makedirs(os.path.join(OUT, "og"), exist_ok=True)
og(os.path.join(OUT, "og/market.jpg"))
for s in stalls:
    og(os.path.join(OUT, f"og/{s['id']}.jpg"), s)                     # for the stallholder
    og(os.path.join(OUT, f"og/v{s['id']}.jpg"), s, visitor=True)      # for their customers

icon(180, path="img/icon-180.png").convert("RGB").save(os.path.join(OUT, "img/icon-180.png"))
icon(192, rounded=True, path="img/icon-192.png"); icon(512, rounded=True, path="img/icon-512.png")
icon(512, inset=0.72).convert("RGB").save(os.path.join(OUT, "img/icon-maskable-512.png"))
json.dump({
    "name": mk["short"], "short_name": "Inverloch Market",
    "description": f"Find your stall site at the {mk['short']}, {mk['venue']}: on the map and through your camera.",
    "start_url": "./", "scope": "./", "display": "standalone", "orientation": "portrait",
    "background_color": "#f4f6fa", "theme_color": "#00338d", "lang": "en-AU",
    "icons": [{"src": "img/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any"},
              {"src": "img/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any"},
              {"src": "img/icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"}],
}, open(os.path.join(OUT, "manifest.webmanifest"), "w"), indent=1)

# assets live under a/<version>/ so a new release can never be half-loaded from an old cache
AV = f"a/{a.version}/"
os.makedirs(os.path.join(OUT, AV), exist_ok=True)
for folder in ("js", "css", "vendor", "fonts"): shutil.move(os.path.join(OUT, folder), os.path.join(OUT, AV, folder))
css_path = os.path.join(OUT, AV, "css/app.css"); css = open(css_path).read()
open(css_path, "w").write(css.replace('url("../img/sitemap.jpg")', f'url("../../../img/sitemap.jpg?v={a.version}")'))
json.dump({"v": a.version}, open(os.path.join(OUT, "version.json"), "w"))
# offline: save the app, the data and the map photo on the phone the first time it opens
pre = ["./", "data/market.json", "img/sitemap.jpg", "img/icon-192.png", "manifest.webmanifest", "og/market.jpg"] + [f"s/{x['id']}/" for x in stalls]
for dp, _, fs in os.walk(os.path.join(OUT, AV)):
    pre += [os.path.relpath(os.path.join(dp, f), OUT).replace(os.sep, "/") for f in sorted(fs)]
sw = open(os.path.join(OUT, "sw.js")).read().replace("__VERSION__", a.version).replace("__PRECACHE__", json.dumps(pre))
open(os.path.join(OUT, "sw.js"), "w").write(sw)

# pages
src = open(os.path.join(OUT, "index.html")).read()
for ref in ('href="css/', 'src="js/', 'href="fonts/'): src = src.replace(ref, ref.replace('="', f'="{AV}'))
def page(html, *, title, og_title, og_desc, og_img, url, stall="", base="", visit=False):
    html = html.replace('data-stall=""', f'data-stall="{stall}"' + (' data-visit="1"' if visit else '')).replace('data-version="dev"', f'data-version="{a.version}"').replace('data-site=""', f'data-site="{SITE}"')
    html = html.replace("<!--BASE-->", base)
    html = re.sub(r"<title>.*?</title>", f"<title>{title}</title>", html)
    for prop, val in (("og:title", og_title), ("og:description", og_desc), ("og:image", og_img), ("og:url", url)):
        html = re.sub(rf'(<meta property="{prop}" content=")[^"]*(")', lambda m: m.group(1) + val + m.group(2), html)
    return html
root = page(src, title=f"Find your stall | {mk['short']}", og_title=f"Find your stall at the {mk['short']}",
            og_desc=f"Pick your site number and your phone walks you to it at {mk['venue']}.", og_img=SITE + "og/market.jpg", url=SITE)
open(os.path.join(OUT, "index.html"), "w").write(root)
open(os.path.join(OUT, "404.html"), "w").write(root.replace("<!--BASE-->", "") if SITE == "" else root.replace('<meta name="viewport"', f'<base href="{SITE}">\n<meta name="viewport"'))
for s in stalls:
    name = s.get("name") or f"Site {s['id']}"
    d_ = os.path.join(OUT, "s", s["id"]); os.makedirs(d_, exist_ok=True)
    open(os.path.join(d_, "index.html"), "w").write(page(src, title=f"{name} | {mk['short']}", stall=s["id"], base='<base href="../../">',
        og_title=f"Your stall site: site {s['id']}, {mk['short']}", og_desc=f"See where site {s['id']} is at {mk['venue']}, then let your phone camera walk you to it.",
        og_img=SITE + f"og/{s['id']}.jpg", url=SITE + f"s/{s['id']}/"))
    d_ = os.path.join(OUT, "v", s["id"]); os.makedirs(d_, exist_ok=True)
    open(os.path.join(d_, "index.html"), "w").write(page(src, title=f"{name} | {mk['short']}", stall=s["id"], base='<base href="../../">', visit=True,
        og_title=f"Find us at site {s['id']}, {mk['short']}", og_desc=f"We're at site {s['id']} at {mk['venue']}, Inverloch. Tap for a map and the way to our stall.",
        og_img=SITE + f"og/v{s['id']}.jpg", url=SITE + f"v/{s['id']}/"))
open(os.path.join(OUT, ".nojekyll"), "w").write("")

# entry QR code and printable A4 poster
if SITE:
    qr = segno.make(SITE, error="m")
    qr.save(os.path.join(OUT, "img/entry-qr.png"), scale=20, border=3, dark=INK)
    W, H = 1654, 2339
    po = Image.new("RGB", (W, H), TURF9); d = ImageDraw.Draw(po)
    m_ = icon(150, rounded=True); po.paste(m_, ((W - 150) // 2, 60), m_)
    d.text((W / 2, 280), mk["name"], font=fit_text(d, mk["name"], "Jakarta-600", 50, W - 160), fill=(206, 218, 240), anchor="mm")
    d.text((W / 2, 410), "Stallholders", font=F("Jakarta-800", 140), fill=WHITE, anchor="mm")
    d.text((W / 2, 560), "Find your site", font=F("Jakarta-800", 140), fill=MARK, anchor="mm")
    q = Image.open(os.path.join(OUT, "img/entry-qr.png")).convert("RGB").resize((760, 760), Image.NEAREST)
    po.paste(q, ((W - 760) // 2, 660)); d.rectangle(((W - 760) // 2 - 8, 652, (W + 760) // 2 + 7, 1427), outline=WHITE, width=8)
    d.text((W / 2, 1510), "Scan with your phone camera,", font=F("Jakarta-600", 52), fill=WHITE, anchor="mm")
    d.text((W / 2, 1590), "pick your site number, and follow the arrow.", font=F("Jakarta-600", 52), fill=WHITE, anchor="mm")
    d.text((W / 2, 1652), "No app to install. It works in your phone's browser.", font=F("Jakarta-600", 38), fill=(206, 218, 240), anchor="mm")
    pm = plan(1180); po.paste(pm, ((W - 1180) // 2, 1710)); d.rectangle(((W - 1180) // 2 - 4, 1706, (W + 1180) // 2 + 3, 1710 + pm.height + 3), outline=WHITE, width=5)
    d.text((W / 2, H - 56), SITE.replace("https://", "").rstrip("/"), font=F("Jakarta-600", 42), fill=WHITE, anchor="mm")
    po.save(os.path.join(OUT, "poster.png"), optimize=True)
print(f"built {OUT}: {len(stalls)} stall pages, version {a.version}, site {SITE or '(relative)'}")

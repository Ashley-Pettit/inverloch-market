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
TURF9, TURF7, TURF5, MARK, INK, WHITE = "#12331f", "#1f5a36", "#2f6b3f", "#ffd21f", "#10201a", "#ffffff"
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
        d.polygon(pts, fill=(18, 51, 31, 165), outline=(255, 255, 255, 240))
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

def og(path, target=None):
    W, H = 1200, 630
    im = Image.new("RGB", (W, H), TURF9); d = ImageDraw.Draw(im)
    mw = 660; pm = plan(mw, target); mx, my = W - mw - 48, (H - pm.height) // 2 + 40
    im.paste(pm, (mx, my)); d.rectangle((mx - 3, my - 3, mx + mw + 2, my + pm.height + 2), outline=WHITE, width=5)
    d.text((mx, my - 20), f"{mk['venue']}, Inverloch", font=F("Jakarta-600", 30), fill=WHITE, anchor="ls")
    if target:
        bay(d, 48, 60, 300, 230, target["id"])
        d.text((48, 356), "Find us at", font=F("Jakarta-600", 44), fill=WHITE, anchor="ls")
        d.text((48, 452), f"Site {target['id']}", font=F("Jakarta-800", 92), fill=MARK, anchor="ls")
        if target.get("name"): d.text((48, 508), target["name"][:26], font=F("Jakarta-600", 32), fill=WHITE, anchor="ls")
    else:
        bay(d, 48, 60, 300, 230, "?")
        d.text((48, 380), "Find your", font=F("Jakarta-800", 72), fill=WHITE, anchor="ls")
        d.text((48, 462), "stall site", font=F("Jakarta-800", 72), fill=MARK, anchor="ls")
    d.text((48, 566), mk["short"], font=F("Jakarta-600", 32), fill=WHITE, anchor="ls")
    im.save(path, quality=84, optimize=True)

os.makedirs(os.path.join(OUT, "og"), exist_ok=True)
og(os.path.join(OUT, "og/market.jpg"))
for s in stalls: og(os.path.join(OUT, f"og/{s['id']}.jpg"), s)

# app icons: a painted stall bay with a gold map pin dropping into it
def icon(size, rounded=False, inset=1.0, path=None):
    k = 4; S = size * k; im = Image.new("RGBA", (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    if rounded: d.rounded_rectangle((0, 0, S - 1, S - 1), radius=int(S * 0.22), fill=TURF7)
    else: d.rectangle((0, 0, S, S), fill=TURF7)
    u = S / 32 * inset; o = S / 2 - 16 * u
    P = lambda x, y: (o + x * u, o + y * u)
    w = int(2.4 * u)
    for a, b in (((9, 15), (9, 23.5)), ((9, 23.5), (23, 23.5)), ((23, 23.5), (23, 15))): d.line([P(*a), P(*b)], fill=WHITE, width=w)
    for x, y in ((9, 15), (9, 23.5), (23, 23.5), (23, 15)): cx, cy = P(x, y); d.ellipse((cx - w / 2, cy - w / 2, cx + w / 2, cy + w / 2), fill=WHITE)
    cx, cy = P(16, 12.7); r = 5.3 * u
    d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=MARK)
    d.polygon([P(11.3, 14.6), P(20.7, 14.6), P(16, 21.6)], fill=MARK)
    h = 2.0 * u; d.ellipse((cx - h, cy - h, cx + h, cy + h), fill=TURF7)
    im = im.resize((size, size), Image.LANCZOS)
    if path: im.save(os.path.join(OUT, path))
    return im
icon(180, path="img/icon-180.png").convert("RGB").save(os.path.join(OUT, "img/icon-180.png"))
icon(192, rounded=True, path="img/icon-192.png"); icon(512, rounded=True, path="img/icon-512.png")
icon(512, inset=0.72).convert("RGB").save(os.path.join(OUT, "img/icon-maskable-512.png"))
json.dump({
    "name": f"Stall Finder: {mk['short']}", "short_name": "Stall Finder",
    "description": f"Find your stall site at the {mk['short']}, {mk['venue']}: on the map, in 3D and through your camera.",
    "start_url": "./", "scope": "./", "display": "standalone", "orientation": "portrait",
    "background_color": "#f2f4ef", "theme_color": "#f2f4ef", "lang": "en-AU",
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
def page(html, *, title, og_title, og_desc, og_img, url, stall="", base=""):
    html = html.replace('data-stall=""', f'data-stall="{stall}"').replace('data-version="dev"', f'data-version="{a.version}"').replace('data-site=""', f'data-site="{SITE}"')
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
        og_title=f"Find us at site {s['id']}, {mk['short']}", og_desc=f"We're at site {s['id']} at {mk['venue']}, Inverloch. Tap for the way to our stall.",
        og_img=SITE + f"og/{s['id']}.jpg", url=SITE + f"s/{s['id']}/"))
open(os.path.join(OUT, ".nojekyll"), "w").write("")

# entry QR code and printable A4 poster
if SITE:
    qr = segno.make(SITE, error="m")
    qr.save(os.path.join(OUT, "img/entry-qr.png"), scale=20, border=3, dark=INK)
    W, H = 1654, 2339
    po = Image.new("RGB", (W, H), TURF9); d = ImageDraw.Draw(po)
    d.text((W / 2, 210), "Stallholders", font=F("Jakarta-800", 150), fill=WHITE, anchor="mm")
    d.text((W / 2, 390), "Find your site", font=F("Jakarta-800", 150), fill=MARK, anchor="mm")
    q = Image.open(os.path.join(OUT, "img/entry-qr.png")).convert("RGB").resize((840, 840), Image.NEAREST)
    po.paste(q, ((W - 840) // 2, 520)); d.rectangle(((W - 840) // 2 - 8, 512, (W + 840) // 2 + 7, 1367), outline=WHITE, width=8)
    d.text((W / 2, 1470), "Scan with your phone camera,", font=F("Jakarta-600", 52), fill=WHITE, anchor="mm")
    d.text((W / 2, 1552), "pick your site number, and follow the arrow.", font=F("Jakarta-600", 52), fill=WHITE, anchor="mm")
    pm = plan(1180); po.paste(pm, ((W - 1180) // 2, 1650)); d.rectangle(((W - 1180) // 2 - 4, 1646, (W + 1180) // 2 + 3, 1650 + pm.height + 3), outline=WHITE, width=5)
    d.text((W / 2, H - 80), SITE.replace("https://", "").rstrip("/"), font=F("Jakarta-600", 46), fill=WHITE, anchor="mm")
    po.save(os.path.join(OUT, "poster.png"), optimize=True)
print(f"built {OUT}: {len(stalls)} stall pages, version {a.version}, site {SITE or '(relative)'}")

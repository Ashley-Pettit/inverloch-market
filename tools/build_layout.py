"""Builds src/data/market.json and src/img/sitemap.jpg from the Lions site map.

  python3 tools/lines.py ref/sitemap-aug2026.jpg ref/lines.json
  python3 tools/build_layout.py .

Each stall runs between two red peg ticks on its painted line. It sits on the
side of the line where its number is written, 3 m deep, with the line as its
front edge. Sites are drawn 3 m deep. Where the map shows no pegs (sites 40 to 42 and 57 to 62) the
split is an estimate and the site is flagged "est".
"""
import json, math, sys
import numpy as np, cv2
from PIL import Image

ROOT = sys.argv[1]
J = json.load(open(f"{ROOT}/ref/lines.json")); lines = J["lines"]
im = Image.open(f"{ROOT}/ref/sitemap-aug2026.jpg").convert("RGB")
W, H = im.size; K = W / 1024.0

T = {r: list(l["ticks"]) for r, l in lines.items()}
T["H"] = sorted(T["H"] + [134.7 * K])       # the peg between 33 and 34 is a faint half tick
LEN = {r: l["cum"][-1] for r, l in lines.items()}
expect = {"A": 11, "B": 10, "C": 5, "D": 4, "E": 3, "F": 5, "G": 15, "H": 7, "I": 6, "J": 2}
for r, n in expect.items(): assert len(T[r]) == n, f"line {r}: expected {n} pegs, found {len(T[r])}"

def run(row, first, start, count): return {first + i: (T[row][start + i], T[row][start + i + 1]) for i in range(count)}
SLOTS = {"A": run("A", 1, 0, 9), "B": run("B", 10, 1, 7), "C": run("C", 17, 0, 4), "D": run("D", 21, 0, 3), "E": run("E", 24, 0, 2),
         "F": {26: (T["F"][0], T["F"][1]), 27: (T["F"][2], T["F"][3]), 28: (T["F"][3], T["F"][4])},     # gap left for the walkway
         "G": run("G", 43, 0, 14), "H": run("H", 29, 0, 6),
         "I": {35: (T["I"][0], T["I"][1]), 36: (T["I"][1], T["I"][2]), 37: (T["I"][3], T["I"][4]), 38: (T["I"][4], T["I"][5])}}
std = [b - a for r in ("B", "C", "G", "H") for a, b in SLOTS[r].values() if 24 * K <= b - a <= 30 * K]
# Checked against satellite imagery, a standard site measures 3.09 m peg to peg (not a flat 3.00).
SITE_M = 3.09
STD = float(np.median(std)); MPP = SITE_M / STD
third = (LEN["J"] - T["J"][1]) / 3
SLOTS["J"] = {39: (T["J"][0], T["J"][1]), **{40 + i: (T["J"][1] + third * i, T["J"][1] + third * (i + 1)) for i in range(3)}}
SLOTS["K"] = {57 + i: (STD * i, STD * (i + 1)) for i in range(6)}
SLOTS.update({"L": {63: (0, LEN["L"])}, "M": {64: (0, LEN["M"])}, "N": {65: (0, LEN["N"])}})
EST = {40, 41, 42, 57, 58, 59, 60, 61, 62}
SIDE = {"A":(343,145), "B":(688,100), "C":(913,178), "D":(951,275), "E":(910,343), "F":(757,361), "G":(483,177),
        "H":(451,292), "I":(306,425), "J":(271,293), "K":(175,126), "L":(36,130), "M":(53,186), "N":(125,184)}   # a point on the numbered side, 1024 px units
print(f"standard site = {STD:.1f} px -> {MPP:.5f} m/px, map covers {W*MPP:.1f} x {H*MPP:.1f} m")

def at(ln, t):
    v = np.array(ln["verts"], float); cum = ln["cum"]; i = 0
    while i < len(v) - 2 and t > cum[i + 1]: i += 1
    d = v[i + 1] - v[i]; return v[i] + d / np.hypot(*d) * (t - cum[i])
site = lambda p: [p[0] * MPP, (H - p[1]) * MPP]

DEPTH, stalls = 3.0, []
for row, slots in SLOTS.items():
    ln = lines[row]; v0, v1 = np.array(ln["verts"][0], float), np.array(ln["verts"][1], float)
    u0 = (v1 - v0) / np.hypot(*(v1 - v0))
    hand = 1.0 if (np.array(SIDE[row]) * K - v0) @ np.array([-u0[1], u0[0]]) > 0 else -1.0
    for n, (t0, t1) in slots.items():
        a, b = at(ln, t0), at(ln, t1); d = b - a; L = np.hypot(*d); u = d / L
        nrm = np.array([-u[1], u[0]]) * hand                       # into the stall
        c = (a + b) / 2 + nrm * (DEPTH / MPP) / 2; out = -nrm
        cu, cv_ = site(c)
        stalls.append(dict(id=str(n), row=row, u=round(cu, 2), v=round(cv_, 2), w=round(L * MPP, 2), d=DEPTH,
                           face=round(math.degrees(math.atan2(out[0], -out[1])) % 360, 1), name="", est=n in EST))
stalls.sort(key=lambda s: int(s["id"]))
pegs = [dict(id=f"{r}{i}", u=round(site(p)[0], 2), v=round(site(p)[1], 2)) for r, l in lines.items() for i, p in enumerate(l["verts"])]
shell = site((622 * K, 355 * K))

def clean_map(img):
    a = cv2.cvtColor(np.array(img), cv2.COLOR_RGB2BGR)
    hsv = cv2.cvtColor(a, cv2.COLOR_BGR2HSV); h_, s_, v_ = [hsv[:, :, i].astype(int) for i in range(3)]
    mask = ((h_ >= 6) & (h_ <= 32) & (s_ > 120) & (v_ > 140))
    hh, ww = mask.shape; y0, x0 = int(hh * 0.9), int(ww * 0.64)                 # caption, bottom right
    mask[y0:, x0:] |= (v_[y0:, x0:] > 215) & (s_[y0:, x0:] < 40)
    pink = ((h_ >= 135) & (h_ <= 172) & (s_ > 90) & (v_ > 120)).astype(np.uint8) * 255        # the Lions' pink route lines
    mask = cv2.dilate(mask.astype(np.uint8) * 255, np.ones((5, 5), np.uint8)) | cv2.dilate(pink, np.ones((3, 3), np.uint8))
    out = cv2.inpaint(a, mask, 6, cv2.INPAINT_TELEA).astype(np.float32)
    soft = cv2.GaussianBlur(pink.astype(np.float32) / 255, (0, 0), 0.8)[:, :, None] * 0.5      # redrawn as a soft white line
    out = out * (1 - soft) + 255 * soft
    return Image.fromarray(cv2.cvtColor(out.clip(0, 255).astype(np.uint8), cv2.COLOR_BGR2RGB))

PW = 2560; small = clean_map(im.resize((PW, round(H * PW / W)), Image.LANCZOS))
small.save(f"{ROOT}/src/img/sitemap.jpg", quality=84, optimize=True, progressive=True)
old = json.load(open(f"{ROOT}/src/data/market.json"))
# Where the map sits on the ground comes from the weekly site survey, which the organiser publishes
# from the phone straight into market.json, so keep lat, lon and bearing from the existing file.
# lat/lon are for map pixel (600K, 200K).
geo = old["geo"]; geo.update(anchorU=round(600 * K * MPP, 2), anchorV=round((H - 200 * K) * MPP, 2))
data = {"schema": 1, "market": old["market"], "geo": geo,   # market details (dates, contact, venue) are kept from the existing file
        "site": {"bounds": [0, 0, round(W * MPP, 2), round(H * MPP, 2)], "photo": {"src": "img/sitemap.jpg", "w": small.width, "h": small.height},
                 "landmarks": [{"id": "shell", "label": "Sound Shell", "u": round(shell[0], 2), "v": round(shell[1], 2)}], "pegs": pegs,
                 "fixed": old["site"].get("fixed", [])},   # permanent features for the survey (steps, picnic slab), kept as is
        "stalls": stalls}
json.dump(data, open(f"{ROOT}/src/data/market.json", "w"), indent=1)
print("stalls", len(stalls), "| widths:", ", ".join(f'{s["id"]}:{s["w"]}' for s in sorted(stalls, key=lambda s: s["w"]) if s["w"] > 3.3 or s["w"] < 2.8))

# check picture: python3 tools/build_layout.py . check.jpg
if len(sys.argv) > 2:
    Z = 0.5; big = cv2.resize(cv2.cvtColor(np.array(im), cv2.COLOR_RGB2BGR), None, fx=Z, fy=Z)
    for s in stalls:
        f = math.radians(s["face"]); fx, fy, rx, ry = math.sin(f), math.cos(f), math.cos(f), -math.sin(f)
        pts = np.array([[(s["u"] + rx * a * s["w"] / 2 + fx * b * s["d"] / 2) / MPP * Z, (H - (s["v"] + ry * a * s["w"] / 2 + fy * b * s["d"] / 2) / MPP) * Z] for a, b in ((-1, 1), (1, 1), (1, -1), (-1, -1))], np.int32)
        cv2.polylines(big, [pts], True, (255, 255, 255) if not s["est"] else (255, 200, 120), 2); cv2.line(big, tuple(pts[0]), tuple(pts[1]), (0, 0, 255), 3)
    cv2.imwrite(sys.argv[2], big, [cv2.IMWRITE_JPEG_QUALITY, 80])

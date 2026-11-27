"""Builds src/data/market.json from the Lions site map (Aug 2026).

Line positions come from tools/lines.py (ref/out/lines.json). The peg
positions along each painted line were read off the site map; each stall
sits on the side of the line where its number is written, 3 m deep, with
the painted line as its front edge.
"""
import json, sys, math
import numpy as np, cv2
from PIL import Image

ROOT = sys.argv[1]
lines = json.load(open(f"{ROOT}/ref/out/lines.json"))
im = Image.open(f"{ROOT}/ref/sitemap_upload.png").convert("RGB")
W, H = im.size

# stall number -> (start, end) distance in px along its line; est=True where pegs can't be seen
SLOTS = {
 "A": {1:(0,48.1), 2:(48.1,108.1), 3:(108.1,169.4), 4:(169.4,202.1), 5:(202.1,234.3), 6:(234.3,260.8), 7:(260.8,288.0), 8:(288.0,314.5), 9:(314.5,341.3)},
 "B": {10:(22.2,48.8), 11:(48.8,75.0), 12:(75.0,101.8), 13:(101.8,128.5), 14:(128.5,155.2), 15:(155.2,182.5), 16:(182.5,209.6)},
 "C": {17:(0,27.8), 18:(27.8,55.2), 19:(55.2,82.2), 20:(82.2,107.9)},
 "D": {21:(0,26.2), 22:(26.2,79.5), 23:(79.5,107.4)},
 "E": {24:(0,38.0), 25:(38.0,82.3)},
 "F": {26:(0,56.5), 27:(73.2,100.2), 28:(100.2,129.5)},
 "G": {43:(8.0,37.2), 44:(37.2,101.8), 45:(101.8,128.8), 46:(128.8,154.5), 47:(154.5,183.0), 48:(183.0,208.2), 49:(208.2,234.5), 50:(234.5,261.8), 51:(261.8,288.8), 52:(288.8,314.5), 53:(314.5,340.5), 54:(340.5,367.5), 55:(367.5,394.7), 56:(394.7,424.1)},
 "H": {29:(-7.0,17.8), 30:(17.8,45.2), 31:(45.2,71.8), 32:(71.8,96.8), 33:(96.8,124.2), 34:(124.2,178.2)},
 "I": {35:(0,26.8), 36:(26.8,61.5), 37:(76.5,107.2), 38:(107.2,141.9)},
 "J": {39:(0,35.5), 40:(35.5,92.0), 41:(92.0,143.5), 42:(143.5,195.3)},
 "K": {57:(0,26.7), 58:(26.7,53.4), 59:(53.4,80.1), 60:(80.1,106.8), 61:(106.8,133.5), 62:(133.5,160.2)},
 "L": {63:(0,43.6)}, "M": {64:(0,42.2)}, "N": {65:(0,35.0)},
}
EST = {40, 41, 42, 57, 58, 59, 60, 61, 62}
# a point on the numbered side of each line (image px), to tell which side the stalls sit on
SIDE = {"A":(343,145), "B":(688,100), "C":(913,178), "D":(951,275), "E":(910,343), "F":(757,361), "G":(483,177),
        "H":(451,292), "I":(306,425), "J":(271,293), "K":(175,126), "L":(36,130), "M":(53,186), "N":(125,184)}

# scale: standard 3 m sites
std = [b - a for row in ("B", "C", "G", "H") for a, b in SLOTS[row].values() if 24 <= b - a <= 30]
PX_PER_3M = float(np.median(std))
MPP = 3.0 / PX_PER_3M
print(f"standard site = {PX_PER_3M:.2f} px -> {MPP:.4f} m/px, photo covers {W*MPP:.1f} x {H*MPP:.1f} m")

def at(ln, t):
    v = np.array(ln["verts"], float); cum = ln["cum"]
    i = 0
    while i < len(v) - 2 and t > cum[i + 1]: i += 1
    d = v[i + 1] - v[i]; u = d / np.hypot(*d)
    return v[i] + u * (t - cum[i])

def site(p): return [p[0] * MPP, (H - p[1]) * MPP]

DEPTH = 3.0
stalls = []
for row, slots in SLOTS.items():
    ln = lines[row]
    # which hand of the line the numbers are on, judged on the line's first segment
    v0, v1 = np.array(ln["verts"][0], float), np.array(ln["verts"][1], float)
    u0 = (v1 - v0) / np.hypot(*(v1 - v0))
    hand = 1.0 if (np.array(SIDE[row]) - v0) @ np.array([-u0[1], u0[0]]) > 0 else -1.0
    for n, (t0, t1) in slots.items():
        a, b = at(ln, t0), at(ln, t1)
        d = b - a; L = np.hypot(*d); u = d / L
        nrm = np.array([-u[1], u[0]]) * hand                 # points into the stall (numbered side)
        mid = (a + b) / 2
        c = mid + nrm * (DEPTH / MPP) / 2
        out = -nrm                                           # front faces across the line
        face = math.degrees(math.atan2(out[0], -out[1])) % 360  # clockwise from plan-up
        cu, cv_ = site(c)
        stalls.append(dict(id=str(n), row=row, u=round(cu, 2), v=round(cv_, 2), w=round(L * MPP, 2), d=DEPTH,
                           face=round(face, 1), name="", est=n in EST))
stalls.sort(key=lambda s: int(s["id"]))

pegs = []  # survey points: line ends and corners, in site metres
for row, ln in lines.items():
    v = ln["verts"]
    for i, p in enumerate(v):
        s = site(p)
        pegs.append(dict(id=f"{row}{i}", u=round(s[0], 2), v=round(s[1], 2)))

shell = site((622, 355))
data = {
 "schema": 1,
 "market": {
   "id": "inverloch",
   "name": "Inverloch Lions Community Farmers Market",
   "short": "Inverloch Farmers Market",
   "venue": "The Glade",
   "address": "The Esplanade, Inverloch VIC 3996",
   "hours": "8am to 1pm",
   "dates": ["2026-11-29","2026-12-27","2027-01-31","2027-02-28","2027-03-21","2027-03-28","2027-04-25","2027-05-30","2027-06-27","2027-07-25","2027-08-29","2027-09-26","2027-10-31","2027-11-28"],
   "info": "https://inverlochlions.au/market/",
   "setup": [
     "Set-up opens at 6am from September to April, and at 7am from May to August.",
     "No vehicles on site while the market is open to the public.",
     "A standard site is 3 m by 3 m. Power is only on some sites."
   ],
   "mapCredit": "Site map: Inverloch Lions Club, August 2026"
 },
 "geo": {
   # Rough until the on-site survey is done: park pin at the middle of the lawn, photo assumed north-up.
   "lat": -38.63534, "lon": 145.72985,
   "anchorU": round(600 * MPP, 2), "anchorV": round((H - 200) * MPP, 2),
   "bearing": 0, "declination": 12.0, "radius": 400, "surveyed": False
 },
 "site": {
   "bounds": [0, 0, round(W * MPP, 2), round(H * MPP, 2)],
   "photo": {"src": "img/sitemap.jpg", "w": W, "h": H},
   "landmarks": [{"id": "shell", "label": "Sound Shell", "u": round(shell[0], 2), "v": round(shell[1], 2)}],
   "pegs": pegs
 },
 "stalls": stalls,
}
json.dump(data, open(f"{ROOT}/src/data/market.json", "w"), indent=1)
im.save(f"{ROOT}/src/img/sitemap.jpg", quality=90, optimize=True)
print("stalls", len(stalls), "pegs", len(pegs))
ws = sorted((s["w"], s["id"]) for s in stalls)
print("widths:", ", ".join(f'{i}:{w}' for w, i in ws))

# check overlay
Z = 3
big = cv2.resize(cv2.cvtColor(np.array(im), cv2.COLOR_RGB2BGR), None, fx=Z, fy=Z, interpolation=cv2.INTER_CUBIC)
for s in stalls:
    f = math.radians(s["face"]); fx, fy = math.sin(f), math.cos(f); rx, ry = math.cos(f), -math.sin(f)
    pts = []
    for a, b in ((-1, 1), (1, 1), (1, -1), (-1, -1)):
        u = s["u"] + rx * a * s["w"] / 2 + fx * b * s["d"] / 2
        v = s["v"] + ry * a * s["w"] / 2 + fy * b * s["d"] / 2
        pts.append([u / MPP * Z, (H - v / MPP) * Z])
    pts = np.array(pts, np.int32)
    cv2.polylines(big, [pts], True, (255, 255, 255) if not s["est"] else (255, 200, 120), 1)
    cv2.line(big, tuple(pts[0]), tuple(pts[1]), (0, 0, 255), 2)   # front edge in red
    cv2.putText(big, s["id"], (int(s["u"] / MPP * Z) - 8, int((H - s["v"] / MPP) * Z) + 4), cv2.FONT_HERSHEY_SIMPLEX, 0.4, (255, 255, 255), 1)
cv2.imwrite(f"{ROOT}/ref/out/layout_left.png", big[:, :1600]); cv2.imwrite(f"{ROOT}/ref/out/layout_right.png", big[:, 1472:])

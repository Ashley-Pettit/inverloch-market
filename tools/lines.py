"""Fit the orange stall lines on the Lions site map and find the red peg ticks along them.

  python3 tools/lines.py ref/sitemap-aug2026.jpg ref/lines.json

Rough line positions below were read off a 1024 px wide copy of the map; they are
scaled to whatever size the image is and then fitted to the painted pixels.
"""
import sys, json
import cv2, numpy as np
src, out = sys.argv[1], sys.argv[2]
im = cv2.imread(src)
Hh, Ww = im.shape[:2]
K = Ww / 1024.0
hsv = cv2.cvtColor(im, cv2.COLOR_BGR2HSV)
H, S, V = hsv[:, :, 0].astype(int), hsv[:, :, 1].astype(int), hsv[:, :, 2].astype(int)
B, G, R = [im[:, :, i].astype(int) for i in range(3)]
orange = ((H >= 8) & (H <= 28) & (S > 130) & (V > 150)).astype(np.uint8)
k1 = int(round(2.2 * K)) | 1
digits = cv2.dilate(cv2.morphologyEx(orange, cv2.MORPH_OPEN, np.ones((k1, k1), np.uint8)), np.ones((int(4 * K) | 1,) * 2, np.uint8))
lineonly = (orange > 0) & (digits == 0)
red = ((H >= 8) & (H <= 18) & (S > 170) & (V > 170) & (R - G > 95)).astype(np.uint8)   # peg ticks are a redder orange than the lines

ROUGH = {
 "A": [(352.7,165),(356,117.5),(393.5,70),(497,70),(639.7,95.7)], "B": [(655.3,104),(868.7,161)], "C": [(868.7,161),(957,222.7)],
 "D": [(957,222.7),(918,322)], "E": [(918,322),(842,356)], "F": [(842,356),(702,338.3)], "G": [(407.3,176),(718,229),(823,261)],
 "H": [(447.3,247.3),(402.7,426.7)], "I": [(402.7,426.7),(262.7,401.7)], "J": [(262.7,401.7),(306.7,211.7)],
 "K": [(263.3,151.7),(156.7,134.3),(90.7,132.7)], "L": [(16,145.3),(60,138.7)], "M": [(35,174.3),(77.7,172)], "N": [(103.3,173.7),(137.7,173.7)],
}
ys, xs = np.nonzero(lineonly); P = np.stack([xs, ys], 1).astype(float)

def fit_seg(a, b, tol):
    d = b - a; L = np.hypot(*d); u = d / L; n = np.array([-u[1], u[0]])
    rel = P - a; t = rel @ u; s = rel @ n
    pts = P[(t > 2 * K) & (t < L - 2 * K) & (np.abs(s) < tol)]
    if len(pts) < 12: return a, u
    c = pts.mean(0); _, _, vt = np.linalg.svd(pts - c); u2 = vt[0]
    return c, (u2 if u2 @ u > 0 else -u2)
def cross(c1, u1, c2, u2):
    t = np.linalg.solve(np.array([u1, -u2]).T, c2 - c1); return c1 + t[0] * u1
def fit_poly(pts):
    pts = [np.array(p, float) * K for p in pts]
    for tol in (3.0 * K, 1.6 * K, 1.0 * K):
        segs = [fit_seg(pts[i], pts[i + 1], tol) for i in range(len(pts) - 1)]
        new = [segs[0][0] + ((pts[0] - segs[0][0]) @ segs[0][1]) * segs[0][1]]
        new += [cross(*segs[i], *segs[i + 1]) for i in range(len(segs) - 1)]
        new.append(segs[-1][0] + ((pts[-1] - segs[-1][0]) @ segs[-1][1]) * segs[-1][1]); pts = new
    return np.array(pts)
lines = {n: fit_poly(p) for n, p in ROUGH.items()}
for a, b in [("B","C"),("C","D"),("D","E"),("E","F"),("H","I"),("I","J")]:
    va, vb = lines[a], lines[b]; p = cross(va[-1], va[-1] - va[-2], vb[0], vb[1] - vb[0])
    if np.hypot(*(p - va[-1])) < 8 * K: va[-1] = p; vb[0] = p.copy()

# free line ends: run out to the last painted pixel (orange or red arrowhead)
ya, xa = np.nonzero((orange > 0) | (red > 0)); PA = np.stack([xa, ya], 1).astype(float)
def extend(v, end):
    a, b = (v[1], v[0]) if end == 0 else (v[-2], v[-1])
    u = (b - a) / np.hypot(*(b - a)); n = np.array([-u[1], u[0]]); L = np.hypot(*(b - a))
    rel = PA - a; t = rel @ u; s = rel @ n
    tt = np.sort(t[(np.abs(s) < 0.8 * K) & (t > L - 14 * K) & (t < L + 14 * K)])
    if len(tt):
        cur = tt[0]
        for x in tt:
            if x - cur > 1.2 * K: break
            cur = x
        v[0 if end == 0 else -1] = a + u * cur
for n, e in [("A",0),("A",-1),("B",0),("F",-1),("G",0),("G",-1),("H",0),("J",-1),("K",0),("K",-1),("L",0),("L",-1),("M",0),("M",-1),("N",0),("N",-1)]:
    extend(lines[n], e)

# peg ticks: red blobs sitting on a line
nlab, lab, stats, cent = cv2.connectedComponentsWithStats(red, connectivity=8)
blobs = [cent[i] for i in range(1, nlab) if stats[i][4] >= 1.2 * K * K]
res = {}
for name, v in lines.items():
    cum = [0.0]; ticks = []
    for i in range(len(v) - 1):
        d = v[i + 1] - v[i]; L = np.hypot(*d); u = d / L; n = np.array([-u[1], u[0]])
        for c in blobs:
            t = (c - v[i]) @ u; s = (c - v[i]) @ n
            if -1.5 * K <= t <= L + 1.5 * K and abs(s) < 2.2 * K: ticks.append(cum[-1] + t)
        cum.append(cum[-1] + L)
    ticks.sort(); merged = []
    for t in ticks:
        if merged and t - merged[-1][-1] < 3 * K: merged[-1].append(t)
        else: merged.append([t])
    ticks = [round(float(np.mean(m)), 1) for m in merged]
    res[name] = dict(verts=[[round(float(x), 1), round(float(y), 1)] for x, y in v], cum=[round(c, 1) for c in cum], ticks=ticks)
    print(name, "len", round(cum[-1] / K, 1), "ticks(1024 units)", [round(t / K, 1) for t in ticks])
json.dump(dict(width=Ww, height=Hh, lines=res), open(out, "w"), indent=1)

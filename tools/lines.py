"""Fit the orange stall lines on the site map and find the peg ticks along them."""
import sys, cv2, numpy as np, json
from scipy.signal import find_peaks
from scipy.ndimage import map_coordinates, gaussian_filter1d
src, out = sys.argv[1], sys.argv[2]
im = cv2.imread(src, cv2.IMREAD_UNCHANGED)
bgr = im[:, :, :3].astype(np.float32)
hsv = cv2.cvtColor(im[:, :, :3], cv2.COLOR_BGR2HSV)
H, S, V = hsv[:, :, 0].astype(int), hsv[:, :, 1].astype(int), hsv[:, :, 2].astype(int)
orange = ((H >= 8) & (H <= 28) & (S > 130) & (V > 150)).astype(np.uint8)
# digits are chunky, lines are hairlines: opening keeps only the digits
digits = cv2.morphologyEx(orange, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
digits = cv2.dilate(digits, np.ones((7, 7), np.uint8))
lineonly = (orange > 0) & (digits == 0)
cv2.imwrite(f"{out}/lineonly.png", lineonly.astype(np.uint8) * 255)

ROUGH = {
 "A": ([(352.7,165),(356,117.5),(393.5,70),(497,70),(639.7,95.7)], list(range(1,10))),
 "B": ([(655.3,104),(868.7,161)], list(range(10,17))),
 "C": ([(868.7,161),(957,222.7)], list(range(17,21))),
 "D": ([(957,222.7),(918,322)], list(range(21,24))),
 "E": ([(918,322),(842,356)], [24,25]),
 "F": ([(842,356),(702,338.3)], [26,27,28]),
 "G": ([(407.3,176),(718,229),(823,261)], list(range(43,57))),
 "H": ([(447.3,247.3),(402.7,426.7)], list(range(29,35))),
 "I": ([(402.7,426.7),(262.7,401.7)], [35,36,37,38]),
 "J": ([(262.7,401.7),(306.7,211.7)], [39,40,41,42]),
 "K": ([(263.3,151.7),(156.7,134.3),(90.7,132.7)], list(range(57,63))),
 "L": ([(16,145.3),(60,138.7)], [63]),
 "M": ([(35,174.3),(77.7,172)], [64]),
 "N": ([(103.3,173.7),(137.7,173.7)], [65]),
}
ys, xs = np.nonzero(lineonly)
P = np.stack([xs, ys], 1).astype(float)

def fit_seg(a, b, tol=2.6):
    a, b = np.array(a, float), np.array(b, float)
    d = b - a; L = np.hypot(*d); u = d / L; nrm = np.array([-u[1], u[0]])
    rel = P - a; t = rel @ u; s = rel @ nrm
    pts = P[(t > 2) & (t < L - 2) & (np.abs(s) < tol)]
    if len(pts) < 6: return a, u
    c = pts.mean(0); _, _, vt = np.linalg.svd(pts - c); u2 = vt[0]
    return c, (u2 if u2 @ u > 0 else -u2)

def cross(c1, u1, c2, u2):
    t = np.linalg.solve(np.array([u1, -u2]).T, c2 - c1)
    return c1 + t[0] * u1

def fit_poly(pts):
    pts = [np.array(p, float) for p in pts]
    for it in range(3):
        segs = [fit_seg(pts[i], pts[i + 1], 2.6 if it == 0 else 1.8) for i in range(len(pts) - 1)]
        new = [segs[0][0] + ((pts[0] - segs[0][0]) @ segs[0][1]) * segs[0][1]]
        for i in range(len(segs) - 1): new.append(cross(*segs[i], *segs[i + 1]))
        new.append(segs[-1][0] + ((pts[-1] - segs[-1][0]) @ segs[-1][1]) * segs[-1][1])
        pts = new
    return np.array(pts)

lines = {n: dict(verts=fit_poly(p), nums=nums) for n, (p, nums) in ROUGH.items()}
def snap(n1, n2):
    a, b = lines[n1]["verts"], lines[n2]["verts"]
    p = cross(a[-1], a[-1] - a[-2], b[0], b[1] - b[0])
    if np.hypot(*(p - a[-1])) < 8: a[-1] = p; b[0] = p.copy()
for a, b in [("B","C"),("C","D"),("D","E"),("E","F"),("H","I"),("I","J")]: snap(a, b)

# extend free line ends to the last orange pixel on the line
def extend(name, end):
    v = lines[name]["verts"]
    a, b = (v[1], v[0]) if end == 0 else (v[-2], v[-1])
    u = (b - a) / np.hypot(*(b - a)); nrm = np.array([-u[1], u[0]])
    rel = P - a; t = rel @ u; s = rel @ nrm
    L = np.hypot(*(b - a))
    m = (np.abs(s) < 1.6) & (t > L - 12) & (t < L + 12)
    if m.any():
        tt = np.sort(t[m]); tmax = tt[0]
        for x in tt:               # walk outward while pixels stay contiguous
            if x - tmax > 2.5: break
            tmax = x
        v[0 if end == 0 else -1] = a + u * tmax
for n, e in [("A",0),("A",-1),("B",0),("F",-1),("G",0),("G",-1),("H",0),("J",-1),("K",0),("K",-1),("L",0),("L",-1),("M",0),("M",-1),("N",0),("N",-1)]:
    extend(n, e)

def samp(img, p): return float(map_coordinates(img, [[p[1]], [p[0]]], order=1, mode="nearest")[0])
red = bgr[:, :, 2] - bgr[:, :, 1]
mag = ((H >= 135) & (H <= 172) & (S > 90) & (V > 120)).astype(np.uint8)
mag = cv2.dilate(mag, np.ones((5, 5), np.uint8))
red[mag > 0] = 0
res = {}
for name, ln in lines.items():
    v = ln["verts"]; cum = [0.0]; samples = []
    for i in range(len(v) - 1):
        d = v[i + 1] - v[i]; L = np.hypot(*d); u = d / L; n = np.array([-u[1], u[0]])
        for t in np.arange(0, L, 0.25):
            p = v[i] + u * t
            samples.append((cum[-1] + t, max(samp(red, p + n * o) for o in (-1.5, -1, -0.5, 0, 0.5, 1, 1.5))))
        cum.append(cum[-1] + L)
    s = np.array(samples); prof = gaussian_filter1d(s[:, 1], 1.5)
    pk, pr = find_peaks(prof, prominence=22, distance=24)
    ticks = [(round(float(s[i, 0]), 1), int(p)) for i, p in zip(pk, pr["prominences"])]
    res[name] = dict(verts=[[round(float(x), 2), round(float(y), 2)] for x, y in v], nums=ln["nums"],
                     cum=[round(c, 2) for c in cum], length=round(cum[-1], 2), ticks=ticks)
    print(f"{name} len {cum[-1]:.1f} cum {res[name]['cum']} verts {res[name]['verts']}")
    print("   ticks", ticks)
json.dump(res, open(f"{out}/lines.json", "w"), indent=1)

Z = 5
big = cv2.resize(im[:, :, :3], None, fx=Z, fy=Z, interpolation=cv2.INTER_CUBIC)
def at(ln, dist):
    v = np.array(ln["verts"]); cum = ln["cum"]
    for i in range(len(v) - 1):
        if dist <= cum[i + 1] + 1e-6 or i == len(v) - 2:
            d = v[i + 1] - v[i]; u = d / np.hypot(*d)
            return v[i] + u * (dist - cum[i]), np.array([-u[1], u[0]])
for name, ln in res.items():
    v = (np.array(ln["verts"]) * Z).astype(int)
    for p in v: cv2.circle(big, tuple(p), 9, (255, 0, 0), 1)
    for t, prom in ln["ticks"]:
        p, n = at(ln, t)
        for sgn in (1, -1):
            a = (p + n * 2.5 * sgn) * Z; b = (p + n * 6 * sgn) * Z
            cv2.line(big, tuple(a.astype(int)), tuple(b.astype(int)), (255, 255, 0) if prom >= 40 else (255, 255, 255), 1)
        q = (p + n * 8) * Z
        cv2.putText(big, f"{t:.0f}", tuple(q.astype(int)), cv2.FONT_HERSHEY_SIMPLEX, 0.4, (255, 255, 255), 1)
cv2.imwrite(f"{out}/chk1.png", big[250:1000, 1700:3300])
cv2.imwrite(f"{out}/chk2.png", big[400:1250, 3200:4900])
cv2.imwrite(f"{out}/chk3.png", big[1000:2295, 1200:2250])
cv2.imwrite(f"{out}/chk4.png", big[1000:1950, 3400:4900])
cv2.imwrite(f"{out}/chk5.png", big[500:1000, 0:1400])
cv2.imwrite(f"{out}/chk6.png", big[780:1400, 1950:3650])

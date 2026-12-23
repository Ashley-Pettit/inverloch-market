# Inverloch Farmers Market stall finder

For stallholders at the Inverloch Lions Community Farmers Market at The Glade. Pick your site number and your phone shows you where to set up.

## Get started

There's nothing to install.

1. [Open the stall finder](https://ashley-pettit.github.io/inverloch-market/) on your phone.
2. Pick your site number.
3. Look at it on the map, or use the camera to see the stalls drawn over the real ground.

Say yes when it asks for your location and camera, or it can't point you the right way. Nothing is recorded or uploaded.

It can be a few metres out, because that's as good as phone GPS gets. If you're not sure, check with the market organisers.

**Want it on your phone like a normal app?** Open the link on your phone. On iPhone, tap **Share**, then **Add to Home Screen**. On Android, open the browser menu and tap **Add to Home screen**.

## Running the market? Ask Claude to make changes

Stall names, dates and the layout all live in this project. If you look after it, open the [Claude desktop app](https://claude.ai/download), go to the **Code** tab (any paid Claude plan has it) and ask in plain words. For example:

```
In https://github.com/Ashley-Pettit/inverloch-market, name site 23 "Bass Coast Honey" and site 24 "Glade Coffee".
Read the README first. Show me the change before you publish it.
```

You need permission to change this project on GitHub. If you don't have it, [ask for the change here](https://github.com/Ashley-Pettit/inverloch-market/issues).

---

# The nerdy bit

Everything below is for people who want to know how it works or change it.

## How it fits together

- `src/` is the app. Plain HTML, CSS and JavaScript modules, no framework. three.js draws the 3D and camera views.
- `src/data/market.json` holds everything about the market: dates, the site map, and every stall site (position, size, which way it faces, optional name).
- `build.py` copies `src/` to an output folder, stamps the version, and writes one page per site (`s/23/`) with its own link preview picture, plus the entry QR code and `poster.png`.
- `.github/workflows/pages.yml` runs the build and publishes to GitHub Pages on every push to `main`. The version shown in the app footer is the short commit id.

## Common jobs

**Add stall names.** In `src/data/market.json`, set `"name"` on a stall. The finder then searches by name as well as number.

**Apply a site survey.** Open the app on site, go to Organiser tools, record three points, and copy the numbers.
Paste them into the `"geo"` block of `src/data/market.json` (`lat`, `lon`, `bearing`, and set `"surveyed": true`).

**Change the layout.** Stall positions were measured from the Lions site map (August 2026) with `tools/lines.py` and `tools/build_layout.py`.
For a new site map, replace `ref/sitemap_upload.png`, adjust the line and peg tables at the top of those scripts, and run them again.

**Build locally.**

    pip install pillow segno
    python3 build.py dist --site-url https://your-address/ --version dev
    python3 -m http.server --directory dist

## Notes

- The site map was placed on the ground by matching it to satellite imagery (see `tools/build_layout.py`). A site survey from Organiser tools can replace that.
- Positions use the phone's GPS and compass, so expect a few metres of error. In the line marking camera (Organiser tools), "Calibrate" (was "Line it up") corrects that against what's on the ground: aim the + at a peg, a line end or a site boundary tick and tap Mark. One mark sets where you are; a second, 3 m or more away, sets which way you face and how high you hold the phone (an exact fit on two points); a third makes it a least-squares fit and reports how well the three agree. When several pegs or ticks could be the one you aimed at, each gets a number on the camera and the same number in a list, and you tap the right one. The sheet takes one step at a time ("Point the + at a peg", "Now a second one", "Calibrated ✓") with dots for how many are marked, and while it's open the + is bigger and yellow, sits in the middle of the camera above the sheet, and flashes green on each mark; dragging and pinning are under "Fine-tune by hand". After calibrating, the compass is ignored (the gyro holds the heading) and the lines stay put while you stand still; walking, they follow the GPS again. "Fix my spot" (tap the map) and dragging still work too. The stall camera stays locked for stallholders.
- Everyone's camera view: the compass sets north as a slowly smoothed turn on top of the gyro (on Android too), so it doesn't wobble; the phone's motion sensor tells walking from standing still, which steadies the GPS while you stand; and the camera's field of view defaults to 68° across the long side, closer to most phones' main camera.
- Nothing is recorded or uploaded. Camera, location and motion stay on the phone.
- The site map picture belongs to the Inverloch Lions Club.
- Font: Plus Jakarta Sans (SIL Open Font Licence). three.js and qrcode-generator are MIT licensed.

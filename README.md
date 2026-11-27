# Inverloch Farmers Market stall finder

A phone web app for stallholders at the Inverloch Lions Community Farmers Market (The Glade, Inverloch).
Pick a site number, see it on the site map, in 3D, or through the phone camera with the stalls drawn over the real ground.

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
- Positions use the phone's GPS and compass, so expect a few metres of error. "Fix my spot" and "Line it up" in the camera view let each person correct it against the painted lines.
- Nothing is recorded or uploaded. Camera, location and motion stay on the phone.
- The site map picture belongs to the Inverloch Lions Club.
- Fonts: Big Shoulders Stencil and Atkinson Hyperlegible (SIL Open Font Licence). three.js and qrcode-generator are MIT licensed.

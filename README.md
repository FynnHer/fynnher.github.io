# fynn-lasse.de

My website. Plain HTML, CSS and JavaScript, no build step. GitHub Pages serves this repository as it is.

```bash
python3 -m http.server 8000
```

| | |
|---|---|
| `index.html`, `assets/style.css` | the page |
| `assets/plan.js` | the Saturday board of HelferDeck |
| `assets/reach.js` | the map of the club: shortest ways on the real streets around Landau (`node assets/reach.js` tests them, on a copy named `.mjs` if your Node is older than 22.7) |
| `assets/graph.js` | the graph of projects and technologies; what is in it stands in `index.html` |
| `assets/scenes.js` | the four 3D scenes in plain WebGL 2: the hill, the chapel on it, the lake, and the hill again at night |
| `assets/site.js` | scrolling through the scenes, the menu, the lanes of OmniFlight, the app clips, the search at night, project bars, the kernel's screen |
| `assets/scene/` | what the scenes are made of: models, the scanned hill and chapel, the lake survey |
| `assets/apps/` | screenshots, short clips, and the streets (`streets.bin`) |
| `assets/machine.js` | runs the kernel in a worker |
| `tools/a64.c` | the ARM computer: a small AArch64 emulator, compiled to WebAssembly |

## Putting a new kernel on the page

```bash
tools/build-kernel.sh ../craybond-os
```

This rewrites `assets/kernel/`, including the commit list. Look at it locally, then commit.
The ten commits shown by default, the dates in the heading and the text next to the screen are written by hand
(`index.html`, and `boot()` in `assets/site.js`).

The script also types a few shell commands into the new kernel and refuses to install it if the answers are wrong.
The buttons under the screen type what is in their `data-type`; the shell has to know those words.

## Rebuilding the rest

Only needed when the source data changes. Each script says at the top what it expects.

- `tools/build-models.py`: the drone, the deer and the lost person, described as shapes in the script, to `models.bin`
- `tools/chapel/*.swift` (macOS), then `tools/build-chapel.py`: drone photos to the 3D chapel and the flight around it. Only use photos without people in them.
- `tools/build-hill.py` (with `hillbake.py`): photos from higher up to the hill around the chapel. It lays the photos onto the model itself, uses only those with evening light for the colours, and paints over the van, the landing pad and the people who stood there (`GONE` in the script). Look at the `top.png` it writes before publishing.
- `tools/scenepack.py`: how the hill and the chapel are packed (`hill.bin`, `chapel.bin`)
- `tools/build-lake.py`: the survey tiles to the picture of the lake. It prints the numbers for `LAKE` in `scenes.js`.
- `hill-s.avif` and `lake-s.webp` are smaller copies for phones (2048 and 1440 px wide). The twigs and the grass on the hill are not in any file, `strokes()` in `scenes.js` grows them on the model.
- `assets/share.jpg` is a 1200×630 screenshot of the first screen without the text, `scene/still.webp` one without the name as well, for browsers without WebGL. `scene/chapel-still.webp` is the same for the chapel.
- `assets/apps/`: OmniFlight and HelferDeck ran locally with invented data, OmniFlight with a mocked server. The clips are H.264 without sound, recorded at double resolution, 2880×1800 (the phone 1170×2532), with 1440×900 copies of OmniFlight (`-s`) for phones; the two HelferDeck clips belong together and have the same length. The aerial picture in it is the lake survey.
- `tools/build-streets.py`: streets, woods and water from OpenStreetMap to `streets.bin`. The queries are in the script.
- A clip in the page has only a name (`data-src`). `site.js` adds `-s` on narrow windows, so every clip needs `name.mp4`, `name.webp`, `name-s.mp4` and `name-s.webp`, unless it says `data-same`. The HelferDeck clips are 60 fps on purpose: Chrome slows the whole page down to 30 while two 30 fps clips play side by side.
- `tools/build-fonts.py`: font subsets, and the kernel's bitmap font as a webfont

## Credits

Streets on the club's map: © OpenStreetMap contributors, ODbL.
Fonts: Fira Sans, SIL Open Font License (`assets/fonts/LICENSE.txt`).

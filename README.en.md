# SOLARIS · Interactive Solar System

A solar-system explorer built with native Canvas 2D. Keep the project folder intact and open `index.html` directly to explore offline, with no runtime dependencies or build step.

[Live demo (GitHub Pages)](https://miracle-tang.github.io/solar-system/) · [中文说明](README.md) · [MIT License](LICENSE)

![Solar system overview](screenshots/overview.png)

## Explore

- **Top-down and tilted views.** Follow the Sun, eight planets, Pluto, an illustrative comet, Earth's Moon, and the four Galilean moons. Open a planet's dossier to visit its moons, or select a visible moon on the canvas.
- **Timeline.** Click the date to scrub or select a date between 1900 and 2200. Use the year jumps, reset to today, and adjust playback between 0× and 10×. Scrubbing and choosing a date pause playback.
- **Dossiers and comparison.** Read body facts, mission histories and sources, or compare any two bodies side by side.
- **Guided tours.** Explore the Earth–Moon system or Jupiter's four large moons at your own pace.
- **Share a scene.** The link stores the simulation time, target, viewing angle, zoom and free-camera position. A shared scene opens paused. Links from a hosted copy work across devices.
- **Settings.** Toggle orbits, labels, synthesized audio and the frame-rate indicator. Preferences persist locally, audio suspends in a background tab, and the app honors the reduced-motion preference.

## Controls

- **Explore.** Click a body or navigation button. Use `←` / `→` to change targets and `V` to toggle the tilted view.
- **Camera.** Zoom with the wheel, a two-finger pinch, `+` / `−`, or the on-screen buttons. Drag the canvas to stop tracking and pan.
- **Time and navigation.** `Space` toggles playback. `Esc` closes the active dialog, exits the tour, or returns to the overview. `?` / `H` opens help.

## Run and test

Open `index.html` directly, or serve the project directory and visit [the local preview](http://127.0.0.1:8000/).

```bash
python3 -m http.server 8000
node --test tests/solaris.test.cjs
```

For browser regression checks, install the optional Playwright tooling.

```bash
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node --test tests/browser.test.cjs
```

To use an existing Chrome installation, run `SOLARIS_CHROME_CHANNEL=chrome node --test tests/browser.test.cjs`.

HTML and CSS provide the interface. The scripts under `js/` handle the catalog, simulation, camera, input, Canvas rendering, controls, Web Audio and scene links. `js/app.js` connects them and runs the rendering loop.

## Data

Dossier values reference [NASA JPL planetary parameters](https://ssd.jpl.nasa.gov/planets/phys_par.html) and [NASA JPL satellite parameters](https://ssd.jpl.nasa.gov/sats/phys_par/). Orbit scales, body sizes, initial phases and surface textures are illustrative. Moon animation is slowed for readability, and simulated dates reproduce the corresponding demonstration scene.

[MIT](LICENSE) © Miracle-Tang

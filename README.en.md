# SOLARIS · Orbital Odyssey

A true 3D keyboard-piloted Solar System stage adventure built with **Three.js + Vite**. Zero external image or audio assets—featuring procedural 3D planetary textures, custom GLSL shaders, synthesized Web Audio soundscapes, **12 multi-phase orbital missions across 3 chapters**, and an unlockable **30-entry Deep-Space Codex** powered by real NASA / ESA science & mission archives.

[Live demo (GitHub Pages)](https://miracle-tang.github.io/solar-system/) · [Offline Single-File (`play.html`)](play.html) · [中文说明](README.md) · [MIT License](LICENSE)

![SOLARIS 3D Solar System Title Screen](screenshots/title.png)

## Highlights

- **Cinematic True-3D Solar System**: Procedural offscreen Canvas textures (albedo, bump, roughness, clouds, night city lights) paired with custom GLSL shaders—boiling granulated Sun with 3D prominence arcs, Earth day/night city-light terminator & Rayleigh halo, turbulent domain-warped Jupiter with Great Red Spot, Saturn rings with real geometric planet-shadow projection & Cassini Division, amber-haze Titan & tiger-stripe Enceladus, 98°-tilted Uranus, Pluto's Tombaugh Regio heart plain, dual ion/dust comet tails, and `InstancedMesh` Main Asteroid Belt, Saturn Ring Pebbles, and outer Kuiper Belt.
- **Accessible Arcade-Sim Flight & Micro-Details**: Locked XZ-plane navigation with 3D roll banking, twin glowing engine ribbon trails, forward retro-brake jets, world-space holographic compass chevron, active inertial braking (`S` / `↓` stops cleanly in ~0.4s), softened gravity wells with natural tangential slingshot boosts, 3-bar regenerating ion shields, `Shift` warp dashes, `V` Chase / Tactical dual camera modes, and pooled 3D→2D floating telemetry callouts.
- **12 Multi-Phase Solar Sectors (3 Chapters · 36 Stars)**:
  - **Chapter I · Inner Solar System**: `01 Earth–Moon Launch` → `02 Mercury Solar Scorch` → `03 Venus Golden Storm` → `04 Mars Relay Corridor`
  - **Chapter II · Gas Giant Corridor**: `05 Asteroid Belt Crossing` → `06 Jupiter Gravity Slingshot` → `07 Saturn Ring Waltz` → `08 Titan Haze Descent`
  - **Chapter III · Deep-Space Frontier**: `09 Uranus Tilted Labyrinth` → `10 Neptune Supersonic Gale` → `11 Pluto Heart Frontier` → `12 Parker Corona & Comet Finale`
  - The Star Map features chapter filter tabs, arrow-key navigation, **live 3D planet camera preview on card hover/focus**, and an optional *Unlock All 12 Levels* exploration toggle in Settings.
- **Unlockable Deep-Space Codex (30 Entries)**: Complete stages to unlock NASA JPL dossiers for 18 celestial bodies (including Enceladus & Titan), and discover 12 hidden historical spacecraft relics (Apollo 11, BepiColombo, Magellan, Ingenuity, Dawn, Juno, Cassini–Huygens, Huygens Lander, Voyager 2, Voyager 1, New Horizons, Parker Solar Probe) by scanning their violet-gold signals with `Space`.
- **Zero-Asset Web Audio & Thermal Hygiene**: Procedural ambient pad, velocity-linked thruster noise, radar lock ticks, docking chimes, shield recharge harmonics, and pentatonic stardust combos. Automatically pauses `requestAnimationFrame` and suspends `AudioContext` when backgrounded, with High (Bloom) / Standard quality presets and full `prefers-reduced-motion` support.

## Controls

| Key | Action |
| --- | --- |
| `W` / `↑` | Main ion thruster |
| `A` `D` / `←` `→` | Yaw left / right with 3D roll banking |
| `S` / `↓` | Inertial brake (rapid stabilization) |
| `Shift` | One warp dash per press, with a speed burst and brief protection from hazards |
| `Space` | Deep-space scan pulse (beacons, samples & hidden probes) |
| `V` | Toggle Chase / Tactical camera view |
| `C` | Open / close Deep-Space Codex (auto-pauses gameplay) |
| `R` | Quick restart current stage |
| `P` / `Esc` | Pause menu / close dialog |

On touch screens, use the controls along the bottom. To dock, enter the capture ring and hold the brake until your ship matches the ring's movement and the progress bar fills.

The three stars reward completing the mission, meeting its flight time target, and earning its mastery objective. Historical probe discoveries are tracked separately. Earlier stars are kept, and older times and scores are archived when you set a result under the updated flight rules.

## Quick Play, Build & Tests

### Option 1: Double-Click Offline (`play.html`)

Open [`play.html`](play.html) directly in any modern browser (`file://`) to play all 12 3D stages offline with zero terminal commands or local servers required.

### Option 2: Local Dev, Build & GitHub Pages

```bash
# Install dependencies
npm install

# Start Vite dev server
npm run dev

# Rebuild standalone offline play.html
npm run build:offline

# Build static production bundle into dist/ (relative base './' for GitHub Pages / static hosting)
npm run build

# Preview production build locally
npm run preview

# Run Node native unit tests (orbits, flight physics, 12-stage campaign & 30-entry codex)
npm test

# Install Playwright Chromium (optional on macOS with Chrome) and test the production build
npx playwright install chromium
npm run test:e2e
```

The game migrates identifiable mission records on first load and keeps unlocked dossiers and settings. The original browser save keeps records for redesigned missions and any results whose mission cannot be identified reliably.

> **GitHub Pages Auto-Deploy**: `.github/workflows/deploy-pages.yml` automatically tests, builds `dist/`, and deploys to GitHub Pages on every push to `main` (set `Settings → Pages → Build and deployment → Source` to **GitHub Actions**).

## Architecture

- `src/main.js` — Application state machine, keyboard bindings, Star Map live preview, floating callouts, visibility pause, and main `requestAnimationFrame` loop.
- `src/core/` — Deterministic math/FBM noise (`math.js`), NASA/ESA 30-entry Codex catalog (`codexData.js`), and safe `localStorage` persistence (`save.js`).
- `src/game/` — Keplerian 3D orbits (`orbits.js`), 3-chapter / 12-stage campaign (`levels.js`), softened-gravity & natural slingshot flight physics (`physics.js`), and multi-phase session engine (`gameSession.js`).
- `src/render/` — Three.js scene manager & selective bloom (`sceneManager.js`), procedural 18-body texture cache (`textures.js`), custom GLSL shaders (`shaders.js`), 3D solar system + Kuiper Belt + holographic mission props (`solarObjects.js`), spacecraft mesh with ribbon trails & 3D compass (`shipMesh.js`), and zero-allocation GPU particle VFX (`vfx.js`).
- `src/audio/` — Pure Web Audio synthesizer (`soundEngine.js`).
- `src/ui/` & `src/styles/` — Observatory glassmorphism design system (`main.css`), Title/12-stage Star Map/Briefing/Result overlays (`menus.js`), minimalist HUD + 2D mini-radar + floating callouts (`hud.js`), and 30-entry Deep-Space Codex / Settings / Help dialogs (`codexModal.js`).

## Data Sources

Celestial parameters reference [NASA JPL Planetary Physical Parameters](https://ssd.jpl.nasa.gov/planets/phys_par.html) and [NASA JPL Satellite Physical Parameters](https://ssd.jpl.nasa.gov/sats/phys_par/), alongside official NASA / ESA mission archives. Orbital distances, body radii, and time scales are stylized for smooth 3D gameplay.

[MIT](LICENSE) © Miracle-Tang

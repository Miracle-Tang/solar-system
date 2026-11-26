# SOLARIS · Orbital Odyssey

A true 3D keyboard-piloted Solar System stage adventure built with **Three.js + Vite**. Zero external image or audio assets—featuring procedural 3D planetary textures, custom GLSL shaders, synthesized Web Audio soundscapes, 8 multi-phase orbital missions, and an unlockable **Deep-Space Codex** powered by real NASA / ESA science & mission archives.

[Live demo (GitHub Pages)](https://miracle-tang.github.io/solar-system/) · [中文说明](README.md) · [MIT License](LICENSE)

![SOLARIS 3D Solar System Title Screen](screenshots/title.png)

## Highlights

- **Cinematic True-3D Solar System**: Procedural offscreen Canvas textures (albedo, bump, roughness, clouds, night city lights) paired with custom GLSL shaders—boiling granulated Sun with 3D prominence arcs, Earth day/night city-light terminator & Rayleigh halo, turbulent domain-warped Jupiter with Great Red Spot, Saturn rings with real geometric planet-shadow projection & Cassini Division, 98°-tilted Uranus, dual ion/dust comet tails, and `InstancedMesh` asteroid belt & ring ice pebbles.
- **Accessible Arcade-Sim Flight**: Locked XZ-plane navigation with 3D roll banking, active inertial braking (`S` / `↓` stops cleanly in ~0.4s), softened gravity wells with 1.8s predicted trajectory arcs, 3-bar regenerating ion shields, `Shift` warp dashes, and `Tab` Chase / Tactical dual camera modes.
- **8 Multi-Phase Solar Sectors**: Earth–Moon Launch → Venus Golden Storm → Mars Relay Corridor → Asteroid Belt Crossing → Jupiter Gravity Slingshot → Saturn Ring Waltz → Ice Giants Deep Warp → Halley's Comet Chase, with 3-star ratings and an optional *Unlock All Levels* exploration toggle in Settings.
- **Unlockable Deep-Space Codex (24 Entries)**: Complete stages to unlock NASA JPL dossiers for 16 celestial bodies, and hunt down 8 hidden historical spacecraft relics (Apollo 11, Magellan, Ingenuity, BepiColombo, Juno, Cassini–Huygens, Voyager 2, Parker Solar Probe) by scanning their violet-gold signals with `Space`.
- **Zero-Asset Web Audio & Thermal Hygiene**: Procedural ambient pad, velocity-linked thruster noise, pentatonic stardust combo chimes, and relic scan harmonics. Automatically pauses `requestAnimationFrame` and suspends `AudioContext` when backgrounded, with High (Bloom) / Standard quality presets and full `prefers-reduced-motion` support.

## Controls

| Key | Action |
| --- | --- |
| `W` / `↑` | Main ion thruster |
| `A` `D` / `←` `→` | Yaw left / right with 3D roll banking |
| `S` / `↓` | Inertial brake (rapid stabilization) |
| `Shift` | Warp dash (speed burst + brief hazard immunity) |
| `Space` | Deep-space scan pulse (beacons, samples & hidden probes) |
| `Tab` | Toggle Chase / Tactical camera view |
| `C` | Open / close Deep-Space Codex (auto-pauses gameplay) |
| `R` | Quick restart current stage |
| `P` / `Esc` | Pause menu / close dialog |

## Development, Build & Tests

```bash
# Install dependencies
npm install

# Start Vite dev server
npm run dev

# Build static production bundle into dist/ (relative base './' for GitHub Pages / static hosting)
npm run build

# Preview production build locally
npm run preview

# Run Node native unit tests (orbits, flight physics, 8-stage campaign & save persistence)
npm test
```

## Architecture

- `src/main.js` — Application state machine, keyboard bindings, visibility pause, and main `requestAnimationFrame` loop.
- `src/core/` — Deterministic math/FBM noise (`math.js`), NASA/ESA 24-entry Codex catalog (`codexData.js`), and safe `localStorage` persistence (`save.js`).
- `src/game/` — Keplerian 3D orbits (`orbits.js`), 8 campaign stages (`levels.js`), softened-gravity flight physics (`physics.js`), and multi-phase session engine (`gameSession.js`).
- `src/render/` — Three.js scene manager & selective bloom (`sceneManager.js`), procedural texture cache (`textures.js`), custom GLSL shaders (`shaders.js`), 3D solar system & props (`solarObjects.js`), spacecraft mesh (`shipMesh.js`), and zero-allocation GPU particle VFX (`vfx.js`).
- `src/audio/` — Pure Web Audio synthesizer (`soundEngine.js`).
- `src/ui/` & `src/styles/` — Observatory glassmorphism design system (`main.css`), Title/Star Map/Briefing/Result overlays (`menus.js`), minimalist HUD & 2D mini-radar (`hud.js`), and Deep-Space Codex / Settings / Help dialogs (`codexModal.js`).

## Data Sources

Celestial parameters reference [NASA JPL Planetary Physical Parameters](https://ssd.jpl.nasa.gov/planets/phys_par.html) and [NASA JPL Satellite Physical Parameters](https://ssd.jpl.nasa.gov/sats/phys_par/), alongside official NASA / ESA mission archives. Orbital distances, body radii, and time scales are stylized for smooth 3D gameplay.

[MIT](LICENSE) © Miracle-Tang

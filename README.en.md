# SOLARIS · Orbital Odyssey

A 3D Solar System flight game built with **Three.js + Vite**, featuring **12 main missions and 4 EX missions**, a **19-body Observatory**, **Photo Mode**, a **Ship Hangar**, **Best-Run Ghost Trails**, and a **31-entry Deep-Space Codex**. Procedural textures, custom shaders, and synthesized audio work offline.

[Live demo (GitHub Pages)](https://miracle-tang.github.io/solar-system/) · [Offline Single-File (`play.html`)](https://miracle-tang.github.io/solar-system/play.html) · [中文说明](README.md) · [MIT License](LICENSE)

The new Hexagon Relay traces Saturn’s polar storm. Look for finer cloud bands on Jupiter, scan prompts near recoverable pickups and a flight guide that accounts for expiring boosts.

![SOLARIS 3D Solar System Title Screen](screenshots/title.png)

## Highlights

- **Cinematic True-3D Solar System**: Procedural offscreen Canvas textures (albedo, bump, roughness, clouds, night city lights, Ceres Occator bright spots) paired with custom GLSL shaders, WebGL antialiasing, half-resolution `UnrealBloomPass`, and `CinematicFinishShader` post-processing—one-time baked 512px Milky Way nebula cubemap skybox & PMREM IBL environment reflections, boiling granulated Sun with 3D prominence arcs, diffraction-spiked stars, sun-aware Earth cloud deck & day/night city-light terminator, turbulent domain-warped Jupiter with Great Red Spot, Saturn rings with real geometric planet-shadow projection & Cassini Division, feathered volumetric Titan haze & Mercury thermal shadow corridor shaders, tiger-stripe Enceladus, 98°-tilted Uranus, Pluto's Tombaugh Regio heart plain, camera-facing billboard dual ion/dust comet tail ribbons, 3D parallax space dust, and GPU vertex-driven `InstancedMesh` Main Asteroid Belt, Saturn Ring Pebbles, and outer Kuiper Belt.
- **Accessible Arcade-Sim Flight & Signature Stage Mechanics**: Fixed-timestep physics/render interpolation, cinematic launch-dive & cross-sector warp camera transitions, 3D orbital-inclination (`planeY`) aligned navigation with 3D roll banking, 34-segment tapered plasma thruster ribbons, faded warp speed lines, forward retro-brake jets, holographic compass chevron, active inertial braking (`S` / `↓`), softened gravity wells with giant-planet slingshot boosts, 3-bar regenerating ion shields, `Shift` warp dashes, `V` Chase / Tactical camera modes, pooled 3D→2D floating callouts, and UI leave fade / GPU-composited HUD bars—plus Mercury thermal shadow cooling corridors, Jupiter Galilean moon boost chains, Saturn Cassini slipstream lanes, Titan sonar reveal pulses, and dual-sector solar flares.
- **12 Main Solar Sectors (3 Chapters · 36 Stars) + 4 EX Missions**:
  - **Chapter I · Inner Solar System**: `01 Earth–Moon Launch` → `02 Mercury Solar Scorch` → `03 Venus Golden Storm` → `04 Mars Relay Corridor`
  - **Chapter II · Gas Giant Corridor**: `05 Ceres & Asteroid Belt` → `06 Jupiter Gravity Slingshot` → `07 Saturn Ring Waltz` → `08 Titan Haze Descent`
  - **Chapter III · Deep-Space Frontier**: `09 Uranus Tilted Labyrinth` → `10 Neptune Supersonic Gale` → `11 Pluto Heart Frontier` → `12 Parker Corona & Comet Finale`
  - Open the **EX tab** on the Star Map. Completing the campaign unlocks `13 Grand Tour · Heliopause`. Completing Mission 08 unlocks `14 Enceladus · Plume Sampling`, a close-pass sampling and docking run. Completing Mission 06 unlocks `15 Europa · Ice Survey`, a boost-assisted flyby and relay run. Completing Mission 07 opens `16 Saturn · Hexagon Relay`, a six-gate time trial followed by a data transmission. Unlock All opens every mission.
  - The redesigned left-docked Star Map keeps the right viewport open for live 3D planet inspection with a floating telemetry showcase card and chapter/arrow-key navigation.
- **Wallpaper Photo Mode (`H`), Free-Roam Observatory & Ship Hangar**:
  - **Photo / Wallpaper Mode (`H`)**: Drag to orbit, scroll to zoom, and adjust the `28–72°` field of view even when scene time is frozen at `0x`. Scene time can also run at `0.25x` or `1x`. Landscape and portrait PNGs render at 3840×2160 and 2160×3840. Cinema and native framing use up to 3840 pixels on the long edge and 8.3 megapixels. Center the subject or leave space on any of the four sides. Solo mode hides other celestial bodies for a clean portrait. Tap the canvas to restore hidden controls. Frozen scenes redraw only on demand.
  - **Solar Observatory Free Roam**: Warp between all **19 Solar System bodies** and switch to free flight. The `0x / 1x / 10x / 50x` controls change orbital motion while the ship responds at normal speed.
  - **Ship Hangar**: Unlock **4 hull liveries & thruster palettes** (SOLARIS / CASSINI / VOYAGER / PARKER) plus **4 lightweight flight modules** (Scanner / Magnet / Warp / Balanced).
- **Unlockable Deep-Space Codex (31 Entries)**: Complete stages to unlock NASA JPL dossiers for 19 celestial bodies (including dwarf planet Ceres, Enceladus & Titan), and discover 12 hidden historical spacecraft relics (Apollo 11, BepiColombo, Magellan, Ingenuity, Dawn, Juno, Cassini–Huygens, Huygens Lander, Voyager 2, Voyager 1, New Horizons, Parker Solar Probe) by scanning their violet-gold signals with `Space`.
- **Zero-Asset Web Audio & Thermal Hygiene**: Dynamic chapter-specific ambient soundscapes paired with velocity-linked thruster audio, thermal alerts, slipstream chimes, camera shutter clicks, and pentatonic stardust combos. Automatically pauses `requestAnimationFrame` and suspends `AudioContext` when backgrounded, with High (Bloom + Cinematic Finish) / Standard quality presets and full `prefers-reduced-motion` support.

**Performance First (Auto)** is the default and recommended for integrated graphics. In a 1080p window, for example, the 3D buffer starts at 1280×720 and scales down if frame drops persist; this mode also simplifies nebulae, debris, and panel blur. High quality also supports gentle frame-budget DPR fallback (`>= 0.7`), and quality changes take effect immediately even while paused. Across both presets, the one-time baked nebula cubemap skybox, GPU vertex-driven debris belts, half-resolution Bloom, and staggered focus-cluster texture hydration substantially cut CPU/GPU overhead. Wallpaper export renders separately at a display-based resolution. Switch to High Quality in Settings for the full effects. Older saves using the previous high-quality default move to Performance First. Graphics choices made after this update are saved.

**Debris and rings**: Background debris follows spaced orbits driven on the GPU vertex shader. Marked mission hazards follow separate routes, and their meshes fit within their collision bounds. Near Saturn or Uranus, the ring fades along the line of sight to the ship so the hull stays visible.

**Briefings and flight markers**: Briefings pair planetary views with the mission outline, transitioning smoothly into launch via a cinematic dive (respecting `prefers-reduced-motion`). Objectives and hazards appear after launch. When a beacon, gate, or probe is obscured by a celestial body, debris, or another marker, a damped icon with 120ms occlusion hysteresis and a tether points back to the original location without rapid flickering. Scanning, pickups, docking, and gate triggers still use that location.

## Controls

| Key | Action |
| --- | --- |
| `W` / `↑` | Main ion thruster |
| `A` `D` / `←` `→` | Yaw left / right with 3D roll banking |
| `S` / `↓` | Inertial brake (rapid stabilization) |
| `Shift` | One warp dash per press, with a speed burst and brief protection from hazards |
| `Space` | Deep-space scan pulse (beacons, samples & hidden probes) |
| `V` | Toggle Chase / Tactical camera view |
| `H` | Enter / Exit Wallpaper Photo Mode (drag orbit, FOV, PNG export) |
| `C` | Open / close Deep-Space Codex (auto-pauses gameplay) |
| `R` | Quick restart current stage |
| `P` / `Esc` | Pause menu / close dialog |

On touch screens, use the controls along the bottom. To dock, enter the capture ring and hold the brake until your ship matches the ring's movement and the progress bar fills.

The three stars reward completing the mission, meeting its flight time target, and earning its mastery objective. Historical probe discoveries are tracked separately. Earlier stars are kept, and older times and scores are archived on your first finish under the updated flight rules. When replaying a mission, you can show your best-run ghost trail. Longer runs use fewer samples per second and keep both endpoints.

## Quick Play, Build & Tests

### Option 1: Double-Click Offline (`play.html`)

Open [`play.html`](play.html) directly in a browser to play all 16 missions offline.

### Option 2: Local Dev, Build & GitHub Pages

```bash
# Install dependencies
npm install

# Start Vite dev server
npm run dev

# Rebuild standalone offline play.html
npm run build:offline
npm run check:offline

# Build static production bundle into dist/ (relative base './' for GitHub Pages / static hosting)
npm run build

# Preview production build locally
npm run preview

# Run Node unit tests (orbits, flight physics, all 16 missions and codex unlocks)
npm test

# Install Playwright Chromium (optional on macOS with Chrome) and test the production build
npx playwright install chromium
npm run test:e2e
```

The game migrates identifiable mission records on first load and keeps unlocked dossiers and settings. If the previous release skipped records from before Ceres was added, the game restores the missing records from the original browser save when it is still available and keeps existing results. The original save also holds records for redesigned missions and any results whose mission cannot be identified reliably.

> **GitHub Pages Auto-Deploy**: `.github/workflows/deploy-pages.yml` automatically tests, builds `dist/`, and deploys to GitHub Pages on every push to `main` (set `Settings → Pages → Build and deployment → Source` to **GitHub Actions**).

## Architecture

- `src/main.js` — Application state machine, Photo Mode, Observatory Free Roam, ghost playback, visibility pause, and main `requestAnimationFrame` loop.
- `src/core/` — Deterministic math & PRNG (`math.js`), shared formatters & combo scoring (`format.js`), NASA/ESA 31-entry Codex catalog (`codexData.js`), and safe `localStorage` persistence (`save.js` with hangar & ghost records).
- `src/game/` — Keplerian orbits, the 12 main missions and 4 EX missions, flight physics, and the mission session engine.
- `src/render/` — Three.js scene manager with baked cubemap/IBL environment, half-res Bloom & dive/warp camera transitions (`sceneManager.js`), procedural 19-body & hull texture cache (`textures.js`), custom GLSL shaders including baked nebula/IBL, sun-aware Earth clouds, and volumetric Titan haze/Mercury shadow corridors (`shaders.js`), 3D solar system with GPU vertex-driven `InstancedMesh` debris belts & staggered focus-cluster texture hydration (`solarObjects.js`), mission props & ghost trail (`sessionProps.js`), spacecraft mesh with 4 hangar liveries (`shipMesh.js`), and GPU particle/comet/dust VFX (`vfx.js`).
- `src/audio/` — Pure Web Audio synthesizer (`soundEngine.js`) with chapter soundscapes.
- `src/ui/` & `src/styles/` — Observatory glassmorphism design system (`main.css`), Title/left-docked Star Map/Briefing/Result overlays (`menus.js`), minimalist HUD + thermal gauge + mini-radar (`hud.js`), and 31-entry Deep-Space Codex / Hangar / Settings / Help dialogs (`codexModal.js`).

## Data Sources

Celestial parameters reference [NASA JPL Planetary Physical Parameters](https://ssd.jpl.nasa.gov/planets/phys_par.html) and [NASA JPL Satellite Physical Parameters](https://ssd.jpl.nasa.gov/sats/phys_par/), alongside official NASA / ESA mission archives. Orbital distances, body radii, and time scales are stylized for smooth 3D gameplay.

[MIT](LICENSE) © Miracle-Tang

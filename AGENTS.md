# SOLARIS · Orbital Odyssey — AI Maintenance & Architecture Guide

> **Purpose**: Make every future edit fast, accurate, and zero-guesswork ("指哪打哪").
> Read this file first before modifying code. Every subsystem has a clear owner and Single Source of Truth (SSOT).

---

## 1. Quick Routing Table ("I want to change X → open Y")

| What you want to change | Exact file(s) to open |
| --- | --- |
| **A specific stage's objectives, hazards, stardust, spawn, or briefing** | `src/game/levels/chapter1/stage01-earth-moon.js` … `stage04-mars.js`<br/>`src/game/levels/chapter2/stage05-ceres-belt.js` … `stage08-titan.js`<br/>`src/game/levels/chapter3/stage09-uranus.js` … `stage12-parker-halley.js`<br/>`src/game/levels/ex/stage13-heliopause.js` |
| **Chapter titles / level validator / exports** | `src/game/levels/chapters.js`, `src/game/levels/validator.js`, `src/game/levels/index.js` |
| **Ship flight feel, drag, braking, dash, gravity, thermal heat, trajectory preview** | `src/game/physics.js` |
| **Keplerian orbital math & moon hierarchies** | `src/game/orbits.js`, `src/game/session/offsets.js` |
| **Scoring, mastery rules, docking/scan/ghost constants** | `src/game/constants.js` + `src/game/gameSession.js` |
| **Celestial body physical data (19 bodies) & 12 historical probes (31 codex entries)** | `src/core/codexData.js` (SSOT) |
| **Hangar skins (4), ship modules (4), unlock thresholds, stat modifiers, ship colors** | `src/core/hangarData.js` (SSOT) |
| **LocalStorage save, legacy migration, JSON export/import** | `src/core/save.js` |
| **App state machine, keyboard shortcuts, RAF loop, session event dispatch** | `src/main.js` |
| **3D renderer, Bloom/post-processing, camera modes, WebGL context recovery, PNG export** | `src/render/sceneManager.js` |
| **3D planets, moons, rings, GPU instanced asteroid/Kuiper belts, staggered texture loading** | `src/render/solarObjects.js` |
| **Procedural planet/moon/ring/hull/hazard Canvas textures** | `src/render/textures.js` |
| **All custom GLSL shaders (Sun, Earth, planets, rings, atmospheres, trails, shields, finish)** | `src/render/shaders.js` |
| **Mission 3D props (beacons, gates, dock rings, hazards, ghost trail, occlusion)** | `src/render/sessionProps.js`, `src/render/props/markerOcclusion.js`, `src/render/constants.js` |
| **3D spacecraft mesh, wings, twin engine ribbons, 3D compass, trajectory line** | `src/render/shipMesh.js` |
| **Pooled GPU particles, dual comet tails, space dust, camera shake** | `src/render/vfx.js` |
| **Web Audio dynamic chapter pads & synthesized SFX** | `src/audio/soundEngine.js` |
| **In-flight HUD, mini-radar, offscreen pointers, floating callouts, touch controls, toast** | `src/ui/hud.js` + `src/styles/hud.css` |
| **Title screen, Star Map, Briefing, Pause, Victory/Defeat Result** | `src/ui/menus.js` + `src/styles/{title,starmap,briefing,pause-result}.css` |
| **Codex modal, Settings modal, Help modal, Hangar modal** | `src/ui/codexModal.js` + `src/styles/dialogs.css` |
| **Photo / Wallpaper mode overlay (drag, pinch zoom, FOV, 2.39:1 frame)** | `src/ui/photoOverlay.js` + `src/styles/modes.css` |
| **Observatory Free-Roam overlay (19-body strip, orbit speeds, free pilot)** | `src/ui/observatoryOverlay.js` + `src/styles/modes.css` |
| **Design tokens, shared glass/button styles, responsive & reduced-motion rules** | `src/styles/tokens.css`, `src/styles/base.css`, `src/styles/responsive-motion.css` |
| **HTML structure & DOM IDs** | `index.html` |
| **Standalone offline `play.html` bundler** | `scripts/build-offline.mjs` |
| **Unit tests & Playwright E2E tests** | `tests/game.test.mjs`, `tests/browser.e2e.mjs` |

---

## 2. Single Sources of Truth (Do NOT Duplicate)

1. **`src/core/codexData.js`**: All 19 celestial bodies (`BODIES`, `BODIES_BY_ID`, `gravityMass`, `size`, orbital elements) and 12 probes (`PROBES`, `ALL_CODEX`, `CODEX_BY_ID`).
2. **`src/core/hangarData.js`**: All Hangar skins (`HANGAR_SKINS`, `SHIP_SKINS`, `VALID_SKINS`) and modules (`HANGAR_MODULES`, `VALID_MODULES`, `getModuleModifiers`).
3. **`src/game/constants.js`**: `MAX_GHOST_POINTS`, `RADAR_MAX_RANGE`, `SCAN_CONFIG`, `DOCK_CONFIG`, `SCORE_CONFIG`, `MASTERY_RULES`.
4. **`src/render/constants.js`**: `RENDER_PALETTE`, `LANDMARK_LON`, `RING_BOUNDS`, `disposeObject3D`, `createChevronGeometry`, `createIrregularRockGeometry`.
5. **`src/game/levels/index.js`** (re-exported via `src/game/levels.js`): `CHAPTERS`, `LEVELS` (12 stages), `EX_LEVEL` (Stage 13), `getLevelById`, `validateLevel`.

---

## 3. Hard Architectural Invariants & Pitfalls

- **Offline Bundle (`play.html`) Sync**: Whenever you modify anything under `index.html` or `src/`, you MUST run `npm run build:offline` and verify with `npm run check:offline`. CI enforces `npm run check:offline`.
- **CSS Bundling**: `src/styles/main.css` is an `@import` manifest. Both Vite and `scripts/build-offline.mjs` (`esbuild.build({ bundle: true })`) resolve `@import`s automatically. Keep `@media` overrides *after* base rules in the same domain stylesheet (or in `responsive-motion.css`).
- **GLSL ES Portability (Safari/Metal/Mobile)**: NEVER call `pow(x, y)` where `x` can be `<= 0.0`. Use `x * x` for squaring and `pow(max(x, 1e-4), y)` for fractional exponents. Include `#include <tonemapping_fragment>` and `#include <colorspace_fragment>` in custom shaders so Standard and High quality modes match.
- **Zero Per-Frame GPU Allocations**: Pre-allocate `BufferAttribute` arrays (`position`, `lineDistance`, etc.) and update `.needsUpdate = true` in place. Never call `line.computeLineDistances()` every frame.
- **Overlay & Top-Layer Visibility**: `#toast` uses `popover="manual"` so it renders above native `<dialog>.showModal()` Top-Layer backdrops. When returning from Photo Mode to Pause/Playing, always keep `hud.setVisible(...)` consistent with `appState`.
- **Save Compatibility**: Never break existing `solaris-odyssey-save-v2` or `solaris-odyssey-save-v1` migration. Keep `EX_LEVEL.saveId = 'heliopause-ex'` and all stage `saveId` values immutable.

---

## 4. Standard Verification Commands

```bash
npm test                 # Fast Node unit & campaign regression suite (~1.5s)
npm run build            # Vite production bundle -> dist/
npm run build:offline    # Regenerate standalone single-file play.html
npm run check:offline    # Verify play.html matches src/ + index.html
npm run test:e2e         # Full Playwright Chromium end-to-end suite
```

Historical audit and planning documents are archived under `docs/archive/`.

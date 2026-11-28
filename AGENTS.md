# SOLARIS · Orbital Odyssey — AI Maintenance & Architecture Guide

> **Purpose**: Make every future edit fast, accurate, and zero-guesswork ("指哪打哪").
> Read this file first, and check the auto-generated symbol map in `docs/ai/CODE_INDEX.md` before grepping across `src/`.

---

## 1. Quick Routing Table ("I want to change X → open Y")

| What you want to change | Exact file(s) to open |
| --- | --- |
| **A specific stage's objectives, hazards, stardust, spawn, or briefing** | `src/game/levels/chapter1/stage01-earth-moon.js` … `stage04-mars.js`<br/>`src/game/levels/chapter2/stage05-ceres-belt.js` … `stage08-titan.js`<br/>`src/game/levels/chapter3/stage09-uranus.js` … `stage12-parker-halley.js`<br/>`src/game/levels/ex/stage13-heliopause.js` |
| **Chapter metadata, level builders, validator, campaign exports** | `src/game/levels/{chapters,builders,validator,index}.js` (re-exported by `src/game/levels.js`) |
| **Ship flight feel, drag, braking, dash, gravity, thermal heat, trajectory preview** | `src/game/physics.js` |
| **Keplerian orbital math & relative offset anchoring** | `src/game/orbits.js`, `src/game/session/offsets.js` |
| **Session loop, hazard updaters, objective step handlers, HUD snapshots, scoring** | `src/game/constants.js`, `src/game/gameSession.js`, `src/game/session/{entities,objectives,snapshot}.js` |
| **Celestial bodies (19) & historical probes (12) codex data** | `src/core/codex/{primaryBodies,moons,probes}.js` (aggregated by `src/core/codexData.js`) |
| **Hangar skins (4), ship modules (4), unlock thresholds, stat modifiers** | `src/core/hangarData.js` (SSOT) |
| **LocalStorage save, legacy migration, JSON export/import** | `src/core/save.js` |
| **App state machine, RAF loop, input, session feedback, Photo/Observatory modes** | `src/main.js`, `src/app/{inputController,sessionFeedback,modesController,download}.js` |
| **3D renderer, Bloom, camera modes, WebGL recovery, PNG export** | `src/render/sceneManager.js` |
| **3D planets, moons, rings, shader/atmo/briefing configs, GPU debris belts** | `src/render/solarObjects.js`, `src/render/solar/{bodyVisuals,debrisBelts}.js` |
| **Procedural planet/moon/ring/hull/hazard Canvas textures** | `src/render/textures/{noise,terrestrial,gasGiants,moons,misc,index}.js` (barrel: `src/render/textures.js`) |
| **Custom GLSL shaders (Sun, Earth, planets, rings, atmospheres, trails, shields)** | `src/render/shaders/{common,skyAndSun,planets,effects,particlesAndPost,index}.js` (barrel: `src/render/shaders.js`) |
| **Mission 3D props (objectives, hazards, probe relic, ghost trail, occlusion)** | `src/render/sessionProps.js`, `src/render/props/{objectiveMeshes,hazardMeshes,probeMesh,markerOcclusion}.js`, `src/render/constants.js` |
| **3D spacecraft mesh, wings, twin engine ribbons, 3D compass, trajectory line** | `src/render/shipMesh.js` |
| **Pooled GPU particles, dual comet tails, space dust, camera shake** | `src/render/vfx.js`, `src/render/vfx/{cometTail,bursts}.js` |
| **Web Audio dynamic chapter pads & synthesized SFX** | `src/audio/soundEngine.js` |
| **In-flight HUD, mini-radar, world pointers/callouts, banners/toast, touch** | `src/ui/hud.js`, `src/ui/hud/{miniRadar,worldOverlays,notifications}.js` + `src/styles/hud.css` |
| **Title screen, Star Map, Briefing, Pause, Victory/Defeat Result** | `src/ui/menus.js`, `src/ui/menus/{helpers,starMap,missionScreens}.js`, `src/ui/overlayTransition.js` + `src/styles/{title,starmap,briefing,pause-result}.css` |
| **Codex, Settings, Hangar, Help native `<dialog>` modals** | `src/ui/codexModal.js`, `src/ui/dialogs/{dialogBase,codexDialog,settingsDialog,hangarDialog}.js` + `src/styles/dialogs.css` |
| **Photo / Wallpaper & Observatory Free-Roam overlays** | `src/ui/photoOverlay.js`, `src/ui/observatoryOverlay.js` + `src/styles/modes.css` |
| **Design tokens, shared glass/button styles, responsive & reduced-motion** | `src/styles/tokens.css`, `src/styles/base.css`, `src/styles/responsive-motion.css` |
| **HTML structure, offline bundler, AI index generator** | `index.html`, `scripts/build-offline.mjs`, `scripts/gen-ai-index.mjs` |
| **Unit, architecture contract, and Playwright E2E tests** | `tests/unit/*.test.mjs`, `tests/architecture.test.mjs`, `tests/browser.e2e.mjs` (compat aggregator: `tests/game.test.mjs`) |

---

## 2. Single Sources of Truth (Do NOT Duplicate)

1. **`src/core/codexData.js`**: `BODIES`, `PROBES`, `ALL_CODEX`, `BODIES_BY_ID`, `CODEX_BY_ID` (authored in `src/core/codex/`).
2. **`src/core/hangarData.js`**: `HANGAR_SKINS`, `SHIP_SKINS`, `VALID_SKINS`, `HANGAR_MODULES`, `VALID_MODULES`, `getModuleModifiers`.
3. **`src/game/constants.js`**: `MAX_GHOST_POINTS`, `GHOST_SAMPLE_INTERVAL_SEC`, `RADAR_MAX_RANGE`, `SCAN_CONFIG`, `STARDUST_CONFIG`, `DOCK_CONFIG`, `SCORE_CONFIG`, `VALID_OBJECTIVE_KINDS`, `VALID_HAZARD_TYPES`, `MASTERY_RULES`, `getMasteryRule`.
4. **`src/render/constants.js`**: `RENDER_PALETTE`, `LANDMARK_LON`, `RING_BOUNDS`, `disposeObject3D`, `createIrregularRockGeometry`.
5. **`src/game/levels/index.js`** (re-exported via `src/game/levels.js`): `CHAPTERS`, `CHAPTERS_BY_ID`, `LEVELS`, `EX_LEVEL`, `EX_LEVELS`, `ALL_LEVELS`, `getLevelById`, `validateLevel`, `validateCampaign`, plus builders (`stardustLine`, `stardustArc`, `orbitHazard`, `scanObjective`, `gateSequence`).

---

## 3. Common Change Recipes

- **Add a new campaign/EX stage**: Create `src/game/levels/chapterX/stageNN-*.js` (see `docs/ai/LEVEL_SCHEMA.md` and use `builders.js`) → register it in `src/game/levels/index.js` (and `chapters.js` if adding a new chapter) → run `npm test` (validates full schema, safe spawn, marker clearance, and baseline completion).
- **Add a new celestial body or moon**: Add data in `src/core/codex/primaryBodies.js` or `moons.js` → add texture generator entry in `src/render/textures/` (`BODY_TEXTURE_GENERATORS`) → optionally add shader/atmosphere/briefing preset in `src/render/solar/bodyVisuals.js`.
- **Add a new objective kind or hazard type**: Add to `VALID_OBJECTIVE_KINDS` / `VALID_HAZARD_TYPES` in `src/game/constants.js` → add gameplay updater/handler in `src/game/session/entities.js` or `objectives.js` → add 3D mesh builder & syncer in `src/render/props/objectiveMeshes.js` or `hazardMeshes.js`.
- **Add a Hangar skin or ship module**: Add one entry to `HANGAR_SKINS` or `HANGAR_MODULES` in `src/core/hangarData.js` (UI, save validation, ship colors, and physics modifiers read directly from it).

---

## 4. Hard Architectural Invariants & AI Guardrails

- **AI Reference Docs**: Consult `docs/ai/CODE_INDEX.md` (auto-generated file/export map), `docs/ai/LEVEL_SCHEMA.md` (stage contract), and `docs/ai/EVENTS_AND_DOM.md` (event bus + DOM ownership).
- **Layer Boundaries (enforced by `tests/architecture.test.mjs`)**: `src/core/*` and `src/game/*` MUST NEVER import `three`, `document`, `window`, `src/render/*`, or `src/ui/*`. `src/ui/*` MUST NEVER import `three` or `src/render/*`.
- **Module Size & Clean SSOT**: Aim for 200–450 lines per module (~500 lines soft cap for new code). Never leave dead exports in `src/game/constants.js` or `src/render/constants.js` (`tests/architecture.test.mjs` enforces zero dead SSOT exports).
- **Offline Bundle & AI Index Sync**: Whenever you modify `index.html` or `src/`, run `npm run build:offline` and verify with `npm run check:offline`. When files/exports change, run `npm run gen:index` and verify with `npm run check:index`.
- **CSS Bundling**: `src/styles/main.css` is an `@import` manifest resolved by both Vite and `scripts/build-offline.mjs`. Keep `@media` overrides *after* base rules in the same stylesheet (or in `responsive-motion.css`).
- **GLSL ES Portability (Safari/Metal/Mobile)**: NEVER call `pow(x, y)` where `x` can be `<= 0.0` (use `x * x` or `pow(max(x, 1e-4), y)`). Include `COLORSPACE_FOOTER_GLSL` (`#include <tonemapping_fragment>` + `#include <colorspace_fragment>`) in custom shaders.
- **Zero Per-Frame GPU Allocations**: Pre-allocate `BufferAttribute` arrays and update `.needsUpdate = true` in place; never call `line.computeLineDistances()` every frame.
- **Overlay & Save Compatibility**: `#toast` uses `popover="manual"` above `<dialog>.showModal()`. Never break `solaris-odyssey-save-v2`/`v1` migration or mutate existing stage `saveId` values.

---

## 5. Standard Verification Commands

```bash
npm test                 # Unit suites (tests/unit/*.test.mjs) + architecture guard (~1.5s)
npm run gen:index        # Regenerate docs/ai/CODE_INDEX.md
npm run check:index      # Verify docs/ai/CODE_INDEX.md matches src/
npm run build            # Vite production bundle -> dist/
npm run build:offline    # Regenerate standalone single-file play.html
npm run check:offline    # Verify play.html matches src/ + index.html
npm run test:e2e         # Full Playwright Chromium end-to-end suite
```

Historical audit and planning documents are archived under `docs/archive/`.

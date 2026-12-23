# SOLARIS · Auto-Generated Code & Content Index

> **DO NOT EDIT MANUALLY.** Regenerate via `npm run gen:index` and verify with `npm run check:index`.

## 1. Content Registry Snapshot

- **Chapters (3)**: 1 (I · 内太阳系), 2 (II · 气态巨星), 3 (III · 深空终章)
- **Campaign Stages**: 12 main + 4 EX (max stars = 36)
- **Celestial Bodies (19)**: `sun`, `mercury`, `venus`, `earth`, `mars`, `ceres`, `jupiter`, `saturn`, `uranus`, `neptune`, `pluto`, `comet`, `moon`, `io`, `europa`, `ganymede`, `callisto`, `enceladus`, `titan`
- **Historical Probes (12)**: `apollo11`, `bepicolombo`, `magellan`, `ingenuity`, `dawn`, `juno`, `cassini`, `huygens`, `voyager2`, `voyager1`, `newhorizons`, `parker`
- **Hangar Skins (4)**: `solaris`, `cassini`, `voyager`, `parker`
- **Hangar Modules (4)**: `balanced`, `scanner`, `magnet`, `warp`
- **Objective Kinds (7)**: `scan`, `dock`, `gate`, `boost`, `collect_stardust`, `pickup_cell`, `collect_crystal`
- **Hazard Types (8)**: `wind`, `heatwave`, `plume`, `solar_flare`, `slipstream`, `rock`, `asteroid`, `ice_shard`
- **Mastery Rules (9)**: `no-damage`, `dock`, `tangent`, `clean-dock`, `cool-run`, `ring-flow`, `gate-chain`, `energy-reserve`, `grand-slingshot`

## 2. Stage Roster

| Code | `saveId` | Chapter | Focus Body | Hidden Probe | Mastery | Target Time |
| --- | --- | --- | --- | --- | --- | --- |
| 01 | `earth-moon` | Ch.1 | `earth` | `apollo11` | `dock` | 65s |
| 02 | `mercury` | Ch.1 | `mercury` | `bepicolombo` | `cool-run` | 45s |
| 03 | `venus` | Ch.1 | `venus` | `magellan` | `no-damage` | 70s |
| 04 | `mars` | Ch.1 | `mars` | `ingenuity` | `no-damage` | 72s |
| 05 | `asteroid-belt` | Ch.2 | `ceres` | `dawn` | `no-damage` | 78s |
| 06 | `jupiter` | Ch.2 | `jupiter` | `juno` | `tangent` | 82s |
| 07 | `saturn` | Ch.2 | `saturn` | `cassini` | `ring-flow` | 80s |
| 08 | `titan` | Ch.2 | `titan` | `huygens` | `clean-dock` | 84s |
| 09 | `uranus` | Ch.3 | `uranus` | `voyager2` | `gate-chain` | 80s |
| 10 | `neptune` | Ch.3 | `neptune` | `voyager1` | `energy-reserve` | 85s |
| 11 | `pluto` | Ch.3 | `pluto` | `newhorizons` | `dock` | 84s |
| 12 | `comet-finale` | Ch.3 | `comet` | `parker` | `no-damage` | 90s |
| EX 01 | `heliopause-ex` | Ch.3 | `neptune` | — | `grand-slingshot` | 120s |
| 14 | `enceladus-plume` | Ch.2 | `enceladus` | — | `clean-dock` | 38s |
| 15 | `europa-ice-survey` | Ch.2 | `europa` | — | `tangent` | 45s |
| 16 | `saturn-hexagon` | Ch.2 | `saturn` | — | `gate-chain` | 36s |

## 3. Source Module Inventory (`src/`)

| File | Lines | Key Exports |
| --- | ---: | --- |
| `src/app/download.js` | 45 | `downloadJsonFile`, `downloadDataUrl` |
| `src/app/inputController.js` | 248 | `createInputController` |
| `src/app/modesController.js` | 269 | `createModesController` |
| `src/app/sessionFeedback.js` | 293 | `createSessionFeedback` |
| `src/audio/soundEngine.js` | 651 | `createSoundEngine` |
| `src/core/codex/moons.js` | 244 | `MOONS` |
| `src/core/codex/primaryBodies.js` | 418 | `PRIMARY_BODIES` |
| `src/core/codex/probes.js` | 181 | `PROBES` |
| `src/core/codexData.js` | 11 | `BODIES`, `ALL_CODEX`, `BODIES_BY_ID`, `CODEX_BY_ID`, `PRIMARY_BODIES`, `MOONS`, `PROBES` |
| `src/core/format.js` | 46 | `formatTime`, `formatHudTimer`, `formatShortTime`, `formatScore`, `getOrbModifierClass`, `computeStardustPoints` |
| `src/core/hangarData.js` | 124 | `HANGAR_SKINS`, `HANGAR_MODULES`, `VALID_SKINS`, `VALID_MODULES`, `SHIP_SKINS`, `getModuleModifiers` |
| `src/core/math.js` | 34 | `TAU`, `clamp`, `lerp`, `damp`, `mod`, `angleDiff`, `mulberry32` |
| `src/core/playtest.js` | 93 | `createPlaytestRecorder` |
| `src/core/save.js` | 424 | `SAVE_KEY`, `FLIGHT_RULESET_VERSION`, `getFlightRuleset`, `DEFAULT_SETTINGS`, `DEFAULT_HANGAR`, `getLevelRecord`, `loadSave`, `writeSave` (+5) |
| `src/game/constants.js` | 167 | `MAX_GHOST_POINTS`, `GHOST_SAMPLE_INTERVAL_SEC`, `RADAR_MAX_RANGE`, `VALID_OBJECTIVE_KINDS`, `VALID_HAZARD_TYPES`, `STARDUST_CONFIG`, `SCAN_CONFIG`, `BOOST_CONFIG` (+5) |
| `src/game/gameSession.js` | 682 | `createGameSession`, `RADAR_MAX_RANGE` |
| `src/game/levels/builders.js` | 89 | `stardustLine`, `stardustArc`, `orbitHazard`, `scanObjective`, `gateSequence` |
| `src/game/levels/chapter1/stage01-earth-moon.js` | 107 | `STAGE_01_EARTH_MOON` |
| `src/game/levels/chapter1/stage02-mercury.js` | 119 | `STAGE_02_MERCURY` |
| `src/game/levels/chapter1/stage03-venus.js` | 154 | `STAGE_03_VENUS` |
| `src/game/levels/chapter1/stage04-mars.js` | 133 | `STAGE_04_MARS` |
| `src/game/levels/chapter2/stage05-ceres-belt.js` | 174 | `STAGE_05_CERES_BELT` |
| `src/game/levels/chapter2/stage06-jupiter.js` | 126 | `STAGE_06_JUPITER` |
| `src/game/levels/chapter2/stage07-saturn.js` | 186 | `STAGE_07_SATURN` |
| `src/game/levels/chapter2/stage08-titan.js` | 157 | `STAGE_08_TITAN` |
| `src/game/levels/chapter3/stage09-uranus.js` | 154 | `STAGE_09_URANUS` |
| `src/game/levels/chapter3/stage10-neptune.js` | 154 | `STAGE_10_NEPTUNE` |
| `src/game/levels/chapter3/stage11-pluto.js` | 136 | `STAGE_11_PLUTO` |
| `src/game/levels/chapter3/stage12-parker-halley.js` | 174 | `STAGE_12_PARKER_HALLEY` |
| `src/game/levels/chapters.js` | 13 | `CHAPTERS`, `CHAPTERS_BY_ID` |
| `src/game/levels/ex/stage13-heliopause.js` | 129 | `EX_LEVEL` |
| `src/game/levels/ex/stage14-enceladus.js` | 74 | `STAGE_14_ENCELADUS` |
| `src/game/levels/ex/stage15-europa.js` | 82 | `STAGE_15_EUROPA` |
| `src/game/levels/ex/stage16-saturn-hexagon.js` | 55 | `STAGE_16_HEXAGON` |
| `src/game/levels/index.js` | 45 | `LEVELS`, `EX_LEVELS`, `ALL_LEVELS`, `getLevelById`, `CHAPTERS`, `CHAPTERS_BY_ID`, `validateLevel`, `validateCampaign` (+6) |
| `src/game/levels/validator.js` | 196 | `validateLevel`, `validateCampaign` |
| `src/game/levels.js` | 18 | `CHAPTERS`, `CHAPTERS_BY_ID`, `LEVELS`, `EX_LEVEL`, `EX_LEVELS`, `ALL_LEVELS`, `getLevelById`, `validateLevel` (+6) |
| `src/game/orbits.js` | 100 | `ORBIT_YEARS_PER_SEC`, `solveKepler`, `writeBodyPosition3D`, `getBodyPosition3D`, `getOrbitPoints3D` |
| `src/game/physics.js` | 660 | `SHIP_CONFIG`, `getBodyGravityMass`, `createShipState`, `computeGravityAt`, `stepShipPhysics`, `computeTrajectoryPreview` |
| `src/game/session/entities.js` | 282 | `buildPhaseObjectives`, `buildStardust`, `buildHazards`, `buildProbe`, `HAZARD_UPDATERS`, `updateDynamicEntities` |
| `src/game/session/objectives.js` | 349 | `getDockRelativeSpeed`, `findWarningHazard`, `stepStardustCollection`, `canScanPickup`, `getBoostApproach`, `OBJECTIVE_STEP_HANDLERS`, `stepObjectives`, `performScanPulse` |
| `src/game/session/offsets.js` | 112 | `computeWorldBodies`, `updateWorldBodiesInPlace`, `getRadialTangentBasis`, `resolveOffset` |
| `src/game/session/snapshot.js` | 312 | `buildHudSnapshot` |
| `src/main.js` | 771 | _(entry/side-effect)_ |
| `src/render/constants.js` | 89 | `RENDER_PALETTE`, `LANDMARK_LON`, `RING_BOUNDS`, `disposeObject3D`, `createIrregularRockGeometry` |
| `src/render/hangarPreview.js` | 99 | `createHangarPreview` |
| `src/render/props/hazardMeshes.js` | 341 | `HAZARD_MESH_BUILDERS`, `buildHazardMesh`, `HAZARD_MESH_SYNCERS`, `syncHazardMesh` |
| `src/render/props/markerOcclusion.js` | 139 | `findClearMarker`, `getMarkerRadius`, `placeMissionMarker` |
| `src/render/props/objectiveMeshes.js` | 381 | `OBJECTIVE_MESH_BUILDERS`, `buildObjectiveMesh`, `OBJECTIVE_MESH_SYNCERS`, `syncObjectiveMesh` |
| `src/render/props/probeMesh.js` | 156 | `buildProbeMesh`, `syncProbeMesh` |
| `src/render/sceneManager.js` | 1053 | `createFrameBudget`, `getWallpaperFrame`, `getWallpaperProjection`, `projectViewPoint`, `createSceneManager` |
| `src/render/sessionProps.js` | 331 | `createSessionPropsManager`, `findClearMarker`, `createIrregularRockGeometry` |
| `src/render/shaders/common.js` | 66 | `SIMPLEX_3D_GLSL`, `COLORSPACE_FOOTER_GLSL` |
| `src/render/shaders/effects.js` | 377 | `createTitanHazeMaterial`, `createShadowCorridorMaterial`, `createCometTailMaterial`, `createHologramBeamMaterial`, `createThrusterFlameMaterial`, `createPulseRingMaterial`, `createShieldMaterial` |
| `src/render/shaders/index.js` | 29 | `SIMPLEX_3D_GLSL`, `COLORSPACE_FOOTER_GLSL`, `createNebulaSkyMaterial`, `bakeNebulaEnvironment`, `createSunMaterial`, `createProminenceMaterial`, `createEarthMaterial`, `createEarthCloudMaterial` (+13) |
| `src/render/shaders/particlesAndPost.js` | 168 | `createStarfieldMaterial`, `createParticlePointMaterial`, `CinematicFinishShader` |
| `src/render/shaders/planets.js` | 528 | `createEarthMaterial`, `createEarthCloudMaterial`, `createPlanetMaterial`, `createPlanetaryRingMaterial`, `createAtmosphereMaterial` |
| `src/render/shaders/skyAndSun.js` | 260 | `createNebulaSkyMaterial`, `bakeNebulaEnvironment`, `createSunMaterial`, `createProminenceMaterial` |
| `src/render/shaders.js` | 3 | _(entry/side-effect)_ |
| `src/render/shipMesh.js` | 794 | `createShipMesh`, `SHIP_SKINS` |
| `src/render/solar/bodyVisuals.js` | 127 | `EAGER_TEXTURE_BODIES`, `PLANET_SHADER_CONFIGS`, `ATMO_CONFIGS`, `BRIEFING_CAMERA_PRESETS` |
| `src/render/solar/debrisBelts.js` | 221 | `createGpuDebrisMaterial`, `createDebrisOrbits`, `createGpuDebrisBelt`, `createSaturnPebblesBelt`, `createMainAsteroidBelt`, `createKuiperBelt` |
| `src/render/solarObjects.js` | 738 | `createSolarSystem`, `createDebrisOrbits` |
| `src/render/textures/gasGiants.js` | 431 | `generateJupiterTextures`, `generateSaturnTextures`, `generateUranusTextures`, `generateNeptuneTextures` |
| `src/render/textures/index.js` | 115 | `BODY_TEXTURE_GENERATORS`, `getBodyTextures`, `disposeAllCachedTextures`, `getRadialGlowTexture`, `getShipHullTexture`, `getHazardSurfaceTexture` |
| `src/render/textures/misc.js` | 127 | `getRadialGlowTexture`, `getShipHullTexture`, `getHazardSurfaceTexture`, `disposeMiscTextures` |
| `src/render/textures/moons.js` | 345 | `generateIoTextures`, `generateEuropaTextures`, `generateGanymedeTextures`, `generateTitanTextures`, `generateEnceladusTextures` |
| `src/render/textures/noise.js` | 196 | `getLonTrig`, `filterRowCraters`, `noise3D`, `fbm3D`, `ridged3D`, `createCanvas`, `toTexture`, `mixRGBTo` (+5) |
| `src/render/textures/terrestrial.js` | 470 | `generateEarthTextures`, `generateCrateredBodyTextures`, `generateVenusTextures`, `generatePlutoTextures`, `generateCometTextures` |
| `src/render/textures.js` | 10 | `BODY_TEXTURE_GENERATORS`, `getBodyTextures`, `getRadialGlowTexture`, `getShipHullTexture`, `getHazardSurfaceTexture`, `disposeAllCachedTextures` |
| `src/render/vfx/bursts.js` | 185 | `VFX_EMITTERS` |
| `src/render/vfx/cometTail.js` | 297 | `createCometTailVfx` |
| `src/render/vfx/particleSlots.js` | 41 | `createParticleSlots` |
| `src/render/vfx.js` | 451 | `createVfxSystem` |
| `src/ui/codexModal.js` | 55 | `createCodexAndModals` |
| `src/ui/dialogs/codexDialog.js` | 406 | `createCodexDialog` |
| `src/ui/dialogs/dialogBase.js` | 89 | `safeOpenDialog`, `safeCloseDialog`, `closeTopLayer`, `wireDialogChrome` |
| `src/ui/dialogs/hangarDialog.js` | 158 | `createHangarDialog` |
| `src/ui/dialogs/settingsDialog.js` | 167 | `createSettingsDialog` |
| `src/ui/hud/miniRadar.js` | 224 | `createMiniRadar` |
| `src/ui/hud/notifications.js` | 184 | `createHudNotifications` |
| `src/ui/hud/worldOverlays.js` | 346 | `createWorldOverlays` |
| `src/ui/hud.js` | 716 | `createHud` |
| `src/ui/menus/helpers.js` | 55 | `getBodyColors`, `renderDifficultyStars`, `getStageNumStr`, `getLevelChapter`, `getLevelRegion`, `getFocusBodyId`, `getLevelPrerequisites`, `getContinueLevel` |
| `src/ui/menus/missionScreens.js` | 353 | `createMissionScreens` |
| `src/ui/menus/starMap.js` | 351 | `createStarMapView` |
| `src/ui/menus.js` | 231 | `createMenus` |
| `src/ui/observatoryOverlay.js` | 122 | `createObservatoryOverlay` |
| `src/ui/overlayTransition.js` | 36 | `setOverlayVisible` |
| `src/ui/photoOverlay.js` | 242 | `createPhotoOverlay` |

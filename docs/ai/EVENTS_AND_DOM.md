# SOLARIS · Runtime Events & DOM Contract Map

> Quick reference for AI maintenance across `gameSession` → `app/main` → `audio / vfx / hud / menus`.

## 1. Session Event Bus (`createGameSession(..., { onEvent })`)

| Event Type | Triggered By | Key Payload Fields | Primary Consumers |
| --- | --- | --- | --- |
| `phase_start` | Mission start / phase advance | `phaseIndex`, `totalPhases`, `title`, `subtitle` | HUD phase banner, playtest |
| `phase_complete` | All phase objectives complete | `phaseIndex`, `totalPhases`, `title`, `bonus`, `x`, `z` | Sound, VFX, world callout, Toast |
| `objective_complete` | Any objective completed | `id`, `kind`, `label`, `x`, `z` | Sound (dock/gate), VFX, callout, Toast |
| `lock_ready` | Ship enters scan range | `id`, `label`, `isProbe`, `x`, `z` | Sound lock tick, violet callout (probe) |
| `dock_tick` | Steady hold inside dock ring | `id`, `progress`, `x`, `z` | Sound dock pitch tick |
| `scan` | `Space` pulse fired | `x`, `z`, `radius`, `hits`, `foundEgg`, `probeId`, `missedTarget` | Sound (scan/sonar), VFX, range feedback |
| `pickup` | Stardust / cell / crystal collected | `kind`, `id`, `x`, `z`, `combo`, `score` | Sound pentatonic pitch, VFX, callout |
| `probe_found` | Hidden probe scanned | `id`, `probeId`, `name`, `x`, `z`, `bonus` | VFX, callout, Save codex unlock, Toast |
| `dash` | Warp dash triggered | `x`, `z`, `angle` | Sound dash, VFX speed lines |
| `dash_denied` | Dash pressed without energy | `energy`, `needed`, `x`, `z` | Sound denied, HUD energy flash |
| `dash_deflect` | Dash shatters/deflects rock | `x`, `z` | Sound deflect, VFX, callout |
| `bounce` | Planet atmosphere soft bounce | `x`, `z`, `bodyId` | Sound bounce, VFX, callout |
| `boost` | Boost ring entered | `id`, `x`, `z`, `precision` | Sound slingshot, VFX, callout, Toast |
| `slingshot` | Natural planet slingshot | `x`, `z`, `bodyName` | Sound slingshot, VFX, callout, Toast |
| `galilean_boost` | Stage 06 moon scan chain | `x`, `z` | Sound slingshot, VFX, callout |
| `slipstream_tick` | Riding Saturn ring stream | `step` | Sound slipstream chime |
| `thermal_warn` | Mercury heat ≥ 75% | `heat`, `x`, `z` | Sound thermal warn, Toast |
| `thermal_overload` | Heat reaches 100% | `x`, `z` | Toast (paired with `damage`) |
| `hazard_warning` | Approaching charging hazard | `type`, `anchorBodyId` | Sound warning, Toast |
| `damage` | Shield hit | `x`, `z`, `source`, `shield` | Sound damage, VFX, HUD vignette flash |
| `shield_regen` | Shield auto-regenerated | `x`, `z`, `shield` | Sound regen, VFX, callout, Toast |
| `victory` | Final phase finished | `stars`, `elapsedSec`, `score`, `mastery`, `unlockIds`, `ghostPoints` | Save record, Sound, VFX, Result screen |
| `failed` | Shields reached 0 | `failureSource`, `failurePhase`, `score`, `unlockIds` | Sound fail, Result screen |

## 2. `index.html` DOM Ownership Map

| Screen / Region | Container ID | Owning Module |
| --- | --- | --- |
| 3D Canvas & Fallback | `#stage`, `#webglFallback` | `src/main.js`, `src/render/sceneManager.js` |
| Title Screen | `#titleScreen` | `src/ui/menus.js` |
| Star Map Select | `#mapScreen`, `#mapChapterTabs`, `#mapLevelGrid` (shared by campaign chapters and the EX tab) | `src/ui/menus/starMap.js`, `src/ui/menus.js` |
| Mission Briefing | `#briefingScreen`, `#briefingPhases` | `src/ui/menus/missionScreens.js`, `src/ui/menus.js` |
| Pause & Result Modals | `#pauseScreen`, `#resultScreen` | `src/ui/menus/missionScreens.js`, `src/ui/menus.js` |
| In-Flight HUD & Touch | `#hud`, `#damageVignette`, `#touchControls` | `src/ui/hud.js` |
| Mini-Radar | `#hudRadar` | `src/ui/hud/miniRadar.js` |
| World Pointers & Callouts | `#targetPointers`, `#floatingCallouts` | `src/ui/hud/worldOverlays.js` |
| Phase Banner & Toast | `#phaseBanner`, `#toast` | `src/ui/hud/notifications.js` |
| Codex / Settings / Hangar / Help | `#codexDialog`, `#settingsDialog`, `#hangarDialog`, `#helpDialog` | `src/ui/codexModal.js`, `src/ui/dialogs/{dialogBase,codexDialog,settingsDialog,hangarDialog}.js` |
| Hangar Ship Preview | `#hangarPreviewCanvas` | `src/ui/dialogs/hangarDialog.js`, `src/render/hangarPreview.js` via `src/main.js` |
| Wallpaper Photo Mode | `#photoScreen`, `#photoFrame`, `#photoToolbar` | `src/ui/photoOverlay.js`, `src/app/modesController.js` |
| Observatory Free Roam | `#observatoryScreen`, `#observatoryBodyStrip` | `src/ui/observatoryOverlay.js`, `src/app/modesController.js` |

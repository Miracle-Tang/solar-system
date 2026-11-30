# SOLARIS · Level Authoring Schema & Playbook

> Read this document whenever creating or tuning a stage under `src/game/levels/`.
> Every stage is validated automatically by `src/game/levels/validator.js` and `tests/architecture.test.mjs`.

## 1. Top-Level Stage Fields

| Field | Required | Type | Notes |
| --- | :---: | --- | --- |
| `id` | Yes | integer | Unique positive integer (`1..N`). |
| `saveId` | Yes | string | **Immutable** storage key (never rename after release). |
| `code` | Yes | string | Display badge (`'01'`, `'12'`, `'EX'`). |
| `chapter` | Yes | integer | Must exist in `CHAPTERS` (`src/game/levels/chapters.js`). |
| `chapterName` | Yes | string | Display label shown in stage cards. |
| `name` / `en` / `region` | Yes | string | Chinese title, English subtitle, orbital region text. |
| `difficulty` | Yes | 1..5 | Star count shown in briefing. |
| `focusBodyId` | Yes | bodyId | Must exist in `BODIES_BY_ID`; drives preview camera & ghost anchor. |
| `accentColor` | Yes | hex | CSS accent for card & glow. |
| `recommendedTimeSec` | Yes | number | Efficiency star target (seconds). |
| `requiresLevelId` | No | integer | EX mission prerequisite. Omit to require completion of the entire main campaign. |
| `flightRuleset` | No | integer | Override the default record version when revising an existing mission route. |
| `startSimTimeSec` | No | number | Initial solar orbital timestamp (`0` default) for scenic alignment. |
| `mastery` | No | key | Key from `MASTERY_RULES` in `src/game/constants.js` (default `'no-damage'`). |
| `noDamage` | No | boolean | `true` for tutorial / damage-free stage (e.g. Stage 01). |
| `energyDrainPerSec` | No | number | Passive cold-sector warp energy drain (e.g. Neptune/Pluto). |
| `linearDragScale` | No | number | Atmospheric / cruise drag multiplier. |
| `amberHaze` | No | boolean | Enables Titan amber haze + sonar reveal pulse (`Space`). |
| `thermal` | No | object | `{ anchorBodyId, rate, coolRate, shadowLength, shadowHalfWidth }`. |
| `unlockBodyIds` | Yes | bodyId[] | Codex body IDs unlocked on completion. |
| `hiddenProbeId` | No | probeId \| null | Must match `hiddenProbe.id` and `PROBES` in `codexData.js`. |
| `briefing` / `tip` | Yes | string | Briefing copy and environmental tip. |
| `spawn` | Yes | object | `{ anchorBodyId, offset, lookAtObjectiveId? }`. |
| `hiddenProbe` | No | object | `{ id, name, anchorBodyId, offset, scanRadius?, phaseMin? }`. |
| `stardust` | Yes | array | `[{ id, anchorBodyId, offset }]` (use `stardustLine`/`stardustArc` helpers!). |
| `phases` | Yes | array | `[{ id, title, subtitle, objectives: [...] }]`. |
| `hazards` | Yes | array | `[{ id, type, anchorBodyId, offset?, phaseMin?, ... }]`. |

A phase defaults to requiring every non-optional objective. Use `requiredCount` for alternative routes and `optional: true` for objectives that only award score. A crystal may set `clearHazardId` to require a physical fly-through while the linked plume is inactive. Boosts may set `precisionBoostSpeed` to reward an aligned, high-speed entry.

## 2. Relative Coordinate (`offset`) Modes

Resolved in `src/game/session/offsets.js` (`resolveOffset`):

1. **Toward Another Body**: `{ towardBodyId: 'moon', t: 0.45, perp: -3.5 }`
2. **Anti-Sun (Comet Tail / Shadow)**: `{ antiSun: 22, perp: -9 }`
3. **Orbital Ring**: `{ orbitRadius: 19.4, orbitAngle: 0.8, orbitSpeed: 0.35 }`
4. **Radial / Tangent Frame**: `{ radial: 16, tangent: -14 }` (relative to Sun→Anchor vector)
5. **Direct Cartesian**: `{ dx: 0, dz: 0 }`

## 3. Objective Kinds (`VALID_OBJECTIVE_KINDS`)

| `kind` | Key Extra Fields | Behavior |
| --- | --- | --- |
| `scan` | `scanRadius` (14.5) | Fly within radius and press `Space`. |
| `dock` | `radius`, `holdDuration` (1.5), `maxRelativeSpeed` | Brake inside ring and hold low relative velocity. |
| `gate` | `radius` (8), `sequential?` | Fly through ring; `sequential: true` enforces order. |
| `boost` | `radius`, `boostSpeed`, `boostDuration`, `boostTowardObjectiveId`, `sequential?` | Launches ship toward target objective / tangent. |
| `collect_stardust` | `targetCount` | Completes once stage stardust collected ≥ `targetCount`. |
| `pickup_cell` | `radius` (6) | Fly through or scan nearby to restore warp energy + 1 shield. |
| `collect_crystal` | `radius` (6), `sequential?`, `scanCollect?` | Fly through or scan nearby. Set `scanCollect: false` for contact-only sampling. Set `sequential: true` for ordered samples. |

## 4. Hazard Types (`VALID_HAZARD_TYPES`)

- **Solid Colliders**: `rock`, `asteroid`, `ice_shard` (`radius`, optional `drift: { ampRadial, ampTangent, speed, phase }`)
- **Timed Energy/Thermal**: `heatwave` (`minRadius`, `maxRadius`, `period`, `thickness`), `plume` (`radius`, `cycle`, `warningDuration`, `activeDuration`), `solar_flare` (`trackBodyId`, `angleBias`, `minR`, `maxR`, `arcHalfWidth`, `cycle`, `warningDuration`, `activeDuration`)
- **Force Fields**: `wind` (`radius`, `forceRadial`, `forceTangent`, `sunOutward?`), `slipstream` (`orbitRadius`, `halfWidth`, `direction`, `flowAccel`)

## 5. Minimal Copy-Paste Stage Template

```js
import { stardustArc, scanObjective } from '../builders.js';

export const STAGE_14_TEMPLATE = {
  id: 14,
  saveId: 'unique-kebab-id',
  code: '14',
  chapter: 3,
  chapterName: '深空冰原终章',
  name: '新星域名称',
  en: 'NEW SECTOR NAME',
  region: '目标天体轨道',
  difficulty: 3,
  focusBodyId: 'mars',
  accentColor: '#67e8f9',
  recommendedTimeSec: 75,
  startSimTimeSec: 0,
  mastery: 'no-damage',
  noDamage: false,
  energyDrainPerSec: 0,
  unlockBodyIds: [],
  hiddenProbeId: null,
  briefing: '简短任务简介。',
  tip: '环境与操控提示。',
  spawn: { anchorBodyId: 'mars', offset: { radial: 15, tangent: -14 }, lookAtObjectiveId: 'l14_b1' },
  stardust: stardustArc('l14', 'mars', { count: 6, orbitRadius: 18, startAngle: 0, stepAngle: 0.6 }),
  phases: [
    {
      id: 'l14_p1',
      title: '第一阶段',
      subtitle: '扫描轨道信标',
      objectives: [
        scanObjective('l14_b1', '轨道信标 α', 'mars', { radial: 16, tangent: 6 }),
      ],
    },
  ],
  hazards: [],
};
```

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { PerspectiveCamera, Vector3 } from 'three';
import { createFrameBudget, projectViewPoint } from '../src/render/sceneManager.js';
import { pilotFirstMission } from './first-mission-pilot.mjs';
import { createPlaytestRecorder } from '../src/core/playtest.js';
import { angleDiff, clamp, mulberry32, TAU } from '../src/core/math.js';
import { createDebrisOrbits } from '../src/render/solarObjects.js';
import { findClearMarker } from '../src/render/sessionProps.js';
import { BODIES, BODIES_BY_ID, PROBES, ALL_CODEX, CODEX_BY_ID } from '../src/core/codexData.js';
import { HANGAR_SKINS, HANGAR_MODULES, VALID_SKINS, VALID_MODULES, getModuleModifiers } from '../src/core/hangarData.js';
import {
  SAVE_KEY,
  DEFAULT_SETTINGS,
  loadSave,
  getLevelRecord,
  writeSave,
  recordLevelResult,
  unlockCodexIds,
  resetSave,
  serializeSaveForExport,
  parseImportedSave,
} from '../src/core/save.js';
import { getBodyPosition3D, getOrbitPoints3D } from '../src/game/orbits.js';
import {
  SHIP_CONFIG,
  createShipState,
  stepShipPhysics,
  computeTrajectoryPreview,
} from '../src/game/physics.js';
import { CHAPTERS, LEVELS, EX_LEVEL, getLevelById, validateLevel } from '../src/game/levels.js';
import { MASTERY_RULES, getMasteryRule } from '../src/game/constants.js';
import { createGameSession, RADAR_MAX_RANGE } from '../src/game/gameSession.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
  };
}

test('graphics: defaults existing and new saves to performance mode until high is explicitly selected', () => {
  const storage = createMemoryStorage();
  assert.equal(loadSave(storage).settings.quality, 'standard');
  storage.setItem(SAVE_KEY, JSON.stringify({ settings: { quality: 'high' } }));
  const save = loadSave(storage);
  assert.equal(save.settings.quality, 'standard');
  save.settings.quality = 'high';
  save.settings.qualitySelected = true;
  writeSave(save, storage);
  assert.equal(loadSave(storage).settings.quality, 'high');
});

test('graphics: scales down on sustained drops and recovers after a longer stable stretch', () => {
  const budget = createFrameBudget();
  for (let frame = 0; frame < 35; frame++) {
    assert.equal(budget.sample(frame === 0 ? 0.4 : 0.016), false);
  }
  assert.equal(budget.sample(0.016), false);
  assert.equal(budget.scale, 1);
  for (let frame = 0; frame < 35; frame++) assert.equal(budget.sample(0.028), false);
  assert.equal(budget.sample(0.028), true);
  assert.equal(budget.scale, 0.85);
  for (let frame = 0; frame < 179; frame++) assert.equal(budget.sample(0.016), false);
  assert.equal(budget.sample(0.016), true);
  assert.equal(budget.scale, 1);
  for (let frame = 0; frame < 36 * 12; frame++) budget.sample(0.09);
  assert.equal(budget.scale, 0.5);
});

test('orbits: deterministic 3D positions, Earth/Saturn moon hierarchies (Titan & Enceladus), and comet ellipse', () => {
  const sun = BODIES_BY_ID.get('sun');
  const earth = BODIES_BY_ID.get('earth');
  const moon = BODIES_BY_ID.get('moon');
  const saturn = BODIES_BY_ID.get('saturn');
  const enceladus = BODIES_BY_ID.get('enceladus');
  const titan = BODIES_BY_ID.get('titan');
  const comet = BODIES_BY_ID.get('comet');

  assert.deepEqual(getBodyPosition3D(sun, 123), { x: 0, y: 0, z: 0 });

  const e1 = getBodyPosition3D(earth, 42.5, BODIES_BY_ID);
  const e2 = getBodyPosition3D(earth, 42.5, BODIES_BY_ID);
  assert.deepEqual(e1, e2, 'orbit evaluation must be deterministic');
  assert.ok(Math.abs(Math.hypot(e1.x, e1.z) - earth.r) < 1e-6, 'Earth stays on circular orbital radius');

  const mPos = getBodyPosition3D(moon, 42.5, BODIES_BY_ID);
  assert.ok(Math.abs(Math.hypot(mPos.x - e1.x, mPos.z - e1.z) - moon.r) < 1e-5, 'Moon orbits Earth');

  const sPos = getBodyPosition3D(saturn, 12, BODIES_BY_ID);
  const encPos = getBodyPosition3D(enceladus, 12, BODIES_BY_ID);
  const titPos = getBodyPosition3D(titan, 12, BODIES_BY_ID);
  assert.ok(Math.abs(Math.hypot(encPos.x - sPos.x, encPos.z - sPos.z) - enceladus.r) < 1e-5, 'Enceladus orbits Saturn');
  assert.ok(Math.abs(Math.hypot(titPos.x - sPos.x, titPos.z - sPos.z) - titan.r) < 1e-5, 'Titan orbits Saturn');

  const cometOrbit = getOrbitPoints3D(comet, 128);
  assert.equal(cometOrbit.length, 129);
  const radii = cometOrbit.map((p) => Math.hypot(p.x, p.z));
  assert.ok(Math.abs(Math.min(...radii) - comet.a * (1 - comet.e)) < 2);
  assert.ok(Math.abs(Math.max(...radii) - comet.a * (1 + comet.e)) < 2);
});

test('codexData: 19 bodies, 12 historical probes, 31 total codex entries, and typo fixed', () => {
  assert.equal(BODIES.length, 19, '19 celestial bodies including Ceres, Enceladus & Titan');
  assert.equal(PROBES.length, 12, '12 historical probes (1 per stage)');
  assert.equal(ALL_CODEX.length, 31, '31 total codex entries');
  assert.equal(CODEX_BY_ID.size, 31);

  const earth = BODIES_BY_ID.get('earth');
  assert.ok(earth && !earth.fun.includes('目前目前'), 'Earth fun fact has typo fixed');
  assert.ok(BODIES_BY_ID.has('ceres'), 'Ceres exists');
  assert.ok(BODIES_BY_ID.has('enceladus'), 'Enceladus exists');
  assert.ok(BODIES_BY_ID.has('titan'), 'Titan exists');
  for (const probeId of ['dawn', 'huygens', 'voyager1', 'newhorizons']) {
    assert.ok(CODEX_BY_ID.has(probeId), `New probe ${probeId} exists in codex`);
  }
});

test('physics: acceleration, turning/roll, rapid braking, and warp dash immunity', () => {
  const ship = createShipState({ x: 0, z: 0, angle: 0 });

  for (let i = 0; i < 90; i++) {
    stepShipPhysics(ship, { thrust: true }, 1 / 60, [], []);
  }
  assert.ok(ship.speed > 26 && ship.speed <= SHIP_CONFIG.maxSpeed + 0.5, `Cruise speed ${ship.speed}`);
  assert.ok(ship.x > 15, 'Ship moved along +X when heading=0');

  for (let i = 0; i < 27; i++) {
    stepShipPhysics(ship, { brake: true }, 1 / 60, [], []);
  }
  assert.ok(ship.speed < 2.2, `Braking should bring ship near stop in ~0.45s, got ${ship.speed}`);

  const angleBefore = ship.angle;
  for (let i = 0; i < 20; i++) {
    stepShipPhysics(ship, { right: true }, 1 / 60, [], []);
  }
  assert.ok(ship.angle > angleBefore + 0.4, 'Right turn increases XZ heading angle');
  assert.equal(ship.heading, ship.angle);
  assert.ok(ship.roll > 0.15 && ship.roll <= SHIP_CONFIG.maxRoll + 1e-3);

  const energyBefore = ship.energy;
  const heatwave = [
    { id: 'hw1', type: 'heatwave', x: ship.x - 10, z: ship.z, active: true, currentRadius: 10, thickness: 4 },
  ];
  const res = stepShipPhysics(ship, { dash: true }, 1 / 60, [], heatwave);
  assert.equal(res.damageTaken, 0, 'Warp dash grants hazard immunity');
  assert.ok(ship.dashTimer > 0);
  assert.ok(ship.energy <= energyBefore - SHIP_CONFIG.dashCost + 0.5);
  assert.ok(ship.speed > SHIP_CONFIG.maxSpeed + 15);
});

test('physics: softened gravity, natural slingshot assist, planet bounce, and shieldRegenProgress', () => {
  const jupiter = { id: 'jupiter', name: '木星', x: 24, y: 0, z: 0, size: 11.5, gravityMass: 230 };

  // High-speed tangential pass triggers natural gravity slingshot!
  const slingShip = createShipState({ x: 24, z: 22, vx: 32, vz: 0, angle: 0 });
  const slingRes = stepShipPhysics(slingShip, { thrust: true }, 1 / 60, [jupiter], []);
  assert.ok(slingRes.nearestGravityBody && slingRes.nearestGravityBody.id === 'jupiter');
  assert.ok(slingRes.gravityStrength > 0.35, `Strong gravity well ${slingRes.gravityStrength}`);
  assert.equal(slingShip.slingshotActive, true, 'Detects natural tangential gravity slingshot');
  const slingEv = slingRes.events.find((e) => e.type === 'slingshot');
  assert.ok(slingEv && Number.isFinite(slingEv.x) && Number.isFinite(slingEv.z), 'Emits slingshot event with x,z');

  // Trajectory preview curves toward Jupiter
  const preview = computeTrajectoryPreview(slingShip, [jupiter], 28, 0.065);
  assert.ok(preview.length >= 10);
  assert.ok(preview[preview.length - 1].z < preview[0].z);

  // Hard atmosphere slam -> elastic bounce + 1 damage + shieldRegenProgress tracks 0..1
  const slamShip = createShipState({ x: 24 - 14.2, z: 0, vx: 28, vz: 0, angle: 0 });
  const bounceRes = stepShipPhysics(slamShip, {}, 1 / 60, [jupiter], []);
  assert.equal(bounceRes.damageTaken, 1);
  assert.equal(slamShip.shield, 2);
  assert.equal(slamShip.shieldRegenProgress, 0);
  assert.ok(slamShip.vx < 0, 'Elastic bounce repels outward');

  // Advance halfway through regen delay -> progress near 0.5
  for (let i = 0; i < 195; i++) {
    stepShipPhysics(slamShip, { brake: true }, 1 / 60, [], []);
  }
  assert.ok(
    slamShip.shieldRegenProgress > 0.4 && slamShip.shieldRegenProgress < 0.65,
    `Midway shieldRegenProgress=${slamShip.shieldRegenProgress}`
  );

  // Finish regen cooldown -> emits shield_regen with x,z and resets progress to 0
  let regenEvent = null;
  for (let i = 0; i < 240; i++) {
    const r = stepShipPhysics(slamShip, { brake: true }, 1 / 60, [], []);
    const ev = r.events.find((e) => e.type === 'shield_regen');
    if (ev) regenEvent = ev;
  }
  assert.ok(regenEvent && Number.isFinite(regenEvent.x) && Number.isFinite(regenEvent.z));
  assert.equal(slamShip.shield, 3);
  assert.equal(slamShip.shieldRegenProgress, 0);
});

test('levels: all 12 stages (3 chapters) valid, safe spawns across all 18 bodies, and scenic alignments', () => {
  assert.equal(CHAPTERS.length, 3, '3 campaign chapters');
  assert.equal(LEVELS.length, 12, '12 campaign stages');

  const seenProbes = new Set();
  for (let i = 0; i < 12; i++) {
    const lvl = LEVELS[i];
    assert.equal(lvl.id, i + 1);
    assert.equal(getLevelById(lvl.id), lvl);
    assert.ok(lvl.chapter >= 1 && lvl.chapter <= 3, `L${lvl.id} valid chapter`);
    assert.ok(typeof lvl.chapterName === 'string' && lvl.chapterName.length > 0);
    assert.ok(BODIES_BY_ID.has(lvl.focusBodyId), `L${lvl.id} valid focusBodyId ${lvl.focusBodyId}`);
    assert.ok(lvl.recommendedTimeSec >= 45 && lvl.recommendedTimeSec <= 95);
    assert.ok(lvl.phases.length >= 2, `L${lvl.id} multi-phase`);
    assert.ok(lvl.stardust.length >= 8, `L${lvl.id} stardust`);
    assert.ok(CODEX_BY_ID.has(lvl.hiddenProbeId), `L${lvl.id} valid probe ${lvl.hiddenProbeId}`);
    assert.ok(!seenProbes.has(lvl.hiddenProbeId), `L${lvl.id} unique probe ${lvl.hiddenProbeId}`);
    seenProbes.add(lvl.hiddenProbeId);

    for (const uid of lvl.unlockBodyIds) {
      assert.ok(CODEX_BY_ID.has(uid), `L${lvl.id} unlock ${uid} in codex`);
    }

    const session = createGameSession(lvl);
    assert.ok(session.getHudSnapshot().activePrimaryTarget, `L${lvl.id} initializes activePrimaryTarget`);
    for (const body of session.bodies) {
      const dist = Math.hypot(session.ship.x - body.x, session.ship.z - body.z);
      assert.ok(
        dist > body.size + SHIP_CONFIG.atmospherePadding,
        `L${lvl.id} spawn too close to ${body.id} (dist=${dist.toFixed(1)})`
      );
    }
    const firstObj = session.objectives[0];
    const startDist = Math.hypot(firstObj.x - session.ship.x, firstObj.z - session.ship.z);
    assert.ok(startDist < 75, `L${lvl.id} starts in the action (dist=${startDist.toFixed(1)})`);
  }

  // Stage 08 scenic alignment: Enceladus & Titan close together on Saturn's sunlit side
  const l8 = getLevelById(8);
  const encPos = getBodyPosition3D(BODIES_BY_ID.get('enceladus'), l8.startSimTimeSec, BODIES_BY_ID);
  const titPos = getBodyPosition3D(BODIES_BY_ID.get('titan'), l8.startSimTimeSec, BODIES_BY_ID);
  const etDist = Math.hypot(titPos.x - encPos.x, titPos.z - encPos.z);
  assert.ok(etDist < 20, `Stage 08 Enceladus-Titan alignment dist=${etDist.toFixed(1)} < 20`);

  // Stage 10 scenic alignment: Uranus & Neptune nearby
  const l10 = getLevelById(10);
  const uPos = getBodyPosition3D(BODIES_BY_ID.get('uranus'), l10.startSimTimeSec, BODIES_BY_ID);
  const nPos = getBodyPosition3D(BODIES_BY_ID.get('neptune'), l10.startSimTimeSec, BODIES_BY_ID);
  assert.ok(Math.hypot(nPos.x - uPos.x, nPos.z - uPos.z) < 65, 'Stage 10 Uranus-Neptune conjunction');

  // Stage 12 scenic alignment: Halley's Comet near perihelion
  const l12 = getLevelById(12);
  const cPos = getBodyPosition3D(BODIES_BY_ID.get('comet'), l12.startSimTimeSec, BODIES_BY_ID);
  assert.ok(Math.hypot(cPos.x, cPos.z) < 95, 'Stage 12 Comet near perihelion');
});

test('gameSession: full Level 1 playthrough with lock_ready, dock_tick, comboTimer01, and 3-star victory', () => {
  const level1 = getLevelById(1);
  const events = [];
  const session = createGameSession(level1, {
    onEvent(type, payload) {
      events.push({ type, payload });
    },
  });

  assert.equal(session.state, 'briefing');
  session.start();
  assert.equal(session.state, 'playing');

  session.pause();
  session.step(0.05, { thrust: true });
  assert.equal(session.elapsedSec, 0, 'Paused clock frozen');
  session.resume();

  const dt = 1 / 60;
  let sawComboTimer = false;
  let sawPrimaryTarget = false;

  for (let frame = 0; frame < 55 * 60 && session.state === 'playing'; frame++) {
    const snap = session.getHudSnapshot();
    if (snap.comboTimer01 > 0) sawComboTimer = true;
    if (snap.activePrimaryTarget) sawPrimaryTarget = true;

    const input = pilotFirstMission(session);
    session.step(dt, input);
  }

  assert.equal(session.state, 'victory', `Level 1 victory (elapsed=${session.elapsedSec.toFixed(1)}s)`);
  assert.ok(session.probeFound, 'Apollo 11 probe found');
  assert.equal(session.result.stars, 3, '3-star rating');
  assert.deepEqual(session.result.unlockIds, ['earth', 'moon', 'apollo11']);
  assert.ok(sawComboTimer, 'comboTimer01 populated on stardust combo');
  assert.ok(sawPrimaryTarget, 'activePrimaryTarget populated');

  const lockEvents = events.filter((e) => e.type === 'lock_ready');
  assert.ok(lockEvents.length >= 2 && lockEvents.length <= 12, `lock_ready fired cleanly (${lockEvents.length})`);
  assert.ok(events.some((e) => e.type === 'dock_tick'), 'dock_tick emitted during Moon docking');

  // Verify callout events carry x, z world coordinates
  for (const type of ['pickup', 'scan', 'objective_complete', 'probe_found']) {
    const ev = events.find((e) => e.type === type);
    assert.ok(ev && Number.isFinite(ev.payload.x) && Number.isFinite(ev.payload.z), `${type} payload has x,z`);
  }
});

test('gameSession: full Stage 08 Titan Haze Descent playthrough (Enceladus -> Titan beacons -> Huygens -> Dock)', () => {
  const level8 = getLevelById(8);
  const session = createGameSession(level8);
  session.start();

  // Phase 1: collect 2 Enceladus ice plume samples
  for (const obj of [...session.objectives]) {
    session.ship.x = obj.x;
    session.ship.z = obj.z;
    session.step(1 / 60, {});
  }
  assert.equal(session.phaseIndex, 1, 'Advances to Titan atmospheric drop-beacons phase');

  // Phase 2: scan 3 Titan drop-beacons + Huygens hidden probe
  for (const obj of [...session.objectives]) {
    session.ship.x = obj.x;
    session.ship.z = obj.z;
    session.step(1 / 60, {});
    session.triggerScan();
    for (let k = 0; k < 10; k++) session.step(0.05, { brake: true });
  }
  assert.equal(session.phaseIndex, 2, 'Advances to Titan capture ring dock phase');

  // Scan Huygens relic
  session.ship.x = session.probe.x;
  session.ship.z = session.probe.z;
  for (let k = 0; k < 10; k++) session.step(0.05, { brake: true });
  session.triggerScan();
  assert.equal(session.probeFound, true, 'Huygens probe scanned');

  // Phase 3: dock in Titan capture ring for 1.5s
  for (let i = 0; i < 110 && session.state === 'playing'; i++) {
    const dock = session.objectives[0];
    session.ship.x = dock.x;
    session.ship.z = dock.z;
    session.ship.vx = 0;
    session.ship.vz = 0;
    session.step(1 / 60, { brake: true });
  }

  assert.equal(session.state, 'victory', 'Stage 08 Titan Haze Descent reaches victory');
  assert.deepEqual(session.result.unlockIds, ['titan', 'huygens']);
});

test('gameSession: defeat state when shields drop to 0 (Stage 04 Mars)', () => {
  const level4 = getLevelById(4);
  const events = [];
  const session = createGameSession(level4, {
    onEvent(type, payload) {
      events.push({ type, payload });
    },
  });
  session.start();

  for (let hit = 0; hit < 3; hit++) {
    const rock = session.hazards.find((h) => h.visible && h.type === 'rock');
    assert.ok(rock, 'Stage 04 Mars has active rock hazard');
    session.ship.invulnTimer = 0;
    session.ship.dashTimer = 0;
    session.ship.x = rock.x + 0.5;
    session.ship.z = rock.z;
    session.step(1 / 60, {});
  }

  assert.equal(session.state, 'failed');
  assert.equal(session.ship.shield, 0);
  assert.equal(session.result.victory, false);
  assert.equal(session.result.stars, 0);
  assert.ok(events.some((e) => e.type === 'failed'));
});

test('gameSession: Stage 06 Jupiter boost ring & Stage 09/10 sequential warp gates', () => {
  const session6 = createGameSession(getLevelById(6));
  session6.start();
  const ring = session6.objectives[0];
  session6.ship.x = ring.x;
  session6.ship.z = ring.z;
  session6.step(1 / 60, {});
  assert.equal(session6.phaseIndex, 1, 'Jupiter slingshot ring advances to Galilean moons');
  assert.equal(session6.objectives.length, 4);
  assert.ok(session6.ship.boostTimer > 3);

  // Stage 09 Uranus sequential tilted gates right in Phase 1
  const session9 = createGameSession(getLevelById(9));
  session9.start();
  const [ug1, ug2, ug3] = session9.objectives;
  assert.equal(ug1.locked, false);
  assert.equal(ug2.locked, true);
  assert.equal(ug3.locked, true);
  session9.ship.x = ug2.x;
  session9.ship.z = ug2.z;
  session9.step(1 / 60, {});
  assert.equal(ug2.completed, false, 'Locked Uranus gate cannot trigger out of order');
  session9.ship.x = ug1.x;
  session9.ship.z = ug1.z;
  session9.step(1 / 60, {});
  assert.equal(ug1.completed, true);
  assert.equal(ug2.locked, false, 'Uranus Gate II unlocks after Gate I');
});

test('save: persistence, level records, codex deduplication, and reset', () => {
  const storage = createMemoryStorage();
  const initial = loadSave(storage);
  assert.deepEqual(initial.settings, DEFAULT_SETTINGS);
  assert.deepEqual(initial.unlockedCodex, []);

  const rec = recordLevelResult(initial, 8, {
    stars: 3,
    timeSec: 54.2,
    score: 6100,
    unlockIds: ['titan', 'huygens'],
  });
  assert.deepEqual(rec.newlyUnlocked, ['titan', 'huygens']);
  writeSave(initial, storage);

  const reloaded = loadSave(storage);
  assert.ok(storage.getItem(SAVE_KEY));
  assert.equal(getLevelRecord(reloaded, getLevelById(8)).stars, 3);
  assert.equal(getLevelRecord(reloaded, getLevelById(8)).bestTimeSec, 54.2);
  assert.equal(getLevelRecord(reloaded, getLevelById(8)).bestScore, 6100);
  assert.deepEqual(reloaded.unlockedCodex, ['titan', 'huygens']);

  assert.deepEqual(unlockCodexIds(reloaded, ['titan', 'pluto']), ['pluto']);
  const wiped = resetSave(storage);
  assert.deepEqual(wiped.unlockedCodex, []);
  assert.deepEqual(loadSave(storage).levels, {});
});

test('save: migrates both numbered campaigns without reassigning ambiguous results', () => {
  const storage = createMemoryStorage();
  const legacyKey = 'solaris-odyssey-save-v1';
  const record = { completed: true, stars: 3, bestTimeSec: 37, probeFound: true };
  const original = JSON.stringify({
    version: 1, levels: { 2: record }, unlockedCodex: ['venus', 'magellan'],
    settings: { quality: 'standard' },
  });
  storage.setItem(legacyKey, original);
  const migrated = loadSave(storage);
  assert.equal(migrated.version, 2);
  assert.equal(getLevelRecord(migrated, getLevelById(2)), undefined);
  assert.equal(getLevelRecord(migrated, getLevelById(3)).bestTimeSec, 37);
  assert.deepEqual(migrated.unlockedCodex, ['venus', 'magellan']);
  assert.equal(migrated.settings.quality, 'standard');
  assert.equal(storage.getItem(legacyKey), original);
  assert.deepEqual(loadSave(storage), migrated);

  resetSave(storage);
  assert.equal(storage.getItem(legacyKey), null);
  storage.setItem(legacyKey, JSON.stringify({
    levels: { 2: record }, unlockedCodex: ['mercury', 'bepicolombo'],
  }));
  assert.equal(getLevelRecord(loadSave(storage), getLevelById(2)).stars, 3);

  resetSave(storage);
  const ambiguous = JSON.stringify({
    levels: { 2: { ...record, probeFound: false } }, unlockedCodex: ['mercury', 'venus'],
  });
  storage.setItem(legacyKey, ambiguous);
  assert.deepEqual(loadSave(storage).levels, {});
  assert.equal(storage.getItem(legacyKey), ambiguous);
});

test('save: migrates pre-Ceres progress and restores records skipped by the previous release', () => {
  const storage = createMemoryStorage();
  const legacyKey = 'solaris-odyssey-save-v1';
  const record = { completed: true, stars: 3, bestTimeSec: 37 };
  const original = JSON.stringify({
    version: 1,
    levels: { 1: record, 2: record, 5: record },
    unlockedCodex: ['earth', 'moon', 'mercury'],
  });
  storage.setItem(legacyKey, original);
  const migrated = loadSave(storage);
  assert.equal(getLevelRecord(migrated, getLevelById(5)).bestTimeSec, 37);
  assert.equal(getLevelRecord(migrated, getLevelById(2)).stars, 3);

  storage.setItem(SAVE_KEY, JSON.stringify({
    levels: { 'earth-moon': { ...record, bestTimeSec: 20 } },
  }));
  const recovered = loadSave(storage);
  assert.equal(getLevelRecord(recovered, getLevelById(1)).bestTimeSec, 20);
  assert.equal(getLevelRecord(recovered, getLevelById(2)).bestTimeSec, 37);
  assert.equal(getLevelRecord(recovered, getLevelById(5)).bestTimeSec, 37);
  assert.deepEqual(loadSave(storage), recovered);
  assert.equal(storage.getItem(legacyKey), original);
});

test('save: current flight records do not erase or compete with older rulesets', () => {
  const storage = createMemoryStorage();
  const level = getLevelById(1);
  storage.setItem(SAVE_KEY, JSON.stringify({
    levels: {
      [level.saveId]: {
        completed: true, ruleset: 2, stars: 3, bestTimeSec: 4, bestScore: 9000,
        earlierRulesets: { 1: { stars: 2, bestTimeSec: 8, bestScore: 7000 } },
      },
    },
  }));
  const save = loadSave(storage);
  const ghostPoints = [[1, 2], [3, 4]];
  recordLevelResult(save, level.id, { stars: 2, timeSec: 12, score: 6000, ghostPoints });
  recordLevelResult(save, level.id, { stars: 1, timeSec: 14, score: 5000 });
  writeSave(save, storage);
  const latest = loadSave(storage);
  const record = getLevelRecord(latest, level);
  assert.deepEqual(record.earlierRulesets[1], { stars: 2, bestTimeSec: 8, bestScore: 7000 });
  assert.deepEqual(record.earlierRulesets[2], { stars: 3, bestTimeSec: 4, bestScore: 9000 });
  assert.deepEqual(latest.ghosts[level.saveId], { timeSec: 12, points: ghostPoints });
  assert.equal(record.stars, 3);
  assert.equal(record.bestTimeSec, 12);
  assert.equal(record.bestScore, 6000);
});

test('mission briefing leaves the same spawn and trajectory as an immediate launch', () => {
  for (const level of LEVELS) {
    const ready = createGameSession(level);
    const afterBriefing = createGameSession(level);
    for (let frame = 0; frame < 405; frame++) afterBriefing.step(1 / 60);
    assert.equal(afterBriefing.simTimeSec, ready.simTimeSec, level.name);
    ready.start();
    afterBriefing.start();
    assert.deepEqual(afterBriefing.step(1 / 60).ship, ready.step(1 / 60).ship, level.name);
  }
});

test('cold sector consumes energy without charging a depleted ship or going below its reserve', () => {
  const ship = createShipState();
  ship.energy = 50;
  const options = { energyDrainPerSec: getLevelById(10).energyDrainPerSec };
  for (let i = 0; i < 600; i++) stepShipPhysics(ship, {}, 1 / 60, [], [], options);
  assert.equal(ship.energy, 15);
  ship.energy = 10;
  stepShipPhysics(ship, {}, 1 / 60, [], [], options);
  assert.equal(ship.energy, 10);
});

test('Jupiter and finale launch only once from each boost ring in its intended direction', () => {
  for (const id of [6, 12]) {
    const boosts = [];
    const run = createGameSession(getLevelById(id), {
      onEvent(type, payload) {
        if (type === 'boost') boosts.push(payload);
      },
    });
    run.start();
    while (!run.objectives.some((objective) => objective.kind === 'boost')) {
      for (const objective of run.objectives) objective.completed = true;
      run.step(1 / 60);
    }
    const ring = run.objectives.find((objective) => objective.kind === 'boost');
    const exit = run.objectives.find((objective) => objective.id === ring.boostTowardObjectiveId);
    if (exit) {
      Object.assign(run.ship, { x: exit.x, z: exit.z, vx: 0, vz: 0 });
      run.step(1 / 60);
      assert.equal(exit.completed, false, 'The finale exit requires the boost ring first');
    }
    Object.assign(run.ship, { x: ring.x, z: ring.z, vx: 0, vz: 0, energy: 10 });
    run.step(1 / 60);
    assert.equal(boosts.length, 1);
    assert.ok(run.ship.energy >= 50 && run.ship.energy < 51);
    const anchor = run.bodyPositions.get(ring.anchorBodyId);
    const dx = exit ? exit.x - ring.x : -anchor.z;
    const dz = exit ? exit.z - ring.z : anchor.x;
    assert.ok((run.ship.vx * dx + run.ship.vz * dz) / Math.hypot(dx, dz) > ring.boostSpeed - 0.01);
    run.step(1 / 60);
    assert.equal(boosts.length, 1);
  }
});

test('projection preserves left/right behind the camera and distinguishes depth clipping', () => {
  const camera = new PerspectiveCamera(52, 1, 0.5, 100);
  const project = (x, y, z) => projectViewPoint(new Vector3(x, y, z), camera, 100, 100);
  assert.ok(project(2, 0, 5).x > 50);
  assert.ok(project(-2, 0, 5).x < 50);
  assert.equal(project(2, 0, 5).inFront, false);
  assert.ok(project(2, 0, -105).inFront, true);
  assert.equal(project(2, 0, -105).visible, false);
  assert.ok(Number.isFinite(project(2, 0, 0).x));
});

test('gameSession: emits dash_denied on insufficient energy and populates scanTargetLabel & dockingTarget', () => {
  const deniedEvents = [];
  const session = createGameSession(getLevelById(1), {
    onEvent(type, payload) {
      if (type === 'dash_denied') deniedEvents.push(payload);
    },
  });
  session.start();

  // Rising edge of dash while energy < dashCost emits dash_denied once per cooldown
  session.ship.energy = 10;
  session.step(1 / 60, { dash: true });
  assert.equal(deniedEvents.length, 1);
  assert.equal(deniedEvents[0].needed, SHIP_CONFIG.dashCost);
  assert.equal(session.ship.dashTimer, 0);

  // Held dash key does not spam dash_denied
  session.step(1 / 60, { dash: true });
  assert.equal(deniedEvents.length, 1);

  // Move probe out of range, then move into scan range of first beacon -> scanTargetLabel reflects objective
  const origProbeOffset = session.probe.offset;
  session.probe.offset = { dx: 500, dz: 500 };
  const beacon = session.objectives[0];
  session.ship.x = beacon.x;
  session.ship.z = beacon.z;
  let snap = session.step(1 / 60, {});
  assert.equal(snap.probePos, null, 'Tutorial signal is hidden during the first phase');
  assert.equal(snap.scanHintVisible, true);
  assert.equal(snap.scanTargetLabel, beacon.label);

  // Both targets are in range: the required beacon leads the HUD.
  session.probe.phaseMin = 0;
  session.probe.offset = origProbeOffset;
  session.step(1 / 60, {});
  session.ship.x = session.probe.x;
  session.ship.z = session.probe.z;
  snap = session.step(1 / 60, {});
  assert.equal(snap.probePos.inRange, true);
  assert.equal(snap.scanTargetKind, 'objective');
  assert.equal(snap.scanTargetLabel, beacon.label);

  // Advance to Phase 3 (dock) and verify dockingTarget snapshot
  while (session.phaseIndex < 2) {
    for (const obj of session.objectives) obj.completed = true;
    session.step(1 / 60, {});
  }
  const dockObj = session.objectives[0];
  Object.assign(session.ship, { x: dockObj.x, z: dockObj.z, vx: 27, vz: 0 });
  snap = session.step(1 / 60);
  assert.equal(snap.dockingTarget.speedQualified, false);
  assert.equal(snap.dockingTarget.progress, 0);

  session.ship.x = dockObj.x;
  session.ship.z = dockObj.z;
  session.ship.vx = dockObj.vx;
  session.ship.vz = dockObj.vz;
  snap = session.step(0.05, { brake: true });
  assert.ok(snap.dockingTarget, 'dockingTarget populated while inside dock zone');
  assert.equal(snap.dockingTarget.label, dockObj.label);
  assert.ok(snap.dockingTarget.progress > 0 && snap.dockingTarget.progress < 1);
});

test('physics: the final warp step retains protection through collision checks', () => {
  const ship = createShipState({ vx: 64 });
  ship.dashTimer = 0.01;
  const wave = [{ type: 'heatwave', active: true, x: -10, z: 0, currentRadius: 10 }];
  stepShipPhysics(ship, {}, 1 / 60, [], wave);
  assert.equal(ship.dashTimer, 0);
  assert.equal(ship.shield, 3);
  ship.x = 0;
  stepShipPhysics(ship, {}, 1 / 60, [], wave);
  assert.equal(ship.shield, 2);
});

test('physics: computeTrajectoryPreview stays deterministic and curves smoothly under gravity', () => {
  const jupiter = { id: 'jupiter', name: '木星', x: 0, y: 0, z: 0, size: 11.5, gravityMass: 230 };
  const ship = createShipState({ x: 0, z: 26, vx: 22, vz: 0, angle: 0 });
  const trajA = computeTrajectoryPreview(ship, [jupiter], 28, 0.065);
  const trajB = computeTrajectoryPreview(ship, [jupiter], 28, 0.065);
  assert.deepEqual(trajA, trajB);
  assert.equal(trajA.length, 28);
  assert.ok(trajA[trajA.length - 1].z < trajA[0].z, 'Trajectory curves inward toward gravity well');
});
test('playtest: isolates foreground frame timing and keeps restart and victory as separate attempts', () => {
  const recorder = createPlaytestRecorder();
  recorder.sampleFrame(10, 14, false, 'high');
  recorder.start(1, 20, {});
  assert.equal(recorder.report(0).attempts.length, 0);
  recorder.setEnabled(true, 0);
  recorder.start(1, 100, { width: 390, height: 844 });
  recorder.sampleFrame(105, 112, true, 'high');
  recorder.sampleFrame(121.6, 130, true, 'high');
  recorder.resetFrameClock();
  recorder.sampleFrame(5010, 5019, true, 'high');
  recorder.sampleFrame(5033, 5040, true, 'high');
  recorder.sampleFrame(5049, 5054, true, 'standard');
  recorder.sampleFrame(5069, 5074, true, 'standard');
  recorder.event('phase_complete', { phaseIndex: 0 }, { elapsedSec: 1.5 });
  recorder.event('damage', { source: 'heatwave' }, { elapsedSec: 1.7, phaseIndex: 1 });
  recorder.finish('restart', 2);
  recorder.start(1, 6000, {});
  recorder.event('victory', { stars: 3 }, { elapsedSec: 8 });

  const report = recorder.report(0);
  assert.equal(report.pageFirstRenderMs, 14);
  assert.equal(report.attempts[0].firstFlightRenderMs, 12);
  assert.equal(report.attempts[0].outcome, 'restart');
  assert.deepEqual(report.attempts[0].frames, [
    { quality: 'high', samples: 2, p95Ms: 23 },
    { quality: 'standard', samples: 1, p95Ms: 20 },
  ]);
  assert.deepEqual(report.attempts[0].phases, [{ phase: 1, elapsedSec: 1.5 }]);
  assert.deepEqual(report.attempts[0].damage, [{ phase: 2, elapsedSec: 1.7, source: 'heatwave' }]);
  assert.equal(report.attempts[1].outcome, 'victory');
  assert.equal(report.attempts[1].stars, 3);
});

test('mission markers stay clear of surfaces, foreground debris and adjacent markers', () => {
  const candidate = new Vector3();
  const view = {
    eye: new Vector3(0, 0, 18),
    offsetDirections: [new Vector3(0, 1, 0), new Vector3(1, 0, 0), new Vector3(-1, 0, 0)],
  };
  const origin = new Vector3();
  assert.equal(findClearMarker(origin, 3.6, [], view, candidate), 'full');

  const blockers = [{ x: 0, y: 0, z: 0, radius: 1.8 }, { x: 0, y: 0, z: 9, radius: 2.6 }];
  assert.equal(findClearMarker(origin, 3.6, blockers, view, candidate), 'compact');
  assert.ok(candidate.y > 5);
  blockers.push({ x: candidate.x, y: candidate.y, z: candidate.z, radius: 1.35 });
  const previousMarker = candidate.clone();
  assert.equal(findClearMarker(origin, 3.6, blockers, view, candidate), 'compact');
  assert.ok(candidate.distanceTo(previousMarker) > 2.7);
  assert.equal(findClearMarker(origin, 3.6, [{ x: 0, y: 0, z: 0, radius: 100 }], view, candidate), 'hidden');
  assert.deepEqual(origin, new Vector3(), 'Display layout preserves the gameplay anchor');
});

test('mission markers resolve intersecting scene geometry across the campaign', () => {
  const sizes = new Map([['scan', 3.6], ['collect_crystal', 1.7], ['pickup_cell', 1.7]]);
  const rockTypes = new Set(['rock', 'asteroid', 'ice_shard']);
  const candidate = new Vector3();
  const anchor = new Vector3();
  const camera = new PerspectiveCamera();
  const view = { eye: camera.position, offsetDirections: [new Vector3(), new Vector3(), new Vector3(), new Vector3()] };
  for (const level of [...LEVELS, EX_LEVEL]) {
    for (const [phaseIndex, phase] of level.phases.entries()) {
      const hazards = level.hazards.filter((hazard) => (hazard.phaseMin ?? 0) <= phaseIndex && rockTypes.has(hazard.type))
        .map((hazard) => ({ ...hazard, phaseMin: 0 }));
      const hiddenProbe = level.hiddenProbe && (level.hiddenProbe.phaseMin ?? 0) <= phaseIndex
        ? { ...level.hiddenProbe, phaseMin: 0 }
        : null;
      const run = createGameSession({ ...level, phases: [phase], hazards, hiddenProbe }, { freeRoam: true });
      run.start();
      for (let sample = 0; sample < 20; sample++) {
        const blockers = [...run.bodyPositions.values()];
        blockers.push(...run.hazards);
        const focus = run.bodyPositions.get(level.focusBodyId);
        camera.position.set(focus.x + 16, focus.y + 22, focus.z + 28);
        camera.lookAt(focus.x, focus.y, focus.z);
        camera.updateMatrixWorld(true);
        view.offsetDirections[0].setFromMatrixColumn(camera.matrixWorld, 1);
        view.offsetDirections[1].setFromMatrixColumn(camera.matrixWorld, 0);
        view.offsetDirections[2].copy(view.offsetDirections[1]).negate();
        view.offsetDirections[3].copy(view.offsetDirections[0]).negate();
        const markers = run.probe ? [...run.objectives, { ...run.probe, kind: 'probe' }] : run.objectives;
        for (const obj of markers) {
          if (obj.kind === 'collect_stardust') continue;
          anchor.set(obj.x, obj.y, obj.z);
          const radius = obj.kind === 'probe' ? 3.3 : (sizes.get(obj.kind) ?? obj.radius + 0.3);
          const style = findClearMarker(anchor, radius, blockers, view, candidate);
          assert.notEqual(style, 'hidden', `Stage ${level.id}, phase ${phaseIndex + 1}, ${obj.id}`);
          const position = style === 'full' ? anchor : candidate;
          blockers.push({ x: position.x, y: position.y, z: position.z, radius: style === 'full' ? radius : 1.35 });
        }
        for (let step = 0; step < 120; step++) run.step(0.05, {});
      }
    }
  }
});

test('debris: background orbits keep a minimum separation and the sparse prefix spans each track', () => {
  const saturn = BODIES_BY_ID.get('saturn');
  const saturnRadii = [0.05, 0.14, 0.23, 0.32, 0.41, 0.49, 0.69, 0.77, 0.86, 0.95]
    .map((fraction) => saturn.size * (saturn.ring.inner + fraction * (saturn.ring.outer - saturn.ring.inner)));
  const layouts = [
    { count: 760, radii: [167, 174, 181, 188, 195], heights: [-6, 0, 6], clearance: 4.4 },
    { count: 420, radii: [436, 446, 456, 466, 476, 486], heights: [-9, 0, 9], clearance: 6.7 },
    { count: 540, radii: saturnRadii, heights: [-0.25, 0.25], clearance: 0.38 },
  ];
  for (const { count, radii, heights, clearance } of layouts) {
    const debris = createDebrisOrbits(count, radii, heights, mulberry32(901));
    assert.equal(debris.length, count);
    for (const [i, first] of debris.entries()) {
      for (let j = i + 1; j < debris.length; j++) {
        const second = debris[j];
        const trackGap = Math.hypot(first.r - second.r, first.y - second.y);
        const distance = trackGap || 2 * first.r * Math.abs(Math.sin((first.angle - second.angle) / 2));
        assert.ok(distance > clearance);
      }
    }
    const sparse = debris.slice(0, Math.ceil(count / 3));
    for (const r of radii) {
      for (const y of heights) {
        const angles = sparse.filter((rock) => rock.r === r && rock.y === y)
          .map((rock) => (rock.angle + TAU) % TAU).sort((a, b) => a - b);
        assert.ok(angles.length > 1);
        for (const [index, angle] of angles.entries()) {
          const next = angles[index + 1] ?? angles[0] + TAU;
          assert.ok(next - angle < Math.PI * 0.55, 'Performance mode should cover the whole ring');
        }
      }
    }
  }
});

test('debris: collidable rocks and ice have clearance even after later phases activate', () => {
  const debrisTypes = new Set(['asteroid', 'rock', 'ice_shard']);
  for (const level of [...LEVELS, EX_LEVEL]) {
    const hazards = level.hazards.filter((hazard) => debrisTypes.has(hazard.type))
      .map((hazard) => ({ ...hazard, phaseMin: 0 }));
    if (hazards.length < 2) continue;
    const run = createGameSession({ ...level, hazards }, { freeRoam: true });
    run.start();
    for (let frame = 0; frame < 6000; frame++) {
      const rocks = run.hazards;
      for (const [i, first] of rocks.entries()) {
        for (let j = i + 1; j < rocks.length; j++) {
          const second = rocks[j];
          const gap = Math.hypot(first.x - second.x, first.z - second.z) - first.radius - second.radius;
          assert.ok(gap >= 0.3, `${first.id} and ${second.id} have ${gap.toFixed(2)} clearance at ${run.elapsedSec.toFixed(2)}s`);
        }
      }
      run.step(0.05, {});
    }
  }
});

test('campaign: an input-driven baseline completes all 12 missions and the EX challenge', () => {
  const stepSec = 0.016;
  const scanIntervalFrames = 12;
  const maxFrames = Math.ceil(120 / stepSec);

  for (const level of [...LEVELS, EX_LEVEL]) {
    const completedPhases = [];
    const run = createGameSession(level, {
      onEvent(type, payload) {
        if (type === 'phase_complete') completedPhases.push(payload.phaseIndex);
      },
    });
    run.start();
    let lastScanFrame = -scanIntervalFrames;

    for (let frame = 0; frame < maxFrames && run.state === 'playing'; frame++) {
      const { ship, objectives, stardust } = run;
      const distance = (item) => Math.hypot(item.x - ship.x, item.z - ship.z);
      const targets = objectives.filter((item) => !item.completed && !item.locked).map((item) => {
        if (item.kind !== 'collect_stardust') return item;
        const nearestDust = stardust.filter((dust) => !dust.collected).sort((a, b) => distance(a) - distance(b))[0];
        return { ...nearestDust, kind: 'dust', radius: 3.9 };
      });
      targets.sort((a, b) => distance(a) - distance(b));
      const target = targets[0];
      assert.ok(target, `Stage ${level.id} has a reachable next objective`);

      const heading = angleDiff(ship.angle, Math.atan2(target.z - ship.z, target.x - ship.x));
      const brakeDistance = {
        dock: target.radius * 0.52,
        scan: target.scanRadius * 0.64,
        dust: 1,
      }[target.kind] ?? target.radius * 0.4;
      const brake = distance(target) <= brakeDistance || (Math.abs(heading) > 0.69 && ship.speed > 8);
      const targetInScanReach = targets.some((item) =>
        (item.kind === 'scan' && distance(item) <= item.scanRadius - 1.2) ||
        (['pickup_cell', 'collect_crystal'].includes(item.kind) && distance(item) <= 10.6)
      );
      const scanPressed = targetInScanReach && frame - lastScanFrame >= scanIntervalFrames;
      if (scanPressed) lastScanFrame = frame;

      run.step(stepSec, {
        left: heading < -0.08,
        right: heading > 0.08,
        thrust: !brake && Math.abs(heading) < 0.52,
        brake,
        scanPressed,
      });
    }

    assert.equal(run.state, 'victory', `Stage ${level.id} ended in phase ${run.phaseIndex + 1}`);
    assert.deepEqual(completedPhases, level.phases.map((_, index) => index), `Stage ${level.id} completes phases in order`);
  }
});

test('EX Saturn boost aims at the Neptune objective in the next phase', () => {
  const run = createGameSession(EX_LEVEL);
  const origin = run.objectives.find(({ id }) => id === 'l13_sat_boost');
  const destinationPhase = createGameSession({ ...EX_LEVEL, phases: [EX_LEVEL.phases[1]] });
  const target = destinationPhase.objectives.find(({ id }) => id === 'l13_nep_scan');
  const expected = Math.atan2(target.z - origin.z, target.x - origin.x);
  assert.ok(Math.abs(angleDiff(origin.exitHeading, expected)) < 1e-9);
});

test('ghost spans a long flight through to victory at a bounded sample count', () => {
  const level = {
    ...EX_LEVEL,
    focusBodyId: 'sun',
    noDamage: true,
    spawn: { anchorBodyId: 'sun', offset: { dx: 130 } },
    hazards: [],
    stardust: [],
    phases: [{
      id: 'long-run',
      objectives: [{
        id: 'finish', kind: 'gate', anchorBodyId: 'sun', offset: { dx: 220 }, radius: 5,
      }],
    }],
  };
  let runResult;
  const run = createGameSession(level, {
    onEvent(type, payload) {
      if (type === 'victory') runResult = payload;
    },
  });
  run.start();
  for (let frame = 0; frame < 2500; frame++) run.step(0.05, { brake: true });
  run.ship.x = 220;
  run.ship.z = 0;
  run.step(0.05, { brake: true });

  assert.ok(runResult.elapsedSec > 120);
  assert.ok(runResult.ghostPoints.length >= 100 && runResult.ghostPoints.length <= 180);
  assert.deepEqual(runResult.ghostPoints[0], [130, 0]);
  assert.deepEqual(runResult.ghostPoints.at(-1), [run.ship.x, run.ship.z]);
});

test('observatory orbit speed is independent of the flight controls', () => {
  const rates = [0, 1, 10, 50];
  const runs = rates.map(() => {
    const run = createGameSession({ ...EX_LEVEL, hazards: [] }, { freeRoam: true });
    run.start();
    return run;
  });
  const startSimTime = runs[0].simTimeSec;
  for (const [index, run] of runs.entries()) {
    run.step(0.016, { thrust: true, right: true }, rates[index]);
    assert.equal(run.elapsedSec, 0.016);
    assert.equal(run.simTimeSec, startSimTime + 0.016 * rates[index]);
    assert.equal(run.ship.angle, runs[0].ship.angle);
    assert.equal(run.ship.thrustLevel, runs[0].ship.thrustLevel);
  }
  assert.notEqual(runs[3].bodyPositions.get('neptune').x, runs[0].bodyPositions.get('neptune').x);
});

test('signature mechanics: Mercury thermal shadow, Saturn slipstream, Titan sonar reveal, EX_LEVEL & save', () => {
  // 1. Mercury thermal heat & shadow cooling
  const s2 = createGameSession(getLevelById(2));
  s2.start();
  const initialHeat = s2.ship.heat;
  for (let i = 0; i < 60; i++) s2.step(0.016, {});
  assert.ok(s2.ship.heat > initialHeat, 'Sunlit ship builds heat in Mercury Stage 02');
  const merc = s2.bodyPositions.get('mercury');
  const sunDist = Math.hypot(merc.x, merc.z) || 1;
  s2.ship.x = merc.x + (merc.x / sunDist) * 14;
  s2.ship.z = merc.z + (merc.z / sunDist) * 14;
  const hotHeat = s2.ship.heat;
  s2.step(0.016, {});
  assert.equal(s2.ship.inShadow, true, 'Ship behind Mercury enters anti-sun shadow corridor');
  assert.ok(s2.ship.heat < hotHeat, 'Shadow corridor cools down thermal load');

  // 2. Saturn Cassini slipstream tangential acceleration
  const s7 = createGameSession(getLevelById(7));
  s7.start();
  s7.step(0.016, {});
  assert.equal(s7.ship.inSlipstream, true, 'Stage 07 spawn sits inside Saturn Cassini slipstream band');
  assert.ok(s7.ship.speed > 0, 'Slipstream accelerates ship along orbital gap');

  // 3. Titan amber haze sonar reveal
  const s8 = createGameSession(getLevelById(8));
  s8.start();
  assert.equal(s8.sonarRevealTimer, 0);
  s8.triggerScan();
  assert.ok(s8.sonarRevealTimer > 4, 'Stage 08 scan triggers sonar reveal window');

  // 4. EX Stage 13 + ghost & hangar save persistence
  assert.equal(getLevelById(13)?.saveId, 'heliopause-ex');
  const s13 = createGameSession(EX_LEVEL);
  s13.start();
  s13.step(0.016, { thrust: true });
  assert.equal(s13.state, 'playing');

  const store = resetSave({});
  store.hangar.skin = 'cassini';
  store.hangar.module = 'scanner';
  recordLevelResult(store, EX_LEVEL.id, {
    stars: 3,
    timeSec: 88.5,
    score: 4200,
    levelOverride: EX_LEVEL,
    ghostPoints: [[1, 2], [3, 4], [5, 6]],
  });
  assert.equal(store.levels['heliopause-ex'].stars, 3);
  assert.equal(store.ghosts['heliopause-ex'].points.length, 3);
  assert.equal(store.hangar.skin, 'cassini');
});

test('gameSession: render state interpolation, skipSnapshot equivalence, and unified radar range', () => {
  assert.equal(RADAR_MAX_RANGE, 135, 'Radar data collection range matches 135-unit display radius');

  // Compare standard step() vs step({ skipSnapshot: true }) + updateTrajectory() + getHudSnapshot()
  const sA = createGameSession(getLevelById(1));
  const sB = createGameSession(getLevelById(1));
  sA.start();
  sB.start();

  // After start(), getRenderState(0) should match current state with zero jump
  const startRender = sB.getRenderState(0);
  assert.equal(startRender.ship.x, sB.ship.x);
  assert.equal(startRender.ship.z, sB.ship.z);
  assert.equal(startRender.ship.angle, sB.ship.angle);

  let snapA;
  for (let i = 0; i < 6; i++) {
    snapA = sA.step(0.016, { thrust: true, right: true });
    const skipped = sB.step(0.016, { thrust: true, right: true }, 1, { skipSnapshot: true });
    assert.equal(skipped, null);
  }
  sB.updateTrajectory();
  const snapB = sB.getHudSnapshot();
  assert.deepEqual(snapB.ship, snapA.ship);
  assert.deepEqual(sB.trajectory, sA.trajectory);

  // Interpolation midpoint between prev and current step
  const r0 = sB.getRenderState(0);
  const x0 = r0.ship.x;
  const z0 = r0.ship.z;
  const a0 = r0.ship.angle;
  const r1 = sB.getRenderState(1);
  const x1 = r1.ship.x;
  const z1 = r1.ship.z;
  const a1 = r1.ship.angle;
  const rMid = sB.getRenderState(0.5);
  assert.ok(Math.abs(rMid.ship.x - (x0 + x1) * 0.5) < 1e-9);
  assert.ok(Math.abs(rMid.ship.z - (z0 + z1) * 0.5) < 1e-9);
  assert.ok(Math.abs(rMid.ship.angle - (a0 + angleDiff(a0, a1) * 0.5)) < 1e-9);

  // snapToBody resets prev state cleanly (no jump on alpha=0)
  const roam = createGameSession(EX_LEVEL, { freeRoam: true });
  roam.start();
  roam.snapToBody('saturn');
  assert.equal(roam.getRenderState(0).ship.x, roam.ship.x);
  assert.equal(roam.getRenderState(0).ship.z, roam.ship.z);

  // Radar blips include targets between 110 and 135 units
  const probe = sB.probe;
  if (probe) {
    probe.phaseMin = 0;
    probe.offset = { dx: 122, dz: 0 };
    sB.step(0.016, {});
    const dist = Math.hypot(sB.probe.x - sB.ship.x, sB.probe.z - sB.ship.z);
    if (dist > 110 && dist <= 135) {
      assert.ok(sB.getHudSnapshot().radarBlips.some((b) => b.kind === 'probe'));
    }
  }
});

test('contracts: all 13 stages pass validateLevel, SSOT hangar/mastery sync, and HTML DOM IDs match JS', () => {
  const allStages = [...LEVELS, EX_LEVEL];
  assert.equal(allStages.length, 13);
  for (const level of allStages) {
    const errors = validateLevel(level, BODIES_BY_ID);
    assert.deepEqual(errors, [], `Stage ${level.code || level.id} validation failed: ${errors.join('; ')}`);
    const rule = getMasteryRule(level);
    assert.ok(rule && typeof rule.evaluate === 'function', `Stage ${level.id} mastery rule valid`);
  }

  // Hangar SSOT integrity
  assert.equal(HANGAR_SKINS.length, VALID_SKINS.size);
  assert.equal(HANGAR_MODULES.length, VALID_MODULES.size);
  assert.ok(getModuleModifiers('balanced').shieldRegenScale > 1);
  assert.ok(getModuleModifiers('scanner').scanRadiusScale > 1);
  assert.ok(getModuleModifiers('magnet').magnetRadiusScale > 1);
  assert.ok(getModuleModifiers('warp').energyRegenScale > 1);
  assert.ok(Object.keys(MASTERY_RULES).length >= 7);

  // Clamp NaN safety
  assert.equal(clamp(NaN, 0, 10), 0);

  // DOM ID contract: every getElementById(...) in src/ must exist in index.html
  const html = fs.readFileSync(path.resolve('index.html'), 'utf8');
  const htmlIds = new Set([...html.matchAll(/\bid=["']([^"']+)["']/g)].map((m) => m[1]));
  const uiFiles = [
    'src/main.js',
    'src/ui/hud.js',
    'src/ui/menus.js',
    'src/ui/codexModal.js',
    'src/ui/photoOverlay.js',
    'src/ui/observatoryOverlay.js',
  ];
  for (const rel of uiFiles) {
    const code = fs.readFileSync(path.resolve(rel), 'utf8');
    for (const m of code.matchAll(/getElementById\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      assert.ok(htmlIds.has(m[1]), `${rel} references missing HTML id="${m[1]}"`);
    }
  }
});

test('Phase 1-4 regressions: Mercury sun-outward wind, Neptune warp mod, Saturn slipstreamTimer, Pluto drift, save backup/import', () => {
  // 1. Mercury solar wind blows AWAY from the Sun (dot(force, pos) > 0)
  const s2 = createGameSession(getLevelById(2));
  s2.start();
  s2.step(0.016, {});
  const wind = s2.hazards.find((h) => h.id === 'l2m_wind1');
  assert.ok(wind, 'Mercury l2m_wind1 exists');
  assert.ok(wind.forceX * wind.x + wind.forceZ * wind.z > 0, 'Mercury solar wind must push radially away from Sun');

  // 2. Neptune warp mod slows cold-sector energy drain
  const shipNormal = createShipState({ x: 0, z: 0 });
  const shipWarp = createShipState({ x: 0, z: 0 });
  stepShipPhysics(shipNormal, {}, 0.5, [], [], { energyDrainPerSec: 6.5, energyRegenScale: 1 });
  stepShipPhysics(shipWarp, {}, 0.5, [], [], { energyDrainPerSec: 6.5, energyRegenScale: 1.2 });
  assert.ok(shipWarp.energy > shipNormal.energy, 'warp module must slow Neptune cold-sector drain');

  // 3. Saturn slipstream activates slipstreamTimer carryover
  const shipRing = createShipState({ x: 19.4, z: 0, vx: 0, vz: 10 });
  const slip = [{ type: 'slipstream', anchorPos: { x: 0, z: 0 }, orbitRadius: 19.4, halfWidth: 3.4, direction: 1 }];
  stepShipPhysics(shipRing, {}, 0.016, [], slip);
  assert.ok(shipRing.inSlipstream && shipRing.slipstreamTimer > 1.0, 'slipstreamTimer activates inside Cassini gap');

  // 4. Pluto low-drag scale keeps more coasting speed than default drag
  const shipEarth = createShipState({ x: 0, z: 0, vx: 25, vz: 0 });
  const shipPluto = createShipState({ x: 0, z: 0, vx: 25, vz: 0 });
  stepShipPhysics(shipEarth, {}, 0.4, [], [], { linearDragScale: 1 });
  stepShipPhysics(shipPluto, {}, 0.4, [], [], { linearDragScale: getLevelById(11).linearDragScale });
  assert.ok(shipPluto.vx > shipEarth.vx, 'Pluto low-drag preserves more drift momentum');

  // 5. Corrupted v2 save falls back to legacy backup + JSON export/import roundtrip
  const mem = createMemoryStorage();
  mem.setItem('solaris-odyssey-save-v1', JSON.stringify({
    version: 1,
    levels: { '1': { completed: true, stars: 3, bestTimeSec: 25, bestScore: 3000 } },
    unlockedCodex: ['earth', 'moon', 'apollo11'],
  }));
  mem.setItem(SAVE_KEY, '{corrupted json!!!');
  const recovered = loadSave(mem);
  assert.equal(recovered.levels['earth-moon']?.stars, 3);
  const exported = serializeSaveForExport(recovered);
  const imported = parseImportedSave(exported);
  assert.equal(imported?.levels['earth-moon']?.stars, 3);
  assert.equal(parseImportedSave('not-json'), null);
});

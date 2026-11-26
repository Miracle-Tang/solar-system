import test from 'node:test';
import assert from 'node:assert/strict';

import { angleDiff } from '../src/core/math.js';
import { BODIES, BODIES_BY_ID, PROBES, ALL_CODEX, CODEX_BY_ID } from '../src/core/codexData.js';
import {
  SAVE_KEY,
  DEFAULT_SETTINGS,
  loadSave,
  writeSave,
  recordLevelResult,
  unlockCodexIds,
  resetSave,
} from '../src/core/save.js';
import { getBodyPosition3D, getOrbitPoints3D } from '../src/game/orbits.js';
import {
  SHIP_CONFIG,
  createShipState,
  stepShipPhysics,
  computeTrajectoryPreview,
} from '../src/game/physics.js';
import { CHAPTERS, LEVELS, getLevelById } from '../src/game/levels.js';
import { createGameSession } from '../src/game/gameSession.js';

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

function steerTowards(ship, tx, tz, stopRadius = 0) {
  const dx = tx - ship.x;
  const dz = tz - ship.z;
  const dist = Math.hypot(dx, dz);
  if (dist <= stopRadius) {
    return { thrust: false, brake: true, left: false, right: false, dash: false, scan: false };
  }
  const desired = Math.atan2(dz, dx);
  const diff = angleDiff(ship.angle, desired);
  const aligned = Math.abs(diff) < 0.42;
  return {
    thrust: aligned,
    brake: !aligned && ship.speed > 10,
    left: diff < -0.06,
    right: diff > 0.06,
    dash: aligned && dist > 30 && ship.energy >= SHIP_CONFIG.dashCost,
    scan: false,
  };
}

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

test('codexData: 18 bodies, 12 historical probes, 30 total codex entries, and typo fixed', () => {
  assert.equal(BODIES.length, 18, '18 celestial bodies including Enceladus & Titan');
  assert.equal(PROBES.length, 12, '12 historical probes (1 per stage)');
  assert.equal(ALL_CODEX.length, 30, '30 total codex entries');
  assert.equal(CODEX_BY_ID.size, 30);

  const earth = BODIES_BY_ID.get('earth');
  assert.ok(earth && !earth.fun.includes('目前目前'), 'Earth fun fact has typo fixed');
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
    assert.ok(session.activePrimaryTarget, `L${lvl.id} initializes activePrimaryTarget`);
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
  let scannedProbe = false;
  let sawComboTimer = false;
  let sawPrimaryTarget = false;

  for (let frame = 0; frame < 55 * 60 && session.state === 'playing'; frame++) {
    const snap = session.getHudSnapshot();
    if (snap.comboTimer01 > 0) sawComboTimer = true;
    if (snap.activePrimaryTarget && session.activePrimaryTarget) sawPrimaryTarget = true;

    let input = { thrust: false, brake: false, left: false, right: false, dash: false, scan: false };

    if (session.phaseIndex === 0) {
      const target = session.objectives.find((o) => !o.completed);
      if (target) {
        input = steerTowards(session.ship, target.x, target.z, 6);
        if (Math.hypot(target.x - session.ship.x, target.z - session.ship.z) <= target.scanRadius - 2) {
          input.scan = true;
        }
      }
    } else if (session.phaseIndex === 1) {
      const dust = session.stardust
        .filter((d) => !d.collected)
        .sort(
          (a, b) =>
            Math.hypot(a.x - session.ship.x, a.z - session.ship.z) -
            Math.hypot(b.x - session.ship.x, b.z - session.ship.z)
        )[0];
      if (dust) input = steerTowards(session.ship, dust.x, dust.z, 1);
    } else if (session.phaseIndex === 2) {
      if (!scannedProbe && session.probe && !session.probe.found) {
        input = steerTowards(session.ship, session.probe.x, session.probe.z, 5);
        if (Math.hypot(session.probe.x - session.ship.x, session.probe.z - session.ship.z) <= 10) {
          input.scan = true;
          scannedProbe = true;
        }
      } else {
        const dock = session.objectives[0];
        input = steerTowards(session.ship, dock.x, dock.z, dock.radius * 0.55);
      }
    }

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
    probeFound: true,
    unlockIds: ['titan', 'huygens'],
  });
  assert.deepEqual(rec.newlyUnlocked, ['titan', 'huygens']);
  writeSave(initial, storage);

  const reloaded = loadSave(storage);
  assert.ok(storage.getItem(SAVE_KEY));
  assert.equal(reloaded.levels['8'].stars, 3);
  assert.equal(reloaded.levels['8'].bestTimeSec, 54.2);
  assert.equal(reloaded.levels['8'].bestScore, 6100);
  assert.equal(reloaded.levels['8'].probeFound, true);
  assert.deepEqual(reloaded.unlockedCodex, ['titan', 'huygens']);

  assert.deepEqual(unlockCodexIds(reloaded, ['titan', 'pluto']), ['pluto']);
  const wiped = resetSave(storage);
  assert.deepEqual(wiped.unlockedCodex, []);
  assert.deepEqual(loadSave(storage).levels, {});
});

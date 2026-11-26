import test from 'node:test';
import assert from 'node:assert/strict';

import { TAU, angleDiff } from '../src/core/math.js';
import { BODIES, BODIES_BY_ID, PROBES, CODEX_BY_ID } from '../src/core/codexData.js';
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
import { LEVELS, getLevelById } from '../src/game/levels.js';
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

test('orbits: deterministic 3D positions, moon hierarchy, and comet ellipse', () => {
  const sun = BODIES_BY_ID.get('sun');
  const earth = BODIES_BY_ID.get('earth');
  const moon = BODIES_BY_ID.get('moon');
  const comet = BODIES_BY_ID.get('comet');

  assert.deepEqual(getBodyPosition3D(sun, 123), { x: 0, y: 0, z: 0 });

  const e1 = getBodyPosition3D(earth, 42.5, BODIES_BY_ID);
  const e2 = getBodyPosition3D(earth, 42.5, BODIES_BY_ID);
  assert.deepEqual(e1, e2, 'orbit evaluation must be deterministic');
  assert.ok(Math.abs(Math.hypot(e1.x, e1.z) - earth.r) < 1e-6, 'Earth stays on circular orbital radius');

  const mPos = getBodyPosition3D(moon, 42.5, BODIES_BY_ID);
  const moonDistToEarth = Math.hypot(mPos.x - e1.x, mPos.z - e1.z);
  assert.ok(Math.abs(moonDistToEarth - moon.r) < 1e-5, 'Moon stays at orbital distance around Earth');

  // Comet orbit points include perihelion ~ a*(1-e) and aphelion ~ a*(1+e)
  const cometOrbit = getOrbitPoints3D(comet, 128);
  assert.equal(cometOrbit.length, 129);
  const radii = cometOrbit.map((p) => Math.hypot(p.x, p.z));
  const minR = Math.min(...radii);
  const maxR = Math.max(...radii);
  const expectedPeri = comet.a * (1 - comet.e);
  const expectedAph = comet.a * (1 + comet.e);
  assert.ok(Math.abs(minR - expectedPeri) < 2, `Comet perihelion ${minR} near ${expectedPeri}`);
  assert.ok(Math.abs(maxR - expectedAph) < 2, `Comet aphelion ${maxR} near ${expectedAph}`);
});

test('codexData: Earth description typo fixed and all 24 entries registered', () => {
  const earth = BODIES_BY_ID.get('earth');
  assert.ok(earth, 'Earth exists in BODIES_BY_ID');
  assert.ok(!earth.fun.includes('目前目前'), 'Earth fun fact must not contain duplicate typo');
  assert.equal(PROBES.length, 8, '8 hidden probes registered');
  assert.equal(CODEX_BY_ID.size, BODIES.length + PROBES.length);
});

test('physics: acceleration, turning/roll, rapid braking, and warp dash immunity', () => {
  const ship = createShipState({ x: 0, z: 0, angle: 0 });

  // Accelerate forward for 1.5s
  for (let i = 0; i < 90; i++) {
    stepShipPhysics(ship, { thrust: true }, 1 / 60, [], []);
  }
  assert.ok(ship.speed > 26 && ship.speed <= SHIP_CONFIG.maxSpeed + 0.5, `Cruise speed ${ship.speed}`);
  assert.ok(ship.x > 15, 'Ship moved along +X when heading=0');

  // Brake to near-stop in ~0.45s
  for (let i = 0; i < 27; i++) {
    stepShipPhysics(ship, { brake: true }, 1 / 60, [], []);
  }
  assert.ok(ship.speed < 2.2, `Braking should bring ship near stop in ~0.45s, got ${ship.speed}`);

  // Turn right and verify roll banking + positive angle change
  const angleBefore = ship.angle;
  for (let i = 0; i < 20; i++) {
    stepShipPhysics(ship, { right: true }, 1 / 60, [], []);
  }
  assert.ok(ship.angle > angleBefore + 0.4, 'Right turn increases XZ heading angle');
  assert.ok(ship.roll > 0.15 && ship.roll <= SHIP_CONFIG.maxRoll + 1e-3, `Roll banking ${ship.roll}`);

  // Warp dash consumes energy, boosts speed, and passes safely through an active heatwave
  const energyBefore = ship.energy;
  const heatwave = [
    {
      id: 'hw1',
      type: 'heatwave',
      x: ship.x - 10,
      z: ship.z,
      active: true,
      currentRadius: 10,
      thickness: 4,
    },
  ];
  const res = stepShipPhysics(ship, { dash: true }, 1 / 60, [], heatwave);
  assert.equal(res.damageTaken, 0, 'Warp dash grants hazard immunity');
  assert.ok(ship.dashTimer > 0, 'Dash timer active');
  assert.ok(ship.energy <= energyBefore - SHIP_CONFIG.dashCost + 0.5, 'Dash consumes energy');
  assert.ok(ship.speed > SHIP_CONFIG.maxSpeed + 15, `Dash burst speed ${ship.speed}`);
});

test('physics: softened gravity, trajectory preview, planet elastic bounce, and shield regeneration', () => {
  const jupiter = { id: 'jupiter', name: '木星', x: 30, y: 0, z: 0, size: 11.5, gravityMass: 230 };
  const ship = createShipState({ x: 0, z: 18, vx: 12, vz: 0, angle: 0 });

  // Step once inside Jupiter gravity well
  const gravRes = stepShipPhysics(ship, {}, 1 / 60, [jupiter], []);
  assert.ok(gravRes.nearestGravityBody, 'Detects Jupiter gravity well');
  assert.equal(gravRes.nearestGravityBody.id, 'jupiter');
  assert.ok(gravRes.gravityStrength > 0.1, `Gravity strength ${gravRes.gravityStrength}`);
  assert.ok(ship.vz < 0, 'Softened gravity bends velocity toward Jupiter (-Z)');

  // Trajectory preview returns curved points
  const preview = computeTrajectoryPreview(ship, [jupiter], 28, 0.065);
  assert.ok(preview.length >= 10, 'Trajectory preview produces curve points');
  assert.ok(preview[preview.length - 1].z < preview[0].z, 'Trajectory arcs toward Jupiter');

  // Slam into Jupiter atmosphere -> elastic bounce outward + 1 damage (never instant kill)
  const slamShip = createShipState({ x: 30 - 14.2, z: 0, vx: 28, vz: 0, angle: 0 });
  const bounceRes = stepShipPhysics(slamShip, {}, 1 / 60, [jupiter], []);
  assert.equal(bounceRes.damageTaken, 1, 'Hard atmosphere slam deals 1 shield damage');
  assert.equal(slamShip.shield, 2, 'Never instant-kills from full shields');
  assert.ok(slamShip.vx < 0, 'Elastic bounce repels ship outward');
  assert.ok(slamShip.invulnTimer > 1.0, 'Grants invulnerability window');

  // Invulnerability prevents immediate second hit
  const secondHit = stepShipPhysics(
    slamShip,
    {},
    1 / 60,
    [],
    [{ id: 'r1', type: 'rock', x: slamShip.x, z: slamShip.z, radius: 4, active: true }]
  );
  assert.equal(secondHit.damageTaken, 0, 'Invulnerability prevents rapid double-hit');

  // Shield regenerates +1 after 6.5s without damage
  let regenEvent = false;
  for (let i = 0; i < 420; i++) {
    const r = stepShipPhysics(slamShip, { brake: true }, 1 / 60, [], []);
    if (r.events.some((e) => e.type === 'shield_regen')) regenEvent = true;
  }
  assert.ok(regenEvent, 'Emits shield_regen event after safe cooldown');
  assert.equal(slamShip.shield, 3, 'Shield regenerated back to max');
});

test('levels: all 8 stages valid, scenic alignment for L7 & L8, and safe spawns', () => {
  assert.equal(LEVELS.length, 8, 'Exactly 8 campaign levels');

  for (let i = 0; i < 8; i++) {
    const lvl = LEVELS[i];
    assert.equal(lvl.id, i + 1);
    assert.equal(getLevelById(lvl.id), lvl);
    assert.ok(BODIES_BY_ID.has(lvl.focusBodyId), `L${lvl.id} valid focusBodyId`);
    assert.ok(lvl.recommendedTimeSec >= 45 && lvl.recommendedTimeSec <= 95);
    assert.ok(lvl.phases.length >= 2, `L${lvl.id} has multi-phase structure`);
    assert.ok(lvl.stardust.length >= 8, `L${lvl.id} has stardust`);
    assert.ok(CODEX_BY_ID.has(lvl.hiddenProbeId), `L${lvl.id} valid hiddenProbeId`);
    for (const uid of lvl.unlockBodyIds) {
      assert.ok(CODEX_BY_ID.has(uid), `L${lvl.id} unlock ${uid} exists in codex`);
    }

    // Spawn must not overlap any planet atmosphere and must start near the action
    const session = createGameSession(lvl);
    for (const body of session.bodies) {
      const dist = Math.hypot(session.ship.x - body.x, session.ship.z - body.z);
      assert.ok(
        dist > body.size + SHIP_CONFIG.atmospherePadding,
        `L${lvl.id} spawn too close to ${body.id} (dist=${dist.toFixed(1)})`
      );
    }
    const firstObj = session.objectives[0];
    const startDist = Math.hypot(firstObj.x - session.ship.x, firstObj.z - session.ship.z);
    assert.ok(startDist < 75, `L${lvl.id} starts in the action (dist to first obj=${startDist.toFixed(1)})`);
  }

  // Level 7 scenic alignment: Uranus & Neptune in close conjunction
  const l7 = getLevelById(7);
  const uPos = getBodyPosition3D(BODIES_BY_ID.get('uranus'), l7.startSimTimeSec, BODIES_BY_ID);
  const nPos = getBodyPosition3D(BODIES_BY_ID.get('neptune'), l7.startSimTimeSec, BODIES_BY_ID);
  const unDist = Math.hypot(nPos.x - uPos.x, nPos.z - uPos.z);
  assert.ok(unDist < 65, `Level 7 Uranus-Neptune conjunction distance ${unDist.toFixed(1)} < 65`);

  // Level 8 scenic alignment: Halley's Comet near perihelion
  const l8 = getLevelById(8);
  const cPos = getBodyPosition3D(BODIES_BY_ID.get('comet'), l8.startSimTimeSec, BODIES_BY_ID);
  const cSunDist = Math.hypot(cPos.x, cPos.z);
  assert.ok(cSunDist < 95, `Level 8 Comet near perihelion (r=${cSunDist.toFixed(1)} < 95)`);
});

test('gameSession: full simulated playthrough of Level 1 (P1 -> P2 -> Probe -> P3 -> 3-star Victory)', () => {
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

  // Verify pause & resume freeze gameplay clock
  session.pause();
  assert.equal(session.state, 'paused');
  session.step(0.05, { thrust: true });
  assert.equal(session.elapsedSec, 0, 'Clock must not advance while paused');
  session.resume();
  assert.equal(session.state, 'playing');

  const dt = 1 / 60;
  let scannedProbe = false;

  // Run autonomous pilot for up to 55 simulated seconds
  for (let frame = 0; frame < 55 * 60 && session.state === 'playing'; frame++) {
    const snap = session.getHudSnapshot();
    let input = { thrust: false, brake: false, left: false, right: false, dash: false, scan: false };

    if (session.phaseIndex === 0) {
      // Phase 1: fly to each uncompleted beacon and scan
      const target = session.objectives.find((o) => !o.completed);
      if (target) {
        input = steerTowards(session.ship, target.x, target.z, 6);
        if (Math.hypot(target.x - session.ship.x, target.z - session.ship.z) <= target.scanRadius - 2) {
          input.scan = true;
        }
      }
    } else if (session.phaseIndex === 1) {
      // Phase 2: collect 8 stardust
      const dust = session.stardust
        .filter((d) => !d.collected)
        .sort(
          (a, b) =>
            Math.hypot(a.x - session.ship.x, a.z - session.ship.z) -
            Math.hypot(b.x - session.ship.x, b.z - session.ship.z)
        )[0];
      if (dust) {
        input = steerTowards(session.ship, dust.x, dust.z, 1);
      }
    } else if (session.phaseIndex === 2) {
      // Phase 3: detour to scan hidden Apollo 11 probe first, then dock inside Moon capture ring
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

    assert.ok(snap.radarBlips.length >= 0);
    session.step(dt, input);
  }

  assert.equal(session.state, 'victory', `Level 1 should reach victory (elapsed=${session.elapsedSec.toFixed(1)}s)`);
  assert.ok(session.probeFound, 'Apollo 11 hidden probe scanned');
  assert.ok(session.stardustCollected >= 8, `Collected ${session.stardustCollected} stardust`);
  assert.equal(session.damageTaken, 0, 'Level 1 has zero lethal damage');
  assert.equal(session.result.stars, 3, 'Completed cleanly under time for 3 stars');
  assert.deepEqual(session.result.unlockIds, ['earth', 'moon', 'apollo11']);
  assert.ok(events.some((e) => e.type === 'probe_found'), 'probe_found event emitted');
  assert.ok(events.filter((e) => e.type === 'phase_complete').length === 3, 'All 3 phases completed');
  assert.ok(events.some((e) => e.type === 'victory'), 'victory event emitted');
});

test('gameSession: defeat state when shields drop to 0', () => {
  const level3 = getLevelById(3);
  const events = [];
  const session = createGameSession(level3, {
    onEvent(type, payload) {
      events.push({ type, payload });
    },
  });
  session.start();

  // Repeatedly place ship directly into an active orbiting Phobos debris rock after invuln expires
  for (let hit = 0; hit < 3; hit++) {
    const rock = session.hazards.find((h) => h.visible && h.type === 'rock');
    assert.ok(rock, 'Level 3 has active rock hazard');
    session.ship.invulnTimer = 0;
    session.ship.dashTimer = 0;
    session.ship.x = rock.x + 0.5;
    session.ship.z = rock.z;
    session.step(1 / 60, {});
  }

  assert.equal(session.state, 'failed', 'Session transitions to failed when shields hit 0');
  assert.equal(session.ship.shield, 0);
  assert.equal(session.result.victory, false);
  assert.equal(session.result.stars, 0);
  assert.ok(events.some((e) => e.type === 'failed'), 'failed event emitted');
});

test('gameSession: Level 5 Jupiter boost ring & Level 7 sequential warp gates', () => {
  // Level 5 slingshot boost ring advances Phase 1 -> Phase 2 (4 Galilean moons)
  const session5 = createGameSession(getLevelById(5));
  session5.start();
  const ring = session5.objectives[0];
  session5.ship.x = ring.x;
  session5.ship.z = ring.z;
  session5.step(1 / 60, {});
  assert.equal(session5.phaseIndex, 1, 'Jupiter slingshot ring advances to Galilean moons phase');
  assert.equal(session5.objectives.length, 4, 'All 4 Galilean moons become targets');
  assert.ok(session5.ship.boostTimer > 3, 'Slingshot grants super-velocity boost timer');

  // Level 7 sequential warp gates in Phase 2
  const session7 = createGameSession(getLevelById(7));
  session7.start();
  // Collect all 3 energy cells in Phase 1
  for (const cell of [...session7.objectives]) {
    session7.ship.x = cell.x;
    session7.ship.z = cell.z;
    session7.step(1 / 60, {});
  }
  assert.equal(session7.phaseIndex, 1, 'Level 7 advances to Phase 2 warp gates');
  const [g1, g2, g3] = session7.objectives;
  assert.equal(g1.locked, false);
  assert.equal(g2.locked, true);
  assert.equal(g3.locked, true);

  // Flying into gate 2 before gate 1 must NOT complete gate 2
  session7.ship.x = g2.x;
  session7.ship.z = g2.z;
  session7.step(1 / 60, {});
  assert.equal(g2.completed, false, 'Locked sequential gate cannot be triggered early');

  // Completing gate 1 unlocks gate 2
  session7.ship.x = g1.x;
  session7.ship.z = g1.z;
  session7.step(1 / 60, {});
  assert.equal(g1.completed, true);
  assert.equal(g2.locked, false, 'Gate 2 unlocks after Gate 1');
});

test('save: persistence, level records, codex deduplication, and reset', () => {
  const storage = createMemoryStorage();
  const initial = loadSave(storage);
  assert.deepEqual(initial.settings, DEFAULT_SETTINGS);
  assert.deepEqual(initial.unlockedCodex, []);

  const rec = recordLevelResult(initial, 1, {
    stars: 3,
    timeSec: 42.3,
    score: 4850,
    probeFound: true,
    unlockIds: ['earth', 'moon', 'apollo11'],
  });
  assert.deepEqual(rec.newlyUnlocked, ['earth', 'moon', 'apollo11']);
  writeSave(initial, storage);

  const reloaded = loadSave(storage);
  assert.ok(storage.getItem(SAVE_KEY), 'Written under SAVE_KEY');
  assert.equal(reloaded.levels['1'].stars, 3);
  assert.equal(reloaded.levels['1'].bestTimeSec, 42.3);
  assert.equal(reloaded.levels['1'].bestScore, 4850);
  assert.equal(reloaded.levels['1'].probeFound, true);
  assert.deepEqual(reloaded.unlockedCodex, ['earth', 'moon', 'apollo11']);

  // Deduplication on repeated unlock
  const dup = unlockCodexIds(reloaded, ['earth', 'venus']);
  assert.deepEqual(dup, ['venus']);

  // Reset restores fresh state
  const wiped = resetSave(storage);
  assert.deepEqual(wiped.unlockedCodex, []);
  assert.deepEqual(loadSave(storage).levels, {});
});

import test from 'node:test';
import assert from 'node:assert/strict';

import { pilotFirstMission } from '../first-mission-pilot.mjs';
import { angleDiff } from '../../src/core/math.js';
import { recordLevelResult, resetSave } from '../../src/core/save.js';
import { SHIP_CONFIG } from '../../src/game/physics.js';
import { LEVELS, EX_LEVEL, getLevelById } from '../../src/game/levels.js';
import { createGameSession, RADAR_MAX_RANGE } from '../../src/game/gameSession.js';
import { getBoostApproach } from '../../src/game/session/objectives.js';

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
  let sawRemainingStardust = false;
  let sawDockApproach = false;
  let sawDockCapture = false;

  for (let frame = 0; frame < 55 * 60 && session.state === 'playing'; frame++) {
    const snap = session.getHudSnapshot();
    if (snap.comboTimer01 > 0) sawComboTimer = true;
    if (snap.activePrimaryTarget) sawPrimaryTarget = true;
    if (snap.phaseIndex === 1) {
      assert.equal(snap.remainingStardust, 6 - snap.stardustCollected);
      sawRemainingStardust = true;
    }
    if (snap.dockingTarget && !snap.dockingTarget.inRange) sawDockApproach = true;
    if (snap.dockingTarget?.inRange && snap.dockingTarget.speedQualified) sawDockCapture = true;

    const input = pilotFirstMission(session);
    session.step(dt, input);
  }

  assert.equal(session.state, 'victory', `Level 1 victory (elapsed=${session.elapsedSec.toFixed(1)}s)`);
  assert.ok(session.probeFound, 'Apollo 11 probe found');
  assert.equal(session.result.stars, 3, '3-star rating');
  assert.deepEqual(session.result.unlockIds, ['earth', 'moon', 'apollo11']);
  assert.ok(sawComboTimer, 'comboTimer01 populated on stardust combo');
  assert.ok(sawPrimaryTarget, 'activePrimaryTarget populated');
  assert.ok(sawRemainingStardust, 'Tutorial exposes remaining stardust during collection');
  assert.ok(sawDockApproach, 'Approach guidance appears outside the capture ring');
  assert.ok(sawDockCapture, 'Capture guidance appears at low relative speed inside the ring');

  const lockEvents = events.filter((e) => e.type === 'lock_ready');
  assert.ok(lockEvents.length >= 2 && lockEvents.length <= 12, `lock_ready fired cleanly (${lockEvents.length})`);
  assert.ok(events.some((e) => e.type === 'dock_tick'), 'dock_tick emitted during Moon docking');

  for (const type of ['pickup', 'scan', 'objective_complete', 'probe_found']) {
    const ev = events.find((e) => e.type === type);
    assert.ok(ev && Number.isFinite(ev.payload.x) && Number.isFinite(ev.payload.z), `${type} payload has x,z`);
  }
});

test('gameSession: full Stage 08 Titan Haze Descent playthrough (Enceladus -> Titan beacons -> Huygens -> Dock)', () => {
  const level8 = getLevelById(8);
  const session = createGameSession(level8);
  session.start();

  for (const obj of [...session.objectives]) {
    session.ship.x = obj.x;
    session.ship.z = obj.z;
    session.step(1 / 60, {});
  }
  assert.equal(session.phaseIndex, 1, 'Advances to Titan atmospheric drop-beacons phase');

  for (const obj of [...session.objectives]) {
    session.ship.x = obj.x;
    session.ship.z = obj.z;
    session.step(1 / 60, {});
    session.triggerScan();
    for (let k = 0; k < 10; k++) session.step(0.05, { brake: true });
  }
  assert.equal(session.phaseIndex, 2, 'Advances to Titan capture ring dock phase');

  session.ship.x = session.probe.x;
  session.ship.z = session.probe.z;
  for (let k = 0; k < 10; k++) session.step(0.05, { brake: true });
  session.triggerScan();
  assert.equal(session.probeFound, true, 'Huygens probe scanned');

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
    const exitTarget = id === 6
      ? run.objectives.find((objective) => objective.id === ring.boostTowardObjectiveId)
      : exit;
    const exitAngle = Math.atan2(exitTarget.z - ring.z, exitTarget.x - ring.x);
    assert.ok(Math.abs(angleDiff(run.ship.angle, exitAngle)) < 0.02);
    assert.ok(Math.hypot(run.ship.vx, run.ship.vz) >= ring.boostSpeed - 0.01);
    run.step(1 / 60);
    assert.equal(boosts.length, 1);
  }
});

test('a precise Jupiter entry gets a faster launch than a slow entry', () => {
  const boosts = [];
  const run = createGameSession(getLevelById(6), {
    onEvent(type, payload) {
      if (type === 'boost') boosts.push(payload);
    },
  });
  run.start();
  const ring = run.objectives[0];
  const heading = ring.exitHeading;
  assert.equal(getBoostApproach({ vx: 12, vz: 0 }, 0), 'too-slow');
  assert.equal(getBoostApproach({ vx: 0, vz: 30 }, 0), 'off-angle');
  assert.equal(getBoostApproach({ vx: 30, vz: 0 }, 0), 'precise');
  Object.assign(run.ship, {
    x: ring.x, z: ring.z, angle: heading,
    vx: Math.cos(heading) * 30, vz: Math.sin(heading) * 30,
  });
  run.step(0.016);
  assert.equal(boosts[0].precision, true);
  assert.equal(boosts[0].approach, 'precise');
  assert.ok(Math.hypot(run.ship.vx, run.ship.vz) >= ring.precisionBoostSpeed - 0.01);
});

test('Enceladus samples require an inactive plume and a physical fly-through', () => {
  const run = createGameSession(getLevelById(14));
  run.start();
  const entry = run.objectives[0];
  Object.assign(run.ship, { x: entry.x, z: entry.z, vx: 0, vz: 0 });
  run.step(0.016);
  assert.equal(run.phaseIndex, 1);
  const hazard = run.hazards[0];
  while (!hazard.active && run.elapsedSec < 5) run.step(0.016);
  assert.ok(hazard.active);

  const sample = run.objectives[0];
  Object.assign(run.ship, { x: sample.x, z: sample.z, vx: 0, vz: 0 });
  run.step(0.016, { scanPressed: true });
  assert.equal(sample.completed, false);
  while (hazard.active && run.elapsedSec < 6) {
    Object.assign(run.ship, { x: sample.x, z: sample.z, vx: 0, vz: 0 });
    run.step(0.016);
  }
  assert.equal(sample.completed, true);
  assert.equal(run.objectives[1].locked, false);
});

test('gameSession: reports missed scans, insufficient dash energy, and docking telemetry', () => {
  const deniedEvents = [];
  const scanEvents = [];
  const session = createGameSession(getLevelById(1), {
    onEvent(type, payload) {
      if (type === 'dash_denied') deniedEvents.push(payload);
      if (type === 'scan') scanEvents.push(payload);
    },
  });
  session.start();
  const nearest = session.getHudSnapshot().activePrimaryTarget;
  assert.equal(session.triggerScan().hits, 0);
  assert.equal(scanEvents[0].missedTarget.label, nearest.label);
  assert.ok(Math.abs(scanEvents[0].missedTarget.gap - (nearest.dist - nearest.radius)) < 1e-8);

  session.ship.energy = 10;
  session.step(1 / 60, { dash: true });
  assert.equal(deniedEvents.length, 1);
  assert.equal(deniedEvents[0].needed, SHIP_CONFIG.dashCost);
  assert.equal(session.ship.dashTimer, 0);

  session.step(1 / 60, { dash: true });
  assert.equal(deniedEvents.length, 1);

  const origProbeOffset = session.probe.offset;
  session.probe.offset = { dx: 500, dz: 500 };
  const beacon = session.objectives[0];
  session.ship.x = beacon.x;
  session.ship.z = beacon.z;
  let snap = session.step(1 / 60, {});
  assert.equal(snap.probePos, null, 'Tutorial signal is hidden during the first phase');
  assert.equal(snap.scanHintVisible, true);
  assert.equal(snap.scanTargetLabel, beacon.label);

  session.probe.phaseMin = 0;
  session.probe.offset = origProbeOffset;
  session.step(1 / 60, {});
  session.ship.x = session.probe.x;
  session.ship.z = session.probe.z;
  snap = session.step(1 / 60, {});
  assert.equal(snap.probePos.inRange, true);
  assert.equal(snap.scanTargetKind, 'objective');
  assert.equal(snap.scanTargetLabel, beacon.label);

  while (session.phaseIndex < 2) {
    for (const obj of session.objectives) obj.completed = true;
    session.step(1 / 60, {});
  }
  const dockObj = session.objectives[0];
  Object.assign(session.ship, { x: dockObj.x, z: dockObj.z, vx: 27, vz: 0 });
  snap = session.step(1 / 60);
  assert.equal(snap.dockingTarget.speedQualified, false);
  assert.ok(snap.dockingTarget.relativeSpeed > snap.dockingTarget.maxRelativeSpeed);
  assert.equal(snap.dockingTarget.progress, 0);

  session.ship.x = dockObj.x;
  session.ship.z = dockObj.z;
  session.ship.vx = dockObj.vx;
  session.ship.vz = dockObj.vz;
  snap = session.step(0.05, { brake: true });
  assert.ok(snap.dockingTarget, 'dockingTarget populated while inside dock zone');
  assert.equal(snap.dockingTarget.label, dockObj.label);
  assert.ok(snap.dockingTarget.relativeSpeed <= snap.dockingTarget.maxRelativeSpeed);
  assert.ok(snap.dockingTarget.progress > 0 && snap.dockingTarget.progress < 1);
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

  const s7 = createGameSession(getLevelById(7));
  s7.start();
  s7.step(0.016, {});
  assert.equal(s7.ship.inSlipstream, true, 'Stage 07 spawn sits inside Saturn Cassini slipstream band');
  assert.ok(s7.ship.speed > 0, 'Slipstream accelerates ship along orbital gap');

  const s8 = createGameSession(getLevelById(8));
  s8.start();
  assert.equal(s8.sonarRevealTimer, 0);
  s8.triggerScan();
  assert.ok(s8.sonarRevealTimer > 4, 'Stage 08 scan triggers sonar reveal window');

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

  const sA = createGameSession(getLevelById(1));
  const sB = createGameSession(getLevelById(1));
  sA.start();
  sB.start();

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

  const roam = createGameSession(EX_LEVEL, { freeRoam: true });
  roam.start();
  roam.snapToBody('saturn');
  assert.equal(roam.getRenderState(0).ship.x, roam.ship.x);
  assert.equal(roam.getRenderState(0).ship.z, roam.ship.z);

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

test('scan pickup prompt matches scanner reach, cooldown and contact-only rules', () => {
  const pickups = [];
  const run = createGameSession(getLevelById(10), {
    onEvent(type, payload) { if (type === 'pickup') pickups.push(payload); },
  });
  run.start();
  const [cell, next] = run.objectives;
  Object.assign(run.ship, { x: cell.x, z: cell.z + 10, energy: 20, shield: 1 });
  assert.equal(run.getHudSnapshot().scanTargetKind, 'pickup');
  assert.equal(run.getHudSnapshot().scanTargetLabel, cell.label);
  assert.equal(run.triggerScan().hits, 1);
  assert.equal(pickups[0].id, cell.id);
  assert.ok(run.ship.energy > 20);
  assert.equal(run.ship.shield, 2);
  Object.assign(run.ship, { x: next.x, z: next.z + 10 });
  assert.ok(run.getHudSnapshot().scanCooldown > 0);
  assert.equal(run.triggerScan().fired, false);

  const rings = createGameSession(getLevelById(7));
  rings.start();
  const crystal = rings.objectives[0];
  Object.assign(rings.ship, { x: crystal.x, z: crystal.z + 8 });
  assert.notEqual(rings.getHudSnapshot().scanTargetKind, 'pickup');
  rings.triggerScan();
  assert.equal(crystal.completed, false);
});

test('trajectory reuses samples across frames without leaking points between sessions', () => {
  const a = createGameSession(getLevelById(16));
  const b = createGameSession(getLevelById(16));
  for (const run of [a, b]) {
    run.start();
    Object.assign(run.ship, { vx: 30, speed: 30 });
    run.updateTrajectory();
  }
  const point = a.trajectory[0];
  assert.notEqual(point, b.trajectory[0]);
  a.ship.x += 2;
  a.updateTrajectory();
  assert.equal(a.trajectory[0], point);
  assert.notEqual(point.x, b.trajectory[0].x);
});

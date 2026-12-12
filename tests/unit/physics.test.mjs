import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SHIP_CONFIG,
  createShipState,
  stepShipPhysics,
  computeTrajectoryPreview,
} from '../../src/game/physics.js';
import { getLevelById } from '../../src/game/levels.js';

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

  const slingShip = createShipState({ x: 24, z: 22, vx: 32, vz: 0, angle: 0 });
  const slingRes = stepShipPhysics(slingShip, { thrust: true }, 1 / 60, [jupiter], []);
  assert.ok(slingRes.nearestGravityBody && slingRes.nearestGravityBody.id === 'jupiter');
  assert.ok(slingRes.gravityStrength > 0.35, `Strong gravity well ${slingRes.gravityStrength}`);
  assert.equal(slingShip.slingshotActive, true, 'Detects natural tangential gravity slingshot');
  const slingEv = slingRes.events.find((e) => e.type === 'slingshot');
  assert.ok(slingEv && Number.isFinite(slingEv.x) && Number.isFinite(slingEv.z), 'Emits slingshot event with x,z');

  const preview = computeTrajectoryPreview(slingShip, [jupiter], 28, 0.065);
  assert.ok(preview.length >= 10);
  assert.ok(preview[preview.length - 1].z < preview[0].z);

  const slamShip = createShipState({ x: 24 - 14.2, z: 0, vx: 28, vz: 0, angle: 0 });
  const bounceRes = stepShipPhysics(slamShip, {}, 1 / 60, [jupiter], []);
  assert.equal(bounceRes.damageTaken, 1);
  assert.equal(slamShip.shield, 2);
  assert.equal(slamShip.shieldRegenProgress, 0);
  assert.ok(slamShip.vx < 0, 'Elastic bounce repels outward');

  for (let i = 0; i < 195; i++) {
    stepShipPhysics(slamShip, { brake: true }, 1 / 60, [], []);
  }
  assert.ok(
    slamShip.shieldRegenProgress > 0.4 && slamShip.shieldRegenProgress < 0.65,
    `Midway shieldRegenProgress=${slamShip.shieldRegenProgress}`
  );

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

test('coasting preview follows the live speed limit after dash, boost and slipstream expire', () => {
  const dt = 0.016;
  for (const timers of [{ dashTimer: 0.24 }, { boostTimer: 0.31, boostMaxSpeed: 54 }, { slipstreamTimer: 0.31 }]) {
    const ship = Object.assign(createShipState({ vx: 53 }), timers);
    const points = computeTrajectoryPreview(ship, [], 90, dt);
    for (const point of points) {
      stepShipPhysics(ship, {}, dt);
      assert.ok(Math.abs(point.x - ship.x) < 0.001, JSON.stringify(timers));
    }
  }
});

test('trajectory includes a distant body that comes within reach later in the flight', () => {
  const ship = createShipState({ vx: 32 });
  const planet = { size: 3, x: 61, z: 6, gravityMass: 50 };
  const points = computeTrajectoryPreview(ship, [planet], 26);
  assert.equal(points[0].z, 0);
  assert.ok(points.at(-1).z > 0);
});

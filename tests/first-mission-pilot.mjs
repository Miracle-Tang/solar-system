import { angleDiff } from '../src/core/math.js';
import { SHIP_CONFIG } from '../src/game/physics.js';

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

export function pilotFirstMission(session) {
  const { ship, objectives, probe } = session;

  if (session.phaseIndex === 0) {
    const beacon = objectives.find((objective) => !objective.completed);
    const input = steerTowards(ship, beacon.x, beacon.z, 6);
    input.scan = Math.hypot(beacon.x - ship.x, beacon.z - ship.z) <= beacon.scanRadius - 2;
    return input;
  }

  if (session.phaseIndex === 1) {
    const dust = session.stardust
      .filter((item) => !item.collected)
      .sort((a, b) => Math.hypot(a.x - ship.x, a.z - ship.z) - Math.hypot(b.x - ship.x, b.z - ship.z))[0];
    return steerTowards(ship, dust.x, dust.z, 1);
  }

  if (!probe.found) {
    const input = steerTowards(ship, probe.x, probe.z, 5);
    input.scan = Math.hypot(probe.x - ship.x, probe.z - ship.z) <= 10;
    return input;
  }

  const dock = objectives[0];
  return steerTowards(ship, dock.x, dock.z, dock.radius * 0.55);
}

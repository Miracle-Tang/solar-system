import assert from 'node:assert/strict';
import { angleDiff } from '../src/core/math.js';

export function createCampaignPilot(stepSec, firstPhaseRoute) {
  const scanIntervalFrames = Math.ceil(0.18 / stepSec);
  let lastScanFrame = -scanIntervalFrames;

  return (run, frame) => {
    const { ship, objectives, stardust } = run;
    const distance = (item) => Math.hypot(item.x - ship.x, item.z - ship.z);
    const targets = objectives
      .filter((item) => !item.completed && !item.locked && !item.optional)
      .map((item) => {
        if (item.kind !== 'collect_stardust') return item;
        const nearestDust = stardust.filter((dust) => !dust.collected).sort((a, b) => distance(a) - distance(b))[0];
        return { ...nearestDust, kind: 'dust', radius: 3.9 };
      });
    targets.sort((a, b) => distance(a) - distance(b));
    const preferredRoute = run.phaseIndex === 0 && firstPhaseRoute;
    const target = (preferredRoute && targets.find((item) => item.id === preferredRoute)) || targets[0];
    assert.ok(target, `Stage ${run.level.id} has a reachable next objective`);

    const heading = angleDiff(ship.angle, Math.atan2(target.z - ship.z, target.x - ship.x));
    const brakeDistance = {
      dock: target.radius * 0.52,
      scan: target.scanRadius * 0.64,
      dust: 1,
    }[target.kind] ?? target.radius * 0.4;
    const brake = distance(target) <= brakeDistance || (Math.abs(heading) > 0.69 && ship.speed > 8);
    const targetInScanReach = targets.some(
      (item) =>
        (item.kind === 'scan' && distance(item) <= item.scanRadius - 1.2) ||
        (item.scanCollect !== false &&
          ['pickup_cell', 'collect_crystal'].includes(item.kind) && distance(item) <= 10.6)
    );
    const scan = targetInScanReach && frame - lastScanFrame >= scanIntervalFrames;
    if (scan) lastScanFrame = frame;

    return {
      left: heading < -0.08,
      right: heading > 0.08,
      thrust: !brake && Math.abs(heading) < 0.52,
      brake,
      scan,
    };
  };
}

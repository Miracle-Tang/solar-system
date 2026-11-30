import { clamp, lerp } from '../../core/math.js';
import { SCAN_CONFIG, DOCK_CONFIG } from '../constants.js';
import { getRadialTangentBasis, resolveOffset } from './offsets.js';

export function buildPhaseObjectives(level, pIdx, bodyPositions, elapsedSec, scanRadiusScale) {
  const phaseDef = level.phases[pIdx];
  if (!phaseDef) return [];
  let seqOrder = 0;
  return phaseDef.objectives.map((def) => {
    const pos = resolveOffset(def.anchorBodyId, def.offset, bodyPositions, elapsedSec);
    const isSeq = Boolean(def.sequential);
    const sequentialIndex = isSeq ? seqOrder++ : -1;
    return {
      ...def,
      type: def.kind,
      x: pos.x,
      y: pos.y || 0,
      z: pos.z,
      radius: def.radius ?? 7.5,
      scanRadius: (def.scanRadius ?? SCAN_CONFIG.defaultRadius) * scanRadiusScale,
      holdDuration: def.holdDuration ?? DOCK_CONFIG.defaultHoldSec,
      targetCount: def.targetCount ?? 0,
      completed: false,
      progress: 0,
      vx: 0,
      vz: 0,
      speedQualified: false,
      inRange: false,
      dist: 0,
      sequentialIndex,
      locked: isSeq && sequentialIndex > 0,
    };
  });
}

export function buildStardust(level, bodyPositions) {
  return (level.stardust || []).map((def) => {
    const pos = resolveOffset(def.anchorBodyId, def.offset, bodyPositions, 0);
    return {
      ...def,
      x: pos.x,
      y: pos.y || 0,
      z: pos.z,
      collected: false,
      magnetized: false,
      pulled: false,
    };
  });
}

export function buildHazards(level) {
  return (level.hazards || []).map((def) => ({
    ...def,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vz: 0,
    active: false,
    warning: false,
    warningProgress: 0,
    currentRadius: def.minRadius ?? 0,
    angle: 0,
    forceX: 0,
    forceZ: 0,
    visible: false,
  }));
}

export function buildProbe(level, bodyPositions, scanRadiusScale) {
  if (!level.hiddenProbe) return null;
  const pos = resolveOffset(level.hiddenProbe.anchorBodyId, level.hiddenProbe.offset, bodyPositions, 0);
  return {
    ...level.hiddenProbe,
    x: pos.x,
    y: pos.y || 0,
    z: pos.z,
    found: false,
    visible: false,
    inRange: false,
    dist: 0,
    scanRadius: (level.hiddenProbe.scanRadius ?? SCAN_CONFIG.defaultProbeRadius) * scanRadiusScale,
  };
}

function updateCycleHazard(h, hazardAge, defaultCycle, defaultWarn, defaultActive, minDormant) {
  const cycle = h.cycle || defaultCycle;
  const warnDur = h.warningDuration || defaultWarn;
  const actDur = h.activeDuration || defaultActive;
  const t = (hazardAge + (h.cycleOffsetSec ?? 0)) % cycle;
  const dormantDur = Math.max(minDormant, cycle - warnDur - actDur);
  if (t < dormantDur) {
    h.warning = false;
    h.active = false;
    h.warningProgress = 0;
  } else if (t < dormantDur + warnDur) {
    h.warning = true;
    h.active = false;
    h.warningProgress = (t - dormantDur) / warnDur;
  } else {
    h.warning = false;
    h.active = true;
    h.warningProgress = 1;
  }
}

export const HAZARD_UPDATERS = {
  wind(h, { hx, hz, bodyPositions }) {
    let rx;
    let rz;
    if (h.sunOutward) {
      const sunDist = Math.hypot(hx, hz) || 1;
      rx = hx / sunDist;
      rz = hz / sunDist;
    } else {
      const anchor = bodyPositions.get(h.anchorBodyId) || { x: 0, y: 0, z: 0 };
      const dx = hx - anchor.x;
      const dz = hz - anchor.z;
      const dist = Math.hypot(dx, dz) || 1;
      rx = dx / dist;
      rz = dz / dist;
    }
    const tx = -rz;
    const tz = rx;
    h.forceX = tx * (h.forceTangent || 0) + rx * (h.forceRadial || 0);
    h.forceZ = tz * (h.forceTangent || 0) + rz * (h.forceRadial || 0);
    h.active = true;
  },
  heatwave(h, { hazardAge }) {
    const period = h.period || 4.8;
    const t = (hazardAge % period) / period;
    h.warning = t < 0.22;
    h.active = t >= 0.22;
    h.warningProgress = h.warning ? t / 0.22 : 0;
    h.currentRadius = h.active
      ? lerp(h.minRadius || 8, h.maxRadius || 40, clamp((t - 0.22) / 0.78, 0, 1))
      : (h.minRadius || 8);
  },
  plume(h, { hazardAge }) {
    updateCycleHazard(h, hazardAge, 4.6, 1.3, 1.5, 0.4);
  },
  solar_flare(h, { hx, hz, hazardAge, bodyPositions }) {
    const cycle = h.cycle || 5.2;
    const tracked = h.trackBodyId ? bodyPositions.get(h.trackBodyId) : null;
    const baseAngle = tracked ? Math.atan2(tracked.z - hz, tracked.x - hx) : 0;
    const cycleIdx = Math.floor(hazardAge / cycle);
    const swing = (cycleIdx % 2 === 0 ? 1 : -1) * (h.angleBias || 0.08);
    h.angle = baseAngle + swing;
    updateCycleHazard(h, hazardAge, 5.2, 1.5, 1.35, 0.5);
  },
};

export function updateDynamicEntities({
  bodyPositions,
  objectives,
  objectivesById,
  stardust,
  hazards,
  probe,
  ship,
  scanPulse,
  phaseIndex,
  elapsedSec,
  dt,
}) {
  let nextSeqIndex = Infinity;
  for (const obj of objectives) {
    if (obj.sequentialIndex >= 0 && !obj.completed && obj.sequentialIndex < nextSeqIndex) {
      nextSeqIndex = obj.sequentialIndex;
    }
  }
  for (const obj of objectives) {
    const pos = resolveOffset(obj.anchorBodyId, obj.offset, bodyPositions, elapsedSec);
    if (obj.kind === 'dock' && dt > 0) {
      obj.vx = (pos.x - obj.x) / dt;
      obj.vz = (pos.z - obj.z) / dt;
    }
    obj.x = pos.x;
    obj.y = pos.y || 0;
    obj.z = pos.z;
    obj.locked = obj.sequentialIndex >= 0 && obj.sequentialIndex > nextSeqIndex;
    if (ship) {
      obj.dist = Math.hypot(obj.x - ship.x, obj.z - ship.z);
      obj.inRange =
        !obj.completed &&
        !obj.locked &&
        (obj.kind === 'scan' ? obj.dist <= obj.scanRadius : obj.dist <= obj.radius);
    }
  }
  for (const obj of objectives) {
    if (obj.kind !== 'boost' || obj.completed) continue;
    const target = objectivesById.get(obj.boostTowardObjectiveId);
    if (target) {
      const exit = resolveOffset(target.anchorBodyId, target.offset, bodyPositions, elapsedSec);
      obj.exitHeading = Math.atan2(exit.z - obj.z, exit.x - obj.x);
    } else {
      const basis = getRadialTangentBasis(bodyPositions.get(obj.anchorBodyId));
      obj.exitHeading = Math.atan2(basis.tz, basis.tx);
    }
  }

  for (const dust of stardust) {
    if (dust.collected) continue;
    if (!dust.magnetized) {
      const pos = resolveOffset(dust.anchorBodyId, dust.offset, bodyPositions, elapsedSec);
      dust.x = pos.x;
      dust.y = pos.y || 0;
      dust.z = pos.z;
    }
  }

  if (probe) {
    const pos = resolveOffset(probe.anchorBodyId, probe.offset, bodyPositions, elapsedSec);
    probe.x = pos.x;
    probe.y = pos.y || 0;
    probe.z = pos.z;
    probe.visible = phaseIndex >= (probe.phaseMin ?? 0);
    if (ship) {
      probe.dist = Math.hypot(probe.x - ship.x, probe.z - ship.z);
      probe.inRange = probe.visible && !probe.found && probe.dist <= probe.scanRadius;
    }
  }

  for (const h of hazards) {
    const phaseOk = phaseIndex >= (h.phaseMin ?? 0);
    if (phaseOk && h.activatedAtSec == null) {
      h.activatedAtSec = elapsedSec;
    }
    const hazardAge = phaseOk ? Math.max(0, elapsedSec - (h.activatedAtSec ?? 0)) : 0;
    h.visible = phaseOk;
    if (!phaseOk) {
      h.active = false;
      h.warning = false;
      continue;
    }

    const basePos = resolveOffset(h.anchorBodyId, h.offset, bodyPositions, elapsedSec);
    let hx = basePos.x;
    let hz = basePos.z;

    if (h.drift) {
      const anchor = bodyPositions.get(h.anchorBodyId) || { x: 0, y: 0, z: 0 };
      const basis = getRadialTangentBasis(anchor);
      const phase = (h.drift.phase || 0) + elapsedSec * (h.drift.speed || 0.7);
      const dr = Math.sin(phase) * (h.drift.ampRadial || 0);
      const dtang = Math.cos(phase * 0.85) * (h.drift.ampTangent || 0);
      hx += basis.ux * dr + basis.tx * dtang;
      hz += basis.uz * dr + basis.tz * dtang;
    }

    const prevX = h.x;
    const prevZ = h.z;
    h.x = hx;
    h.y = basePos.y || 0;
    h.z = hz;
    if (h.type === 'slipstream') {
      h.anchorPos = bodyPositions.get(h.anchorBodyId) || { x: hx, y: h.y, z: hz };
    }
    if (dt > 1e-4 && (prevX !== 0 || prevZ !== 0)) {
      h.vx = (hx - prevX) / dt;
      h.vz = (hz - prevZ) / dt;
    } else {
      h.vx = 0;
      h.vz = 0;
    }

    const updater = HAZARD_UPDATERS[h.type];
    if (updater) {
      updater(h, { hx, hz, hazardAge, bodyPositions });
    } else {
      h.active = true;
    }
  }

  if (scanPulse.active && dt > 0) {
    scanPulse.timer += dt;
    const frac = clamp(scanPulse.timer / 0.55, 0, 1);
    scanPulse.radius = scanPulse.maxRadius * frac;
    if (frac >= 1) scanPulse.active = false;
  }
}

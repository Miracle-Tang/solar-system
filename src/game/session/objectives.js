import { clamp } from '../../core/math.js';
import { computeStardustPoints } from '../../core/format.js';
import { STARDUST_CONFIG, BOOST_CONFIG, DOCK_CONFIG, SCAN_CONFIG, SCORE_CONFIG } from '../constants.js';

export function getDockRelativeSpeed(ship, dock) {
  return Math.hypot(ship.vx - dock.vx, ship.vz - dock.vz);
}

export function findWarningHazard(hazards, ship) {
  return hazards.find((hazard) => {
    if (!hazard.warning) return false;
    const dx = ship.x - hazard.x;
    const dz = ship.z - hazard.z;
    const distance = Math.hypot(dx, dz);
    if (hazard.type === 'solar_flare') {
      const angle = Math.atan2(dz, dx);
      return distance < hazard.maxR + 10 && Math.abs(Math.atan2(
        Math.sin(angle - hazard.angle), Math.cos(angle - hazard.angle)
      )) <= hazard.arcHalfWidth + 0.14;
    }
    return distance <= (hazard.maxRadius ?? hazard.radius) + 12;
  });
}

export function stepStardustCollection(ctx, safeDt) {
  const { ship, stardust, effectiveMagnetRadius, emit } = ctx;
  for (const dust of stardust) {
    if (dust.collected) continue;
    const dx = ship.x - dust.x;
    const dz = ship.z - dust.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= STARDUST_CONFIG.collectRadius) {
      dust.collected = true;
      dust.magnetized = false;
      dust.pulled = false;
      ctx.stardustCollectedCount += 1;
      ctx.combo += 1;
      ctx.comboTimer = STARDUST_CONFIG.comboTimeoutSec;
      ctx.score += computeStardustPoints(ctx.combo);
      emit('pickup', {
        kind: 'stardust',
        id: dust.id,
        x: dust.x,
        z: dust.z,
        combo: ctx.combo,
        score: ctx.score,
        stardustCollected: ctx.stardustCollectedCount,
        stardustTotal: stardust.length,
      });
    } else if (dist <= effectiveMagnetRadius) {
      dust.magnetized = true;
      dust.pulled = true;
      const pullSpeed = 28 + (1 - dist / effectiveMagnetRadius) * 26;
      dust.x += (dx / dist) * pullSpeed * safeDt;
      dust.z += (dz / dist) * pullSpeed * safeDt;
    } else if (dust.magnetized && dist > effectiveMagnetRadius * 1.65) {
      dust.magnetized = false;
      dust.pulled = false;
    }
  }
}

function handlePickupObjective(obj, dist, ctx) {
  if (dist > (obj.radius || 6)) return;
  if (obj.clearHazardId && ctx.hazards.some((hazard) => hazard.id === obj.clearHazardId && hazard.active)) return;
  const { ship, emit } = ctx;
  obj.completed = true;
  obj.progress = 1;
  ctx.score += SCORE_CONFIG.pickupCrystalOrCell;
  if (obj.kind === 'pickup_cell') {
    ship.energy = clamp(ship.energy + SCORE_CONFIG.energyCellRestore, 0, ship.maxEnergy);
    if (ship.shield < ship.maxShield) ship.shield += 1;
  }
  emit('pickup', {
    kind: obj.kind === 'pickup_cell' ? 'cell' : 'crystal',
    id: obj.id,
    x: obj.x,
    z: obj.z,
    combo: Math.max(1, ctx.combo),
    score: ctx.score,
  });
  emit('objective_complete', {
    id: obj.id,
    kind: obj.kind,
    label: obj.label,
    x: obj.x,
    z: obj.z,
  });
  if (obj.sequentialIndex >= 0) ctx.updateDynamicPositions(0);
}

/**
 * Registry of continuous per-step objective evaluators keyed by `objective.kind`.
 */
export function getBoostApproach(ship, exitHeading) {
  const speed = Math.hypot(ship.vx, ship.vz);
  if (speed < BOOST_CONFIG.minPrecisionSpeed) return 'too-slow';
  const alignment = (ship.vx * Math.cos(exitHeading) + ship.vz * Math.sin(exitHeading)) / speed;
  return alignment >= BOOST_CONFIG.minPrecisionAlignment ? 'precise' : 'off-angle';
}

export const OBJECTIVE_STEP_HANDLERS = {
  collect_stardust(obj, _dist, ctx) {
    const target = obj.targetCount || ctx.stardust.length;
    const collected = ctx.stardustCollectedCount;
    obj.progress = clamp(collected / Math.max(1, target), 0, 1);
    if (collected >= target) {
      obj.completed = true;
      obj.progress = 1;
      ctx.score += SCORE_CONFIG.stardustObjective;
      ctx.emit('objective_complete', {
        id: obj.id,
        kind: obj.kind,
        label: obj.label,
        x: ctx.ship.x,
        z: ctx.ship.z,
      });
    }
  },
  dock(obj, dist, ctx, safeDt) {
    const { ship, emit, dockGraceBonus } = ctx;
    const holdDur = obj.holdDuration || DOCK_CONFIG.defaultHoldSec;
    obj.inRange = dist <= obj.radius;
    obj.speedQualified = getDockRelativeSpeed(ship, obj) <=
      (obj.maxRelativeSpeed ?? DOCK_CONFIG.maxRelSpeed);
    if (obj.inRange && obj.speedQualified) {
      obj.dockGraceTimer = 0;
      obj.progress = clamp(obj.progress + safeDt / holdDur, 0, 1);
      ctx.dockTickTimer += safeDt;
      if (ctx.dockTickTimer >= DOCK_CONFIG.tickIntervalSec && obj.progress < 1) {
        ctx.dockTickTimer -= DOCK_CONFIG.tickIntervalSec;
        emit('dock_tick', {
          id: obj.id,
          progress: obj.progress,
          x: obj.x,
          z: obj.z,
        });
      }
      if (obj.progress >= 1) {
        ctx.dockTickTimer = 0;
        obj.completed = true;
        ctx.score += SCORE_CONFIG.dockObjective;
        emit('objective_complete', {
          id: obj.id,
          kind: obj.kind,
          label: obj.label,
          x: obj.x,
          z: obj.z,
        });
      }
    } else if (obj.progress > 0) {
      const graceLimit = DOCK_CONFIG.graceWindowSec + dockGraceBonus;
      obj.dockGraceTimer = (obj.dockGraceTimer || 0) + safeDt;
      if (obj.dockGraceTimer > graceLimit) {
        ctx.dockTickTimer = 0;
        if (!obj.gracePenaltyCounted && obj.progress >= 0.1) {
          ctx.dockCorrections += 1;
          obj.gracePenaltyCounted = true;
        }
        obj.progress = Math.max(0, obj.progress - DOCK_CONFIG.decayRatePerSec * safeDt);
        if (obj.progress === 0) obj.gracePenaltyCounted = false;
      }
    } else {
      ctx.dockTickTimer = 0;
      obj.dockGraceTimer = 0;
      obj.gracePenaltyCounted = false;
    }
  },
  gate(obj, dist, ctx) {
    if (dist > (obj.radius || 8)) return;
    obj.completed = true;
    obj.progress = 1;
    if (obj.timedGateChain) {
      ctx.gateChainStartedSec ??= ctx.elapsedSec;
      ctx.gateChainSec = ctx.elapsedSec - ctx.gateChainStartedSec;
    }
    ctx.score += SCORE_CONFIG.gateObjective;
    ctx.emit('objective_complete', {
      id: obj.id,
      kind: obj.kind,
      label: obj.label,
      x: obj.x,
      z: obj.z,
    });
    ctx.updateDynamicPositions(0);
  },
  boost(obj, dist, ctx) {
    if (dist > (obj.radius || 9.5)) return;
    const { ship, emit } = ctx;
    obj.completed = true;
    obj.progress = 1;
    const heading = obj.exitHeading;
    const approach = getBoostApproach(ship, heading);
    const precision = approach === 'precise';
    ctx.lastBoostApproach = approach;
    ctx.precisionBoost ||= precision;
    const launchSpeed = precision ? (obj.precisionBoostSpeed ?? obj.boostSpeed) : obj.boostSpeed;

    ship.dashTimer = 0;
    ship.boostTimer = obj.boostDuration;
    ship.boostMaxSpeed = launchSpeed;
    ship.angle = heading;
    ship.heading = heading;
    ship.forwardX = Math.cos(heading);
    ship.forwardZ = Math.sin(heading);
    ship.vx = ship.forwardX * launchSpeed;
    ship.vz = ship.forwardZ * launchSpeed;
    ship.speed = launchSpeed;
    ship.energy = clamp(ship.energy + SCORE_CONFIG.boostEnergyRestore, 0, ship.maxEnergy);
    ctx.score += SCORE_CONFIG.boostObjective;
    emit('boost', { id: obj.id, x: obj.x, z: obj.z, precision, approach });
    emit('objective_complete', {
      id: obj.id,
      kind: obj.kind,
      label: obj.label,
      x: obj.x,
      z: obj.z,
    });
    if (obj.sequentialIndex >= 0) ctx.updateDynamicPositions(0);
  },
  pickup_cell: handlePickupObjective,
  collect_crystal: handlePickupObjective,
};

export function stepObjectives(ctx, safeDt) {
  const { objectives, ship } = ctx;
  for (const obj of objectives) {
    if (obj.completed || obj.locked) continue;
    const dist = Math.hypot(obj.x - ship.x, obj.z - ship.z);
    obj.dist = dist;
    const handler = OBJECTIVE_STEP_HANDLERS[obj.kind];
    if (handler) handler(obj, dist, ctx, safeDt);
  }
}

export function performScanPulse(ctx) {
  const {
    level,
    ship,
    objectives,
    probe,
    effectiveScanDefault,
    scanRadiusScale,
    sonarDurationScale,
    emit,
  } = ctx;

  if (ctx.state !== 'playing' || ctx.scanCooldown > 0 || !ship?.alive) {
    return { fired: false, hits: 0, foundEgg: false };
  }
  ctx.scanCooldown = SCAN_CONFIG.cooldownSec;
  if (level.amberHaze) {
    ctx.sonarRevealTimer = SCAN_CONFIG.sonarDurationSec * sonarDurationScale;
  }
  ctx.scanPulse = {
    active: true,
    x: ship.x,
    z: ship.z,
    radius: 1.5,
    maxRadius: effectiveScanDefault + 1.5,
    timer: 0,
  };

  let hits = 0;
  let foundEgg = false;
  let nearestMiss = null;

  for (const obj of objectives) {
    if (obj.completed || obj.locked) continue;
    const dist = Math.hypot(obj.x - ship.x, obj.z - ship.z);
    const scanRange = obj.scanRadius || effectiveScanDefault;
    if (obj.kind === 'scan' && dist <= scanRange) {
      obj.completed = true;
      obj.progress = 1;
      hits += 1;
      ctx.score += SCORE_CONFIG.scanObjective;
      emit('objective_complete', {
        id: obj.id,
        kind: obj.kind,
        label: obj.label,
        x: obj.x,
        z: obj.z,
      });
    } else if (obj.kind === 'scan' && !obj.optional) {
      const gap = dist - scanRange;
      if (!nearestMiss || gap < nearestMiss.gap) {
        nearestMiss = { label: obj.label, gap };
      }
    } else if (
      obj.scanCollect !== false &&
      (obj.kind === 'collect_crystal' || obj.kind === 'pickup_cell') &&
      !obj.clearHazardId &&
      dist <= effectiveScanDefault * 0.8
    ) {
      obj.completed = true;
      obj.progress = 1;
      hits += 1;
      ctx.score += SCORE_CONFIG.pickupCrystalOrCell;
      if (obj.kind === 'pickup_cell') {
        ship.energy = clamp(ship.energy + SCORE_CONFIG.energyCellRestore, 0, ship.maxEnergy);
        if (ship.shield < ship.maxShield) ship.shield += 1;
      }
      emit('pickup', {
        kind: obj.kind === 'pickup_cell' ? 'cell' : 'crystal',
        x: obj.x,
        z: obj.z,
        combo: Math.max(1, ctx.combo),
        score: ctx.score,
      });
      emit('objective_complete', {
        id: obj.id,
        kind: obj.kind,
        label: obj.label,
        x: obj.x,
        z: obj.z,
      });
    }
  }

  if (level.phases[ctx.phaseIndex]?.scanChainBoost && hits > 0) {
    const sp = Math.hypot(ship.vx, ship.vz);
    const bx = sp > 2 ? ship.vx / sp : Math.cos(ship.angle);
    const bz = sp > 2 ? ship.vz / sp : Math.sin(ship.angle);
    ship.vx += bx * 14;
    ship.vz += bz * 14;
    ship.boostTimer = Math.max(ship.boostTimer, 1.1);
    ship.boostMaxSpeed = Math.max(ship.boostMaxSpeed, 46);
    ship.energy = clamp(ship.energy + SCORE_CONFIG.galileanBoostEnergyRestore, 0, ship.maxEnergy);
    emit('galilean_boost', { x: ship.x, z: ship.z });
  }

  if (probe?.visible && !probe.found) {
    const pDist = Math.hypot(probe.x - ship.x, probe.z - ship.z);
    if (pDist <= (probe.scanRadius || SCAN_CONFIG.defaultProbeRadius * scanRadiusScale)) {
      probe.found = true;
      ctx.probeFound = true;
      foundEgg = true;
      hits += 1;
      ctx.score += SCORE_CONFIG.probeDiscovery;
      emit('probe_found', {
        id: probe.id,
        probeId: probe.id,
        name: probe.name,
        x: probe.x,
        z: probe.z,
        bonus: SCORE_CONFIG.probeDiscovery,
      });
    }
  }

  emit('scan', {
    x: ship.x,
    z: ship.z,
    radius: effectiveScanDefault,
    hits,
    foundEgg,
    probeId: foundEgg && probe ? probe.id : null,
    missedTarget: hits === 0 ? nearestMiss : null,
  });

  if (hits > 0) ctx.updateDynamicPositions(0);
  if (!ctx.freeRoam) ctx.checkPhaseAdvance();
  return { fired: true, hits, foundEgg };
}

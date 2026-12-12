import { canScanPickup, getBoostApproach, getDockRelativeSpeed } from './objectives.js';
import { clamp } from '../../core/math.js';
import { BOOST_CONFIG, DOCK_CONFIG, RADAR_MAX_RANGE, STARDUST_CONFIG, getMasteryRule } from '../constants.js';

export function buildHudSnapshot(ctx) {
  const {
    level,
    state,
    phaseIndex,
    objectives,
    stardust,
    stardustCollectedCount,
    bodies,
    hazards,
    probe,
    probeFound,
    ship,
    elapsedSec,
    score,
    combo,
    comboTimer,
    planeY,
    sonarRevealTimer,
    result,
  } = ctx;

  const currentPhase = level.phases[phaseIndex] || level.phases[level.phases.length - 1];
  const stardustCollected = stardustCollectedCount;
  const stardustTotal = stardust.length;

  let phaseProgressText = '';
  let phaseProgress01 = 0;
  let remainingStardust = null;
  if (objectives.length === 1 && objectives[0].kind === 'collect_stardust') {
    const target = objectives[0].targetCount || stardustTotal;
    const clamped = Math.min(stardustCollected, target);
    remainingStardust = target - clamped;
    phaseProgressText = `${objectives[0].label} ${clamped}/${target}`;
    phaseProgress01 = clamp(clamped / Math.max(1, target), 0, 1);
  } else if (objectives.length === 1 && objectives[0].kind === 'dock') {
    const pct = Math.round(objectives[0].progress * 100);
    phaseProgressText = `${objectives[0].label} ${pct}%`;
    phaseProgress01 = objectives[0].progress;
  } else {
    let required = 0;
    let done = 0;
    for (const obj of objectives) {
      if (obj.optional) continue;
      required += 1;
      if (obj.completed) done += 1;
    }
    const total = currentPhase.requiredCount ?? Math.max(1, required);
    const completed = Math.min(done, total);
    phaseProgressText = `${currentPhase.title} ${completed}/${total}`;
    phaseProgress01 = completed / total;
  }

  const activeTargets = [];
  let scanPickup = null;
  for (const obj of objectives) {
    if (obj.completed) continue;
    if (obj.kind === 'collect_stardust') {
      let nearest = null;
      let bestDist = Infinity;
      for (const dust of stardust) {
        if (dust.collected) continue;
        const d = Math.hypot(dust.x - ship.x, dust.z - ship.z);
        if (d < bestDist) {
          bestDist = d;
          nearest = dust;
        }
      }
      if (nearest) {
        activeTargets.push({
          id: obj.id,
          kind: 'stardust',
          type: 'stardust',
          label: obj.label,
          x: nearest.x,
          y: nearest.y ?? planeY,
          z: nearest.z,
          radius: STARDUST_CONFIG.collectRadius,
          dist: bestDist,
          inRange: false,
          progress: obj.progress,
          completed: false,
          locked: false,
          isProbe: false,
        });
      }
    } else {
      const dist = Math.hypot(obj.x - ship.x, obj.z - ship.z);
      const inRange = obj.kind === 'scan' ? !obj.locked && dist <= obj.scanRadius : obj.inRange;
      if (canScanPickup(obj, dist, ctx.effectiveScanDefault) && (!scanPickup || dist < scanPickup.dist)) {
        scanPickup = { label: obj.label, dist };
      }
      activeTargets.push({
        id: obj.id,
        kind: obj.kind,
        type: obj.kind,
        label: obj.label,
        optional: Boolean(obj.optional),
        route: obj.route,
        showWorldLabel: obj.showWorldLabel,
        x: obj.x,
        y: obj.y ?? planeY,
        z: obj.z,
        radius: obj.kind === 'scan' ? obj.scanRadius : obj.radius,
        dist,
        inRange,
        progress: obj.progress,
        completed: obj.completed,
        locked: obj.locked,
        speedQualified: obj.speedQualified,
        holdDuration: obj.holdDuration,
        relativeSpeed: obj.kind === 'dock' ? getDockRelativeSpeed(ship, obj) : undefined,
        maxRelativeSpeed: obj.maxRelativeSpeed,
        isProbe: false,
      });
    }
  }

  const radarBlips = [];
  for (const body of bodies) {
    const dx = body.x - ship.x;
    const dz = body.z - ship.z;
    if (Math.hypot(dx, dz) <= RADAR_MAX_RANGE) {
      radarBlips.push({
        kind: 'body',
        id: body.id,
        label: body.name,
        dx,
        dz,
        color: body.color,
        size: body.size,
      });
    }
  }
  for (const dust of stardust) {
    if (dust.collected) continue;
    const dx = dust.x - ship.x;
    const dz = dust.z - ship.z;
    if (Math.hypot(dx, dz) <= RADAR_MAX_RANGE) {
      radarBlips.push({ kind: 'stardust', id: dust.id, dx, dz, color: '#ffd48a', size: 1.2 });
    }
  }
  for (const h of hazards) {
    if (!h.visible) continue;
    const dx = h.x - ship.x;
    const dz = h.z - ship.z;
    if (Math.hypot(dx, dz) <= RADAR_MAX_RANGE) {
      radarBlips.push({
        kind: 'hazard',
        id: h.id,
        type: h.type,
        dx,
        dz,
        color: h.type === 'wind' ? '#fbbf24' : '#fb7185',
        size: h.radius || 3,
      });
    }
  }
  if (probe?.visible && !probe.found) {
    const dx = probe.x - ship.x;
    const dz = probe.z - ship.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= RADAR_MAX_RANGE * 1.1) {
      radarBlips.push({
        kind: 'probe',
        id: probe.id,
        label: probe.name,
        dx,
        dz,
        color: '#c4b5fd',
        size: 3,
      });
    }
  }

  let primary = null;
  let bestPrimaryDist = Infinity;
  for (const t of activeTargets) {
    if (t.completed || t.locked || t.optional) continue;
    const d = Number.isFinite(t.dist) ? t.dist : Math.hypot(t.x - ship.x, t.z - ship.z);
    if (d < bestPrimaryDist) {
      bestPrimaryDist = d;
      primary = {
        id: t.id,
        x: t.x,
        y: t.y || 0,
        z: t.z,
        label: t.label,
        kind: t.kind,
        dist: d,
      };
    }
  }
  const previousPrimary = activeTargets.find((target) => target.id === ctx.primaryTargetId && !target.locked && !target.optional);
  const keepTutorialBeacon = level.flightTutorial && phaseIndex === 0;
  if (previousPrimary && (keepTutorialBeacon || previousPrimary.dist <= bestPrimaryDist * 1.18 + 2)) primary = previousPrimary;
  ctx.primaryTargetId = primary?.id ?? null;

  const inRangeScanTarget = activeTargets.find((t) => t.kind === 'scan' && t.inRange && !t.locked) || null;
  const probeInRange = Boolean(probe && !probe.found && probe.inRange);
  const scanTargetKind = inRangeScanTarget ? 'objective' : probeInRange ? 'probe' : scanPickup ? 'pickup' : null;
  const scanHintVisible = Boolean(scanTargetKind);
  const scanTargetLabel = inRangeScanTarget?.label ?? (probeInRange ? probe.name || '历史信号' : scanPickup?.label ?? null);
  const activeDock = activeTargets.find((t) =>
    t.kind === 'dock' && !t.locked && t.dist <= t.radius + DOCK_CONFIG.approachMargin
  );
  const dockHoldDuration = activeDock?.holdDuration ?? DOCK_CONFIG.defaultHoldSec;
  const dockingTarget = activeDock
    ? {
        id: activeDock.id,
        label: activeDock.label,
        progress: activeDock.progress,
        speedQualified: activeDock.speedQualified,
        relativeSpeed: activeDock.relativeSpeed,
        maxRelativeSpeed: activeDock.maxRelativeSpeed ?? DOCK_CONFIG.maxRelSpeed,
        holdDuration: dockHoldDuration,
        remainingSec: dockHoldDuration * (1 - activeDock.progress),
        inRange: activeDock.inRange,
      }
    : null;

  const masteryRule = getMasteryRule(level);
  const approachingBoost = objectives.find((obj) =>
    obj.kind === 'boost' && !obj.completed && !obj.locked && obj.dist <= obj.radius * BOOST_CONFIG.approachRadiusMultiplier
  );
  const boostApproach = approachingBoost ? getBoostApproach(ship, approachingBoost.exitHeading) : null;
  const routeOptions = objectives.filter((obj) => obj.route && !obj.completed).map((obj) => obj.route);
  const thermalMastery = masteryRule.id === 'cool-run' ? {
    maxHeatReached: ctx.maxHeatReached,
    shadowTimeSec: ctx.shadowTimeSec,
  } : null;
  const gateChainLimitSec = masteryRule.gateChainLimitSec;
  const gateChainActive = objectives.some((obj) => obj.timedGateChain && !obj.completed);
  const gateChain = gateChainLimitSec ? {
    limitSec: gateChainLimitSec,
    elapsedSec: ctx.gateChainStartedSec !== null && gateChainActive
      ? elapsedSec - ctx.gateChainStartedSec
      : ctx.gateChainSec,
    active: gateChainActive,
  } : null;
  const minStardustRatio = masteryRule.minStardustRatio;
  const ringMastery = minStardustRatio ? {
    requiredStardust: Math.ceil(stardustTotal * minStardustRatio),
    damageTaken: ctx.damageTaken,
  } : null;

  const comboTimer01 = combo > 0 ? clamp(comboTimer / STARDUST_CONFIG.comboTimeoutSec, 0, 1) : 0;

  return {
    level,
    state,
    isPractice: ctx.isPractice,
    phaseIndex,
    totalPhases: level.phases.length,
    phaseTitle: currentPhase.title,
    phaseSubtitle: currentPhase.subtitle,
    phaseProgressText,
    phaseProgress01,
    remainingStardust,
    ringMastery,
    gateChain,
    minFinalEnergy: masteryRule.minFinalEnergy,
    thermalMastery,
    boostApproach,
    routeOptions,
    elapsedSec,
    recommendedTimeSec: level.recommendedTimeSec,
    score,
    combo,
    comboTimer01,
    shieldRegenProgress: ship.shieldRegenProgress || 0,
    slingshotActive: Boolean(ship.slingshotActive),
    activePrimaryTarget: primary,
    ship: { ...ship },
    stardustCollected,
    stardustTotal,
    probeFound,
    probePos: probe?.visible
      ? {
          id: probe.id,
          name: probe.name,
          x: probe.x,
          y: probe.y,
          z: probe.z,
          found: probe.found,
          inRange: probe.inRange,
          dist: probe.dist,
        }
      : null,
    activeTargets,
    nearestGravityBody: ship.nearestGravityBody,
    radarBlips,
    scanCooldown: ctx.scanCooldown,
    scanHintVisible,
    scanTargetLabel,
    scanTargetKind,
    dockingTarget,
    planeY,
    thermalEnabled: Boolean(level.thermal),
    heat: ship.heat || 0,
    inShadow: Boolean(ship.inShadow),
    inSlipstream: Boolean(ship.inSlipstream),
    amberHaze: Boolean(level.amberHaze),
    sonarRevealTimer,
    result,
  };
}

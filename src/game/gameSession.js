import { angleDiff, clamp, lerp } from '../core/math.js';
import {
  MAX_GHOST_POINTS,
  GHOST_SAMPLE_INTERVAL_SEC,
  RADAR_MAX_RANGE,
  STARDUST_CONFIG,
  SCAN_CONFIG,
  DOCK_CONFIG,
  BOOST_CONFIG,
  SCORE_CONFIG,
  getMasteryRule,
} from './constants.js';
import { computeWorldBodies, updateWorldBodiesInPlace, resolveOffset } from './session/offsets.js';
import {
  buildPhaseObjectives,
  buildStardust,
  buildHazards,
  buildProbe,
  updateDynamicEntities,
} from './session/entities.js';
import {
  findWarningHazard,
  stepStardustCollection,
  stepObjectives,
  performScanPulse,
} from './session/objectives.js';
import { buildHudSnapshot } from './session/snapshot.js';
import { SHIP_CONFIG, createShipState, stepShipPhysics, computeTrajectoryPreview } from './physics.js';

export { RADAR_MAX_RANGE };

export function createGameSession(level, { onEvent, modifiers = {}, freeRoam = false, practicePhase = null } = {}) {
  if (!level) {
    throw new Error('createGameSession requires a valid level configuration');
  }

  const practiceSpawn = level.phases[practicePhase]?.practiceSpawn;
  const initialPhase = practiceSpawn ? practicePhase : 0;

  const scanRadiusScale = modifiers?.scanRadiusScale || 1;
  const magnetRadiusScale = modifiers?.magnetRadiusScale || 1;
  const energyRegenScale = modifiers?.energyRegenScale || 1;
  const shieldRegenScale = modifiers?.shieldRegenScale || 1;
  const sonarDurationScale = modifiers?.sonarDurationScale || 1;
  const dockGraceBonus = modifiers?.dockGraceBonus || 0;
  const effectiveScanDefault = SCAN_CONFIG.defaultRadius * scanRadiusScale;
  const effectiveMagnetRadius = STARDUST_CONFIG.magnetRadius * magnetRadiusScale;
  const objectivesById = new Map(level.phases.flatMap(({ objectives }) =>
    objectives.map((objective) => [objective.id, objective])
  ));

  const emit = (type, payload = {}) => {
    if (typeof onEvent === 'function') {
      onEvent(type, payload);
    }
  };

  const ctx = {
    level,
    freeRoam,
    emit,
    scanRadiusScale,
    sonarDurationScale,
    dockGraceBonus,
    effectiveScanDefault,
    effectiveMagnetRadius,
    objectivesById,
    state: 'briefing',
    simTimeSec: level.startSimTimeSec || 0,
    elapsedSec: 0,
    phaseIndex: 0,
    score: 0,
    combo: 0,
    comboTimer: 0,
    damageTaken: 0,
    failureSource: null,
    dockCorrections: 0,
    precisionBoost: false,
    lastBoostApproach: null,
    isPractice: Boolean(practiceSpawn),
    gateChainStartedSec: null,
    gateChainSec: null,
    selectedRoute: null,
    selectedRouteId: null,
    phaseSplits: [],
    primaryTargetId: null,
    warningHazardId: null,
    scanCooldown: 0,
    prevScanInput: false,
    prevDashInput: false,
    dashDeniedCooldown: 0,
    stardustCollectedCount: 0,
    probeFound: false,
    result: null,
    trajectory: [],
    scanPulse: { active: false, x: 0, z: 0, radius: 0, maxRadius: effectiveScanDefault, timer: 0 },
    dockTickTimer: 0,
    planeY: 0,
    planeFocusBodyId: level.focusBodyId,
    sonarRevealTimer: 0,
    thermalWarned: false,
    maxHeatReached: 0,
    shadowTimeSec: 0,
    slipstreamChimeTimer: 0,
    slipstreamStep: 0,
    ghostSampleIntervalSec: GHOST_SAMPLE_INTERVAL_SEC,
    nextGhostSampleSec: GHOST_SAMPLE_INTERVAL_SEC,
    ghostPoints: [],
    inRangeLockIds: new Set(),
    bodies: [],
    bodyPositions: new Map(),
    ship: null,
    stardust: [],
    objectives: [],
    hazards: [],
    probe: null,
    updateDynamicPositions: null,
    checkPhaseAdvance: null,
  };

  const prevShip = { x: 0, y: 0, z: 0, angle: 0, roll: 0 };
  let prevSimTimeSec = ctx.simTimeSec;
  let prevPlaneY = 0;
  const renderShip = {};
  const renderState = { ship: renderShip, simTimeSec: 0, planeY: 0 };

  function syncPrevState() {
    if (ctx.ship) {
      prevShip.x = ctx.ship.x || 0;
      prevShip.y = ctx.ship.y || 0;
      prevShip.z = ctx.ship.z || 0;
      prevShip.angle = ctx.ship.angle || 0;
      prevShip.roll = ctx.ship.roll || 0;
    }
    prevSimTimeSec = ctx.simTimeSec;
    prevPlaneY = ctx.planeY;
  }

  function updateDynamicPositions(dt) {
    if (ctx.bodies.length > 0) {
      updateWorldBodiesInPlace(ctx.bodies, ctx.simTimeSec, ctx.bodyPositions);
    } else {
      const world = computeWorldBodies(ctx.simTimeSec);
      ctx.bodies = world.bodies;
      ctx.bodyPositions = world.bodyPositions;
    }

    const focusPos = ctx.bodyPositions.get(ctx.planeFocusBodyId);
    const targetPlaneY = focusPos?.y || 0;
    ctx.planeY = dt > 0 ? lerp(ctx.planeY, targetPlaneY, clamp(dt * 4, 0, 1)) : targetPlaneY;
    if (ctx.sonarRevealTimer > 0 && dt > 0) {
      ctx.sonarRevealTimer = Math.max(0, ctx.sonarRevealTimer - dt);
    }

    updateDynamicEntities({
      bodyPositions: ctx.bodyPositions,
      objectives: ctx.objectives,
      objectivesById,
      stardust: ctx.stardust,
      hazards: ctx.hazards,
      probe: ctx.probe,
      ship: ctx.ship,
      scanPulse: ctx.scanPulse,
      phaseIndex: ctx.phaseIndex,
      elapsedSec: ctx.elapsedSec,
      dt,
    });
  }

  function getGhostPoint() {
    const anchor = ctx.bodyPositions.get(level.focusBodyId);
    return [ctx.ship.x - (anchor?.x ?? 0), ctx.ship.z - (anchor?.z ?? 0)];
  }

  function finishVictory() {
    const stardustCollected = ctx.stardustCollectedCount;
    const stardustTotal = ctx.stardust.length;
    const efficiency = ctx.elapsedSec <= level.recommendedTimeSec;
    const masteryRule = getMasteryRule(level);
    const masteryStats = {
      damageTaken: ctx.damageTaken,
      dockCorrections: ctx.dockCorrections,
      precisionBoost: ctx.precisionBoost,
      lastBoostApproach: ctx.lastBoostApproach,
      gateChainSec: ctx.gateChainSec,
      stardustCollected,
      stardustTotal,
      maxHeatReached: ctx.maxHeatReached,
      shadowTimeSec: ctx.shadowTimeSec,
      stardustRatio: stardustTotal > 0 ? stardustCollected / stardustTotal : 1,
      finalEnergy: ctx.ship?.energy ?? 0,
    };
    const mastery = {
      id: masteryRule.id,
      label: masteryRule.label,
      earned: masteryRule.evaluate(masteryStats),
    };
    if (!mastery.earned) mastery.detail = masteryRule.explain(masteryStats);
    const stars = 1 + Number(efficiency) + Number(mastery.earned);
    const timeBonus = Math.max(0, Math.round((level.recommendedTimeSec - ctx.elapsedSec) * SCORE_CONFIG.speedBonusPerSec));
    const shieldBonus = ctx.ship.shield * SCORE_CONFIG.shieldRemainingBonus;
    ctx.score += SCORE_CONFIG.victoryBaseBonus + timeBonus + shieldBonus;

    const unlockIds = [
      ...(level.unlockBodyIds || []),
      ...(ctx.probeFound && level.hiddenProbeId ? [level.hiddenProbeId] : []),
    ];

    ctx.state = 'victory';
    ctx.result = {
      victory: true,
      levelId: level.id,
      levelName: level.name,
      stars,
      efficiency,
      mastery,
      selectedRoute: ctx.selectedRoute,
      selectedRouteId: ctx.selectedRouteId,
      phaseSplits: ctx.phaseSplits,
      elapsedSec: ctx.elapsedSec,
      recommendedTimeSec: level.recommendedTimeSec,
      score: ctx.score,
      damageTaken: ctx.damageTaken,
      shieldRemaining: ctx.ship.shield,
      stardustCollected,
      stardustTotal,
      probeFound: ctx.probeFound,
      hiddenProbeId: level.hiddenProbeId || null,
      unlockIds,
      ghostPoints: [...ctx.ghostPoints, getGhostPoint()],
    };
    emit('victory', ctx.result);
  }

  function finishFailure() {
    const stardustCollected = ctx.stardustCollectedCount;
    const stardustTotal = ctx.stardust.length;
    ctx.state = 'failed';
    ctx.result = {
      victory: false,
      failureSource: ctx.failureSource,
      failurePhase: level.phases[ctx.phaseIndex].title,
      selectedRoute: ctx.selectedRoute,
      levelId: level.id,
      levelName: level.name,
      stars: 0,
      elapsedSec: ctx.elapsedSec,
      recommendedTimeSec: level.recommendedTimeSec,
      score: ctx.score,
      damageTaken: ctx.damageTaken,
      shieldRemaining: 0,
      stardustCollected,
      stardustTotal,
      probeFound: ctx.probeFound,
      hiddenProbeId: level.hiddenProbeId || null,
      unlockIds: ctx.probeFound && level.hiddenProbeId ? [level.hiddenProbeId] : [],
    };
    emit('failed', ctx.result);
  }

  function checkPhaseAdvance() {
    if (ctx.state !== 'playing') return;
    const completedPhase = level.phases[ctx.phaseIndex];
    let required = 0;
    let done = 0;
    for (const obj of ctx.objectives) {
      if (obj.optional) continue;
      required += 1;
      if (obj.completed) done += 1;
    }
    if (required === 0 || done < (completedPhase.requiredCount ?? required)) return;
    const chosen = ctx.objectives.find((obj) => obj.completed && obj.route);
    if (chosen) {
      ctx.selectedRoute = chosen.route.label;
      ctx.selectedRouteId = chosen.id;
    }
    if (level.showPhaseSplits) {
      const previousEnd = ctx.phaseSplits.at(-1)?.endSec ?? 0;
      ctx.phaseSplits.push({
        title: completedPhase.title,
        durationSec: ctx.elapsedSec - previousEnd,
        endSec: ctx.elapsedSec,
      });
    }
    ctx.score += SCORE_CONFIG.phaseBonus;
    emit('phase_complete', {
      phaseIndex: ctx.phaseIndex,
      totalPhases: level.phases.length,
      title: completedPhase.title,
      bonus: SCORE_CONFIG.phaseBonus,
      x: ctx.ship.x,
      z: ctx.ship.z,
    });

    if (!practiceSpawn && ctx.phaseIndex + 1 < level.phases.length) {
      ctx.phaseIndex += 1;
      ctx.inRangeLockIds.clear();
      ctx.dockTickTimer = 0;
      ctx.objectives = buildPhaseObjectives(level, ctx.phaseIndex, ctx.bodyPositions, ctx.elapsedSec, scanRadiusScale);
      updateDynamicPositions(0);
      const nextPhase = level.phases[ctx.phaseIndex];
      emit('phase_start', {
        phaseIndex: ctx.phaseIndex,
        totalPhases: level.phases.length,
        title: nextPhase.title,
        subtitle: nextPhase.subtitle,
      });
    } else {
      finishVictory();
    }
  }

  ctx.updateDynamicPositions = updateDynamicPositions;
  ctx.checkPhaseAdvance = checkPhaseAdvance;

  function getHudSnapshot() {
    return buildHudSnapshot(ctx);
  }

  function resetInternal() {
    ctx.state = 'briefing';
    ctx.simTimeSec = level.startSimTimeSec || 0;
    ctx.elapsedSec = 0;
    ctx.phaseIndex = initialPhase;
    ctx.score = 0;
    ctx.combo = 0;
    ctx.comboTimer = 0;
    ctx.damageTaken = 0;
    ctx.failureSource = null;
    ctx.dockCorrections = 0;
    ctx.precisionBoost = false;
    ctx.lastBoostApproach = null;
    ctx.gateChainStartedSec = null;
    ctx.gateChainSec = null;
    ctx.selectedRoute = null;
    ctx.selectedRouteId = null;
    ctx.phaseSplits = [];
    ctx.primaryTargetId = null;
    ctx.warningHazardId = null;
    ctx.scanCooldown = 0;
    ctx.prevScanInput = false;
    ctx.prevDashInput = false;
    ctx.dashDeniedCooldown = 0;
    ctx.stardustCollectedCount = 0;
    ctx.probeFound = false;
    ctx.result = null;
    ctx.trajectory = [];
    ctx.dockTickTimer = 0;
    ctx.sonarRevealTimer = 0;
    ctx.thermalWarned = false;
    ctx.maxHeatReached = 0;
    ctx.shadowTimeSec = 0;
    ctx.slipstreamChimeTimer = 0;
    ctx.slipstreamStep = 0;
    ctx.ghostSampleIntervalSec = GHOST_SAMPLE_INTERVAL_SEC;
    ctx.nextGhostSampleSec = GHOST_SAMPLE_INTERVAL_SEC;
    ctx.ghostPoints = [];
    ctx.planeFocusBodyId = level.focusBodyId;
    ctx.inRangeLockIds.clear();
    ctx.scanPulse = { active: false, x: 0, z: 0, radius: 0, maxRadius: effectiveScanDefault, timer: 0 };

    const world = computeWorldBodies(ctx.simTimeSec);
    ctx.bodies = world.bodies;
    ctx.bodyPositions = world.bodyPositions;
    ctx.planeY = ctx.bodyPositions.get(level.focusBodyId)?.y || 0;

    ctx.stardust = buildStardust(level, ctx.bodyPositions);
    ctx.objectives = buildPhaseObjectives(level, initialPhase, ctx.bodyPositions, 0, scanRadiusScale);
    ctx.hazards = buildHazards(level);
    ctx.probe = practiceSpawn ? null : buildProbe(level, ctx.bodyPositions, scanRadiusScale);

    const spawn = practiceSpawn ?? level.spawn;
    const spawnPos = resolveOffset(spawn.anchorBodyId, spawn.offset, ctx.bodyPositions, 0);
    let spawnAngle = spawn.angle ?? 0;
    if (spawn.lookAtObjectiveId) {
      const targetObj = ctx.objectives.find((o) => o.id === spawn.lookAtObjectiveId);
      if (targetObj) {
        spawnAngle = Math.atan2(targetObj.z - spawnPos.z, targetObj.x - spawnPos.x);
      }
    }
    ctx.ship = createShipState({ x: spawnPos.x, y: spawnPos.y || ctx.planeY, z: spawnPos.z, angle: spawnAngle });
    updateDynamicPositions(0);
    syncPrevState();
    if (!freeRoam) ctx.ghostPoints.push(getGhostPoint());
    getHudSnapshot();
  }

  function triggerScan() {
    return performScanPulse(ctx);
  }

  function start() {
    if (ctx.state !== 'briefing') return;
    ctx.state = 'playing';
    syncPrevState();
    const firstPhase = level.phases[initialPhase];
    emit('phase_start', {
      phaseIndex: initialPhase,
      totalPhases: level.phases.length,
      title: firstPhase?.title || '',
      subtitle: firstPhase?.subtitle || '',
    });
  }

  function pause() {
    if (ctx.state === 'playing') ctx.state = 'paused';
  }

  function resume() {
    if (ctx.state === 'paused') ctx.state = 'playing';
  }

  function restart({ autoStart = false } = {}) {
    resetInternal();
    if (autoStart) start();
  }

  function findDockForBraking() {
    return ctx.objectives.find((obj) =>
      obj.kind === 'dock' && !obj.completed && !obj.locked && obj.dist <= obj.radius + DOCK_CONFIG.approachMargin
    );
  }

  const previewOptions = {
    pool: Array.from({ length: 26 }, () => ({ x: 0, y: 0, z: 0 })),
    points: [],
    candidates: [],
    linearDragScale: level.linearDragScale,
    brakeRelativeTo: null,
  };

  function updateTrajectory() {
    if (!ctx.ship) {
      ctx.trajectory.length = 0;
      return ctx.trajectory;
    }
    const showGravityTrail = ctx.ship.gravityStrength > 0.08 || ctx.ship.braking || ctx.ship.speed > 26;
    const nearbyDock = findDockForBraking();
    const nearBoost = ctx.objectives.some((obj) =>
      obj.kind === 'boost' && !obj.completed && !obj.locked && obj.dist <= obj.radius * BOOST_CONFIG.approachRadiusMultiplier
    );
    if (showGravityTrail || nearbyDock || nearBoost || (level.flightTutorial && ctx.ship.speed > 4)) {
      previewOptions.brakeRelativeTo = nearbyDock;
      ctx.trajectory = computeTrajectoryPreview(ctx.ship, ctx.bodies, previewOptions.pool.length, 0.065, previewOptions);
    } else {
      ctx.trajectory.length = 0;
    }
    return ctx.trajectory;
  }

  function step(dt = 0.016, input = {}, orbitRate = 1, options = {}) {
    const safeDt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.05);
    const skipSnapshot = Boolean(options?.skipSnapshot);

    if (ctx.state !== 'playing') {
      return skipSnapshot ? null : getHudSnapshot();
    }

    syncPrevState();
    ctx.simTimeSec += safeDt * (freeRoam ? orbitRate : 1);
    ctx.elapsedSec += safeDt;
    if (ctx.scanCooldown > 0) ctx.scanCooldown = Math.max(0, ctx.scanCooldown - safeDt);
    if (ctx.dashDeniedCooldown > 0) ctx.dashDeniedCooldown = Math.max(0, ctx.dashDeniedCooldown - safeDt);
    if (ctx.comboTimer > 0) {
      ctx.comboTimer = Math.max(0, ctx.comboTimer - safeDt);
      if (ctx.comboTimer === 0) ctx.combo = 0;
    }

    updateDynamicPositions(safeDt);

    const warningHazard = findWarningHazard(ctx.hazards, ctx.ship);
    if (warningHazard && ctx.warningHazardId !== warningHazard.id) {
      emit('hazard_warning', { type: warningHazard.type, anchorBodyId: warningHazard.anchorBodyId });
    }
    ctx.warningHazardId = warningHazard?.id ?? null;

    for (const obj of ctx.objectives) {
      const canLock = obj.kind === 'scan' && !obj.completed && !obj.locked && obj.inRange;
      if (canLock && !ctx.inRangeLockIds.has(obj.id)) {
        ctx.inRangeLockIds.add(obj.id);
        emit('lock_ready', { id: obj.id, label: obj.label, isProbe: false, x: obj.x, z: obj.z });
      } else if (!canLock && ctx.inRangeLockIds.has(obj.id)) {
        ctx.inRangeLockIds.delete(obj.id);
      }
    }
    if (ctx.probe) {
      const probeLockKey = `probe:${ctx.probe.id}`;
      const canLockProbe = !ctx.probe.found && ctx.probe.inRange;
      if (canLockProbe && !ctx.inRangeLockIds.has(probeLockKey)) {
        ctx.inRangeLockIds.add(probeLockKey);
        emit('lock_ready', {
          id: ctx.probe.id,
          label: ctx.probe.name,
          isProbe: true,
          x: ctx.probe.x,
          z: ctx.probe.z,
        });
      } else if (!canLockProbe && ctx.inRangeLockIds.has(probeLockKey)) {
        ctx.inRangeLockIds.delete(probeLockKey);
      }
    }

    const scanPressed = Boolean(input.scan);
    if (input.scanPressed || (scanPressed && !ctx.prevScanInput)) {
      triggerScan();
    }
    ctx.prevScanInput = scanPressed;
    if (ctx.state !== 'playing') return getHudSnapshot();

    const dashPressedNow = Boolean(input.dash);
    const dashRisingEdge = dashPressedNow && !ctx.prevDashInput;
    ctx.prevDashInput = dashPressedNow;
    if (
      dashRisingEdge &&
      ctx.ship.alive &&
      ctx.ship.dashTimer <= 0 &&
      ctx.ship.dashCooldown <= 0 &&
      ctx.ship.energy < SHIP_CONFIG.dashCost &&
      ctx.dashDeniedCooldown <= 0
    ) {
      ctx.dashDeniedCooldown = 0.45;
      emit('dash_denied', { energy: ctx.ship.energy, needed: SHIP_CONFIG.dashCost, x: ctx.ship.x, z: ctx.ship.z });
    }

    const activeHazards = ctx.hazards.filter((h) => h.visible);
    const nearbyDock = findDockForBraking();
    const thermalOpt = level.thermal
      ? { ...level.thermal, anchorBody: ctx.bodyPositions.get(level.thermal.anchorBodyId) }
      : null;
    const phys = stepShipPhysics(ctx.ship, input, safeDt, ctx.bodies, activeHazards, {
      noDamage: Boolean(level.noDamage || freeRoam),
      energyDrainPerSec: level.energyDrainPerSec || 0,
      brakeRelativeTo: nearbyDock,
      energyRegenScale,
      shieldRegenScale,
      linearDragScale: level.linearDragScale,
      thermal: thermalOpt,
    });
    ctx.ship.y = ctx.planeY;
    ctx.damageTaken += phys.damageTaken;
    if (ctx.ship.inShadow) ctx.shadowTimeSec += safeDt;
    if (ctx.ship.heat > ctx.maxHeatReached) ctx.maxHeatReached = ctx.ship.heat;

    if (ctx.ship.heat >= 75 && !ctx.ship.inShadow) {
      if (!ctx.thermalWarned) {
        ctx.thermalWarned = true;
        emit('thermal_warn', { heat: ctx.ship.heat, x: ctx.ship.x, z: ctx.ship.z });
      }
    } else if (ctx.ship.heat < 60) {
      ctx.thermalWarned = false;
    }

    if (ctx.ship.inSlipstream) {
      ctx.slipstreamChimeTimer += safeDt;
      if (ctx.slipstreamChimeTimer >= 0.48) {
        ctx.slipstreamChimeTimer -= 0.48;
        emit('slipstream_tick', { step: ctx.slipstreamStep++ });
      }
    } else {
      ctx.slipstreamChimeTimer = 0;
    }

    if (!freeRoam && ctx.elapsedSec >= ctx.nextGhostSampleSec) {
      ctx.ghostPoints.push(getGhostPoint());
      if (ctx.ghostPoints.length >= MAX_GHOST_POINTS) {
        ctx.ghostPoints = ctx.ghostPoints.filter((_, index) => index % 2 === 0);
        ctx.ghostSampleIntervalSec *= 2;
      }
      ctx.nextGhostSampleSec = ctx.ghostPoints.length * ctx.ghostSampleIntervalSec;
    }

    for (const ev of phys.events) {
      if (ev.type === 'damage' && ev.shield === 0) ctx.failureSource = ev.source;
      emit(ev.type, ev);
    }

    if (!ctx.ship.alive && !freeRoam) {
      finishFailure();
      return getHudSnapshot();
    }

    stepStardustCollection(ctx, safeDt);
    stepObjectives(ctx, safeDt);

    if (!skipSnapshot) {
      updateTrajectory();
    }

    if (!freeRoam) checkPhaseAdvance();
    return skipSnapshot ? null : getHudSnapshot();
  }

  function snapToBody(bodyId) {
    const pos = ctx.bodyPositions.get(bodyId);
    if (!pos || !ctx.ship) return;
    if (freeRoam) ctx.planeFocusBodyId = bodyId;
    ctx.planeY = pos.y || 0;
    const offsetR = (pos.size || 3) * 3.4 + 8;
    ctx.ship.x = pos.x + offsetR;
    ctx.ship.y = ctx.planeY;
    ctx.ship.z = pos.z + offsetR * 0.45;
    ctx.ship.vx = 0;
    ctx.ship.vz = 0;
    ctx.ship.speed = 0;
    ctx.ship.dashTimer = 0;
    ctx.ship.boostTimer = 0;
    ctx.ship.heat = 0;
    ctx.ship.inShadow = false;
    ctx.ship.inSlipstream = false;
    ctx.ship.slingshotActive = false;
    ctx.ship.nearestGravityBody = null;
    ctx.trajectory = [];
    syncPrevState();
  }

  function getRenderState(alpha = 1) {
    if (!ctx.ship || ctx.state !== 'playing' || alpha >= 0.999) {
      renderState.ship = ctx.ship;
      renderState.simTimeSec = ctx.simTimeSec;
      renderState.planeY = ctx.planeY;
      return renderState;
    }
    const t = clamp(alpha, 0, 1);
    Object.assign(renderShip, ctx.ship);
    renderShip.x = lerp(prevShip.x, ctx.ship.x, t);
    renderShip.y = lerp(prevShip.y, ctx.ship.y, t);
    renderShip.z = lerp(prevShip.z, ctx.ship.z, t);
    renderShip.roll = lerp(prevShip.roll, ctx.ship.roll, t);
    const angle = prevShip.angle + angleDiff(prevShip.angle, ctx.ship.angle) * t;
    renderShip.angle = angle;
    renderShip.heading = angle;
    renderShip.forwardX = Math.cos(angle);
    renderShip.forwardZ = Math.sin(angle);
    renderState.ship = renderShip;
    renderState.simTimeSec = lerp(prevSimTimeSec, ctx.simTimeSec, t);
    renderState.planeY = lerp(prevPlaneY, ctx.planeY, t);
    return renderState;
  }

  resetInternal();

  return {
    get level() { return level; },
    get state() { return ctx.state; },
    get simTimeSec() { return ctx.simTimeSec; },
    get elapsedSec() { return ctx.elapsedSec; },
    get phaseIndex() { return ctx.phaseIndex; },
    get ship() { return ctx.ship; },
    get bodies() { return ctx.bodies; },
    get bodyPositions() { return ctx.bodyPositions; },
    get objectives() { return ctx.objectives; },
    get stardust() { return ctx.stardust; },
    get hazards() { return ctx.hazards; },
    get probe() { return ctx.probe; },
    get nearestGravityBody() { return ctx.ship ? ctx.ship.nearestGravityBody : null; },
    get trajectory() { return ctx.trajectory; },
    get scanPulse() { return ctx.scanPulse; },
    get score() { return ctx.score; },
    get combo() { return ctx.combo; },
    get damageTaken() { return ctx.damageTaken; },
    get stardustCollected() { return ctx.stardustCollectedCount; },
    get stardustTotal() { return ctx.stardust.length; },
    get probeFound() { return ctx.probeFound; },
    get planeY() { return ctx.planeY; },
    get sonarRevealTimer() { return ctx.sonarRevealTimer; },
    get result() { return ctx.result; },
    get isFreeRoam() { return freeRoam; },
    get isPractice() { return Boolean(practiceSpawn); },
    get freeRoamOrbitOnly() { return false; },
    start,
    pause,
    resume,
    restart,
    step,
    triggerScan,
    snapToBody,
    updateTrajectory,
    getRenderState,
    getHudSnapshot,
  };
}

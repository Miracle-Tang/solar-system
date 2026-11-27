import { angleDiff, clamp, lerp } from '../core/math.js';
import { computeStardustPoints } from '../core/format.js';
import { BODIES, BODIES_BY_ID } from '../core/codexData.js';
import { getBodyPosition3D } from './orbits.js';
import { SHIP_CONFIG, createShipState, stepShipPhysics, computeTrajectoryPreview } from './physics.js';

const SCAN_COOLDOWN_SEC = 0.42;
const SCAN_DEFAULT_RADIUS = 14.5;
const STARDUST_MAGNET_RADIUS = 11.5;
const STARDUST_COLLECT_RADIUS = 3.9;
const COMBO_TIMEOUT_SEC = 4.2;
const DOCK_TICK_INTERVAL_SEC = 0.35;
const DOCK_MAX_RELATIVE_SPEED = 7;
export const RADAR_MAX_RANGE = 135;
const GHOST_SAMPLE_INTERVAL_SEC = 0.45;
const MAX_GHOST_POINTS = 180;

function computeWorldBodies(simTimeSec) {
  const bodyPositions = new Map();
  const bodies = [];
  for (const body of BODIES) {
    const pos = getBodyPosition3D(body, simTimeSec, BODIES_BY_ID);
    const entry = {
      id: body.id,
      name: body.name,
      en: body.en,
      size: body.size,
      gravityMass: body.gravityMass,
      color: body.color || body.base || '#cbd5e1',
      parentId: body.parentId || null,
      x: pos.x,
      y: pos.y || 0,
      z: pos.z,
    };
    bodyPositions.set(body.id, entry);
    bodies.push(entry);
  }
  return { bodies, bodyPositions };
}

function updateWorldBodiesInPlace(bodies, simTimeSec) {
  for (let i = 0; i < bodies.length; i++) {
    const entry = bodies[i];
    const body = BODIES_BY_ID.get(entry.id);
    if (!body) continue;
    const pos = getBodyPosition3D(body, simTimeSec, BODIES_BY_ID);
    entry.x = pos.x;
    entry.y = pos.y || 0;
    entry.z = pos.z;
  }
}

function getRadialTangentBasis(pos) {
  const r = Math.hypot(pos.x, pos.z);
  if (r < 1e-4) {
    return { ux: 1, uz: 0, tx: 0, tz: 1 };
  }
  const ux = pos.x / r;
  const uz = pos.z / r;
  return { ux, uz, tx: -uz, tz: ux };
}

function resolveOffset(anchorBodyId, offset, bodyPositions, elapsedSec) {
  const anchor = bodyPositions.get(anchorBodyId) || { x: 0, y: 0, z: 0 };
  const anchorY = anchor.y || 0;
  if (!offset) return { x: anchor.x, y: anchorY, z: anchor.z };

  // Interpolate smoothly toward another celestial body (e.g. Earth -> Moon, Uranus -> Neptune)
  if (offset.towardBodyId) {
    const target = bodyPositions.get(offset.towardBodyId) || anchor;
    const dx = target.x - anchor.x;
    const dz = target.z - anchor.z;
    const dist = Math.hypot(dx, dz) || 1;
    const px = -dz / dist;
    const pz = dx / dist;
    const t = offset.t ?? 0.5;
    const perp = offset.perp ?? 0;
    return {
      x: lerp(anchor.x, target.x, t) + px * perp,
      y: lerp(anchorY, target.y || 0, t),
      z: lerp(anchor.z, target.z, t) + pz * perp,
    };
  }

  // Strictly anti-sunward offset (e.g. Comet tail debris)
  if (typeof offset.antiSun === 'number') {
    const basis = getRadialTangentBasis(anchor);
    const perp = offset.perp ?? 0;
    return {
      x: anchor.x + basis.ux * offset.antiSun + basis.tx * perp,
      y: anchorY,
      z: anchor.z + basis.uz * offset.antiSun + basis.tz * perp,
    };
  }

  // Polar orbital offset around anchor body
  if (typeof offset.orbitRadius === 'number') {
    const angle = (offset.orbitAngle ?? 0) + (offset.orbitSpeed ?? 0) * elapsedSec;
    return {
      x: anchor.x + Math.cos(angle) * offset.orbitRadius,
      y: anchorY,
      z: anchor.z + Math.sin(angle) * offset.orbitRadius,
    };
  }

  // Sun-relative radial/tangent frame around anchor body
  if (typeof offset.radial === 'number' || typeof offset.tangent === 'number') {
    const basis = getRadialTangentBasis(anchor);
    const rad = offset.radial ?? 0;
    const tan = offset.tangent ?? 0;
    return {
      x: anchor.x + basis.ux * rad + basis.tx * tan,
      y: anchorY,
      z: anchor.z + basis.uz * rad + basis.tz * tan,
    };
  }

  // Direct local XZ delta
  return {
    x: anchor.x + (offset.dx ?? 0),
    y: anchorY,
    z: anchor.z + (offset.dz ?? 0),
  };
}

export function createGameSession(level, { onEvent, modifiers = {}, freeRoam = false } = {}) {
  if (!level) {
    throw new Error('createGameSession requires a valid level configuration');
  }

  const scanRadiusScale = modifiers?.scanRadiusScale || 1;
  const magnetRadiusScale = modifiers?.magnetRadiusScale || 1;
  const energyRegenScale = modifiers?.energyRegenScale || 1;
  const effectiveScanDefault = SCAN_DEFAULT_RADIUS * scanRadiusScale;
  const effectiveMagnetRadius = STARDUST_MAGNET_RADIUS * magnetRadiusScale;
  const objectivesById = new Map(level.phases.flatMap(({ objectives }) =>
    objectives.map((objective) => [objective.id, objective])
  ));

  const emit = (type, payload = {}) => {
    if (typeof onEvent === 'function') {
      onEvent(type, payload);
    }
  };

  let state = 'briefing';
  let simTimeSec = level.startSimTimeSec || 0;
  let elapsedSec = 0;
  let phaseIndex = 0;
  let score = 0;
  let combo = 0;
  let comboTimer = 0;
  let damageTaken = 0;
  let failureSource = null;
  let dockCorrections = 0;
  let precisionBoost = false;
  let primaryTargetId = null;
  let warningHazardId = null;
  let scanCooldown = 0;
  let prevScanInput = false;
  let prevDashInput = false;
  let dashDeniedCooldown = 0;
  let stardustCollectedCount = 0;
  let probeFound = false;
  let result = null;
  let trajectory = [];
  let scanPulse = { active: false, x: 0, z: 0, radius: 0, maxRadius: effectiveScanDefault, timer: 0 };
  let dockTickTimer = 0;
  let planeY = 0;
  let planeFocusBodyId = level.focusBodyId;
  let sonarRevealTimer = 0;
  let thermalWarned = false;
  let slipstreamChimeTimer = 0;
  let slipstreamStep = 0;
  let ghostSampleIntervalSec = GHOST_SAMPLE_INTERVAL_SEC;
  let nextGhostSampleSec = ghostSampleIntervalSec;
  let ghostPoints = [];
  const inRangeLockIds = new Set();

  let bodies = [];
  let bodyPositions = new Map();
  let ship = null;
  let stardust = [];
  let objectives = [];
  let hazards = [];
  let probe = null;
  const prevShip = { x: 0, y: 0, z: 0, angle: 0, roll: 0 };
  let prevSimTimeSec = simTimeSec;
  let prevPlaneY = 0;
  const renderShip = {};
  const renderState = { ship: renderShip, simTimeSec: 0, planeY: 0 };

  function syncPrevState() {
    if (ship) {
      prevShip.x = ship.x || 0;
      prevShip.y = ship.y || 0;
      prevShip.z = ship.z || 0;
      prevShip.angle = ship.angle || 0;
      prevShip.roll = ship.roll || 0;
    }
    prevSimTimeSec = simTimeSec;
    prevPlaneY = planeY;
  }

  function buildPhaseObjectives(pIdx) {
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
        scanRadius: (def.scanRadius ?? SCAN_DEFAULT_RADIUS) * scanRadiusScale,
        holdDuration: def.holdDuration ?? 1.5,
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

  function buildStardust() {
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

  function buildHazards() {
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

  function buildProbe() {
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
      scanRadius: (level.hiddenProbe.scanRadius ?? 15) * scanRadiusScale,
    };
  }

  function updateDynamicPositions(dt) {
    if (bodies.length > 0) {
      updateWorldBodiesInPlace(bodies, simTimeSec);
    } else {
      const world = computeWorldBodies(simTimeSec);
      bodies = world.bodies;
      bodyPositions = world.bodyPositions;
    }

    const focusPos = bodyPositions.get(planeFocusBodyId);
    const targetPlaneY = focusPos?.y || 0;
    planeY = dt > 0 ? lerp(planeY, targetPlaneY, clamp(dt * 4, 0, 1)) : targetPlaneY;
    if (sonarRevealTimer > 0 && dt > 0) {
      sonarRevealTimer = Math.max(0, sonarRevealTimer - dt);
    }

    // Update phase objectives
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

    // Update stardust (anchored until magnetized toward ship)
    for (const dust of stardust) {
      if (dust.collected) continue;
      if (!dust.magnetized) {
        const pos = resolveOffset(dust.anchorBodyId, dust.offset, bodyPositions, elapsedSec);
        dust.x = pos.x;
        dust.y = pos.y || 0;
        dust.z = pos.z;
      }
    }

    // Update hidden probe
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

    // Update hazards
    for (const h of hazards) {
      const phaseOk = phaseIndex >= (h.phaseMin ?? 0);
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

      if (h.type === 'wind') {
        const anchor = bodyPositions.get(h.anchorBodyId) || { x: 0, y: 0, z: 0 };
        const dx = hx - anchor.x;
        const dz = hz - anchor.z;
        const dist = Math.hypot(dx, dz) || 1;
        const rx = dx / dist;
        const rz = dz / dist;
        const tx = -rz;
        const tz = rx;
        h.forceX = tx * (h.forceTangent || 0) + rx * (h.forceRadial || 0);
        h.forceZ = tz * (h.forceTangent || 0) + rz * (h.forceRadial || 0);
        h.active = true;
      } else if (h.type === 'heatwave') {
        const period = h.period || 4.8;
        const t = (elapsedSec % period) / period;
        h.active = t < 0.78;
        h.warning = t >= 0.78;
        h.warningProgress = h.warning ? (t - 0.78) / 0.22 : 0;
        h.currentRadius = lerp(h.minRadius || 8, h.maxRadius || 40, clamp(t / 0.78, 0, 1));
      } else if (h.type === 'plume') {
        const cycle = h.cycle || 4.6;
        const warnDur = h.warningDuration || 1.3;
        const actDur = h.activeDuration || 1.5;
        const t = elapsedSec % cycle;
        const dormantDur = Math.max(0.4, cycle - warnDur - actDur);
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
      } else if (h.type === 'solar_flare') {
        const cycle = h.cycle || 5.2;
        const warnDur = h.warningDuration || 1.5;
        const actDur = h.activeDuration || 1.35;
        const t = elapsedSec % cycle;
        const dormantDur = Math.max(0.5, cycle - warnDur - actDur);
        const tracked = h.trackBodyId ? bodyPositions.get(h.trackBodyId) : null;
        const baseAngle = tracked ? Math.atan2(tracked.z - hz, tracked.x - hx) : 0;
        // Alternate slightly across cycles so the player can read and weave cleanly
        const cycleIdx = Math.floor(elapsedSec / cycle);
        const swing = (cycleIdx % 2 === 0 ? 1 : -1) * (h.angleBias || 0.08);
        h.angle = baseAngle + swing;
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
      } else {
        h.active = true;
      }
    }

    // Decay scan pulse visual state
    if (scanPulse.active && dt > 0) {
      scanPulse.timer += dt;
      const frac = clamp(scanPulse.timer / 0.55, 0, 1);
      scanPulse.radius = scanPulse.maxRadius * frac;
      if (frac >= 1) scanPulse.active = false;
    }
  }

  function resetInternal() {
    state = 'briefing';
    simTimeSec = level.startSimTimeSec || 0;
    elapsedSec = 0;
    phaseIndex = 0;
    score = 0;
    combo = 0;
    comboTimer = 0;
    damageTaken = 0;
    failureSource = null;
    dockCorrections = 0;
    precisionBoost = false;
    primaryTargetId = null;
    warningHazardId = null;
    scanCooldown = 0;
    prevScanInput = false;
    prevDashInput = false;
    dashDeniedCooldown = 0;
    stardustCollectedCount = 0;
    probeFound = false;
    result = null;
    trajectory = [];
    dockTickTimer = 0;
    sonarRevealTimer = 0;
    thermalWarned = false;
    slipstreamChimeTimer = 0;
    slipstreamStep = 0;
    ghostSampleIntervalSec = GHOST_SAMPLE_INTERVAL_SEC;
    nextGhostSampleSec = ghostSampleIntervalSec;
    ghostPoints = [];
    planeFocusBodyId = level.focusBodyId;
    inRangeLockIds.clear();
    scanPulse = { active: false, x: 0, z: 0, radius: 0, maxRadius: effectiveScanDefault, timer: 0 };

    const world = computeWorldBodies(simTimeSec);
    bodies = world.bodies;
    bodyPositions = world.bodyPositions;
    planeY = bodyPositions.get(level.focusBodyId)?.y || 0;

    stardust = buildStardust();
    objectives = buildPhaseObjectives(0);
    hazards = buildHazards();
    probe = buildProbe();

    const spawnPos = resolveOffset(level.spawn.anchorBodyId, level.spawn.offset, bodyPositions, 0);
    let spawnAngle = level.spawn.angle ?? 0;
    if (level.spawn.lookAtObjectiveId) {
      const targetObj = objectives.find((o) => o.id === level.spawn.lookAtObjectiveId);
      if (targetObj) {
        spawnAngle = Math.atan2(targetObj.z - spawnPos.z, targetObj.x - spawnPos.x);
      }
    }
    ship = createShipState({ x: spawnPos.x, y: spawnPos.y || planeY, z: spawnPos.z, angle: spawnAngle });
    updateDynamicPositions(0);
    syncPrevState();
    if (!freeRoam) ghostPoints.push(getGhostPoint());
    getHudSnapshot();
  }

  function getGhostPoint() {
    const anchor = bodyPositions.get(level.focusBodyId);
    return [ship.x - (anchor?.x ?? 0), ship.z - (anchor?.z ?? 0)];
  }

  function finishVictory() {
    const stardustCollected = stardustCollectedCount;
    const stardustTotal = stardust.length;
    const efficiency = elapsedSec <= level.recommendedTimeSec;
    let mastery = { label: '全程无伤', earned: damageTaken === 0 };
    if (level.mastery === 'dock') {
      mastery = { label: '一次稳定停泊', earned: dockCorrections === 0 };
    } else if (level.mastery === 'clean-dock') {
      mastery = { label: '无伤进场并一次停泊', earned: damageTaken === 0 && dockCorrections === 0 };
    } else if (level.mastery === 'tangent') {
      mastery = { label: '沿出射切线高速进入助推环', earned: precisionBoost };
    }
    const stars = 1 + Number(efficiency) + Number(mastery.earned);
    const timeBonus = Math.max(0, Math.round((level.recommendedTimeSec - elapsedSec) * 18));
    const shieldBonus = ship.shield * 250;
    score += 1000 + timeBonus + shieldBonus;

    const unlockIds = [
      ...(level.unlockBodyIds || []),
      ...(probeFound && level.hiddenProbeId ? [level.hiddenProbeId] : []),
    ];

    state = 'victory';
    result = {
      victory: true,
      levelId: level.id,
      levelName: level.name,
      stars,
      efficiency,
      mastery,
      elapsedSec,
      recommendedTimeSec: level.recommendedTimeSec,
      score,
      damageTaken,
      shieldRemaining: ship.shield,
      stardustCollected,
      stardustTotal,
      probeFound,
      hiddenProbeId: level.hiddenProbeId || null,
      unlockIds,
      ghostPoints: [...ghostPoints, getGhostPoint()],
    };
    emit('victory', result);
  }

  function finishFailure() {
    const stardustCollected = stardustCollectedCount;
    const stardustTotal = stardust.length;
    state = 'failed';
    result = {
      victory: false,
      failureSource,
      failurePhase: level.phases[phaseIndex].title,
      levelId: level.id,
      levelName: level.name,
      stars: 0,
      elapsedSec,
      recommendedTimeSec: level.recommendedTimeSec,
      score,
      damageTaken,
      shieldRemaining: 0,
      stardustCollected,
      stardustTotal,
      probeFound,
      hiddenProbeId: level.hiddenProbeId || null,
      unlockIds: probeFound && level.hiddenProbeId ? [level.hiddenProbeId] : [],
    };
    emit('failed', result);
  }

  function checkPhaseAdvance() {
    if (state !== 'playing') return;
    const allDone = objectives.length > 0 && objectives.every((o) => o.completed);
    if (!allDone) return;

    const completedPhase = level.phases[phaseIndex];
    score += 500;
    emit('phase_complete', {
      phaseIndex,
      totalPhases: level.phases.length,
      title: completedPhase.title,
      bonus: 500,
      x: ship.x,
      z: ship.z,
    });

    if (phaseIndex + 1 < level.phases.length) {
      phaseIndex += 1;
      inRangeLockIds.clear();
      dockTickTimer = 0;
      objectives = buildPhaseObjectives(phaseIndex);
      updateDynamicPositions(0);
      const nextPhase = level.phases[phaseIndex];
      emit('phase_start', {
        phaseIndex,
        totalPhases: level.phases.length,
        title: nextPhase.title,
        subtitle: nextPhase.subtitle,
      });
    } else {
      finishVictory();
    }
  }

  function triggerScan() {
    if (state !== 'playing' || scanCooldown > 0 || !ship?.alive) {
      return { fired: false, hits: 0, foundEgg: false };
    }
    scanCooldown = SCAN_COOLDOWN_SEC;
    if (level.amberHaze) {
      sonarRevealTimer = 4.5;
    }
    scanPulse = {
      active: true,
      x: ship.x,
      z: ship.z,
      radius: 1.5,
      maxRadius: effectiveScanDefault + 1.5,
      timer: 0,
    };

    let hits = 0;
    let foundEgg = false;

    // Check active objectives within generous scan radius
    for (const obj of objectives) {
      if (obj.completed || obj.locked) continue;
      const dist = Math.hypot(obj.x - ship.x, obj.z - ship.z);
      if (obj.kind === 'scan' && dist <= (obj.scanRadius || effectiveScanDefault)) {
        obj.completed = true;
        obj.progress = 1;
        hits += 1;
        score += 350;
        emit('objective_complete', {
          id: obj.id,
          kind: obj.kind,
          label: obj.label,
          x: obj.x,
          z: obj.z,
        });
      } else if (
        (obj.kind === 'collect_crystal' || obj.kind === 'pickup_cell') &&
        dist <= effectiveScanDefault * 0.8
      ) {
        obj.completed = true;
        obj.progress = 1;
        hits += 1;
        score += 300;
        if (obj.kind === 'pickup_cell') {
          ship.energy = clamp(ship.energy + 65, 0, ship.maxEnergy);
          if (ship.shield < ship.maxShield) ship.shield += 1;
        }
        emit('pickup', {
          kind: obj.kind === 'pickup_cell' ? 'cell' : 'crystal',
          x: obj.x,
          z: obj.z,
          combo: Math.max(1, combo),
          score,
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

    // Jupiter Phase 2 Galilean Moon chain boost on successful moon scan
    if (level.id === 6 && phaseIndex === 1 && hits > 0) {
      const sp = Math.hypot(ship.vx, ship.vz);
      const bx = sp > 2 ? ship.vx / sp : Math.cos(ship.angle);
      const bz = sp > 2 ? ship.vz / sp : Math.sin(ship.angle);
      ship.vx += bx * 14;
      ship.vz += bz * 14;
      ship.boostTimer = Math.max(ship.boostTimer, 1.1);
      ship.boostMaxSpeed = Math.max(ship.boostMaxSpeed, 46);
      ship.energy = clamp(ship.energy + 20, 0, ship.maxEnergy);
      emit('galilean_boost', { x: ship.x, z: ship.z });
    }

    // Check hidden historical probe egg!
    if (probe?.visible && !probe.found) {
      const pDist = Math.hypot(probe.x - ship.x, probe.z - ship.z);
      if (pDist <= (probe.scanRadius || 15 * scanRadiusScale)) {
        probe.found = true;
        probeFound = true;
        foundEgg = true;
        hits += 1;
        score += 800;
        emit('probe_found', {
          id: probe.id,
          probeId: probe.id,
          name: probe.name,
          x: probe.x,
          z: probe.z,
          bonus: 800,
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
    });

    if (hits > 0) updateDynamicPositions(0);
    if (!freeRoam) checkPhaseAdvance();
    return { fired: true, hits, foundEgg };
  }

  function start() {
    if (state !== 'briefing') return;
    state = 'playing';
    syncPrevState();
    const firstPhase = level.phases[0];
    emit('phase_start', {
      phaseIndex: 0,
      totalPhases: level.phases.length,
      title: firstPhase?.title || level.name,
      subtitle: firstPhase?.subtitle || '',
    });
  }

  function pause() {
    if (state === 'playing') state = 'paused';
  }

  function resume() {
    if (state === 'paused') state = 'playing';
  }

  function restart({ autoStart = false } = {}) {
    resetInternal();
    if (autoStart) start();
  }

  function updateTrajectory() {
    if (!ship) {
      trajectory = [];
      return trajectory;
    }
    if (ship.gravityStrength > 0.1 || ship.braking || ship.boostTimer > 0) {
      trajectory = computeTrajectoryPreview(ship, bodies, 28, 0.065);
      for (const pt of trajectory) pt.y = planeY;
    } else {
      trajectory = [];
    }
    return trajectory;
  }

  function step(dt = 0.016, input = {}, orbitRate = 1, options = {}) {
    const safeDt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.05);
    const skipSnapshot = Boolean(options?.skipSnapshot);

    if (state !== 'playing') {
      return skipSnapshot ? null : getHudSnapshot();
    }

    syncPrevState();
    simTimeSec += safeDt * (freeRoam ? orbitRate : 1);
    elapsedSec += safeDt;
    if (scanCooldown > 0) scanCooldown = Math.max(0, scanCooldown - safeDt);
    if (dashDeniedCooldown > 0) dashDeniedCooldown = Math.max(0, dashDeniedCooldown - safeDt);
    if (comboTimer > 0) {
      comboTimer = Math.max(0, comboTimer - safeDt);
      if (comboTimer === 0) combo = 0;
    }

    updateDynamicPositions(safeDt);
    const warningHazard = hazards.find((hazard) => {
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
    if (warningHazard && warningHazardId !== warningHazard.id) {
      emit('hazard_warning', { type: warningHazard.type });
    }
    warningHazardId = warningHazard?.id ?? null;

    // Emit 'lock_ready' once each time ship enters scan range of an unscanned objective or probe
    for (const obj of objectives) {
      const canLock = obj.kind === 'scan' && !obj.completed && !obj.locked && obj.inRange;
      if (canLock && !inRangeLockIds.has(obj.id)) {
        inRangeLockIds.add(obj.id);
        emit('lock_ready', {
          id: obj.id,
          label: obj.label,
          isProbe: false,
          x: obj.x,
          z: obj.z,
        });
      } else if (!canLock && inRangeLockIds.has(obj.id)) {
        inRangeLockIds.delete(obj.id);
      }
    }
    if (probe) {
      const probeLockKey = `probe:${probe.id}`;
      const canLockProbe = !probe.found && probe.inRange;
      if (canLockProbe && !inRangeLockIds.has(probeLockKey)) {
        inRangeLockIds.add(probeLockKey);
        emit('lock_ready', {
          id: probe.id,
          label: probe.name,
          isProbe: true,
          x: probe.x,
          z: probe.z,
        });
      } else if (!canLockProbe && inRangeLockIds.has(probeLockKey)) {
        inRangeLockIds.delete(probeLockKey);
      }
    }

    // Trigger scan on rising edge of input.scan
    const scanPressed = Boolean(input.scan);
    if (input.scanPressed || (scanPressed && !prevScanInput)) {
      triggerScan();
    }
    prevScanInput = scanPressed;
    if (state !== 'playing') return getHudSnapshot();

    // Detect intentional warp dash attempt while energy is below dashCost
    const dashPressedNow = Boolean(input.dash);
    const dashRisingEdge = dashPressedNow && !prevDashInput;
    prevDashInput = dashPressedNow;
    if (
      dashRisingEdge &&
      ship.alive &&
      ship.dashTimer <= 0 &&
      ship.dashCooldown <= 0 &&
      ship.energy < SHIP_CONFIG.dashCost &&
      dashDeniedCooldown <= 0
    ) {
      dashDeniedCooldown = 0.45;
      emit('dash_denied', {
        energy: ship.energy,
        needed: SHIP_CONFIG.dashCost,
        x: ship.x,
        z: ship.z,
      });
    }

    // Run ship flight physics against world bodies & active hazards
    const activeHazards = hazards.filter((h) => h.visible);
    const nearbyDock = objectives.find((obj) =>
      obj.kind === 'dock' && !obj.completed && !obj.locked && obj.dist <= obj.radius + 6
    );
    const thermalOpt = level.thermal
      ? { ...level.thermal, anchorBody: bodyPositions.get(level.thermal.anchorBodyId) }
      : null;
    const phys = stepShipPhysics(ship, input, safeDt, bodies, activeHazards, {
      noDamage: Boolean(level.noDamage || freeRoam),
      energyDrainPerSec: level.energyDrainPerSec || 0,
      brakeRelativeTo: nearbyDock,
      energyRegenScale,
      thermal: thermalOpt,
    });
    ship.y = planeY;
    damageTaken += phys.damageTaken;

    if (ship.heat >= 75 && !ship.inShadow) {
      if (!thermalWarned) {
        thermalWarned = true;
        emit('thermal_warn', { heat: ship.heat, x: ship.x, z: ship.z });
      }
    } else if (ship.heat < 60) {
      thermalWarned = false;
    }

    if (ship.inSlipstream) {
      slipstreamChimeTimer += safeDt;
      if (slipstreamChimeTimer >= 0.48) {
        slipstreamChimeTimer -= 0.48;
        emit('slipstream_tick', { step: slipstreamStep++ });
      }
    } else {
      slipstreamChimeTimer = 0;
    }

    if (!freeRoam && elapsedSec >= nextGhostSampleSec) {
      ghostPoints.push(getGhostPoint());
      // Keep the whole run at a coarser interval and reserve a point for the finish.
      if (ghostPoints.length >= MAX_GHOST_POINTS) {
        ghostPoints = ghostPoints.filter((_, index) => index % 2 === 0);
        ghostSampleIntervalSec *= 2;
      }
      nextGhostSampleSec = ghostPoints.length * ghostSampleIntervalSec;
    }

    for (const ev of phys.events) {
      if (ev.type === 'damage' && ev.shield === 0) failureSource = ev.source;
      emit(ev.type, ev);
    }

    if (!ship.alive && !freeRoam) {
      finishFailure();
      return getHudSnapshot();
    }

    // Stardust magnet pull & collection
    for (const dust of stardust) {
      if (dust.collected) continue;
      const dx = ship.x - dust.x;
      const dz = ship.z - dust.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= STARDUST_COLLECT_RADIUS) {
        dust.collected = true;
        dust.magnetized = false;
        dust.pulled = false;
        stardustCollectedCount += 1;
        combo += 1;
        comboTimer = COMBO_TIMEOUT_SEC;
        score += computeStardustPoints(combo);
        emit('pickup', {
          kind: 'stardust',
          id: dust.id,
          x: dust.x,
          z: dust.z,
          combo,
          score,
          stardustCollected: stardustCollectedCount,
          stardustTotal: stardust.length,
        });
      } else if (dist <= effectiveMagnetRadius) {
        dust.magnetized = true;
        dust.pulled = true;
        const pullSpeed = 28 + (1 - dist / effectiveMagnetRadius) * 26;
        dust.x += (dx / dist) * pullSpeed * safeDt;
        dust.z += (dz / dist) * pullSpeed * safeDt;
      }
    }

    // Evaluate continuous / proximity objectives
    const stardustCollectedNow = stardustCollectedCount;
    for (const obj of objectives) {
      if (obj.completed || obj.locked) continue;
      const dist = Math.hypot(obj.x - ship.x, obj.z - ship.z);
      obj.dist = dist;

      if (obj.kind === 'collect_stardust') {
        const target = obj.targetCount || stardust.length;
        obj.progress = clamp(stardustCollectedNow / Math.max(1, target), 0, 1);
        if (stardustCollectedNow >= target) {
          obj.completed = true;
          obj.progress = 1;
          score += 300;
          emit('objective_complete', {
            id: obj.id,
            kind: obj.kind,
            label: obj.label,
            x: ship.x,
            z: ship.z,
          });
        }
      } else if (obj.kind === 'dock') {
        const holdDur = obj.holdDuration || 1.5;
        obj.inRange = dist <= obj.radius;
        obj.speedQualified = Math.hypot(ship.vx - obj.vx, ship.vz - obj.vz) <=
          (obj.maxRelativeSpeed ?? DOCK_MAX_RELATIVE_SPEED);
        if (obj.inRange && obj.speedQualified) {
          obj.progress = clamp(obj.progress + safeDt / holdDur, 0, 1);
          dockTickTimer += safeDt;
          if (dockTickTimer >= DOCK_TICK_INTERVAL_SEC && obj.progress < 1) {
            dockTickTimer -= DOCK_TICK_INTERVAL_SEC;
            emit('dock_tick', {
              id: obj.id,
              progress: obj.progress,
              x: obj.x,
              z: obj.z,
            });
          }
          if (obj.progress >= 1) {
            dockTickTimer = 0;
            obj.completed = true;
            score += 450;
            emit('objective_complete', {
              id: obj.id,
              kind: obj.kind,
              label: obj.label,
              x: obj.x,
              z: obj.z,
            });
          }
        } else {
          dockTickTimer = 0;
          if (obj.progress >= 0.1) dockCorrections += 1;
          obj.progress = 0;
        }
      } else if (obj.kind === 'gate') {
        if (dist <= (obj.radius || 8)) {
          obj.completed = true;
          obj.progress = 1;
          score += 400;
          emit('objective_complete', {
            id: obj.id,
            kind: obj.kind,
            label: obj.label,
            x: obj.x,
            z: obj.z,
          });
          // Re-evaluate sequential gate locks immediately
          updateDynamicPositions(0);
        }
      } else if (obj.kind === 'boost') {
        if (dist <= (obj.radius || 9.5)) {
          obj.completed = true;
          obj.progress = 1;
          const heading = obj.exitHeading;
          const speed = Math.hypot(ship.vx, ship.vz);
          const precision = speed >= 24 && (ship.vx * Math.cos(heading) + ship.vz * Math.sin(heading)) / speed >= 0.78;
          precisionBoost ||= precision;

          ship.dashTimer = 0;
          ship.boostTimer = obj.boostDuration;
          ship.boostMaxSpeed = obj.boostSpeed;
          ship.vx = Math.cos(heading) * obj.boostSpeed;
          ship.vz = Math.sin(heading) * obj.boostSpeed;
          ship.speed = obj.boostSpeed;
          ship.energy = clamp(ship.energy + 40, 0, ship.maxEnergy);
          score += 400;
          emit('boost', { id: obj.id, x: obj.x, z: obj.z, precision });
          emit('objective_complete', {
            id: obj.id,
            kind: obj.kind,
            label: obj.label,
            x: obj.x,
            z: obj.z,
          });
          if (obj.sequentialIndex >= 0) updateDynamicPositions(0);
        }
      } else if (obj.kind === 'pickup_cell' || obj.kind === 'collect_crystal') {
        if (dist <= (obj.radius || 6)) {
          obj.completed = true;
          obj.progress = 1;
          score += 300;
          if (obj.kind === 'pickup_cell') {
            ship.energy = clamp(ship.energy + 65, 0, ship.maxEnergy);
            if (ship.shield < ship.maxShield) ship.shield += 1;
          }
          emit('pickup', {
            kind: obj.kind === 'pickup_cell' ? 'cell' : 'crystal',
            id: obj.id,
            x: obj.x,
            z: obj.z,
            combo: Math.max(1, combo),
            score,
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
    }

    // Update gravity / braking trajectory preview
    if (!skipSnapshot) {
      updateTrajectory();
    }

    if (!freeRoam) checkPhaseAdvance();
    return skipSnapshot ? null : getHudSnapshot();
  }

  function getHudSnapshot() {
    const currentPhase = level.phases[phaseIndex] || level.phases[level.phases.length - 1];
    const stardustCollected = stardustCollectedCount;
    const stardustTotal = stardust.length;

    // Build readable phase progress text & 0..1 progress value
    let phaseProgressText = '';
    let phaseProgress01 = 0;
    if (objectives.length === 1 && objectives[0].kind === 'collect_stardust') {
      const target = objectives[0].targetCount || stardustTotal;
      const clamped = Math.min(stardustCollected, target);
      phaseProgressText = `${objectives[0].label} ${clamped}/${target}`;
      phaseProgress01 = clamp(clamped / Math.max(1, target), 0, 1);
    } else if (objectives.length === 1 && objectives[0].kind === 'dock') {
      const pct = Math.round(objectives[0].progress * 100);
      phaseProgressText = `${objectives[0].label} ${pct}%`;
      phaseProgress01 = objectives[0].progress;
    } else {
      const doneCount = objectives.filter((o) => o.completed).length;
      const total = Math.max(1, objectives.length);
      phaseProgressText = `${currentPhase.title} ${doneCount}/${total}`;
      phaseProgress01 = doneCount / total;
    }

    // Active targets for HUD offscreen pointers & checklist
    const activeTargets = [];
    for (const obj of objectives) {
      if (obj.completed) continue;
      if (obj.kind === 'collect_stardust') {
        // Point to nearest uncollected stardust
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
            y: 0,
            z: nearest.z,
            radius: 3.9,
            dist: bestDist,
            inRange: false,
            progress: obj.progress,
            completed: false,
            locked: false,
            isProbe: false,
          });
        }
      } else {
        activeTargets.push({
          id: obj.id,
          kind: obj.kind,
          type: obj.kind,
          label: obj.label,
          x: obj.x,
          y: 0,
          z: obj.z,
          radius: obj.kind === 'scan' ? obj.scanRadius : obj.radius,
          dist: Math.hypot(obj.x - ship.x, obj.z - ship.z),
          inRange: obj.inRange,
          progress: obj.progress,
          completed: obj.completed,
          locked: obj.locked,
          speedQualified: obj.speedQualified,
          holdDuration: obj.holdDuration,
          isProbe: false,
        });
      }
    }

    // Build radar blips relative to ship position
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

    // Compute primary active target (nearest incomplete unlocked objective) for 3D ship compass chevron
    let primary = null;
    let bestPrimaryDist = Infinity;
    for (const t of activeTargets) {
      if (t.completed || t.locked) continue;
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
    const previousPrimary = activeTargets.find((target) => target.id === primaryTargetId && !target.locked);
    if (previousPrimary && previousPrimary.dist <= bestPrimaryDist * 1.18 + 2) primary = previousPrimary;
    primaryTargetId = primary?.id ?? null;

    const inRangeScanTarget = activeTargets.find((t) => t.kind === 'scan' && t.inRange && !t.locked) || null;
    const probeInRange = Boolean(probe && !probe.found && probe.inRange);
    const scanTargetKind = inRangeScanTarget ? 'objective' : probeInRange ? 'probe' : null;
    const scanHintVisible = Boolean(scanTargetKind);
    const scanTargetLabel = inRangeScanTarget?.label ?? (probeInRange ? probe.name || '历史信号' : null);
    const activeDock = activeTargets.find((t) => t.kind === 'dock' && t.inRange && !t.locked) || null;
    const dockingTarget = activeDock
      ? {
          label: activeDock.label,
          progress: activeDock.progress,
          speedQualified: activeDock.speedQualified,
          holdDuration: activeDock.holdDuration,
        }
      : null;

    const comboTimer01 = combo > 0 ? clamp(comboTimer / COMBO_TIMEOUT_SEC, 0, 1) : 0;

    return {
      level,
      state,
      phaseIndex,
      totalPhases: level.phases.length,
      phaseTitle: currentPhase.title,
      phaseSubtitle: currentPhase.subtitle,
      phaseProgressText,
      phaseProgress01,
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

  function snapToBody(bodyId) {
    const pos = bodyPositions.get(bodyId);
    if (!pos || !ship) return;
    if (freeRoam) planeFocusBodyId = bodyId;
    planeY = pos.y || 0;
    const offsetR = (pos.size || 3) * 3.4 + 8;
    ship.x = pos.x + offsetR;
    ship.y = planeY;
    ship.z = pos.z + offsetR * 0.45;
    ship.vx = 0;
    ship.vz = 0;
    ship.speed = 0;
    syncPrevState();
  }

  function getRenderState(alpha = 1) {
    if (!ship || state !== 'playing' || alpha >= 0.999) {
      renderState.ship = ship;
      renderState.simTimeSec = simTimeSec;
      renderState.planeY = planeY;
      return renderState;
    }
    const t = clamp(alpha, 0, 1);
    Object.assign(renderShip, ship);
    renderShip.x = lerp(prevShip.x, ship.x, t);
    renderShip.y = lerp(prevShip.y, ship.y, t);
    renderShip.z = lerp(prevShip.z, ship.z, t);
    renderShip.roll = lerp(prevShip.roll, ship.roll, t);
    const angle = prevShip.angle + angleDiff(prevShip.angle, ship.angle) * t;
    renderShip.angle = angle;
    renderShip.heading = angle;
    renderShip.forwardX = Math.cos(angle);
    renderShip.forwardZ = Math.sin(angle);
    renderState.ship = renderShip;
    renderState.simTimeSec = lerp(prevSimTimeSec, simTimeSec, t);
    renderState.planeY = lerp(prevPlaneY, planeY, t);
    return renderState;
  }

  resetInternal();

  return {
    get level() {
      return level;
    },
    get state() {
      return state;
    },
    get simTimeSec() {
      return simTimeSec;
    },
    get elapsedSec() {
      return elapsedSec;
    },
    get phaseIndex() {
      return phaseIndex;
    },
    get ship() {
      return ship;
    },
    get bodies() {
      return bodies;
    },
    get bodyPositions() {
      return bodyPositions;
    },
    get objectives() {
      return objectives;
    },
    get stardust() {
      return stardust;
    },
    get hazards() {
      return hazards;
    },
    get probe() {
      return probe;
    },
    get nearestGravityBody() {
      return ship ? ship.nearestGravityBody : null;
    },
    get trajectory() {
      return trajectory;
    },
    get scanPulse() {
      return scanPulse;
    },
    get score() {
      return score;
    },
    get combo() {
      return combo;
    },
    get damageTaken() {
      return damageTaken;
    },
    get stardustCollected() {
      return stardustCollectedCount;
    },
    get stardustTotal() {
      return stardust.length;
    },
    get probeFound() {
      return probeFound;
    },
    get planeY() {
      return planeY;
    },
    get sonarRevealTimer() {
      return sonarRevealTimer;
    },
    get result() {
      return result;
    },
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

import { clamp, damp, angleDiff } from '../core/math.js';
import { BODIES_BY_ID } from '../core/codexData.js';
import { THERMAL_SHADOW_CONFIG } from './constants.js';

export const SHIP_CONFIG = {
  accel: 54,
  maxSpeed: 34,
  dashSpeed: 64,
  turnSpeed: 3.45,
  turnDamping: 11.5,
  linearDrag: 0.72,
  brakeDamping: 8.8,
  maxRoll: 0.49,
  rollLambda: 9.5,
  dashCost: 35,
  dashDuration: 0.52,
  dashCooldown: 0.25,
  maxEnergy: 100,
  energyRegen: 24,
  maxShield: 3,
  invulnDuration: 1.25,
  shieldRegenDelay: 6.5,
  gravityG: 32,
  gravityEps: 12,
  gravityMaxAccel: 17.5,
  atmospherePadding: 2.4,
  bounceMinImpactSpeed: 18,
  shipRadius: 1.8,
};

export function getBodyGravityMass(body) {
  if (!body) return 0;
  if (typeof body.gravityMass === 'number') return body.gravityMass;
  return BODIES_BY_ID.get(body.id)?.gravityMass ?? 12;
}

export function createShipState(spawn = {}) {
  const angle = Number.isFinite(spawn.angle)
    ? spawn.angle
    : Number.isFinite(spawn.heading)
      ? spawn.heading
      : 0;
  const vx = Number.isFinite(spawn.vx) ? spawn.vx : 0;
  const vz = Number.isFinite(spawn.vz) ? spawn.vz : 0;
  return {
    x: Number.isFinite(spawn.x) ? spawn.x : 0,
    y: Number.isFinite(spawn.y) ? spawn.y : 0,
    z: Number.isFinite(spawn.z) ? spawn.z : 0,
    vx,
    vz,
    angle,
    heading: angle,
    angularVel: 0,
    roll: 0,
    speed: Math.hypot(vx, vz),
    forwardX: Math.cos(angle),
    forwardZ: Math.sin(angle),
    thrust: 0,
    thrustLevel: 0,
    braking: false,
    turnInput: 0,
    energy: SHIP_CONFIG.maxEnergy,
    maxEnergy: SHIP_CONFIG.maxEnergy,
    dashTimer: 0,
    dashCooldown: 0,
    boostTimer: 0,
    boostMaxSpeed: SHIP_CONFIG.maxSpeed,
    shield: SHIP_CONFIG.maxShield,
    maxShield: SHIP_CONFIG.maxShield,
    invulnTimer: 0,
    timeSinceDamage: 0,
    shieldRegenProgress: 0,
    damageFlash: 0,
    nearestGravityBody: null,
    gravityStrength: 0,
    gravityAx: 0,
    gravityAz: 0,
    slingshotActive: false,
    slingshotCooldown: 0,
    inWindZone: false,
    heat: 0,
    inShadow: false,
    inSlipstream: false,
    slipstreamTimer: 0,
    alive: true,
  };
}

function applyShieldDamage(ship, amount, source, events, noDamage) {
  if (noDamage || !ship.alive || ship.invulnTimer > 0 || ship.dashTimer > 0 || amount <= 0) {
    return 0;
  }
  const actual = Math.min(ship.shield, amount);
  ship.shield = Math.max(0, ship.shield - amount);
  ship.invulnTimer = SHIP_CONFIG.invulnDuration;
  ship.timeSinceDamage = 0;
  ship.shieldRegenProgress = 0;
  ship.damageFlash = 1;
  if (ship.shield <= 0) {
    ship.alive = false;
  }
  events.push({
    type: 'damage',
    source,
    amount: actual,
    shield: ship.shield,
    x: ship.x,
    z: ship.z,
  });
  return actual;
}

function influenceRange(body) {
  return (body.size || 2) * 5.2 + 38;
}

function accumulateGravity(x, z, worldBodies, out, trackStrongest = false) {
  let ax = 0;
  let az = 0;
  let strongestBody = null;
  let strongestAccel = 0;
  const epsSq = SHIP_CONFIG.gravityEps * SHIP_CONFIG.gravityEps;

  for (let i = 0; i < worldBodies.length; i++) {
    const body = worldBodies[i];
    const mass = getBodyGravityMass(body);
    if (mass <= 0) continue;
    const dx = body.x - x;
    const dz = body.z - z;
    const distSq = dx * dx + dz * dz;
    const influenceRadius = influenceRange(body);
    if (distSq > influenceRadius * influenceRadius || distSq < 1e-8) continue;
    const dist = Math.sqrt(distSq);

    // Smooth radial fade-in so distant planets never annoyingly tug the ship
    const t = clamp(1 - dist / influenceRadius, 0, 1);
    const fade = t * t * (3 - 2 * t);
    const rawAccel = (SHIP_CONFIG.gravityG * mass) / (distSq + epsSq);
    const accel = Math.min(rawAccel * fade, SHIP_CONFIG.gravityMaxAccel);

    const nx = dx / dist;
    const nz = dz / dist;
    ax += nx * accel;
    az += nz * accel;

    if (trackStrongest && accel > strongestAccel) {
      strongestAccel = accel;
      strongestBody = {
        id: body.id,
        name: body.name || body.id,
        body,
        x: body.x,
        y: body.y || 0,
        z: body.z,
        size: body.size || 2,
        gravityMass: mass,
        dist,
        distance: dist,
        influenceRadius,
        strength: clamp(accel / 12, 0, 1),
      };
    }
  }

  const totalMag = Math.hypot(ax, az);
  if (totalMag > SHIP_CONFIG.gravityMaxAccel) {
    const scale = SHIP_CONFIG.gravityMaxAccel / totalMag;
    ax *= scale;
    az *= scale;
  }

  out.ax = ax;
  out.az = az;
  if (trackStrongest) {
    out.nearestGravityBody = strongestBody;
    out.gravityStrength = clamp(strongestAccel / 12, 0, 1);
  }
  return out;
}

export function computeGravityAt(x, z, worldBodies = []) {
  return accumulateGravity(x, z, worldBodies, {
    ax: 0,
    az: 0,
    nearestGravityBody: null,
    gravityStrength: 0,
  }, true);
}

export function stepShipPhysics(ship, input = {}, dt = 0.016, worldBodies = [], hazards = [], options = {}) {
  const safeDt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.05);
  const events = [];
  const noDamage = Boolean(options.noDamage);
  const energyDrainPerSec = Number.isFinite(options.energyDrainPerSec) ? options.energyDrainPerSec : 0;
  let damageTaken = 0;

  if (!ship.alive || safeDt <= 0) {
    return {
      events,
      damageTaken: 0,
      nearestGravityBody: ship.nearestGravityBody,
      gravityStrength: ship.gravityStrength,
    };
  }

  // Timers
  if (ship.invulnTimer > 0) ship.invulnTimer = Math.max(0, ship.invulnTimer - safeDt);
  if (ship.dashCooldown > 0) ship.dashCooldown = Math.max(0, ship.dashCooldown - safeDt);
  if (ship.slingshotCooldown > 0) ship.slingshotCooldown = Math.max(0, ship.slingshotCooldown - safeDt);
  if (ship.boostTimer > 0) {
    ship.boostTimer = Math.max(0, ship.boostTimer - safeDt);
    if (ship.boostTimer === 0) ship.boostMaxSpeed = SHIP_CONFIG.maxSpeed;
  }
  if (ship.damageFlash > 0) ship.damageFlash = Math.max(0, ship.damageFlash - safeDt * 2.5);

  // Shield regeneration after safe cooldown
  const shieldRegenScale = Number.isFinite(options.shieldRegenScale) ? options.shieldRegenScale : 1;
  const effectiveRegenDelay = SHIP_CONFIG.shieldRegenDelay / Math.max(0.5, shieldRegenScale);
  if (ship.shield < ship.maxShield) {
    ship.timeSinceDamage += safeDt;
    ship.shieldRegenProgress = clamp(ship.timeSinceDamage / effectiveRegenDelay, 0, 1);
    if (ship.timeSinceDamage >= effectiveRegenDelay) {
      ship.shield = Math.min(ship.maxShield, ship.shield + 1);
      ship.timeSinceDamage = 0;
      ship.shieldRegenProgress = 0;
      events.push({ type: 'shield_regen', shield: ship.shield, x: ship.x, z: ship.z });
    }
  } else {
    ship.timeSinceDamage = 0;
    ship.shieldRegenProgress = 0;
  }

  // Energy recharge / deep-space drain
  const energyRegenScale = Number.isFinite(options.energyRegenScale) ? options.energyRegenScale : 1;
  if (ship.dashTimer <= 0) {
    if (energyDrainPerSec > 0) {
      // Cold sectors suspend passive recharge; warp efficiency mod slows the deep-space drain.
      const effectiveDrain = energyDrainPerSec / Math.max(0.5, energyRegenScale);
      if (ship.energy > 15) ship.energy = Math.max(15, ship.energy - effectiveDrain * safeDt);
    } else {
      ship.energy = clamp(ship.energy + SHIP_CONFIG.energyRegen * energyRegenScale * safeDt, 0, ship.maxEnergy);
    }
  }

  // Parse input controls
  const thrustPressed = Boolean(input.thrust || input.up || input.forward);
  const brakePressed = Boolean(input.brake || input.down);
  const leftPressed = Boolean(input.left);
  const rightPressed = Boolean(input.right);
  const dashPressed = Boolean(input.dash);

  // Yaw turning and visual roll banking
  // Right-handed XZ plane (+X right, +Z toward viewer): +angle turns right, -angle turns left.
  const turnInput = (rightPressed ? 1 : 0) - (leftPressed ? 1 : 0);
  ship.turnInput = turnInput;
  ship.angularVel = damp(ship.angularVel, turnInput * SHIP_CONFIG.turnSpeed, SHIP_CONFIG.turnDamping, safeDt);
  ship.angle += ship.angularVel * safeDt;
  ship.heading = ship.angle;
  ship.roll = damp(ship.roll, turnInput * SHIP_CONFIG.maxRoll, SHIP_CONFIG.rollLambda, safeDt);
  ship.forwardX = Math.cos(ship.angle);
  ship.forwardZ = Math.sin(ship.angle);

  // Warp Dash trigger
  if (dashPressed && ship.dashTimer <= 0 && ship.dashCooldown <= 0 && ship.energy >= SHIP_CONFIG.dashCost) {
    ship.energy = Math.max(0, ship.energy - SHIP_CONFIG.dashCost);
    ship.dashTimer = SHIP_CONFIG.dashDuration;
    ship.dashCooldown = SHIP_CONFIG.dashDuration + SHIP_CONFIG.dashCooldown;
    const burstSpeed = Math.max(SHIP_CONFIG.dashSpeed * 0.94, Math.hypot(ship.vx, ship.vz));
    ship.vx = ship.forwardX * burstSpeed;
    ship.vz = ship.forwardZ * burstSpeed;
    events.push({ type: 'dash', x: ship.x, z: ship.z, angle: ship.angle });
  }

  // Forward propulsion / Dash / Braking / Gentle coasting drag
  if (ship.dashTimer > 0) {
    ship.vx = damp(ship.vx, ship.forwardX * SHIP_CONFIG.dashSpeed, 9, safeDt);
    ship.vz = damp(ship.vz, ship.forwardZ * SHIP_CONFIG.dashSpeed, 9, safeDt);
    ship.thrustLevel = 1;
    ship.thrust = 1;
    ship.braking = false;
  } else {
    if (thrustPressed) {
      const forwardSpeed = ship.vx * ship.forwardX + ship.vz * ship.forwardZ;
      const thrustCap = ship.boostTimer > 0 ? ship.boostMaxSpeed : SHIP_CONFIG.maxSpeed;
      if (forwardSpeed < thrustCap) {
        const headroom = clamp((thrustCap - forwardSpeed) / 8, 0.15, 1);
        ship.vx += ship.forwardX * SHIP_CONFIG.accel * headroom * safeDt;
        ship.vz += ship.forwardZ * SHIP_CONFIG.accel * headroom * safeDt;
      }
      ship.thrustLevel = damp(ship.thrustLevel, 1, 10, safeDt);
    } else {
      ship.thrustLevel = damp(ship.thrustLevel, 0, 8, safeDt);
    }
    ship.thrust = ship.thrustLevel;

    if (brakePressed) {
      ship.braking = true;
      const brakeFactor = Math.exp(-SHIP_CONFIG.brakeDamping * safeDt);
      const refVx = options.brakeRelativeTo?.vx ?? 0;
      const refVz = options.brakeRelativeTo?.vz ?? 0;
      const vx = (ship.vx - refVx) * brakeFactor;
      const vz = (ship.vz - refVz) * brakeFactor;
      const settled = Math.hypot(vx, vz) < 0.35;
      ship.vx = refVx + (settled ? 0 : vx);
      ship.vz = refVz + (settled ? 0 : vz);
    } else {
      ship.braking = false;
      const baseDrag = SHIP_CONFIG.linearDrag * (Number.isFinite(options.linearDragScale) ? options.linearDragScale : 1);
      const effectiveDrag = ship.boostTimer > 0
        ? baseDrag * 0.45
        : ship.slipstreamTimer > 0
          ? baseDrag * 0.55
          : baseDrag;
      const dragFactor = Math.exp(-effectiveDrag * safeDt);
      ship.vx *= dragFactor;
      ship.vz *= dragFactor;
    }
  }

  // Softened celestial gravity + natural gravity-assist slingshot detection
  const grav = computeGravityAt(ship.x, ship.z, worldBodies);
  ship.gravityAx = grav.ax;
  ship.gravityAz = grav.az;
  ship.nearestGravityBody = grav.nearestGravityBody;
  ship.gravityStrength = grav.gravityStrength;
  if (ship.dashTimer <= 0) {
    ship.vx += grav.ax * safeDt;
    ship.vz += grav.az * safeDt;
  }

  // Detect natural gravity slingshot when curving fast through a giant gravity well (mass >= 90)
  const preSlingshotSpeed = Math.hypot(ship.vx, ship.vz);
  let curvingInWell = false;
  const nearMass = grav.nearestGravityBody?.gravityMass ?? getBodyGravityMass(grav.nearestGravityBody?.body);
  if (grav.nearestGravityBody && nearMass >= 90 && grav.gravityStrength > 0.35 && preSlingshotSpeed > 28) {
    const rx = ship.x - grav.nearestGravityBody.x;
    const rz = ship.z - grav.nearestGravityBody.z;
    const rDist = Math.hypot(rx, rz) || 1;
    // Tangential alignment: |v x r| / (|v| * |r|) > 0.45 means flying tangentially around the body
    const crossNorm = Math.abs((ship.vx * rz - ship.vz * rx) / (preSlingshotSpeed * rDist));
    if (crossNorm > 0.45) {
      curvingInWell = true;
      const vnx = ship.vx / preSlingshotSpeed;
      const vnz = ship.vz / preSlingshotSpeed;
      ship.vx += vnx * 14 * safeDt;
      ship.vz += vnz * 14 * safeDt;
      ship.boostTimer = Math.max(ship.boostTimer, 1.35);
      ship.boostMaxSpeed = Math.max(ship.boostMaxSpeed, 44);
      if (ship.slingshotCooldown <= 0) {
        ship.slingshotCooldown = 3.5;
        ship.energy = clamp(ship.energy + 15, 0, ship.maxEnergy);
        events.push({
          type: 'slingshot',
          bodyId: grav.nearestGravityBody.id,
          bodyName: grav.nearestGravityBody.name,
          speed: Math.hypot(ship.vx, ship.vz),
          x: ship.x,
          z: ship.z,
        });
      }
    }
  }
  ship.slingshotActive = curvingInWell;

  // Environmental hazards & force fields
  ship.inWindZone = false;
  ship.inSlipstream = false;
  if (ship.slipstreamTimer > 0) ship.slipstreamTimer = Math.max(0, ship.slipstreamTimer - safeDt);
  for (const h of hazards) {
    if (!h) continue;
    if (h.type === 'wind') {
      const dx = ship.x - h.x;
      const dz = ship.z - h.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= (h.radius || 22)) {
        ship.inWindZone = true;
        const falloff = clamp(1 - dist / ((h.radius || 22) * 1.15), 0.25, 1);
        ship.vx += (h.forceX || 0) * falloff * safeDt;
        ship.vz += (h.forceZ || 0) * falloff * safeDt;
      }
    } else if (h.type === 'slipstream') {
      const anchor = h.anchorPos || { x: h.x, z: h.z };
      const dx = ship.x - anchor.x;
      const dz = ship.z - anchor.z;
      const dist = Math.hypot(dx, dz);
      const bandDist = Math.abs(dist - (h.orbitRadius || 19.4));
      if (bandDist <= (h.halfWidth || 3.4) && dist > 1e-3) {
        ship.inSlipstream = true;
        ship.slipstreamTimer = 1.4;
        const rx = dx / dist;
        const rz = dz / dist;
        const dir = h.direction >= 0 ? 1 : -1;
        const tx = -rz * dir;
        const tz = rx * dir;
        const flowBoost = h.flowAccel || 16;
        ship.vx += tx * flowBoost * safeDt;
        ship.vz += tz * flowBoost * safeDt;
        // Gentle centering pull toward the Cassini gap arc
        const radialErr = (h.orbitRadius || 19.4) - dist;
        ship.vx += rx * radialErr * 2.2 * safeDt;
        ship.vz += rz * radialErr * 2.2 * safeDt;
      }
    } else if (h.type === 'heatwave' && h.active) {
      const dist = Math.hypot(ship.x - h.x, ship.z - h.z);
      const halfThick = (h.thickness || 3.2) * 0.5 + SHIP_CONFIG.shipRadius * 0.6;
      if (Math.abs(dist - h.currentRadius) <= halfThick) {
        const dealt = applyShieldDamage(ship, 1, 'heatwave', events, noDamage);
        damageTaken += dealt;
        if (dealt > 0 && dist > 1e-3) {
          const nx = (ship.x - h.x) / dist;
          const nz = (ship.z - h.z) / dist;
          ship.vx += nx * 16;
          ship.vz += nz * 16;
        }
      }
    } else if (h.type === 'rock' || h.type === 'asteroid' || h.type === 'ice_shard') {
      const dx = ship.x - h.x;
      const dz = ship.z - h.z;
      const dist = Math.hypot(dx, dz);
      const hitDist = (h.radius || 2.6) + SHIP_CONFIG.shipRadius;
      if (dist < hitDist) {
        const nx = dist > 1e-4 ? dx / dist : 1;
        const nz = dist > 1e-4 ? dz / dist : 0;
        if (ship.dashTimer > 0) {
          // Warp dash safely shoves aside debris without taking damage
          events.push({ type: 'dash_deflect', id: h.id, x: h.x, z: h.z });
        } else {
          ship.x = h.x + nx * (hitDist + 0.25);
          ship.z = h.z + nz * (hitDist + 0.25);
          ship.vx = nx * 18 + ship.vx * 0.25;
          ship.vz = nz * 18 + ship.vz * 0.25;
          damageTaken += applyShieldDamage(ship, 1, h.type, events, noDamage);
        }
      }
    } else if (h.type === 'plume' && h.active) {
      const dx = ship.x - h.x;
      const dz = ship.z - h.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= (h.radius || 10) + SHIP_CONFIG.shipRadius * 0.5) {
        const source = h.anchorBodyId === 'io' ? 'plume_io' : 'plume';
        const dealt = applyShieldDamage(ship, 1, source, events, noDamage);
        damageTaken += dealt;
        if (dealt > 0 && dist > 1e-3) {
          ship.vx += (dx / dist) * 18;
          ship.vz += (dz / dist) * 18;
        }
      }
    } else if (h.type === 'solar_flare' && h.active) {
      const dx = ship.x - h.x;
      const dz = ship.z - h.z;
      const dist = Math.hypot(dx, dz);
      if (dist >= (h.minR || 20) && dist <= (h.maxR || 130)) {
        const shipAngle = Math.atan2(dz, dx);
        const diff = Math.abs(angleDiff(h.angle || 0, shipAngle));
        if (diff <= (h.arcHalfWidth || 0.34)) {
          const dealt = applyShieldDamage(ship, 1, 'solar_flare', events, noDamage);
          damageTaken += dealt;
          if (dealt > 0 && dist > 1e-3) {
            ship.vx += (dx / dist) * 20;
            ship.vz += (dz / dist) * 20;
          }
        }
      }
    }
  }

  // Soft speed cap (allows tailwind/slingshot bursts to taper smoothly)
  const currentSpeed = Math.hypot(ship.vx, ship.vz);
  const speedCap =
    ship.dashTimer > 0
      ? SHIP_CONFIG.dashSpeed
      : ship.boostTimer > 0
        ? ship.boostMaxSpeed
        : ship.inWindZone || ship.inSlipstream
          ? SHIP_CONFIG.maxSpeed * 1.25
          : SHIP_CONFIG.maxSpeed;
  if (currentSpeed > speedCap) {
    const targetSpeed = damp(currentSpeed, speedCap, 6.5, safeDt);
    const scale = targetSpeed / currentSpeed;
    ship.vx *= scale;
    ship.vz *= scale;
  }

  // Integrate XZ position
  ship.x += ship.vx * safeDt;
  ship.z += ship.vz * safeDt;

  // Planet atmosphere elastic bounce (never instant-kills!)
  for (const body of worldBodies) {
    const bodySize = body.size || 2;
    const minDist = bodySize + SHIP_CONFIG.atmospherePadding;
    const dx = ship.x - body.x;
    const dz = ship.z - body.z;
    const dist = Math.hypot(dx, dz);
    if (dist < minDist) {
      const nx = dist > 1e-4 ? dx / dist : 1;
      const nz = dist > 1e-4 ? dz / dist : 0;
      ship.x = body.x + nx * (minDist + 0.15);
      ship.z = body.z + nz * (minDist + 0.15);

      const inwardSpeed = -(ship.vx * nx + ship.vz * nz);
      if (inwardSpeed > 0) {
        const bounceOut = Math.max(10, inwardSpeed * 0.72);
        ship.vx += nx * (inwardSpeed + bounceOut);
        ship.vz += nz * (inwardSpeed + bounceOut);
      } else {
        ship.vx += nx * 8;
        ship.vz += nz * 8;
      }

      if (inwardSpeed > SHIP_CONFIG.bounceMinImpactSpeed) {
        damageTaken += applyShieldDamage(ship, 1, `atmosphere:${body.id}`, events, noDamage);
      }
      events.push({
        type: 'bounce',
        bodyId: body.id,
        impactSpeed: Math.max(0, inwardSpeed),
        x: ship.x,
        z: ship.z,
      });
    }
  }

  // Optional thermal shadow mechanics (Mercury sunlit heat vs shadow corridor cooling)
  if (options.thermal && options.thermal.anchorBody) {
    const tb = options.thermal.anchorBody;
    const sunDist = Math.hypot(tb.x, tb.z) || 1;
    // Anti-sunward unit vector from anchor body away from Sun (0, 0)
    const ax = tb.x / sunDist;
    const az = tb.z / sunDist;
    const relX = ship.x - tb.x;
    const relZ = ship.z - tb.z;
    const along = relX * ax + relZ * az;
    const perp = Math.abs(relX * -az + relZ * ax);
    const shadowHalfWidth = (tb.size || 2.6) + (options.thermal.shadowExtraWidth ?? THERMAL_SHADOW_CONFIG.extraWidth);
    const inShadow = along > 0 && perp <= shadowHalfWidth && Math.hypot(relX, relZ) <= (options.thermal.shadowLength ?? THERMAL_SHADOW_CONFIG.length);
    ship.inShadow = inShadow;
    if (inShadow) {
      ship.heat = Math.max(0, ship.heat - (options.thermal.shadowCoolRate ?? 34) * safeDt);
    } else if (ship.dashTimer <= 0) {
      const rate = (options.thermal.sunHeatRate ?? 9.5) * (along < 0 ? 1.15 : 0.72);
      ship.heat = Math.min(100, ship.heat + rate * safeDt);
      if (ship.heat >= 100) {
        const dealt = applyShieldDamage(ship, 1, 'thermal_overload', events, noDamage);
        damageTaken += dealt;
        if (dealt > 0 || noDamage) {
          ship.heat = 42;
        }
        if (dealt > 0) {
          events.push({ type: 'thermal_overload', x: ship.x, z: ship.z });
        }
      }
    }
  } else {
    ship.heat = 0;
    ship.inShadow = false;
  }

  // The last step that uses warp movement also uses warp collision rules.
  ship.dashTimer = Math.max(0, ship.dashTimer - safeDt);
  ship.speed = Math.hypot(ship.vx, ship.vz);

  return {
    events,
    damageTaken,
    nearestGravityBody: ship.nearestGravityBody,
    gravityStrength: ship.gravityStrength,
  };
}

export function computeTrajectoryPreview(ship, worldBodies = [], steps = 28, stepDt = 0.065, options = {}) {
  const points = options.points ?? [];
  points.length = 0;
  if (!ship) return points;
  let px = ship.x;
  let pz = ship.z;
  let vx = ship.vx;
  let vz = ship.vz;

  const isBraking = Boolean(options.braking ?? ship.braking);
  // The heading fallback only belongs to the coasting guide.
  if (!isBraking && Math.hypot(vx, vz) < 1.5) {
    vx = Math.cos(ship.angle) * 12;
    vz = Math.sin(ship.angle) * 12;
  }

  const refVx = options.brakeRelativeTo?.vx ?? 0;
  const refVz = options.brakeRelativeTo?.vz ?? 0;
  const baseDrag = SHIP_CONFIG.linearDrag * (Number.isFinite(options.linearDragScale) ? options.linearDragScale : 1);
  const drag = Math.exp(-baseDrag * stepDt);
  const boostDrag = Math.exp(-baseDrag * 0.45 * stepDt);
  const slipDrag = Math.exp(-baseDrag * 0.55 * stepDt);
  const brakeFactor = Math.exp(-SHIP_CONFIG.brakeDamping * stepDt);
  const gravOut = { ax: 0, az: 0 };

  // Static bodies outside the maximum travel envelope cannot affect any sample.
  const horizon = steps * stepDt;
  const maxInitial = Math.max(Math.hypot(vx, vz), Math.hypot(refVx, refVz),
    ship.dashTimer > 0 ? SHIP_CONFIG.dashSpeed : 0);
  const reach = baseDrag < 0 ? Infinity : horizon * (maxInitial + SHIP_CONFIG.gravityMaxAccel * horizon);
  const nearby = options.candidates ?? [];
  nearby.length = 0;
  for (const body of worldBodies) {
    const limit = reach + influenceRange(body);
    const dx = body.x - px;
    const dz = body.z - pz;
    if (dx * dx + dz * dz <= limit * limit) nearby.push(body);
  }

  for (let i = 0; i < steps; i++) {
    const time = i * stepDt;
    const dashing = time < ship.dashTimer;
    const boosted = time + stepDt < ship.boostTimer;
    if (dashing) {
      vx = damp(vx, ship.forwardX * SHIP_CONFIG.dashSpeed, 9, stepDt);
      vz = damp(vz, ship.forwardZ * SHIP_CONFIG.dashSpeed, 9, stepDt);
    } else {
      if (isBraking) {
        const dx = (vx - refVx) * brakeFactor;
        const dz = (vz - refVz) * brakeFactor;
        const settled = dx * dx + dz * dz < 0.35 ** 2;
        vx = refVx + (settled ? 0 : dx);
        vz = refVz + (settled ? 0 : dz);
      } else {
        const factor = boosted ? boostDrag : time < ship.slipstreamTimer ? slipDrag : drag;
        vx *= factor;
        vz *= factor;
      }
      accumulateGravity(px, pz, nearby, gravOut);
      vx += gravOut.ax * stepDt;
      vz += gravOut.az * stepDt;
    }
    const cap = dashing ? SHIP_CONFIG.dashSpeed : boosted ? ship.boostMaxSpeed : SHIP_CONFIG.maxSpeed;
    const speedSq = vx * vx + vz * vz;
    if (speedSq > cap * cap) {
      const speed = Math.sqrt(speedSq);
      const scale = damp(speed, cap, 6.5, stepDt) / speed;
      vx *= scale;
      vz *= scale;
    }
    px += vx * stepDt;
    pz += vz * stepDt;

    const point = options.pool?.[i] ?? {};
    point.x = px;
    point.y = ship.y || 0;
    point.z = pz;
    points.push(point);

    for (const body of nearby) {
      const minDist = (body.size || 2) + SHIP_CONFIG.atmospherePadding;
      const dx = px - body.x;
      const dz = pz - body.z;
      if (dx * dx + dz * dz < minDist * minDist) return points;
    }
  }

  return points;
}

import { lerp } from '../../core/math.js';
import { BODIES, BODIES_BY_ID } from '../../core/codexData.js';
import { getBodyPosition3D } from '../orbits.js';

/**
 * Compute initial 3D body positions array and lookup map for a mission/session.
 */
export function computeWorldBodies(simTimeSec) {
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

/**
 * Update world body positions in place with zero extra allocations and parent-body caching.
 */
export function updateWorldBodiesInPlace(bodies, simTimeSec, bodyPositions = null) {
  for (let i = 0; i < bodies.length; i++) {
    const entry = bodies[i];
    const body = BODIES_BY_ID.get(entry.id);
    if (!body) continue;
    // Fast path for moons: parent bodies appear earlier in BODIES, so reuse already-updated parent coords
    if (body.parentId && bodyPositions) {
      const parent = bodyPositions.get(body.parentId);
      if (parent && body.orbitRadius) {
        const theta = (body.phase ?? 0) + (body.orbitSpeed ?? 0) * simTimeSec;
        const inc = body.inclination || 0;
        const xLocal = Math.cos(theta) * body.orbitRadius;
        const zFlat = Math.sin(theta) * body.orbitRadius;
        entry.x = parent.x + xLocal;
        entry.y = (parent.y || 0) + zFlat * Math.sin(inc);
        entry.z = parent.z + zFlat * Math.cos(inc);
        continue;
      }
    }
    const pos = getBodyPosition3D(body, simTimeSec, BODIES_BY_ID);
    entry.x = pos.x;
    entry.y = pos.y || 0;
    entry.z = pos.z;
  }
}

export function getRadialTangentBasis(pos) {
  const r = Math.hypot(pos.x, pos.z);
  if (r < 1e-4) {
    return { ux: 1, uz: 0, tx: 0, tz: 1 };
  }
  const ux = pos.x / r;
  const uz = pos.z / r;
  return { ux, uz, tx: -uz, tz: ux };
}

export function resolveOffset(anchorBodyId, offset, bodyPositions, elapsedSec) {
  const anchor = bodyPositions.get(anchorBodyId) || { x: 0, y: 0, z: 0 };
  const anchorY = anchor.y || 0;
  if (!offset) return { x: anchor.x, y: anchorY, z: anchor.z };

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

  if (typeof offset.antiSun === 'number') {
    const basis = getRadialTangentBasis(anchor);
    const perp = offset.perp ?? 0;
    return {
      x: anchor.x + basis.ux * offset.antiSun + basis.tx * perp,
      y: anchorY,
      z: anchor.z + basis.uz * offset.antiSun + basis.tz * perp,
    };
  }

  if (typeof offset.orbitRadius === 'number') {
    const angle = (offset.orbitAngle ?? 0) + (offset.orbitSpeed ?? 0) * elapsedSec;
    return {
      x: anchor.x + Math.cos(angle) * offset.orbitRadius,
      y: anchorY,
      z: anchor.z + Math.sin(angle) * offset.orbitRadius,
    };
  }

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

  return {
    x: anchor.x + (offset.dx ?? 0),
    y: anchorY,
    z: anchor.z + (offset.dz ?? 0),
  };
}

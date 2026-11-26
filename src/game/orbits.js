import { TAU, mod } from '../core/math.js';
import { BODIES_BY_ID } from '../core/codexData.js';

// Tuned so planets move gracefully & noticeably during 45-90s gameplay sessions
// without whipping past the spacecraft too quickly.
export const ORBIT_YEARS_PER_SEC = 0.012;

export function solveKepler(meanAnomaly, eccentricity) {
  const M = mod(meanAnomaly, TAU);
  if (!eccentricity) return M;
  let E = M;
  for (let i = 0; i < 8; i++) {
    const f = E - eccentricity * Math.sin(E) - M;
    const fp = 1 - eccentricity * Math.cos(E);
    E -= f / fp;
  }
  return E;
}

function evalLocalOrbit3D(body, angle) {
  const e = body.eccentricity || body.e || 0;
  const inc = body.inclination || 0;
  let px;
  let pz;

  if (e > 0) {
    const a = body.a || body.r;
    const lx = a * (Math.cos(angle) - e);
    const lz = a * Math.sqrt(1 - e * e) * Math.sin(angle);
    const omega = body.omega || 0;
    const cosO = Math.cos(omega);
    const sinO = Math.sin(omega);
    px = lx * cosO - lz * sinO;
    pz = lx * sinO + lz * cosO;
  } else {
    px = body.r * Math.cos(angle);
    pz = body.r * Math.sin(angle);
  }

  // Slight inclination in Y for Pluto, Comet, etc. (keeps ship gameplay cleanly on XZ plane)
  const py = inc ? Math.sin(angle) * (body.a || body.r) * Math.sin(inc) * 0.35 : 0;
  return { x: px, y: py, z: pz };
}

export function getBodyPosition3D(body, simTimeSec = 0, byId = BODIES_BY_ID) {
  if (!body || body.id === 'sun' || (!body.r && !body.a)) {
    return { x: 0, y: 0, z: 0 };
  }

  const period = body.periodYears || 1;
  const meanAnomaly = (body.phase || 0) + (TAU * simTimeSec * ORBIT_YEARS_PER_SEC) / period;
  const e = body.eccentricity || body.e || 0;
  const angle = solveKepler(meanAnomaly, e);
  const local = evalLocalOrbit3D(body, angle);

  if (!body.parentId) {
    return local;
  }

  const parent = byId instanceof Map ? byId.get(body.parentId) : byId?.[body.parentId];
  if (!parent) return local;

  const parentPos = getBodyPosition3D(parent, simTimeSec, byId);
  return {
    x: parentPos.x + local.x,
    y: parentPos.y + local.y,
    z: parentPos.z + local.z,
  };
}

export function getOrbitPoints3D(body, segments = 128) {
  if (!body || body.id === 'sun' || (!body.r && !body.a)) return [];
  const count = Math.max(16, Math.floor(segments));
  const points = new Array(count + 1);
  for (let i = 0; i <= count; i++) {
    const angle = (i / count) * TAU;
    points[i] = evalLocalOrbit3D(body, angle);
  }
  return points;
}

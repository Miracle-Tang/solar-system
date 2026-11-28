import { PRIMARY_BODIES } from './codex/primaryBodies.js';
import { MOONS } from './codex/moons.js';
import { PROBES } from './codex/probes.js';

export { PRIMARY_BODIES, MOONS, PROBES };

export const BODIES = [...PRIMARY_BODIES, ...MOONS];
export const ALL_CODEX = [...BODIES, ...PROBES];
export const BODIES_BY_ID = new Map(BODIES.map((body) => [body.id, body]));
export const CODEX_BY_ID = new Map(ALL_CODEX.map((item) => [item.id, item]));

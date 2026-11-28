import test from 'node:test';
import assert from 'node:assert/strict';

import { BODIES, BODIES_BY_ID, PROBES, ALL_CODEX, CODEX_BY_ID } from '../../src/core/codexData.js';
import { getBodyPosition3D, getOrbitPoints3D } from '../../src/game/orbits.js';

test('orbits: deterministic 3D positions, Earth/Saturn moon hierarchies (Titan & Enceladus), and comet ellipse', () => {
  const sun = BODIES_BY_ID.get('sun');
  const earth = BODIES_BY_ID.get('earth');
  const moon = BODIES_BY_ID.get('moon');
  const saturn = BODIES_BY_ID.get('saturn');
  const enceladus = BODIES_BY_ID.get('enceladus');
  const titan = BODIES_BY_ID.get('titan');
  const comet = BODIES_BY_ID.get('comet');

  assert.deepEqual(getBodyPosition3D(sun, 123), { x: 0, y: 0, z: 0 });

  const e1 = getBodyPosition3D(earth, 42.5, BODIES_BY_ID);
  const e2 = getBodyPosition3D(earth, 42.5, BODIES_BY_ID);
  assert.deepEqual(e1, e2, 'orbit evaluation must be deterministic');
  assert.ok(Math.abs(Math.hypot(e1.x, e1.z) - earth.r) < 1e-6, 'Earth stays on circular orbital radius');

  const mPos = getBodyPosition3D(moon, 42.5, BODIES_BY_ID);
  assert.ok(Math.abs(Math.hypot(mPos.x - e1.x, mPos.z - e1.z) - moon.r) < 1e-5, 'Moon orbits Earth');

  const sPos = getBodyPosition3D(saturn, 12, BODIES_BY_ID);
  const encPos = getBodyPosition3D(enceladus, 12, BODIES_BY_ID);
  const titPos = getBodyPosition3D(titan, 12, BODIES_BY_ID);
  assert.ok(Math.abs(Math.hypot(encPos.x - sPos.x, encPos.z - sPos.z) - enceladus.r) < 1e-5, 'Enceladus orbits Saturn');
  assert.ok(Math.abs(Math.hypot(titPos.x - sPos.x, titPos.z - sPos.z) - titan.r) < 1e-5, 'Titan orbits Saturn');

  const cometOrbit = getOrbitPoints3D(comet, 128);
  assert.equal(cometOrbit.length, 129);
  const radii = cometOrbit.map((p) => Math.hypot(p.x, p.z));
  assert.ok(Math.abs(Math.min(...radii) - comet.a * (1 - comet.e)) < 2);
  assert.ok(Math.abs(Math.max(...radii) - comet.a * (1 + comet.e)) < 2);
});

test('codexData: 19 bodies, 12 historical probes, 31 total codex entries, and typo fixed', () => {
  assert.equal(BODIES.length, 19, '19 celestial bodies including Ceres, Enceladus & Titan');
  assert.equal(PROBES.length, 12, '12 historical probes (1 per stage)');
  assert.equal(ALL_CODEX.length, 31, '31 total codex entries');
  assert.equal(CODEX_BY_ID.size, 31);

  const earth = BODIES_BY_ID.get('earth');
  assert.ok(earth && !earth.fun.includes('目前目前'), 'Earth fun fact has typo fixed');
  assert.ok(BODIES_BY_ID.has('ceres'), 'Ceres exists');
  assert.ok(BODIES_BY_ID.has('enceladus'), 'Enceladus exists');
  assert.ok(BODIES_BY_ID.has('titan'), 'Titan exists');
  for (const probeId of ['dawn', 'huygens', 'voyager1', 'newhorizons']) {
    assert.ok(CODEX_BY_ID.has(probeId), `New probe ${probeId} exists in codex`);
  }
});

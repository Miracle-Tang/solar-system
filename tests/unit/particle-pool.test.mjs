import test from 'node:test';
import assert from 'node:assert/strict';
import { BufferGeometry, Scene } from 'three';
import { createParticleSlots } from '../../src/render/vfx/particleSlots.js';
import { createVfxSystem } from '../../src/render/vfx.js';

test('particle indices survive expiry, reuse, saturation and restart', () => {
  const geo = new BufferGeometry();
  const slots = createParticleSlots(geo, 4);
  const index = geo.index;
  assert.equal(geo.drawRange.count, 0);
  for (let i = 0; i < 4; i++) assert.equal(slots.acquire(), i);
  slots.retire(2);
  slots.retire(0);
  slots.sync();
  assert.equal(geo.drawRange.count, 2);
  assert.deepEqual([...slots.indices.slice(0, 2)], [3, 1]);
  assert.equal(slots.acquire(), 0);
  assert.equal(slots.acquire(), 2);
  for (let i = 0; i < 50; i++) slots.acquire();
  slots.sync();
  assert.equal(geo.drawRange.count, 4);
  slots.reset();
  assert.equal(geo.drawRange.count, 0);
  assert.equal(new Set(Array.from({ length: 4 }, () => slots.acquire())).size, 4);
  assert.equal(geo.index, index);
  geo.dispose();
});

test('single-particle frames alternate nozzles and stop drawing after decay', () => {
  const scene = new Scene();
  const vfx = createVfxSystem(scene);
  try {
    const points = scene.children[0].children.find(child => child.isPoints);
    const shipMesh = { getNozzleWorldPositions(a, b) { a.set(0, 0, -4); b.set(0, 0, 4); } };
    const ship = { alive: true, thrustLevel: 1, angle: 0 };
    for (let i = 0; i < 2; i++) vfx.update(0.022, { ship, shipMesh });
    const geo = points.geometry;
    assert.equal(geo.drawRange.count, 2);
    assert.ok(geo.attributes.position.getZ(0) < 0);
    assert.ok(geo.attributes.position.getZ(1) > 0);
    for (let i = 0; i < 8; i++) vfx.update(0.05);
    assert.equal(geo.drawRange.count, 0);
    assert.equal(points.visible, false);
    vfx.emit('dash', { angle: 0 });
    vfx.update(0.016);
    assert.equal(geo.drawRange.count, 24);
    vfx.reset();
    assert.equal(geo.drawRange.count, 0);
  } finally {
    vfx.dispose();
  }
});

test('comet alternates particle colors at high refresh rates and clears stale trails after jumps', () => {
  const scene = new Scene();
  const vfx = createVfxSystem(scene);
  try {
    const comet = scene.children[0].children.filter(child => child.isPoints)[1];
    const cometPos = { x: 90, y: 0, z: 0 };
    for (let i = 0; i < 2; i++) vfx.update(0.008, { cometPos });
    const geo = comet.geometry;
    assert.equal(geo.drawRange.count, 2);
    assert.ok(geo.attributes.aColor.getX(0) < geo.attributes.aColor.getX(1));
    const version = geo.attributes.position.version;
    vfx.update(0, { cometPos });
    assert.equal(geo.attributes.position.version, version);
    vfx.update(0, { cometPos: null });
    assert.equal(comet.visible, false);
    vfx.update(0, { cometPos });
    assert.equal(comet.visible, true);
    vfx.update(0, { cometPos: { x: 160, y: 0, z: 0 } });
    assert.equal(geo.drawRange.count, 0);
    assert.equal(comet.visible, false);
  } finally {
    vfx.dispose();
  }
});

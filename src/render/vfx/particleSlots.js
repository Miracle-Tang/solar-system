import * as THREE from 'three';

// The active prefix doubles as the GPU index buffer. The suffix is the free list.
// Iterate backwards when retiring slots so the swapped-in particle is never stepped twice.
export function createParticleSlots(geometry, capacity) {
  const indices = Uint16Array.from({ length: capacity }, (_, i) => i);
  const attribute = new THREE.BufferAttribute(indices, 1);
  attribute.setUsage(THREE.DynamicDrawUsage);
  geometry.setIndex(attribute);
  geometry.setDrawRange(0, 0);
  let count = 0;
  let overwrite = 0;
  let dirty = false;
  return {
    indices,
    get count() { return count; },
    acquire() {
      if (count < capacity) return indices[count++];
      const slot = indices[overwrite];
      overwrite = (overwrite + 1) % capacity;
      return slot;
    },
    retire(index) {
      const slot = indices[index];
      indices[index] = indices[--count];
      indices[count] = slot;
      dirty = true;
    },
    sync() {
      if (dirty) attribute.needsUpdate = true;
      dirty = false;
      geometry.setDrawRange(0, count);
    },
    reset() {
      count = 0;
      overwrite = 0;
      geometry.setDrawRange(0, 0);
    },
  };
}

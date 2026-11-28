import * as THREE from 'three';

/**
 * Single Source of Truth (SSOT) for 3D rendering constants, landmark longitudes, and shared geometry/disposal helpers.
 */

export const RENDER_PALETTE = {
  cyan: 0x6ce5ff,
  gold: 0xffd27a,
  emerald: 0x86efac,
  violet: 0xc49bff,
  coral: 0xff7b6b,
  amber: 0xffb347,
};

// Shared landmark UV longitudes (matched between procedural textures and scenic rotations)
export const LANDMARK_LON = {
  jupiterGreatRedSpot: 0.36 * Math.PI * 2,
  neptuneDarkSpot: 0.42 * Math.PI * 2,
  plutoTombaughHeart: 0.5 * Math.PI * 2,
};

export const RING_BOUNDS = {
  saturnInnerRatio: 1.32,
  saturnOuterRatio: 2.38,
  uranusInnerRatio: 1.45,
  uranusOuterRatio: 1.9,
};

/**
 * Safely dispose all geometries & materials within a Three.js Object3D subtree.
 */
export function disposeObject3D(obj) {
  if (!obj) return;
  obj.traverse((child) => {
    if (child.geometry) child.geometry.dispose();
    if (child.material) {
      if (Array.isArray(child.material)) {
        child.material.forEach((m) => m?.dispose?.());
      } else {
        child.material.dispose?.();
      }
    }
  });
}

/**
 * Build a flat directional chevron ShapeGeometry lying on the XZ plane pointing along +X.
 */
export function createChevronGeometry(tipX = 1.6, wingX = -0.9, wingZ = 1.1, notchX = -0.25) {
  const shape = new THREE.Shape();
  shape.moveTo(tipX, 0);
  shape.lineTo(wingX, wingZ);
  shape.lineTo(notchX, 0);
  shape.lineTo(wingX, -wingZ);
  shape.closePath();
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

/**
 * Deterministic faceted asteroid / ice-shard geometry builder (zero per-vertex Vector3 allocations).
 */
export function createIrregularRockGeometry(radius = 1, seed = 1, detail = 1) {
  const geo = new THREE.IcosahedronGeometry(radius, detail);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const len = Math.hypot(x, y, z) || 1;
    const nx = x / len;
    const ny = y / len;
    const nz = z / len;
    const n1 = Math.sin(nx * 4.7 + seed * 1.3) * Math.cos(ny * 5.3 - seed * 0.9) * Math.sin(nz * 4.1 + seed * 2.1);
    const n2 = Math.cos((nx - nz) * 8.1 + seed * 3.1) * 0.5;
    const scale = 0.84 + (n1 * 0.5 + 0.5) * 0.28 + n2 * 0.08;
    pos.setXYZ(i, x * scale, y * scale * 0.82, z * scale);
  }
  geo.computeVertexNormals();
  return geo;
}

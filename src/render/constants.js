import * as THREE from 'three';
import { TAU, mulberry32 } from '../core/math.js';

/**
 * Single Source of Truth (SSOT) for 3D rendering constants, landmark longitudes,
 * planetary ring ratios, and shared geometry/disposal helpers.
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
  jupiterGreatRedSpot: 0.36 * TAU,
  neptuneDarkSpot: 0.42 * TAU,
  plutoTombaughHeart: 0.5 * TAU,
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
    if (child.isInstancedMesh) child.dispose();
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
 * Deterministic faceted asteroid / comet / ice-shard geometry builder.
 */
export function createIrregularRockGeometry(radius, detail = 1, seed = 42, roughness = 0.28) {
  const geo = new THREE.IcosahedronGeometry(radius, detail);
  const pos = geo.attributes.position;
  const rng = mulberry32(seed);
  const dirs = [];
  for (let i = 0; i < 6; i++) {
    const a = rng() * TAU;
    const b = (rng() * 2 - 1) * 0.9;
    const s = Math.sqrt(1 - b * b);
    dirs.push({
      x: Math.cos(a) * s,
      y: b,
      z: Math.sin(a) * s,
      amp: (rng() - 0.45) * roughness,
      freq: 1.8 + rng() * 2.5,
    });
  }
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const len = Math.hypot(vx, vy, vz) || 1;
    const dx = vx / len;
    const dy = vy / len;
    const dz = vz / len;
    let scale = 1.0;
    for (let d = 0; d < dirs.length; d++) {
      const p = dirs[d];
      const dot = dx * p.x + dy * p.y + dz * p.z;
      scale += Math.sin(dot * p.freq * 2.2) * p.amp;
    }
    pos.setXYZ(i, vx * scale * 1.18, vy * scale * 0.84, vz * scale);
  }
  geo.computeVertexNormals();
  return geo;
}

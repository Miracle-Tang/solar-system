import * as THREE from 'three';
import { createParticleSlots } from './particleSlots.js';
import { clamp } from '../../core/math.js';
import { createParticlePointMaterial, createCometTailMaterial } from '../shaders.js';

const COMET_PARTICLES = 680;
const COMET_RIBBON_SEGS = 28;

/**
 * Dual glowing comet tail VFX subsystem (straight electric-cyan ion tail + curved golden dust tail).
 */
export function createCometTailVfx(parentGroup) {
  const cPos = new Float32Array(COMET_PARTICLES * 3);
  const cCol = new Float32Array(COMET_PARTICLES * 3);
  const cSize = new Float32Array(COMET_PARTICLES);
  const cAlpha = new Float32Array(COMET_PARTICLES);

  const cVx = new Float32Array(COMET_PARTICLES);
  const cVy = new Float32Array(COMET_PARTICLES);
  const cVz = new Float32Array(COMET_PARTICLES);
  const cLife = new Float32Array(COMET_PARTICLES);
  const cMaxLife = new Float32Array(COMET_PARTICLES);
  const cBaseSize = new Float32Array(COMET_PARTICLES);

  const cometGeo = new THREE.BufferGeometry();
  const cPosAttr = new THREE.BufferAttribute(cPos, 3);
  const cColAttr = new THREE.BufferAttribute(cCol, 3);
  const cSizeAttr = new THREE.BufferAttribute(cSize, 1);
  const cAlphaAttr = new THREE.BufferAttribute(cAlpha, 1);
  cPosAttr.setUsage(THREE.DynamicDrawUsage);
  cColAttr.setUsage(THREE.DynamicDrawUsage);
  cSizeAttr.setUsage(THREE.DynamicDrawUsage);
  cAlphaAttr.setUsage(THREE.DynamicDrawUsage);

  cometGeo.setAttribute('position', cPosAttr);
  cometGeo.setAttribute('aColor', cColAttr);
  cometGeo.setAttribute('aSize', cSizeAttr);
  cometGeo.setAttribute('aAlpha', cAlphaAttr);

  const cometMat = createParticlePointMaterial();
  const cometPoints = new THREE.Points(cometGeo, cometMat);
  cometPoints.frustumCulled = false;
  parentGroup.add(cometPoints);

  function createCometRibbonMesh(colorHex, opacity, speed, freq) {
    const pos = new Float32Array(COMET_RIBBON_SEGS * 2 * 3);
    const uv = new Float32Array(COMET_RIBBON_SEGS * 2 * 2);
    const indices = [];
    for (let i = 0; i < COMET_RIBBON_SEGS; i++) {
      const u = i / (COMET_RIBBON_SEGS - 1);
      uv[i * 4] = u;
      uv[i * 4 + 1] = 0;
      uv[i * 4 + 2] = u;
      uv[i * 4 + 3] = 1;
      if (i < COMET_RIBBON_SEGS - 1) {
        const a = i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    const pAttr = new THREE.BufferAttribute(pos, 3);
    pAttr.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', pAttr);
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(indices);
    const m = createCometTailMaterial(colorHex, { opacity, speed, frequency: freq });
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.visible = false;
    parentGroup.add(mesh);
    return { mesh, geo: g, mat: m, posAttr: pAttr, positions: pos };
  }

  const ionRibbon = createCometRibbonMesh(0x17c4ff, 0.62, 1.55, 5.0);
  const dustRibbon = createCometRibbonMesh(0xff9a45, 0.56, 0.85, 3.5);

  const slots = createParticleSlots(cometGeo, COMET_PARTICLES);
  let nextIon = true;
  let cometEmitAccum = 0;
  let cometColorDirty = false;
  let prevCometX = null;
  let prevCometY = null;
  let prevCometZ = null;
  let lastCometVx = 0;
  let lastCometVy = 0;
  let lastCometVz = 0;

  function spawnCometParticle(x, y, z, vx, vy, vz, r, g, b, size, ttl) {
    const i = slots.acquire();
    cometColorDirty = true;
    cPos[i * 3] = x;
    cPos[i * 3 + 1] = y;
    cPos[i * 3 + 2] = z;
    cVx[i] = vx;
    cVy[i] = vy;
    cVz[i] = vz;
    cCol[i * 3] = r;
    cCol[i * 3 + 1] = g;
    cCol[i * 3 + 2] = b;
    cBaseSize[i] = size;
    cSize[i] = size;
    cLife[i] = ttl;
    cMaxLife[i] = ttl;
    cAlpha[i] = 0.85;
  }

  function update(safeDt, elapsed, cometPos, cameraPos) {
    if (!cometPos) {
      cometPoints.visible = ionRibbon.mesh.visible = dustRibbon.mesh.visible = false;
      return;
    }
    const cx = cometPos.x;
    const cy = cometPos.y || 0;
    const cz = cometPos.z;
    const camDist = cameraPos
      ? Math.hypot(cx - cameraPos.x, cy - (cameraPos.y || 0), cz - cameraPos.z)
      : 0;
    if (cameraPos && camDist > 430) {
      cometPoints.visible = false;
      ionRibbon.mesh.visible = false;
      dustRibbon.mesh.visible = false;
      return;
    }

    cometPoints.visible = slots.count > 0;
    ionRibbon.mesh.visible = true;
    dustRibbon.mesh.visible = true;
    ionRibbon.mat.uniforms.uTime.value = elapsed;
    dustRibbon.mat.uniforms.uTime.value = elapsed;

    const distSun = Math.hypot(cx, cy, cz) || 1;
    const ax = cx / distSun;
    const ay = cy / distSun;
    const az = cz / distSun;

    if (prevCometX !== null) {
      const dx = cx - prevCometX;
      const dy = cy - prevCometY;
      const dz = cz - prevCometZ;
      if (dx * dx + dy * dy + dz * dz >= 25 * 25) {
        reset();
        ionRibbon.mesh.visible = dustRibbon.mesh.visible = true;
      } else if (safeDt > 1e-4) {
        lastCometVx = dx / safeDt;
        lastCometVy = dy / safeDt;
        lastCometVz = dz / safeDt;
      }
    }
    const cvx = lastCometVx;
    const cvy = lastCometVy;
    const cvz = lastCometVz;
    prevCometX = cx;
    prevCometY = cy;
    prevCometZ = cz;

    const intensity = clamp(1.35 - distSun / 360, 0.45, 1.35);
    const ionLen = 48 * intensity;
    const dustLen = 38 * intensity;
    let perpX = -az;
    let perpY = 0;
    let perpZ = ax;
    if (cameraPos) {
      const toCamX = cameraPos.x - cx;
      const toCamY = (cameraPos.y || 0) - cy;
      const toCamZ = cameraPos.z - cz;
      const bx = ay * toCamZ - az * toCamY;
      const by = az * toCamX - ax * toCamZ;
      const bz = ax * toCamY - ay * toCamX;
      const bLen = Math.hypot(bx, by, bz);
      if (bLen > 1e-4) {
        perpX = bx / bLen;
        perpY = by / bLen;
        perpZ = bz / bLen;
      }
    }
    const vMag = Math.hypot(cvx, cvz) || 1;
    const lagX = cvx || cvz ? -cvx / vMag : -az;
    const lagZ = cvx || cvz ? -cvz / vMag : ax;

    for (let i = 0; i < COMET_RIBBON_SEGS; i++) {
      const t = i / (COMET_RIBBON_SEGS - 1);
      const halfW = 0.58 + t * 4.2;
      const ix = cx + ax * (t * ionLen);
      const iy = cy + ay * (t * ionLen);
      const iz = cz + az * (t * ionLen);
      const vi = i * 6;
      ionRibbon.positions[vi] = ix + perpX * halfW;
      ionRibbon.positions[vi + 1] = iy + perpY * halfW;
      ionRibbon.positions[vi + 2] = iz + perpZ * halfW;
      ionRibbon.positions[vi + 3] = ix - perpX * halfW;
      ionRibbon.positions[vi + 4] = iy - perpY * halfW;
      ionRibbon.positions[vi + 5] = iz - perpZ * halfW;

      const curve = t * t * 18 * intensity;
      const dxTail = cx + ax * (t * dustLen) + lagX * curve;
      const dyTail = cy + ay * (t * dustLen) - t * (7 + 8 * t) * intensity;
      const dzTail = cz + az * (t * dustLen) + lagZ * curve;
      const dHalfW = 0.84 + t * 6.2;
      dustRibbon.positions[vi] = dxTail + perpX * dHalfW;
      dustRibbon.positions[vi + 1] = dyTail + perpY * dHalfW;
      dustRibbon.positions[vi + 2] = dzTail + perpZ * dHalfW;
      dustRibbon.positions[vi + 3] = dxTail - perpX * dHalfW;
      dustRibbon.positions[vi + 4] = dyTail - perpY * dHalfW;
      dustRibbon.positions[vi + 5] = dzTail - perpZ * dHalfW;
    }
    ionRibbon.posAttr.needsUpdate = true;
    dustRibbon.posAttr.needsUpdate = true;

    if (safeDt === 0) return;
    cometEmitAccum += safeDt * 120 * intensity;
    const emitCount = Math.min(8, Math.floor(cometEmitAccum));
    cometEmitAccum -= emitCount;

    for (let n = 0; n < emitCount; n++) {
      const isIon = nextIon;
      nextIon = !nextIon;
      if (isIon) {
        const spd = (24 + Math.random() * 14) * intensity;
        spawnCometParticle(
          cx + (Math.random() - 0.5) * 0.85,
          cy + (Math.random() - 0.5) * 0.85,
          cz + (Math.random() - 0.5) * 0.85,
          ax * spd + (Math.random() - 0.5) * 1.4,
          ay * spd + (Math.random() - 0.5) * 1.1,
          az * spd + (Math.random() - 0.5) * 1.4,
          0.34, 0.84, 1.0,
          1.2 + Math.random() * 1.3,
          1.2 + Math.random() * 0.7
        );
      } else {
        const spd = (11 + Math.random() * 8) * intensity;
        spawnCometParticle(
          cx + (Math.random() - 0.5) * 1.25,
          cy + (Math.random() - 0.5) * 1.25,
          cz + (Math.random() - 0.5) * 1.25,
          ax * spd - cvx * 0.35 + (Math.random() - 0.5) * 2.4,
          ay * spd - spd * 0.25 - cvy * 0.35 + (Math.random() - 0.5) * 1.6,
          az * spd - cvz * 0.35 + (Math.random() - 0.5) * 2.4,
          1.0, 0.84, 0.56,
          1.4 + Math.random() * 1.9,
          1.6 + Math.random() * 0.9
        );
      }
    }

    for (let j = slots.count - 1; j >= 0; j--) {
      const i = slots.indices[j];
      cLife[i] -= safeDt;
      if (cLife[i] <= 0) {
        slots.retire(j);
        continue;
      }
      cPos[i * 3] += cVx[i] * safeDt;
      cPos[i * 3 + 1] += cVy[i] * safeDt;
      cPos[i * 3 + 2] += cVz[i] * safeDt;
      const frac = cLife[i] / cMaxLife[i];
      cAlpha[i] = frac * 0.42;
      cSize[i] = cBaseSize[i] * (1.25 - frac * 0.45);
    }
    slots.sync();
    cometPoints.visible = slots.count > 0;
    cPosAttr.needsUpdate = true;
    if (cometColorDirty) {
      cColAttr.needsUpdate = true;
      cometColorDirty = false;
    }
    cSizeAttr.needsUpdate = true;
    cAlphaAttr.needsUpdate = true;
  }

  function reset() {
    prevCometX = null;
    lastCometVx = 0;
    lastCometVy = 0;
    lastCometVz = 0;
    slots.reset();
    cometEmitAccum = 0;
    nextIon = true;
    cometPoints.visible = ionRibbon.mesh.visible = dustRibbon.mesh.visible = false;
  }

  function setPixelRatio(dpr) {
    cometMat.uniforms.uPixelRatio.value = dpr;
  }

  function dispose() {
    cometGeo.dispose();
    cometMat.dispose();
    ionRibbon.geo.dispose();
    ionRibbon.mat.dispose();
    dustRibbon.geo.dispose();
    dustRibbon.mat.dispose();
  }

  return { update, reset, setPixelRatio, dispose };
}

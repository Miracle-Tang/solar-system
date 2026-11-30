import * as THREE from 'three';
import { TAU, clamp } from '../core/math.js';
import { createParticlePointMaterial, createPulseRingMaterial } from './shaders.js';
import { createCometTailVfx } from './vfx/cometTail.js';
import { VFX_EMITTERS } from './vfx/bursts.js';

const MAX_PARTICLES = 1500;
const RING_POOL_SIZE = 10;
const SPEED_LINE_COUNT = 36;
const SPACE_DUST_COUNT = 260;

/**
 * Zero-allocation object-pooled GPU VFX coordinator:
 * - Main burst/exhaust/sparkle/magnet particle pool
 * - Dual Comet Tail subsystem (src/render/vfx/cometTail.js)
 * - Expanding holographic pulse rings & warp-dash speed lines
 * - 3D parallax space dust volume & camera shake
 */
export function createVfxSystem(scene) {
  const group = new THREE.Group();
  group.name = 'VfxRoot';
  scene.add(group);

  // 1. Main Pooled Particle System
  const positions = new Float32Array(MAX_PARTICLES * 3);
  const colors = new Float32Array(MAX_PARTICLES * 3);
  const sizes = new Float32Array(MAX_PARTICLES);
  const alphas = new Float32Array(MAX_PARTICLES);
  const velX = new Float32Array(MAX_PARTICLES);
  const velY = new Float32Array(MAX_PARTICLES);
  const velZ = new Float32Array(MAX_PARTICLES);
  const life = new Float32Array(MAX_PARTICLES);
  const maxLife = new Float32Array(MAX_PARTICLES);
  const baseSize = new Float32Array(MAX_PARTICLES);
  const drag = new Float32Array(MAX_PARTICLES);

  const mainGeo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  const colAttr = new THREE.BufferAttribute(colors, 3);
  const sizeAttr = new THREE.BufferAttribute(sizes, 1);
  const alphaAttr = new THREE.BufferAttribute(alphas, 1);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  colAttr.setUsage(THREE.DynamicDrawUsage);
  sizeAttr.setUsage(THREE.DynamicDrawUsage);
  alphaAttr.setUsage(THREE.DynamicDrawUsage);

  mainGeo.setAttribute('position', posAttr);
  mainGeo.setAttribute('aColor', colAttr);
  mainGeo.setAttribute('aSize', sizeAttr);
  mainGeo.setAttribute('aAlpha', alphaAttr);

  const mainMat = createParticlePointMaterial();
  const mainPoints = new THREE.Points(mainGeo, mainMat);
  mainPoints.frustumCulled = false;
  group.add(mainPoints);

  let cursor = 0;
  let aliveMainCount = 0;
  let mainColorDirty = false;
  let mainIdleCleared = true;

  function spawnParticle(x, y, z, vx, vy, vz, r, g, b, size, ttl, pDrag = 1.2) {
    const i = cursor;
    cursor = (cursor + 1) % MAX_PARTICLES;
    if (life[i] <= 0) aliveMainCount += 1;
    mainColorDirty = true;
    mainIdleCleared = false;

    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;
    velX[i] = vx;
    velY[i] = vy;
    velZ[i] = vz;
    colors[i * 3] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = b;
    baseSize[i] = size;
    sizes[i] = size;
    life[i] = ttl;
    maxLife[i] = ttl;
    alphas[i] = 1;
    drag[i] = pDrag;
  }

  // 2. Dual Comet Tail Subsystem
  const cometTail = createCometTailVfx(group);

  // 3. 3D Parallax Space Dust Motes
  const dustMotePos = new Float32Array(SPACE_DUST_COUNT * 3);
  const dustMoteCol = new Float32Array(SPACE_DUST_COUNT * 3);
  const dustMoteSize = new Float32Array(SPACE_DUST_COUNT);
  const dustMoteAlpha = new Float32Array(SPACE_DUST_COUNT);
  const dustSpan = 130;
  for (let i = 0; i < SPACE_DUST_COUNT; i++) {
    const h1 = Math.sin(i * 12.9898) * 43758.5453;
    const h2 = Math.sin(i * 78.233) * 43758.5453;
    const h3 = Math.sin(i * 45.164) * 43758.5453;
    dustMotePos[i * 3] = (h1 - Math.floor(h1) - 0.5) * dustSpan;
    dustMotePos[i * 3 + 1] = ((h2 - Math.floor(h2)) - 0.5) * 32;
    dustMotePos[i * 3 + 2] = (h3 - Math.floor(h3) - 0.5) * dustSpan;
    const warm = (i % 3) === 0;
    dustMoteCol[i * 3] = warm ? 0.95 : 0.65;
    dustMoteCol[i * 3 + 1] = warm ? 0.85 : 0.86;
    dustMoteCol[i * 3 + 2] = warm ? 0.68 : 1.0;
    dustMoteSize[i] = 1.0 + (i % 4) * 0.35;
    dustMoteAlpha[i] = 0.22 + (i % 5) * 0.04;
  }
  const spaceDustGeo = new THREE.BufferGeometry();
  const spaceDustPosAttr = new THREE.BufferAttribute(dustMotePos, 3);
  spaceDustPosAttr.setUsage(THREE.DynamicDrawUsage);
  spaceDustGeo.setAttribute('position', spaceDustPosAttr);
  spaceDustGeo.setAttribute('aColor', new THREE.BufferAttribute(dustMoteCol, 3));
  spaceDustGeo.setAttribute('aSize', new THREE.BufferAttribute(dustMoteSize, 1));
  spaceDustGeo.setAttribute('aAlpha', new THREE.BufferAttribute(dustMoteAlpha, 1));
  const spaceDustMat = createParticlePointMaterial();
  const spaceDustPoints = new THREE.Points(spaceDustGeo, spaceDustMat);
  spaceDustPoints.frustumCulled = false;
  group.add(spaceDustPoints);

  let lastDustAnchorX = Infinity;
  let lastDustAnchorY = Infinity;
  let lastDustAnchorZ = Infinity;

  // 4. Expanding Pulse Rings Pool
  const ringPool = [];
  const sharedRingGeo = new THREE.RingGeometry(0.62, 1.0, 64);
  sharedRingGeo.rotateX(-Math.PI / 2);

  for (let i = 0; i < RING_POOL_SIZE; i++) {
    const mat = createPulseRingMaterial();
    const mesh = new THREE.Mesh(sharedRingGeo, mat);
    mesh.visible = false;
    group.add(mesh);
    ringPool.push({ mesh, mat, active: false, t: 0, duration: 0.6, startR: 1, endR: 15, baseOpacity: 0.9 });
  }

  let ringCursor = 0;
  function spawnRing(x, y, z, colorHex, startR, endR, duration, opacity = 0.9) {
    const slot = ringPool[ringCursor];
    ringCursor = (ringCursor + 1) % RING_POOL_SIZE;
    slot.active = true;
    slot.t = 0;
    slot.duration = duration;
    slot.startR = startR;
    slot.endR = endR;
    slot.baseOpacity = opacity;
    slot.mat.uniforms.uColor.value.setHex(colorHex);
    slot.mat.uniforms.uOpacity.value = opacity;
    slot.mat.uniforms.uProgress.value = 0;
    slot.mesh.position.set(x, y + 0.12, z);
    slot.mesh.scale.setScalar(startR);
    slot.mesh.visible = true;
  }

  // 5. Warp-Dash Radial Speed Lines
  const speedLinePositions = new Float32Array(SPEED_LINE_COUNT * 2 * 3);
  const speedLineColors = new Float32Array(SPEED_LINE_COUNT * 2 * 3);
  const speedLineGeo = new THREE.BufferGeometry();
  const speedLineAttr = new THREE.BufferAttribute(speedLinePositions, 3);
  speedLineAttr.setUsage(THREE.DynamicDrawUsage);
  speedLineGeo.setAttribute('position', speedLineAttr);
  speedLineGeo.setAttribute('color', new THREE.BufferAttribute(speedLineColors, 3));
  const speedLineMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const speedLines = new THREE.LineSegments(speedLineGeo, speedLineMat);
  speedLines.frustumCulled = false;
  speedLines.visible = false;
  group.add(speedLines);

  const streakMeta = [];
  for (let i = 0; i < SPEED_LINE_COUNT; i++) {
    const a = (i / SPEED_LINE_COUNT) * TAU + (i % 3) * 0.17;
    const rad = 4.6 + (i % 7) * 1.35;
    const phase = (i * 0.37) % 1;
    const yOff = ((i % 5) - 2) * 0.95;
    streakMeta.push({ a, rad, phase, yOff, len: 2.6 + (i % 4) * 1.1 });
    const cBase = i * 6;
    speedLineColors[cBase] = 0.55;
    speedLineColors[cBase + 1] = 0.92;
    speedLineColors[cBase + 2] = 1.0;
    speedLineColors[cBase + 3] = 0.04;
    speedLineColors[cBase + 4] = 0.18;
    speedLineColors[cBase + 5] = 0.28;
  }

  let exhaustAccum = 0;
  let elapsed = 0;
  let shakeIntensity = 0;
  let shakeSeed = 0;
  const tmpLeft = new THREE.Vector3();
  const tmpRight = new THREE.Vector3();

  function triggerShake(amount) {
    if (amount > shakeIntensity) shakeSeed = Math.random() * TAU;
    shakeIntensity = Math.max(shakeIntensity, amount);
  }

  const emitterTools = { spawnParticle, spawnRing, triggerShake };

  function emit(type, payload = {}) {
    const emitter = VFX_EMITTERS[type];
    if (!emitter) return;
    emitter(payload.x ?? 0, payload.y ?? 0, payload.z ?? 0, payload, emitterTools);
  }

  function emitMagnetTrail(fromX, fromZ, toX, toZ, planeY = 0) {
    const dx = toX - fromX;
    const dz = toZ - fromZ;
    spawnParticle(
      fromX + (Math.random() - 0.5) * 0.4,
      planeY + 0.2,
      fromZ + (Math.random() - 0.5) * 0.4,
      dx * 2.2, (Math.random() - 0.5) * 1.2, dz * 2.2,
      1.0, 0.88, 0.55, 1.7, 0.26, 1.0
    );
  }

  function update(dt = 0.016, { ship = null, shipMesh = null, cometPos = null, cameraPos = null, reducedMotion = false, speedLinesEnabled = true } = {}) {
    const safeDt = clamp(dt, 0, 0.05);
    elapsed += safeDt;

    if (ship && ship.alive && shipMesh) {
      const isDash = (ship.dashTimer || 0) > 0 || (ship.boostTimer || 0) > 0;
      const thrust = isDash ? 1.5 : (ship.thrustLevel || 0);
      if (thrust > 0.06) {
        exhaustAccum += safeDt * (isDash ? 95 : 46 * thrust);
        if (exhaustAccum >= 1) {
          shipMesh.getNozzleWorldPositions(tmpLeft, tmpRight);
          const angle = Number.isFinite(ship.angle) ? ship.angle : 0;
          const bx = -Math.cos(angle);
          const bz = -Math.sin(angle);
          const count = Math.min(4, Math.floor(exhaustAccum));
          exhaustAccum -= count;
          for (let n = 0; n < count; n++) {
            const nozzle = (n & 1) === 0 ? tmpLeft : tmpRight;
            const spd = (isDash ? 18 : 10) + Math.random() * 5;
            spawnParticle(
              nozzle.x + (Math.random() - 0.5) * 0.18,
              nozzle.y + (Math.random() - 0.5) * 0.14,
              nozzle.z + (Math.random() - 0.5) * 0.18,
              bx * spd + (ship.vx || 0) * 0.2 + (Math.random() - 0.5) * 2.0,
              (Math.random() - 0.5) * 0.9,
              bz * spd + (ship.vz || 0) * 0.2 + (Math.random() - 0.5) * 2.0,
              isDash ? 1.0 : 0.36, isDash ? 0.85 : 0.88, isDash ? 0.52 : 1.0,
              isDash ? 2.6 : 1.9, isDash ? 0.36 : 0.28, 2.6
            );
          }
        }
      }

      if (ship.braking && (ship.speed || 0) > 4.5 && !reducedMotion && Math.random() < 0.55) {
        const fx = ship.forwardX ?? Math.cos(ship.angle || 0);
        const fz = ship.forwardZ ?? Math.sin(ship.angle || 0);
        const rx = -fz;
        const rz = fx;
        const side = Math.random() < 0.5 ? -0.6 : 0.6;
        spawnParticle(
          ship.x + fx * 1.45 + rx * side,
          (ship.y || 0) + (Math.random() - 0.5) * 0.2,
          ship.z + fz * 1.45 + rz * side,
          fx * 14 + rx * side * 4 + (ship.vx || 0) * 0.25,
          (Math.random() - 0.5) * 1.0,
          fz * 14 + rz * side * 4 + (ship.vz || 0) * 0.25,
          0.46, 0.95, 1.0, 1.6, 0.22, 3.4
        );
      }

      const warpFactor = speedLinesEnabled && !reducedMotion && isDash
        ? clamp((ship.dashTimer || 0) > 0 ? 0.34 : 0.2, 0, 0.36)
        : 0;
      speedLineMat.opacity = clamp(
        speedLineMat.opacity + (warpFactor - speedLineMat.opacity) * Math.min(1, safeDt * 12),
        0,
        0.4
      );
      speedLines.visible = speedLinesEnabled && !reducedMotion && speedLineMat.opacity > 0.02;
      if (speedLines.visible) {
        const fx = ship.forwardX ?? Math.cos(ship.angle || 0);
        const fz = ship.forwardZ ?? Math.sin(ship.angle || 0);
        const rx = -fz;
        const rz = fx;
        for (let i = 0; i < SPEED_LINE_COUNT; i++) {
          const m = streakMeta[i];
          const progress = (m.phase + elapsed * 3.8) % 1;
          const along = 18 - progress * 34;
          const lateral = Math.cos(m.a) * m.rad;
          const vert = Math.sin(m.a) * m.rad * 0.45 + m.yOff;
          const sx = ship.x + fx * along + rx * lateral;
          const sy = (ship.y || 0) + vert;
          const sz = ship.z + fz * along + rz * lateral;

          const base = i * 6;
          speedLinePositions[base] = sx;
          speedLinePositions[base + 1] = sy;
          speedLinePositions[base + 2] = sz;
          speedLinePositions[base + 3] = sx - fx * m.len;
          speedLinePositions[base + 4] = sy;
          speedLinePositions[base + 5] = sz - fz * m.len;
        }
        speedLineAttr.needsUpdate = true;
      }
    } else {
      speedLines.visible = false;
    }

    if (aliveMainCount > 0 || !mainIdleCleared) {
      let remaining = 0;
      for (let i = 0; i < MAX_PARTICLES; i++) {
        if (life[i] <= 0) {
          alphas[i] = 0;
          continue;
        }
        life[i] -= safeDt;
        if (life[i] <= 0) {
          alphas[i] = 0;
          continue;
        }
        remaining += 1;
        const dampFactor = Math.exp(-drag[i] * safeDt);
        velX[i] *= dampFactor;
        velY[i] *= dampFactor;
        velZ[i] *= dampFactor;
        positions[i * 3] += velX[i] * safeDt;
        positions[i * 3 + 1] += velY[i] * safeDt;
        positions[i * 3 + 2] += velZ[i] * safeDt;

        const frac = life[i] / maxLife[i];
        alphas[i] = frac * frac;
        sizes[i] = baseSize[i] * (0.45 + 0.55 * frac);
      }
      aliveMainCount = remaining;
      if (remaining === 0) mainIdleCleared = true;

      posAttr.needsUpdate = true;
      sizeAttr.needsUpdate = true;
      alphaAttr.needsUpdate = true;
      if (mainColorDirty) {
        colAttr.needsUpdate = true;
        mainColorDirty = false;
      }
    }

    cometTail.update(safeDt, elapsed, cometPos, cameraPos);

    for (let i = 0; i < RING_POOL_SIZE; i++) {
      const slot = ringPool[i];
      if (!slot.active) continue;
      slot.t += safeDt;
      const u = slot.t / slot.duration;
      if (u >= 1) {
        slot.active = false;
        slot.mesh.visible = false;
        slot.mat.uniforms.uOpacity.value = 0;
        continue;
      }
      const easeOut = 1 - Math.pow(1 - u, 2.6);
      const r = slot.startR + (slot.endR - slot.startR) * easeOut;
      slot.mesh.scale.setScalar(r);
      slot.mat.uniforms.uOpacity.value = (1 - u) * (1 - u) * slot.baseOpacity;
      slot.mat.uniforms.uProgress.value = u;
    }

    if (cameraPos && !reducedMotion) {
      spaceDustPoints.visible = true;
      const anchorX = ship ? ship.x : cameraPos.x;
      const anchorY = ship ? (ship.y || 0) : 0;
      const anchorZ = ship ? ship.z : cameraPos.z;
      if (
        Math.abs(anchorX - lastDustAnchorX) > 0.005 ||
        Math.abs(anchorY - lastDustAnchorY) > 0.005 ||
        Math.abs(anchorZ - lastDustAnchorZ) > 0.005
      ) {
        lastDustAnchorX = anchorX;
        lastDustAnchorY = anchorY;
        lastDustAnchorZ = anchorZ;
        const halfSpan = dustSpan * 0.5;
        for (let i = 0; i < SPACE_DUST_COUNT; i++) {
          const idx = i * 3;
          let dx = dustMotePos[idx] - anchorX;
          let dz = dustMotePos[idx + 2] - anchorZ;
          if (dx > halfSpan) dustMotePos[idx] -= dustSpan;
          else if (dx < -halfSpan) dustMotePos[idx] += dustSpan;
          if (dz > halfSpan) dustMotePos[idx + 2] -= dustSpan;
          else if (dz < -halfSpan) dustMotePos[idx + 2] += dustSpan;
          dustMotePos[idx + 1] = anchorY + (((i * 19) % 24) - 12);
        }
        spaceDustPosAttr.needsUpdate = true;
      }
    } else {
      spaceDustPoints.visible = Boolean(cameraPos);
    }

    if (shakeIntensity > 0) {
      shakeIntensity = Math.max(0, shakeIntensity - safeDt * 2.8);
    }
  }

  function getShakeOffset(outVec, reducedMotion = false) {
    if (reducedMotion || shakeIntensity <= 0.005) {
      outVec.set(0, 0, 0);
      return outVec;
    }
    const amp = shakeIntensity * shakeIntensity * 1.45;
    const p = shakeSeed;
    outVec.set(
      (Math.sin(elapsed * 58 + p) + Math.cos(elapsed * 41 - p * 0.7)) * 0.5 * amp,
      Math.sin(elapsed * 67 + p * 1.3) * 0.4 * amp,
      (Math.cos(elapsed * 53 + p * 0.5) - Math.sin(elapsed * 37 + p)) * 0.5 * amp
    );
    return outVec;
  }

  function reset() {
    life.fill(0);
    alphas.fill(0);
    aliveMainCount = 0;
    mainIdleCleared = false;
    alphaAttr.needsUpdate = true;
    for (let i = 0; i < RING_POOL_SIZE; i++) {
      ringPool[i].active = false;
      ringPool[i].mesh.visible = false;
      ringPool[i].mat.uniforms.uOpacity.value = 0;
    }
    speedLineMat.opacity = 0;
    speedLines.visible = false;
    shakeIntensity = 0;
    cometTail.reset();
  }

  function setPixelRatio(dpr) {
    mainMat.uniforms.uPixelRatio.value = dpr;
    cometTail.setPixelRatio(dpr);
    spaceDustMat.uniforms.uPixelRatio.value = dpr;
  }

  function dispose() {
    scene.remove(group);
    mainGeo.dispose();
    mainMat.dispose();
    cometTail.dispose();
    spaceDustGeo.dispose();
    spaceDustMat.dispose();
    sharedRingGeo.dispose();
    for (const slot of ringPool) slot.mat.dispose();
    speedLineGeo.dispose();
    speedLineMat.dispose();
  }

  return { update, emit, emitMagnetTrail, getShakeOffset, reset, setPixelRatio, dispose };
}

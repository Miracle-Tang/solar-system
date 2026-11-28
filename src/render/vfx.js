import * as THREE from 'three';
import { TAU, clamp } from '../core/math.js';
import { createParticlePointMaterial, createPulseRingMaterial, createCometTailMaterial } from './shaders.js';

const MAX_PARTICLES = 1500;
const COMET_PARTICLES = 680;
const RING_POOL_SIZE = 10;
const SPEED_LINE_COUNT = 36;
const SPACE_DUST_COUNT = 260;
const COMET_RIBBON_SEGS = 28;

/**
 * Zero-allocation object-pooled GPU VFX system:
 * - Main burst/exhaust/sparkle/magnet particle pool (THREE.Points)
 * - Dual Comet Tail particle pool (straight blue ion tail + curved golden dust tail)
 * - Expanding holographic pulse rings (scan, phase_complete, probe_found, damage, boost, victory)
 * - Warp-dash radial streak lines around spacecraft
 */
export function createVfxSystem(scene) {
  const group = new THREE.Group();
  group.name = 'VfxRoot';
  scene.add(group);

  // ---------------- 1. Main Pooled Particle System ----------------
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

  // ---------------- 2. Dual Comet Tail System ----------------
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
  group.add(cometPoints);

  // Dual continuous glowing comet tail ribbons (straight electric-cyan ion tail + curved golden dust tail)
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
    group.add(mesh);
    return { mesh, geo: g, mat: m, posAttr: pAttr, positions: pos };
  }

  const ionRibbon = createCometRibbonMesh(0x4be2ff, 0.56, 1.55, 5.0);
  const dustRibbon = createCometRibbonMesh(0xffd288, 0.42, 0.85, 3.5);

  // ---------------- 2b. 3D Parallax Space Dust Motes ----------------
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

  let cometCursor = 0;
  let cometEmitAccum = 0;
  let cometColorDirty = false;
  let prevCometX = null;
  let prevCometY = null;
  let prevCometZ = null;
  let lastCometVx = 0;
  let lastCometVy = 0;
  let lastCometVz = 0;
  let lastDustAnchorX = Infinity;
  let lastDustAnchorY = Infinity;
  let lastDustAnchorZ = Infinity;

  function spawnCometParticle(x, y, z, vx, vy, vz, r, g, b, size, ttl) {
    const i = cometCursor;
    cometCursor = (cometCursor + 1) % COMET_PARTICLES;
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

  // ---------------- 3. Expanding Pulse Rings Pool ----------------
  const ringPool = [];
  const sharedRingGeo = new THREE.RingGeometry(0.62, 1.0, 64);
  sharedRingGeo.rotateX(-Math.PI / 2);

  for (let i = 0; i < RING_POOL_SIZE; i++) {
    const mat = createPulseRingMaterial();
    const mesh = new THREE.Mesh(sharedRingGeo, mat);
    mesh.visible = false;
    group.add(mesh);
    ringPool.push({
      mesh,
      mat,
      active: false,
      t: 0,
      duration: 0.6,
      startR: 1,
      endR: 15,
      baseOpacity: 0.9,
    });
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

  // ---------------- 4. Warp-Dash Radial Speed Lines (Tapered Vertex-Colored Streaks) ----------------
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

  // Precomputed offsets for subtle warp slipstream streaks framing the outer viewport
  const streakMeta = [];
  for (let i = 0; i < SPEED_LINE_COUNT; i++) {
    const a = (i / SPEED_LINE_COUNT) * TAU + (i % 3) * 0.17;
    const rad = 4.6 + (i % 7) * 1.35;
    const phase = (i * 0.37) % 1;
    const yOff = ((i % 5) - 2) * 0.95;
    streakMeta.push({ a, rad, phase, yOff, len: 2.6 + (i % 4) * 1.1 });
    const cBase = i * 6;
    // Head fades softly from bright cyan-white -> tail fades to 0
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
    if (amount > shakeIntensity) {
      shakeSeed = Math.random() * TAU;
    }
    shakeIntensity = Math.max(shakeIntensity, amount);
  }

  function emit(type, payload = {}) {
    const x = payload.x ?? 0;
    const y = payload.y ?? 0;
    const z = payload.z ?? 0;

    switch (type) {
      case 'scan': {
        const radius = payload.radius || 15;
        spawnRing(x, y, z, 0x6ce5ff, 1.4, radius, 0.65, 0.92);
        spawnRing(x, y, z, 0xffd288, 0.8, radius * 0.72, 0.52, 0.55);
        for (let i = 0; i < 24; i++) {
          const a = (i / 24) * TAU;
          const spd = 12 + Math.random() * 8;
          spawnParticle(
            x + Math.cos(a) * 1.5,
            y + 0.1,
            z + Math.sin(a) * 1.5,
            Math.cos(a) * spd,
            (Math.random() - 0.5) * 2,
            Math.sin(a) * spd,
            0.45,
            0.92,
            1.0,
            2.1,
            0.55,
            2.2
          );
        }
        break;
      }
      case 'pickup': {
        for (let i = 0; i < 16; i++) {
          const a = Math.random() * TAU;
          const spd = 4 + Math.random() * 11;
          const isGold = i % 2 === 0;
          spawnParticle(
            x,
            y + 0.2,
            z,
            Math.cos(a) * spd,
            (Math.random() - 0.3) * 6,
            Math.sin(a) * spd,
            isGold ? 1.0 : 0.45,
            isGold ? 0.84 : 0.92,
            isGold ? 0.45 : 1.0,
            2.4,
            0.48 + Math.random() * 0.25,
            3.0
          );
        }
        break;
      }
      case 'damage': {
        triggerShake(1.0);
        spawnRing(x, y, z, 0xff6b5c, 1.2, 8.5, 0.42, 0.88);
        for (let i = 0; i < 32; i++) {
          const a = Math.random() * TAU;
          const spd = 8 + Math.random() * 20;
          spawnParticle(
            x,
            y,
            z,
            Math.cos(a) * spd,
            (Math.random() - 0.5) * 10,
            Math.sin(a) * spd,
            1.0,
            0.42 + Math.random() * 0.32,
            0.22,
            2.6,
            0.45 + Math.random() * 0.35,
            2.4
          );
        }
        break;
      }
      case 'dash':
      case 'boost': {
        const isBoost = type === 'boost';
        spawnRing(x, y, z, isBoost ? 0xffd288 : 0x6ce5ff, 1.0, 9.5, 0.38, 0.82);
        const angle = payload.angle ?? 0;
        const bx = -Math.cos(angle);
        const bz = -Math.sin(angle);
        for (let i = 0; i < 24; i++) {
          const spread = (Math.random() - 0.5) * 0.9;
          const ca = Math.cos(spread);
          const sa = Math.sin(spread);
          const dx = bx * ca - bz * sa;
          const dz = bx * sa + bz * ca;
          const spd = 14 + Math.random() * 18;
          spawnParticle(
            x,
            y,
            z,
            dx * spd,
            (Math.random() - 0.5) * 3.5,
            dz * spd,
            isBoost ? 1.0 : 0.48,
            isBoost ? 0.86 : 0.94,
            isBoost ? 0.48 : 1.0,
            2.8,
            0.42 + Math.random() * 0.2,
            2.5
          );
        }
        break;
      }
      case 'phase_complete': {
        triggerShake(0.45);
        spawnRing(x, y, z, 0xffd288, 1.5, 24, 0.88, 0.95);
        spawnRing(x, y, z, 0x6ce5ff, 1.0, 17, 0.72, 0.72);
        for (let i = 0; i < 48; i++) {
          const a = (i / 48) * TAU;
          const spd = 10 + Math.random() * 16;
          spawnParticle(
            x,
            y + 0.3,
            z,
            Math.cos(a) * spd,
            (Math.random() - 0.3) * 8,
            Math.sin(a) * spd,
            1.0,
            0.85,
            0.46,
            2.8,
            0.75 + Math.random() * 0.35,
            1.8
          );
        }
        break;
      }
      case 'probe_found': {
        spawnRing(x, y, z, 0xc49bff, 1.2, 18, 0.85, 0.95);
        spawnRing(x, y, z, 0xffd288, 0.8, 13, 0.7, 0.85);
        for (let i = 0; i < 42; i++) {
          const a = Math.random() * TAU;
          const spd = 6 + Math.random() * 15;
          const violet = i % 2 === 0;
          spawnParticle(
            x,
            y + 0.4,
            z,
            Math.cos(a) * spd,
            (Math.random() - 0.2) * 9,
            Math.sin(a) * spd,
            violet ? 0.78 : 1.0,
            violet ? 0.56 : 0.86,
            violet ? 1.0 : 0.52,
            2.7,
            0.8 + Math.random() * 0.4,
            1.6
          );
        }
        break;
      }
      case 'shield_regen': {
        spawnRing(x, y, z, 0x54f0ff, 1.0, 9.5, 0.58, 0.92);
        spawnRing(x, y, z, 0x86efac, 0.7, 6.8, 0.48, 0.65);
        for (let i = 0; i < 24; i++) {
          const a = (i / 24) * TAU;
          const spd = 4.5 + Math.random() * 8;
          spawnParticle(
            x + Math.cos(a) * 1.4,
            y + (Math.random() - 0.4) * 1.2,
            z + Math.sin(a) * 1.4,
            Math.cos(a) * spd,
            1.5 + Math.random() * 3.5,
            Math.sin(a) * spd,
            0.38,
            0.95,
            1.0,
            2.2,
            0.55 + Math.random() * 0.25,
            2.0
          );
        }
        break;
      }
      case 'slingshot': {
        triggerShake(0.28);
        spawnRing(x, y, z, 0xffd27a, 1.2, 14.5, 0.55, 0.92);
        spawnRing(x, y, z, 0x6ce5ff, 0.8, 10.5, 0.42, 0.6);
        const angle = payload.angle ?? 0;
        const bx = -Math.cos(angle);
        const bz = -Math.sin(angle);
        for (let i = 0; i < 32; i++) {
          const spread = (Math.random() - 0.5) * 0.75;
          const ca = Math.cos(spread);
          const sa = Math.sin(spread);
          const dx = bx * ca - bz * sa;
          const dz = bx * sa + bz * ca;
          const spd = 16 + Math.random() * 20;
          spawnParticle(
            x,
            y + 0.1,
            z,
            dx * spd,
            (Math.random() - 0.5) * 3.5,
            dz * spd,
            1.0,
            0.86,
            0.42,
            2.7,
            0.48 + Math.random() * 0.22,
            1.9
          );
        }
        break;
      }
      case 'bounce': {
        triggerShake(0.22);
        spawnRing(x, y, z, 0x7dd3fc, 1.1, 7.2, 0.42, 0.78);
        for (let i = 0; i < 14; i++) {
          const a = (i / 14) * TAU;
          const spd = 6 + Math.random() * 7;
          spawnParticle(
            x,
            y + 0.1,
            z,
            Math.cos(a) * spd,
            (Math.random() - 0.5) * 2.5,
            Math.sin(a) * spd,
            0.48,
            0.88,
            1.0,
            2.1,
            0.35 + Math.random() * 0.15,
            2.6
          );
        }
        break;
      }
      case 'dash_deflect': {
        triggerShake(0.18);
        spawnRing(x, y, z, 0xffd27a, 0.9, 6.2, 0.32, 0.85);
        for (let i = 0; i < 18; i++) {
          const a = Math.random() * TAU;
          const spd = 10 + Math.random() * 14;
          const gold = i % 2 === 0;
          spawnParticle(
            x,
            y + 0.15,
            z,
            Math.cos(a) * spd,
            (Math.random() - 0.5) * 4,
            Math.sin(a) * spd,
            gold ? 1.0 : 0.45,
            gold ? 0.84 : 0.95,
            gold ? 0.42 : 1.0,
            2.3,
            0.36 + Math.random() * 0.18,
            2.4
          );
        }
        break;
      }
      case 'victory': {
        triggerShake(0.35);
        spawnRing(x, y, z, 0xffd288, 1.6, 34, 1.15, 0.95);
        spawnRing(x, y, z, 0x6ce5ff, 1.2, 26, 0.95, 0.82);
        for (let i = 0; i < 72; i++) {
          const a = Math.random() * TAU;
          const spd = 8 + Math.random() * 24;
          const mode = i % 3;
          spawnParticle(
            x,
            y + 0.5,
            z,
            Math.cos(a) * spd,
            (Math.random() - 0.25) * 12,
            Math.sin(a) * spd,
            mode === 0 ? 1.0 : mode === 1 ? 0.48 : 0.86,
            mode === 0 ? 0.86 : mode === 1 ? 0.94 : 0.68,
            mode === 0 ? 0.44 : 1.0,
            3.1,
            0.95 + Math.random() * 0.55,
            1.4
          );
        }
        break;
      }
      default:
        break;
    }
  }

  function emitMagnetTrail(fromX, fromZ, toX, toZ, planeY = 0) {
    const dx = toX - fromX;
    const dz = toZ - fromZ;
    spawnParticle(
      fromX + (Math.random() - 0.5) * 0.4,
      planeY + 0.2,
      fromZ + (Math.random() - 0.5) * 0.4,
      dx * 2.2,
      (Math.random() - 0.5) * 1.2,
      dz * 2.2,
      1.0,
      0.88,
      0.55,
      1.7,
      0.26,
      1.0
    );
  }

  function update(dt = 0.016, { ship = null, shipMesh = null, cometPos = null, cameraPos = null, reducedMotion = false } = {}) {
    const safeDt = clamp(dt, 0, 0.05);
    elapsed += safeDt;

    // 1. Spawn ion thruster exhaust trail from live spacecraft nozzles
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
              isDash ? 1.0 : 0.36,
              isDash ? 0.85 : 0.88,
              isDash ? 0.52 : 1.0,
              isDash ? 2.6 : 1.9,
              isDash ? 0.36 : 0.28,
              2.6
            );
          }
        }
      }

      // Retro-brake forward cyan puff particles when braking at speed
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
          0.46,
          0.95,
          1.0,
          1.6,
          0.22,
          3.4
        );
      }

      // Warp-dash speed streak lines around ship (soft cinematic slipstream)
      const warpFactor =
        !reducedMotion && isDash
          ? clamp((ship.dashTimer || 0) > 0 ? 0.34 : 0.2, 0, 0.36)
          : 0;
      speedLineMat.opacity = clamp(
        speedLineMat.opacity + (warpFactor - speedLineMat.opacity) * Math.min(1, safeDt * 12),
        0,
        0.4
      );
      speedLines.visible = speedLineMat.opacity > 0.02;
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

    // 2. Step main particle pool (skip traversal and GPU uploads when idle)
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

    // 3. Dual Comet Tail (straight blue ion tail away from sun + curved warm dust tail)
    if (cometPos) {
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
      } else {
        cometPoints.visible = true;
        ionRibbon.mesh.visible = true;
        dustRibbon.mesh.visible = true;
        ionRibbon.mat.uniforms.uTime.value = elapsed;
        dustRibbon.mat.uniforms.uTime.value = elapsed;
        const distSun = Math.hypot(cx, cy, cz) || 1;
        // Away-from-Sun unit vector
        const ax = cx / distSun;
        const ay = cy / distSun;
        const az = cz / distSun;

        // Preserve last comet velocity vector when paused (e.g. Photo Mode 0x) so dust tail stays curved
        if (prevCometX !== null && safeDt > 1e-4) {
          const dx = cx - prevCometX;
          const dy = cy - prevCometY;
          const dz = cz - prevCometZ;
          if (Math.hypot(dx, dy, dz) < 25) {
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

        // Stronger tail intensity closer to perihelion
        const intensity = clamp(1.35 - distSun / 360, 0.45, 1.35);

        // Update continuous glowing dual comet tail ribbons (camera-facing billboard orientation)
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
        const lagX = -cvx / vMag;
        const lagZ = -cvz / vMag;

        for (let i = 0; i < COMET_RIBBON_SEGS; i++) {
          const t = i / (COMET_RIBBON_SEGS - 1);
          const halfW = 0.75 + t * 5.2;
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

          const curve = t * t * 14 * intensity;
          const dxTail = cx + ax * (t * dustLen) + lagX * curve;
          const dyTail = cy + ay * (t * dustLen);
          const dzTail = cz + az * (t * dustLen) + lagZ * curve;
          const dHalfW = 1.0 + t * 7.5;
          dustRibbon.positions[vi] = dxTail + perpX * dHalfW;
          dustRibbon.positions[vi + 1] = dyTail + perpY * dHalfW;
          dustRibbon.positions[vi + 2] = dzTail + perpZ * dHalfW;
          dustRibbon.positions[vi + 3] = dxTail - perpX * dHalfW;
          dustRibbon.positions[vi + 4] = dyTail - perpY * dHalfW;
          dustRibbon.positions[vi + 5] = dzTail - perpZ * dHalfW;
        }
        ionRibbon.posAttr.needsUpdate = true;
        dustRibbon.posAttr.needsUpdate = true;
        cometEmitAccum += safeDt * 120 * intensity;
        const emitCount = Math.min(8, Math.floor(cometEmitAccum));
        cometEmitAccum -= emitCount;

        for (let n = 0; n < emitCount; n++) {
          const isIon = (n & 1) === 0;
          if (isIon) {
            // Straight electric-cyan ion tail driven directly by solar wind
            const spd = (24 + Math.random() * 14) * intensity;
            const jitter = 0.85;
            spawnCometParticle(
              cx + (Math.random() - 0.5) * jitter,
              cy + (Math.random() - 0.5) * jitter,
              cz + (Math.random() - 0.5) * jitter,
              ax * spd + (Math.random() - 0.5) * 1.4,
              ay * spd + (Math.random() - 0.5) * 1.1,
              az * spd + (Math.random() - 0.5) * 1.4,
              0.34,
              0.84,
              1.0,
              2.1 + Math.random() * 1.6,
              1.2 + Math.random() * 0.7
            );
          } else {
            // Curved warm champagne-gold dust tail lagging behind orbital trajectory
            const spd = (11 + Math.random() * 8) * intensity;
            const jitter = 1.25;
            spawnCometParticle(
              cx + (Math.random() - 0.5) * jitter,
              cy + (Math.random() - 0.5) * jitter,
              cz + (Math.random() - 0.5) * jitter,
              ax * spd - cvx * 0.35 + (Math.random() - 0.5) * 2.4,
              ay * spd - cvy * 0.35 + (Math.random() - 0.5) * 1.6,
              az * spd - cvz * 0.35 + (Math.random() - 0.5) * 2.4,
              1.0,
              0.84,
              0.56,
              2.6 + Math.random() * 2.2,
              1.6 + Math.random() * 0.9
            );
          }
        }

        for (let i = 0; i < COMET_PARTICLES; i++) {
          if (cLife[i] <= 0) {
            cAlpha[i] = 0;
            continue;
          }
          cLife[i] -= safeDt;
          if (cLife[i] <= 0) {
            cAlpha[i] = 0;
            continue;
          }
          cPos[i * 3] += cVx[i] * safeDt;
          cPos[i * 3 + 1] += cVy[i] * safeDt;
          cPos[i * 3 + 2] += cVz[i] * safeDt;
          const frac = cLife[i] / cMaxLife[i];
          cAlpha[i] = frac * 0.65;
          cSize[i] = cBaseSize[i] * (1.25 - frac * 0.45);
        }
        cPosAttr.needsUpdate = true;
        if (cometColorDirty) {
          cColAttr.needsUpdate = true;
          cometColorDirty = false;
        }
        cSizeAttr.needsUpdate = true;
        cAlphaAttr.needsUpdate = true;
      }
    }

    // 4. Step expanding pulse rings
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

    // 5. Update 3D parallax space dust volume centered around active camera/ship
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

    // 6. Decay screen shake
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
    prevCometX = null;
    lastCometVx = 0;
    lastCometVy = 0;
    lastCometVz = 0;
    cLife.fill(0);
    cAlpha.fill(0);
    cAlphaAttr.needsUpdate = true;
  }

  function setPixelRatio(dpr) {
    mainMat.uniforms.uPixelRatio.value = dpr;
    cometMat.uniforms.uPixelRatio.value = dpr;
    spaceDustMat.uniforms.uPixelRatio.value = dpr;
  }

  function dispose() {
    scene.remove(group);
    mainGeo.dispose();
    mainMat.dispose();
    cometGeo.dispose();
    cometMat.dispose();
    ionRibbon.geo.dispose();
    ionRibbon.mat.dispose();
    dustRibbon.geo.dispose();
    dustRibbon.mat.dispose();
    spaceDustGeo.dispose();
    spaceDustMat.dispose();
    sharedRingGeo.dispose();
    for (const slot of ringPool) {
      slot.mat.dispose();
    }
    speedLineGeo.dispose();
    speedLineMat.dispose();
  }

  return {
    update,
    emit,
    emitMagnetTrail,
    getShakeOffset,
    reset,
    setPixelRatio,
    dispose,
  };
}

import * as THREE from 'three';
import { TAU, clamp, damp, mulberry32 } from '../core/math.js';
import { getHazardSurfaceTexture } from './textures.js';
import {
  createHologramBeamMaterial,
  createTitanHazeMaterial,
  createShadowCorridorMaterial,
} from './shaders.js';

const MAX_STARDUST_INSTANCES = 64;
const MAX_GHOST_POINTS = 180;
const SOLID_DEBRIS = new Set(['asteroid', 'rock', 'ice_shard']);
const COMPACT_MARKER_RADIUS = 1.35;
const MARKER_MARGIN = 0.45;
const MARKER_OFFSETS = [4, 7, 11, 16, 23, 32, 44];

function markerIsClear(position, radius, blockers, eye) {
  const vx = position.x - eye.x;
  const vy = position.y - eye.y;
  const vz = position.z - eye.z;
  const rayLengthSq = vx * vx + vy * vy + vz * vz;
  for (const blocker of blockers) {
    const blockerRadius = blocker.radius ?? blocker.size;
    const separation = radius + blockerRadius + MARKER_MARGIN;
    const dx = position.x - blocker.x;
    const dy = position.y - blocker.y;
    const dz = position.z - blocker.z;
    if (dx * dx + dy * dy + dz * dz < separation * separation) return false;
    if (!rayLengthSq) continue;

    const bx = blocker.x - eye.x;
    const by = blocker.y - eye.y;
    const bz = blocker.z - eye.z;
    const depth = (bx * vx + by * vy + bz * vz) / rayLengthSq;
    if (depth <= 0 || depth >= 1) continue;
    const gapX = bx - vx * depth;
    const gapY = by - vy * depth;
    const gapZ = bz - vz * depth;
    const sightlineRadius = blockerRadius + radius * depth + MARKER_MARGIN;
    if (gapX * gapX + gapY * gapY + gapZ * gapZ < sightlineRadius * sightlineRadius) return false;
  }
  return true;
}

export function findClearMarker(origin, radius, blockers, view, candidate) {
  if (markerIsClear(origin, radius, blockers, view.eye)) return 'full';
  // Try above the target first, then its sides. Derive directions from the camera
  // so this also works from the tactical camera and while orbiting in photo mode.
  for (const offset of MARKER_OFFSETS) {
    for (const direction of view.offsetDirections) {
      candidate.copy(origin).addScaledVector(direction, offset);
      if (markerIsClear(candidate, COMPACT_MARKER_RADIUS, blockers, view.eye)) return 'compact';
    }
  }
  return 'hidden';
}

function getMarkerRadius(obj) {
  if (obj.kind === 'dock') return (obj.radius || 8.5) + 0.3;
  if (obj.kind === 'gate' || obj.kind === 'boost') return (obj.radius || 8.5) * 0.8 + 0.35;
  if (obj.kind === 'collect_crystal' || obj.kind === 'pickup_cell') return 1.7;
  return 3.6;
}

function makeCompactMarker(entry, color) {
  const full = new THREE.Group();
  for (const child of [...entry.group.children]) full.add(child);
  entry.group.add(full);

  const compact = new THREE.Group();
  const diamondGeometry = new THREE.OctahedronGeometry(0.9);
  const outline = new THREE.EdgesGeometry(diamondGeometry);
  diamondGeometry.dispose();
  const outlineMaterial = new THREE.LineBasicMaterial({ color });
  const diamond = new THREE.LineSegments(outline, outlineMaterial);
  const tetherGeometry = new THREE.BufferGeometry();
  const tetherPositions = new Float32Array(6);
  tetherGeometry.setAttribute('position', new THREE.BufferAttribute(tetherPositions, 3));
  const tether = new THREE.Line(tetherGeometry, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.52 }));
  tether.frustumCulled = false;
  compact.add(diamond, tether);
  entry.group.add(compact);
  return { full, compact, diamond, tetherGeometry, tetherPositions };
}

function placeMissionMarker(entry, origin, radius, blockers, view, candidate, color, dt = 0.016) {
  const rawStyle = view ? findClearMarker(origin, radius, blockers, view, candidate) : 'full';
  const ms = (entry.markerState ??= {
    style: rawStyle,
    compactTimer: 0,
    dx: 0,
    dy: 0,
    dz: 0,
    hasCompactPos: false,
  });

  if (rawStyle === 'compact') {
    if (ms.style === 'full' && dt > 0) {
      ms.compactTimer += dt;
      if (ms.compactTimer >= 0.12) {
        ms.style = 'compact';
        ms.hasCompactPos = false;
      }
    } else {
      ms.style = 'compact';
    }
  } else {
    ms.compactTimer = 0;
    ms.style = rawStyle;
    if (rawStyle === 'full') ms.hasCompactPos = false;
  }

  const style = ms.style;
  entry.group.visible = style !== 'hidden';
  entry.group.position.copy(origin);
  if (style === 'hidden') return;
  if (style === 'compact') {
    entry.presentation ??= makeCompactMarker(entry, color);
    const { diamond, tetherGeometry, tetherPositions } = entry.presentation;
    const tx = candidate.x - origin.x;
    const ty = candidate.y - origin.y;
    const tz = candidate.z - origin.z;
    if (!ms.hasCompactPos || dt <= 0) {
      ms.dx = tx;
      ms.dy = ty;
      ms.dz = tz;
      ms.hasCompactPos = true;
    } else {
      ms.dx = damp(ms.dx, tx, 14, dt);
      ms.dy = damp(ms.dy, ty, 14, dt);
      ms.dz = damp(ms.dz, tz, 14, dt);
    }
    diamond.position.set(ms.dx, ms.dy, ms.dz);
    tetherPositions[3] = ms.dx;
    tetherPositions[4] = ms.dy;
    tetherPositions[5] = ms.dz;
    tetherGeometry.getAttribute('position').needsUpdate = true;
    blockers.push({ x: origin.x + ms.dx, y: origin.y + ms.dy, z: origin.z + ms.dz, radius: COMPACT_MARKER_RADIUS });
  } else {
    blockers.push({ x: origin.x, y: origin.y, z: origin.z, radius });
  }
  if (entry.presentation) {
    entry.presentation.full.visible = style === 'full';
    entry.presentation.compact.visible = style === 'compact';
  }
}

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
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const dir = v.clone().normalize();
    let scale = 1.0;
    for (let d = 0; d < dirs.length; d++) {
      const p = dirs[d];
      const dot = dir.x * p.x + dir.y * p.y + dir.z * p.z;
      scale += Math.sin(dot * p.freq * 2.2) * p.amp;
    }
    v.multiplyScalar(scale);
    v.x *= 1.18;
    v.y *= 0.84;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

function disposeObject3D(obj) {
  obj.traverse((child) => {
    if (child.geometry) child.geometry.dispose();
    if (child.material) {
      if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
      else child.material.dispose();
    }
  });
}

function buildObjectiveMesh(obj) {
  const group = new THREE.Group();
  const kind = obj.kind || 'scan';
  const meta = { group, kind, refs: {} };

  if (kind === 'dock') {
    const r = obj.radius || 8.5;
    const outerGeo = new THREE.RingGeometry(r * 0.88, r, 64);
    outerGeo.rotateX(-Math.PI / 2);
    const outerMat = new THREE.MeshBasicMaterial({
      color: 0x4ade80,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const outerRing = new THREE.Mesh(outerGeo, outerMat);
    group.add(outerRing);

    const fillGeo = new THREE.CircleGeometry(r * 0.86, 48);
    fillGeo.rotateX(-Math.PI / 2);
    const fillMat = new THREE.MeshBasicMaterial({
      color: 0x4ade80,
      transparent: true,
      opacity: 0.14,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const fillDisc = new THREE.Mesh(fillGeo, fillMat);
    fillDisc.scale.setScalar(0.05);
    group.add(fillDisc);

    const pillarGeo = new THREE.CylinderGeometry(0.14, 0.22, 2.4, 8);
    const pillarMat = new THREE.MeshStandardMaterial({
      color: 0x86efac,
      emissive: 0x22c55e,
      emissiveIntensity: 0.9,
      metalness: 0.4,
      roughness: 0.25,
    });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU;
      const p = new THREE.Mesh(pillarGeo, pillarMat);
      p.position.set(Math.cos(a) * r, 0.9, Math.sin(a) * r);
      group.add(p);
    }

    meta.refs = { outerRing, outerMat, fillDisc, fillMat };
  } else if (kind === 'gate' || kind === 'boost') {
    const isBoost = kind === 'boost';
    const r = (obj.radius || 8.5) * 0.62;
    const torusGeo = new THREE.TorusGeometry(r, 0.4, 16, 48);
    const torusMat = new THREE.MeshStandardMaterial({
      color: isBoost ? 0xffd27a : 0x6ce5ff,
      emissive: isBoost ? 0xff9f2e : 0x2ec4ff,
      emissiveIntensity: 1.25,
      metalness: 0.62,
      roughness: 0.18,
    });
    const torus = new THREE.Mesh(torusGeo, torusMat);
    group.add(torus);

    const innerTorusGeo = new THREE.TorusGeometry(r * 0.78, 0.13, 10, 40);
    const innerTorusMat = new THREE.MeshBasicMaterial({
      color: isBoost ? 0xfff0b8 : 0xbef5ff,
      transparent: true,
      opacity: 0.8,
      blending: THREE.AdditiveBlending,
    });
    const innerTorus = new THREE.Mesh(innerTorusGeo, innerTorusMat);
    group.add(innerTorus);

    const discGeo = new THREE.CircleGeometry(r * 0.85, 32);
    const discMat = new THREE.MeshBasicMaterial({
      color: isBoost ? 0xffb84d : 0x45d8ff,
      transparent: true,
      opacity: 0.18,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const disc = new THREE.Mesh(discGeo, discMat);
    group.add(disc);

    const baseGeo = new THREE.RingGeometry(r * 1.12, r * 1.26, 48);
    baseGeo.rotateX(-Math.PI / 2);
    const baseMat = new THREE.MeshBasicMaterial({
      color: isBoost ? 0xffd27a : 0x6ce5ff,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    group.add(new THREE.Mesh(baseGeo, baseMat));

    const gateBeamGeo = new THREE.CylinderGeometry(0.16, 0.95, 16, 16, 1, true);
    const gateBeamMat = createHologramBeamMaterial(isBoost ? 0xffd27a : 0x6ce5ff);
    gateBeamMat.uniforms.uOpacity.value = 0.16;
    const gateBeam = new THREE.Mesh(gateBeamGeo, gateBeamMat);
    gateBeam.position.y = 8.0;
    group.add(gateBeam);

    let exitMark;
    if (isBoost) {
      const length = obj.radius * 1.7;
      const material = new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.88 });
      const shaft = new THREE.Mesh(new THREE.BoxGeometry(length, 0.12, 0.22), material);
      shaft.position.x = length / 2;
      const tip = new THREE.Mesh(new THREE.ConeGeometry(1, 3, 3), material);
      tip.rotation.z = -Math.PI / 2;
      tip.position.x = length + 1.2;
      exitMark = new THREE.Group();
      exitMark.position.y = 0.65;
      exitMark.add(shaft, tip);
      group.add(exitMark);
    }
    meta.refs = { torus, torusMat, innerTorus, disc, discMat, gateBeamMat, exitMark };
  } else if (kind === 'collect_crystal' || kind === 'pickup_cell') {
    const isCell = kind === 'pickup_cell';
    const core = new THREE.Group();
    if (isCell) {
      const cellMat = new THREE.MeshStandardMaterial({
        color: 0x54ffbd,
        emissive: 0x1ee39b,
        emissiveIntensity: 1.25,
        roughness: 0.18,
        metalness: 0.35,
      });
      const bodyMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 1.45, 10), cellMat);
      const capGeo = new THREE.CylinderGeometry(0.48, 0.48, 0.2, 10);
      const capMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.7, roughness: 0.25 });
      const topCap = new THREE.Mesh(capGeo, capMat);
      topCap.position.y = 0.75;
      const botCap = new THREE.Mesh(capGeo, capMat);
      botCap.position.y = -0.75;
      core.add(bodyMesh, topCap, botCap);
    } else {
      const crystalMat = new THREE.MeshStandardMaterial({
        color: 0xbef5ff,
        emissive: 0x38bdf8,
        emissiveIntensity: 1.2,
        roughness: 0.1,
        metalness: 0.32,
      });
      const mainSpire = new THREE.Mesh(new THREE.OctahedronGeometry(0.72, 0), crystalMat);
      mainSpire.scale.set(0.62, 1.55, 0.62);
      const sideA = new THREE.Mesh(new THREE.OctahedronGeometry(0.48, 0), crystalMat);
      sideA.scale.set(0.55, 1.4, 0.55);
      sideA.position.set(0.36, -0.1, 0.18);
      sideA.rotation.z = -0.42;
      const sideB = new THREE.Mesh(new THREE.OctahedronGeometry(0.44, 0), crystalMat);
      sideB.scale.set(0.52, 1.35, 0.52);
      sideB.position.set(-0.34, -0.14, -0.16);
      sideB.rotation.z = 0.38;
      sideB.rotation.x = 0.24;
      core.add(mainSpire, sideA, sideB);
    }
    group.add(core);

    const haloGeo = new THREE.TorusGeometry(1.55, 0.06, 8, 32);
    const haloMat = new THREE.MeshBasicMaterial({
      color: isCell ? 0x86efac : 0xbae6fd,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
    });
    const halo = new THREE.Mesh(haloGeo, haloMat);
    halo.rotation.x = Math.PI / 3;
    group.add(halo);

    meta.refs = { core, halo };
  } else {
    const coreGeo = new THREE.OctahedronGeometry(1.15, 0);
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0x7ae8ff,
      emissive: 0x38cfff,
      emissiveIntensity: 1.35,
      metalness: 0.3,
      roughness: 0.18,
    });
    const core = new THREE.Mesh(coreGeo, coreMat);
    core.position.y = 1.1;
    group.add(core);

    const ring1Geo = new THREE.TorusGeometry(2.3, 0.11, 10, 36);
    const ring1Mat = new THREE.MeshBasicMaterial({
      color: 0x6ce5ff,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
    });
    const ring1 = new THREE.Mesh(ring1Geo, ring1Mat);
    ring1.position.y = 1.1;
    group.add(ring1);

    const ring2Geo = new THREE.TorusGeometry(3.1, 0.075, 8, 36);
    const ring2Mat = new THREE.MeshBasicMaterial({
      color: 0xffd288,
      transparent: true,
      opacity: 0.58,
      blending: THREE.AdditiveBlending,
    });
    const ring2 = new THREE.Mesh(ring2Geo, ring2Mat);
    ring2.position.y = 1.1;
    group.add(ring2);

    const rangeGeo = new THREE.RingGeometry(4.2, 4.65, 48);
    rangeGeo.rotateX(-Math.PI / 2);
    const rangeMat = new THREE.MeshBasicMaterial({
      color: 0x6ce5ff,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const rangeRing = new THREE.Mesh(rangeGeo, rangeMat);
    group.add(rangeRing);

    const beamGeo = new THREE.CylinderGeometry(0.14, 0.68, 16, 16, 1, true);
    const beamMat = createHologramBeamMaterial(0x6ce5ff);
    beamMat.uniforms.uOpacity.value = 0.18;
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.y = 8.0;
    group.add(beam);

    const bracketGroup = new THREE.Group();
    bracketGroup.position.y = 0.25;
    const bracketMat = new THREE.MeshBasicMaterial({
      color: 0x6ce5ff,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const bracketArcGeo = new THREE.RingGeometry(0.88, 1.0, 10, 1, -0.26, 0.52);
    bracketArcGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 4; i++) {
      const b = new THREE.Mesh(bracketArcGeo, bracketMat);
      b.rotation.y = (i / 4) * TAU;
      bracketGroup.add(b);
    }
    bracketGroup.scale.setScalar(5.8);
    group.add(bracketGroup);

    meta.refs = {
      core,
      coreMat,
      ring1,
      ring2,
      rangeRing,
      rangeMat,
      beamMat,
      bracketGroup,
      bracketMat,
      lockTighten: 0,
    };
  }

  return meta;
}

function buildProbeMesh() {
  const group = new THREE.Group();
  const goldFoil = new THREE.MeshStandardMaterial({
    color: 0xffd27a,
    emissive: 0x7c48ff,
    emissiveIntensity: 0.55,
    metalness: 0.82,
    roughness: 0.25,
  });
  const solarMat = new THREE.MeshStandardMaterial({
    color: 0x5c3dc4,
    emissive: 0x7e54ff,
    emissiveIntensity: 0.72,
    metalness: 0.5,
    roughness: 0.2,
  });
  const dishMat = new THREE.MeshStandardMaterial({
    color: 0xf4edff,
    emissive: 0xc49bff,
    emissiveIntensity: 0.45,
    roughness: 0.3,
    metalness: 0.4,
    side: THREE.DoubleSide,
  });

  const craft = new THREE.Group();
  const bus = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.85, 1.2, 8), goldFoil);
  craft.add(bus);

  const dishGeo = new THREE.SphereGeometry(1.05, 16, 10, 0, TAU, 0, Math.PI * 0.42);
  const dish = new THREE.Mesh(dishGeo, dishMat);
  dish.position.y = 0.85;
  dish.rotation.x = Math.PI;
  craft.add(dish);

  const wingGeo = new THREE.BoxGeometry(3.2, 0.08, 0.85);
  const leftWing = new THREE.Mesh(wingGeo, solarMat);
  leftWing.position.set(-2.2, 0, 0);
  const rightWing = new THREE.Mesh(wingGeo, solarMat);
  rightWing.position.set(2.2, 0, 0);
  craft.add(leftWing, rightWing);

  const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.8, 6), goldFoil);
  boom.rotation.z = Math.PI / 3;
  boom.position.set(0.8, -0.8, 0);
  craft.add(boom);

  craft.scale.setScalar(0.72);
  craft.position.y = 1.25;
  group.add(craft);

  const ring1Geo = new THREE.RingGeometry(2.35, 2.55, 48);
  ring1Geo.rotateX(-Math.PI / 2);
  const ring1Mat = new THREE.MeshBasicMaterial({
    color: 0xc49bff,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const ring1 = new THREE.Mesh(ring1Geo, ring1Mat);

  const ring2Geo = new THREE.RingGeometry(3.65, 3.82, 48);
  ring2Geo.rotateX(-Math.PI / 2);
  const ring2Mat = new THREE.MeshBasicMaterial({
    color: 0xffd288,
    transparent: true,
    opacity: 0.5,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const ring2 = new THREE.Mesh(ring2Geo, ring2Mat);

  const sonarGeo = new THREE.RingGeometry(0.95, 1.0, 56);
  sonarGeo.rotateX(-Math.PI / 2);
  const sonarMat = new THREE.MeshBasicMaterial({
    color: 0xc49bff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const sonarRing = new THREE.Mesh(sonarGeo, sonarMat);

  group.add(ring1, ring2, sonarRing);

  return { group, craft, ring1, ring1Mat, ring2, ring2Mat, sonarRing, sonarMat };
}

function buildHazardMesh(h) {
  const group = new THREE.Group();
  const type = h.type;
  const meta = { group, type, refs: {} };

  if (type === 'heatwave') {
    const ringGeo = new THREE.RingGeometry(0.92, 1.0, 64);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xff6230,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    group.add(ring);
    meta.refs = { ring, ringMat };
  } else if (type === 'plume') {
    const r = h.radius || 10;
    const discGeo = new THREE.RingGeometry(r * 0.25, r, 48);
    discGeo.rotateX(-Math.PI / 2);
    const discMat = new THREE.MeshBasicMaterial({
      color: 0xffae34,
      transparent: true,
      opacity: 0.35,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const disc = new THREE.Mesh(discGeo, discMat);
    group.add(disc);

    const coneGeo = new THREE.CylinderGeometry(r * 0.6, r * 0.14, r * 1.45, 20, 1, true);
    const coneMat = createHologramBeamMaterial(0xff8430);
    coneMat.uniforms.uOpacity.value = 0.48;
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.y = r * 0.72;
    group.add(cone);
    meta.refs = { disc, discMat, cone, coneMat };
  } else if (type === 'solar_flare') {
    const minR = h.minR || 20;
    const maxR = h.maxR || 125;
    const halfW = h.arcHalfWidth || 0.34;
    const flareRoot = new THREE.Group();

    const wedgeGeo = new THREE.RingGeometry(minR, maxR, 28, 1, -halfW, halfW * 2);
    wedgeGeo.rotateX(-Math.PI / 2);
    const wedgeMat = new THREE.MeshBasicMaterial({
      color: 0xff7a29,
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const wedge = new THREE.Mesh(wedgeGeo, wedgeMat);
    flareRoot.add(wedge);

    const chargeGeo = new THREE.RingGeometry(0.16, 1.0, 28, 1, -halfW, halfW * 2);
    chargeGeo.rotateX(-Math.PI / 2);
    const chargeMat = new THREE.MeshBasicMaterial({
      color: 0xffc857,
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const chargeWedge = new THREE.Mesh(chargeGeo, chargeMat);
    chargeWedge.position.y = 0.08;
    flareRoot.add(chargeWedge);

    group.add(flareRoot);
    meta.refs = { flareRoot, wedge, wedgeMat, chargeWedge, chargeMat, minR, maxR };
  } else if (type === 'slipstream') {
    const orbitR = h.orbitRadius || 19.4;
    const halfW = h.halfWidth || 3.4;
    const bandGeo = new THREE.RingGeometry(orbitR - halfW * 0.55, orbitR + halfW * 0.55, 84);
    bandGeo.rotateX(-Math.PI / 2);
    const bandMat = new THREE.MeshBasicMaterial({
      color: 0x67e8f9,
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    group.add(new THREE.Mesh(bandGeo, bandMat));

    const chevShape = new THREE.Shape();
    chevShape.moveTo(1.25, 0);
    chevShape.lineTo(-0.75, 1.1);
    chevShape.lineTo(-0.25, 0);
    chevShape.lineTo(-0.75, -1.1);
    chevShape.closePath();
    const chevGeo = new THREE.ShapeGeometry(chevShape);
    chevGeo.rotateX(-Math.PI / 2);
    const chevMat = new THREE.MeshBasicMaterial({
      color: 0xffd288,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const chevrons = [];
    const count = 10;
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(chevGeo, chevMat);
      group.add(m);
      chevrons.push({ mesh: m, baseAngle: (i / count) * TAU });
    }
    meta.refs = { bandMat, chevMat, chevrons, orbitR };
  } else if (type === 'wind') {
    const r = h.radius || 22;
    const zoneGeo = new THREE.RingGeometry(r * 0.9, r, 48);
    zoneGeo.rotateX(-Math.PI / 2);
    const zoneMat = new THREE.MeshBasicMaterial({
      color: 0x6ce5ff,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    group.add(new THREE.Mesh(zoneGeo, zoneMat));

    const streamGroup = new THREE.Group();
    const chevShape = new THREE.Shape();
    chevShape.moveTo(1.5, 0);
    chevShape.lineTo(-0.9, 1.45);
    chevShape.lineTo(-0.35, 0);
    chevShape.lineTo(-0.9, -1.45);
    chevShape.closePath();
    const chevGeo = new THREE.ShapeGeometry(chevShape);
    chevGeo.rotateX(-Math.PI / 2);

    const chevMat = new THREE.MeshBasicMaterial({
      color: 0x8ef0ff,
      transparent: true,
      opacity: 0.44,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const ribbons = [];
    const lanes = [-0.62, -0.22, 0.22, 0.62];
    for (let l = 0; l < lanes.length; l++) {
      for (let k = 0; k < 2; k++) {
        const m = new THREE.Mesh(chevGeo, chevMat);
        const zOff = lanes[l] * r * 0.85;
        m.position.set(0, 0.22, zOff);
        m.scale.setScalar(clamp(r / 20, 0.75, 1.4));
        streamGroup.add(m);
        ribbons.push({ mesh: m, phase: (l * 0.23 + k * 0.5) % 1, zOff });
      }
    }
    group.add(streamGroup);
    meta.refs = { streamGroup, ribbons, radius: r, chevMat, zoneMat };
  } else {
    const isIce = type === 'ice_shard';
    const r = h.radius || 2.6;
    const seed = (h.id || '').split('').reduce((acc, c) => acc + c.charCodeAt(0) * 17, 131);
    const rockGeo = isIce
      ? createIrregularRockGeometry(r * 0.74, 2, seed + 19, 0.36)
      : createIrregularRockGeometry(r * 0.9, 2, seed, 0.28);
    const rockMat = new THREE.MeshStandardMaterial({
      map: getHazardSurfaceTexture(isIce ? 'ice' : 'rock'),
      color: isIce ? 0xdcf4ff : 0xb39a8c,
      emissive: isIce ? 0x165a82 : 0x2b110d,
      emissiveIntensity: isIce ? 0.35 : 0.24,
      roughness: isIce ? 0.16 : 0.86,
      metalness: isIce ? 0.22 : 0.1,
    });
    const rock = new THREE.Mesh(rockGeo, rockMat);
    if (isIce) rock.scale.set(1.25, 0.78, 0.82);
    const positions = rockGeo.getAttribute('position');
    const point = new THREE.Vector3();
    let maxRadius = 0;
    for (let i = 0; i < positions.count; i++) {
      maxRadius = Math.max(maxRadius, point.fromBufferAttribute(positions, i).multiply(rock.scale).length());
    }
    if (maxRadius > r) rock.scale.multiplyScalar(r / maxRadius);
    group.add(rock);

    // Delicate danger perimeter hint (subtle, never plastic solid neon ring)
    const dangerRingGeo = new THREE.RingGeometry(r * 1.06, r * 1.14, 32);
    dangerRingGeo.rotateX(-Math.PI / 2);
    const dangerRingMat = new THREE.MeshBasicMaterial({
      color: isIce ? 0x7dd3fc : 0xfb7185,
      transparent: true,
      opacity: 0.2,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    group.add(new THREE.Mesh(dangerRingGeo, dangerRingMat));
    meta.refs = { rock };
  }

  return meta;
}

export function createSessionPropsManager(scene) {
  const root = new THREE.Group();
  root.name = 'SessionPropsRoot';
  scene.add(root);

  const objectiveMeshes = new Map();
  const hazardMeshes = new Map();
  let probeMesh = null;

  // Stardust crystals (InstancedMesh)
  const dustGeo = new THREE.OctahedronGeometry(0.54, 0);
  const dustMat = new THREE.MeshStandardMaterial({
    color: 0xffe49e,
    emissive: 0xffbe42,
    emissiveIntensity: 1.32,
    roughness: 0.14,
    metalness: 0.38,
  });
  const dustInstanced = new THREE.InstancedMesh(dustGeo, dustMat, MAX_STARDUST_INSTANCES);
  dustInstanced.count = 0;
  dustInstanced.frustumCulled = false;
  const lastDustColors = new Int32Array(MAX_STARDUST_INSTANCES).fill(-1);
  root.add(dustInstanced);

  // Best-Run Ghost Trajectory Line
  const ghostPositions = new Float32Array(MAX_GHOST_POINTS * 3);
  const ghostGeo = new THREE.BufferGeometry();
  ghostGeo.setAttribute('position', new THREE.BufferAttribute(ghostPositions, 3));
  ghostGeo.setAttribute('lineDistance', new THREE.BufferAttribute(new Float32Array(MAX_GHOST_POINTS), 1));
  ghostGeo.setDrawRange(0, 0);
  const ghostMat = new THREE.LineDashedMaterial({
    color: 0xc4b5fd,
    transparent: true,
    opacity: 0.34,
    dashSize: 1.8,
    gapSize: 1.2,
    depthWrite: false,
  });
  const ghostLine = new THREE.Line(ghostGeo, ghostMat);
  ghostLine.frustumCulled = false;
  ghostLine.visible = false;
  root.add(ghostLine);
  let cachedGhostPoints = null;

  // Mercury Shadow Cooling Corridor Overlay (Feathered Volumetric Shader)
  const shadowGeo = new THREE.PlaneGeometry(18, 38);
  shadowGeo.rotateX(-Math.PI / 2);
  shadowGeo.translate(0, 0.05, 20);
  const shadowMat = createShadowCorridorMaterial();
  const thermalShadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  thermalShadowMesh.visible = false;
  root.add(thermalShadowMesh);

  // Titan Atmospheric Amber Haze Overlay Ring (Feathered Volumetric Shader)
  const hazeGeo = new THREE.RingGeometry(4.0, 25, 64);
  hazeGeo.rotateX(-Math.PI / 2);
  const hazeMat = createTitanHazeMaterial();
  const titanHazeMesh = new THREE.Mesh(hazeGeo, hazeMat);
  titanHazeMesh.visible = false;
  root.add(titanHazeMesh);

  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();
  let elapsed = 0;
  const markerOrigin = new THREE.Vector3();
  const markerCandidate = new THREE.Vector3();
  const markerUp = new THREE.Vector3();
  const markerRight = new THREE.Vector3();
  const markerLeft = new THREE.Vector3();
  const markerDown = new THREE.Vector3();
  const markerView = { eye: null, offsetDirections: [markerUp, markerRight, markerLeft, markerDown] };
  const markerBlockers = [];

  function sync(session, dt = 0.016, vfx = null, reducedMotion = false, primaryTargetId = null, ghostPoints = null, camera = null) {
    if (!reducedMotion) elapsed += dt;
    if (!session) {
      root.visible = false;
      return;
    }
    root.visible = true;
    const planeY = session.planeY || 0;
    markerBlockers.length = 0;
    for (const body of session.bodyPositions.values()) markerBlockers.push(body);
    for (const hazard of session.hazards || []) {
      if (hazard.visible && SOLID_DEBRIS.has(hazard.type)) markerBlockers.push(hazard);
    }
    if (camera) {
      markerView.eye = camera.position;
      markerRight.setFromMatrixColumn(camera.matrixWorld, 0);
      markerUp.setFromMatrixColumn(camera.matrixWorld, 1);
      markerLeft.copy(markerRight).negate();
      markerDown.copy(markerUp).negate();
    }

    // Place the flight target first so nearby secondary markers yield to it.
    let objs = session.objectives || [];
    const primaryIndex = objs.findIndex((obj) => obj.id === primaryTargetId);
    if (primaryIndex > 0) {
      objs = objs.slice();
      objs.unshift(objs.splice(primaryIndex, 1)[0]);
    }
    const activeObjIds = new Set();
    for (const obj of objs) {
      if (obj.kind === 'collect_stardust') continue;
      activeObjIds.add(obj.id);
      let entry = objectiveMeshes.get(obj.id);
      if (!entry) {
        entry = buildObjectiveMesh(obj);
        root.add(entry.group);
        objectiveMeshes.set(obj.id, entry);
      }

      if (obj.completed) {
        entry.group.visible = false;
        continue;
      }
      markerOrigin.set(obj.x, obj.y ?? planeY, obj.z);
      const color = obj.kind === 'boost' ? 0xffd27a :
        (obj.kind === 'dock' || obj.kind === 'pickup_cell') ? 0x86efac : 0x6ce5ff;
      placeMissionMarker(entry, markerOrigin, getMarkerRadius(obj), markerBlockers, camera && markerView, markerCandidate, color, dt);

      const pulse = 0.85 + 0.15 * Math.sin(elapsed * 4.5);
      if (entry.kind === 'dock') {
        const { outerRing, outerMat, fillDisc, fillMat } = entry.refs;
        outerRing.rotation.z = elapsed * 0.5;
        outerMat.opacity = obj.inRange ? 0.95 : 0.65 * pulse;
        const p = clamp(obj.progress || 0, 0, 1);
        fillDisc.scale.setScalar(Math.max(0.06, p));
        fillMat.opacity = 0.16 + p * 0.42;
      } else if (entry.kind === 'gate' || entry.kind === 'boost') {
        const isBoost = entry.kind === 'boost';
        const { torus, torusMat, innerTorus, discMat, gateBeamMat, exitMark } = entry.refs;
        torus.rotation.y = elapsed * (obj.locked ? 0.2 : 0.85);
        innerTorus.rotation.z = -elapsed * 2.1;
        innerTorus.rotation.y = elapsed * 0.85;
        if (exitMark) {
          exitMark.visible = !obj.locked;
          exitMark.rotation.y = -obj.exitHeading;
        }
        if (gateBeamMat?.uniforms) {
          gateBeamMat.uniforms.uTime.value = elapsed;
        }
        if (obj.locked) {
          torusMat.color.setHex(0x64748b);
          torusMat.emissiveIntensity = 0.18;
          discMat.opacity = 0.04;
          if (gateBeamMat?.uniforms) gateBeamMat.uniforms.uOpacity.value = 0.03;
        } else {
          torusMat.color.setHex(isBoost ? 0xffd27a : 0x6ce5ff);
          torusMat.emissiveIntensity = 1.25 * pulse;
          discMat.opacity = 0.22 * pulse;
          if (gateBeamMat?.uniforms) gateBeamMat.uniforms.uOpacity.value = 0.16 * pulse;
        }
      } else if (entry.kind === 'collect_crystal' || entry.kind === 'pickup_cell') {
        const { core, halo } = entry.refs;
        core.rotation.y = elapsed * 2.2;
        core.position.y = 0.6 + Math.sin(elapsed * 3.4) * 0.32;
        halo.rotation.z = elapsed * 1.9;
        halo.position.y = core.position.y;
      } else {
        const { core, ring1, ring2, rangeRing, rangeMat, beamMat, bracketGroup, bracketMat } = entry.refs;
        core.rotation.y = elapsed * 1.9;
        core.position.y = 1.1 + Math.sin(elapsed * 3.2) * 0.25;
        ring1.rotation.x = elapsed * 1.4;
        ring1.rotation.y = elapsed * 0.9;
        ring2.rotation.y = -elapsed * 1.2;
        ring2.rotation.z = elapsed * 0.7;
        const primary = obj.id === primaryTargetId;
        rangeRing.scale.setScalar(obj.scanRadius / 4.65);
        rangeRing.visible = obj.inRange || primary;
        rangeMat.opacity = obj.inRange ? 0.56 : 0.16;
        if (beamMat?.uniforms) {
          beamMat.uniforms.uTime.value = elapsed;
          beamMat.uniforms.uOpacity.value = obj.inRange ? 0.22 : primary ? 0.14 : 0.05;
          beamMat.uniforms.uColor.value.setHex(obj.inRange ? 0xffd288 : 0x6ce5ff);
        }
        if (bracketGroup && bracketMat) {
          entry.refs.lockTighten = damp(entry.refs.lockTighten || 0, obj.inRange ? 1 : 0, 10, dt);
          const lt = entry.refs.lockTighten;
          bracketGroup.scale.setScalar(5.9 - lt * 2.35);
          bracketGroup.rotation.y += dt * (0.65 + lt * 1.85);
          bracketMat.color.setHex(lt > 0.35 ? 0xffd288 : 0x6ce5ff);
          bracketMat.opacity = 0.32 + lt * 0.58;
        }
      }
    }

    for (const [id, entry] of objectiveMeshes) {
      if (!activeObjIds.has(id)) {
        root.remove(entry.group);
        disposeObject3D(entry.group);
        objectiveMeshes.delete(id);
      }
    }

    // 2. Sync Stardust Crystals
    const dustList = session.stardust || [];
    const ship = session.ship;
    let visibleDust = 0;
    let dustColorDirty = false;
    for (let i = 0; i < dustList.length && visibleDust < MAX_STARDUST_INSTANCES; i++) {
      const d = dustList[i];
      if (d.collected) continue;
      const bob = Math.sin(elapsed * 3.8 + i * 0.9) * 0.35;
      const scale = d.magnetized ? 1.28 : 0.95 + 0.12 * Math.sin(elapsed * 5 + i);
      dummy.position.set(d.x, planeY + 0.55 + bob, d.z);
      dummy.rotation.set(elapsed * 1.1 + i, elapsed * 2.4 + i * 0.7, 0);
      dummy.scale.set(scale * 0.82, scale * 1.25, scale * 0.82);
      dummy.updateMatrix();
      dustInstanced.setMatrixAt(visibleDust, dummy.matrix);
      const colorHex = i % 2 === 0 ? 0xffd678 : 0x72ebff;
      if (lastDustColors[visibleDust] !== colorHex) {
        lastDustColors[visibleDust] = colorHex;
        tmpColor.setHex(colorHex);
        dustInstanced.setColorAt(visibleDust, tmpColor);
        dustColorDirty = true;
      }
      visibleDust++;

      if (d.magnetized && vfx && ship && Math.random() < 0.35) {
        vfx.emitMagnetTrail(d.x, d.z, ship.x, ship.z, planeY);
      }
    }
    dustInstanced.count = visibleDust;
    if (visibleDust > 0) {
      dustInstanced.instanceMatrix.needsUpdate = true;
      if (dustColorDirty && dustInstanced.instanceColor) dustInstanced.instanceColor.needsUpdate = true;
    }

    // 3. Sync Hidden Historical Probe Relic
    const probe = session.probe;
    if (probe?.visible && !probe.found) {
      if (!probeMesh) {
        probeMesh = buildProbeMesh();
        root.add(probeMesh.group);
      }
      markerOrigin.set(probe.x, probe.y ?? planeY, probe.z);
      placeMissionMarker(probeMesh, markerOrigin, 3.3, markerBlockers, camera && markerView, markerCandidate, 0xc49bff, dt);
      probeMesh.craft.rotation.y = elapsed * 0.55;
      probeMesh.craft.rotation.z = Math.sin(elapsed * 1.4) * 0.12;
      probeMesh.craft.position.y = 1.35 + Math.sin(elapsed * 2.4) * 0.25;

      const p1 = (elapsed * 0.9) % 1;
      const p2 = (elapsed * 0.9 + 0.5) % 1;
      probeMesh.ring1.scale.setScalar(0.8 + p1 * 1.6);
      probeMesh.ring1Mat.opacity = (1 - p1) * (probe.inRange ? 0.95 : 0.65);
      probeMesh.ring2.scale.setScalar(0.75 + p2 * 1.5);
      probeMesh.ring2Mat.opacity = (1 - p2) * (probe.inRange ? 0.85 : 0.45);

      const sonarPhase = (elapsed / 2.8) % 1;
      const sonarEase = 1 - Math.pow(1 - sonarPhase, 2.2);
      probeMesh.sonarRing.scale.setScalar(2.6 + sonarEase * 17.5);
      probeMesh.sonarMat.opacity = Math.pow(1 - sonarPhase, 1.8) * (probe.inRange ? 0.65 : 0.36);
    } else if (probeMesh) {
      probeMesh.group.visible = false;
    }

    // 4. Sync Hazards & Environmental Streams
    const hazList = session.hazards || [];
    const activeHazIds = new Set();
    for (const h of hazList) {
      activeHazIds.add(h.id);
      let entry = hazardMeshes.get(h.id);
      if (!entry) {
        entry = buildHazardMesh(h);
        root.add(entry.group);
        hazardMeshes.set(h.id, entry);
      }

      if (!h.visible) {
        entry.group.visible = false;
        continue;
      }
      entry.group.visible = true;
      entry.group.position.set(h.x, h.y ?? planeY, h.z);

      if (h.type === 'heatwave') {
        const { ring, ringMat } = entry.refs;
        if (h.active) {
          ring.visible = true;
          ring.scale.setScalar(Math.max(1, h.currentRadius || 8));
          ringMat.color.setHex(0xff5e2b);
          ringMat.opacity = 0.78;
        } else if (h.warning) {
          ring.visible = true;
          ring.scale.setScalar(h.minRadius || 8);
          ringMat.color.setHex(0xffc966);
          ringMat.opacity = 0.32 + 0.3 * h.warningProgress;
        } else {
          ring.visible = false;
        }
      } else if (h.type === 'plume') {
        const { discMat, cone, coneMat } = entry.refs;
        if (coneMat?.uniforms) coneMat.uniforms.uTime.value = elapsed;
        if (h.active) {
          entry.group.visible = true;
          discMat.color.setHex(0xff6b24);
          discMat.opacity = 0.65;
          cone.visible = true;
          cone.rotation.y = elapsed * 2.5;
          cone.scale.set(1, 0.9 + 0.2 * Math.sin(elapsed * 14), 1);
          if (coneMat?.uniforms) coneMat.uniforms.uOpacity.value = 0.62;
        } else if (h.warning) {
          entry.group.visible = true;
          discMat.color.setHex(0xffd266);
          discMat.opacity = 0.26 + 0.31 * h.warningProgress;
          cone.visible = false;
        } else {
          entry.group.visible = false;
        }
      } else if (h.type === 'solar_flare') {
        const { flareRoot, wedge, wedgeMat, chargeWedge, chargeMat, minR, maxR } = entry.refs;
        flareRoot.rotation.y = -(h.angle || 0);
        if (h.active) {
          flareRoot.visible = true;
          wedge.visible = true;
          wedgeMat.color.setHex(0xff5e24);
          wedgeMat.opacity = 0.62;
          chargeWedge.visible = true;
          chargeWedge.scale.setScalar(maxR);
          chargeMat.color.setHex(0xffe09e);
          chargeMat.opacity = 0.38;
        } else if (h.warning) {
          flareRoot.visible = true;
          wedge.visible = true;
          wedgeMat.color.setHex(0xffb84d);
          wedgeMat.opacity = 0.18;
          const wp = clamp(h.warningProgress || 0, 0, 1);
          chargeWedge.visible = true;
          chargeWedge.scale.setScalar(minR + (maxR - minR) * wp);
          chargeMat.color.setHex(0xffd270);
          chargeMat.opacity = 0.16 + wp * 0.32;
        } else {
          flareRoot.visible = false;
        }
      } else if (h.type === 'slipstream') {
        const { chevrons, orbitR, bandMat, chevMat } = entry.refs;
        const dir = h.direction >= 0 ? 1 : -1;
        for (const c of chevrons) {
          const ang = c.baseAngle + elapsed * 0.48 * dir;
          c.mesh.position.set(Math.cos(ang) * orbitR, 0.24, Math.sin(ang) * orbitR);
          c.mesh.rotation.y = -ang + (dir > 0 ? -Math.PI / 2 : Math.PI / 2);
          const dx = h.x + c.mesh.position.x - (ship?.x ?? Infinity);
          const dz = h.z + c.mesh.position.z - (ship?.z ?? Infinity);
          c.mesh.visible = dx * dx + dz * dz > 16;
        }
        if (bandMat) bandMat.opacity = ship?.inSlipstream ? 0.28 : 0.13;
        if (chevMat) chevMat.opacity = ship?.inSlipstream ? 0.85 : 0.45;
      } else if (h.type === 'wind') {
        const { streamGroup, ribbons, radius, chevMat } = entry.refs;
        const fx = h.forceX || 0;
        const fz = h.forceZ || 0;
        const forceMag = Math.hypot(fx, fz);
        const dirAngle = forceMag > 1e-3 ? Math.atan2(fz, fx) : 0;
        streamGroup.rotation.y = -dirAngle;
        const flowSpeed = clamp(0.48 + forceMag * 0.025, 0.55, 1.55);
        for (const r of ribbons) {
          const t = ((elapsed * flowSpeed + r.phase) % 1) - 0.5;
          r.mesh.position.x = t * radius * 1.45;
          const edgeFade = 1 - Math.abs(t * 2);
          r.mesh.scale.setScalar(clamp(radius / 20, 0.72, 1.35) * (0.65 + edgeFade * 0.45));
        }
        if (chevMat) {
          chevMat.color.setHex(forceMag > 16 ? 0xffd27a : 0x8ef0ff);
        }
      } else if (entry.refs.rock) {
        entry.refs.rock.rotation.x += dt * 0.85;
        entry.refs.rock.rotation.y += dt * 1.15;
      }
    }

    for (const [id, entry] of hazardMeshes) {
      if (!activeHazIds.has(id)) {
        root.remove(entry.group);
        disposeObject3D(entry.group);
        hazardMeshes.delete(id);
      }
    }

    // 5. Sync Mercury Thermal Shadow Corridor Visual
    const thermal = session.level?.thermal;
    const focusBody = thermal && session.bodyPositions?.get(thermal.anchorBodyId || session.level.focusBodyId);
    if (thermal && focusBody) {
      thermalShadowMesh.visible = true;
      thermalShadowMesh.position.set(focusBody.x, planeY + 0.04, focusBody.z);
      const sunToBodyAngle = Math.atan2(focusBody.z, focusBody.x);
      thermalShadowMesh.rotation.y = -sunToBodyAngle + Math.PI / 2;
      shadowMat.uniforms.uTime.value = elapsed;
      shadowMat.uniforms.uActive.value = damp(shadowMat.uniforms.uActive.value, ship?.inShadow ? 1 : 0, 8, dt);
    } else {
      thermalShadowMesh.visible = false;
    }

    // 6. Sync Titan Amber Atmospheric Haze Veil
    const titanPos = session.level?.amberHaze && session.bodyPositions?.get('titan');
    if (titanPos) {
      titanHazeMesh.visible = true;
      titanHazeMesh.position.set(titanPos.x, planeY + 0.4, titanPos.z);
      hazeMat.uniforms.uTime.value = elapsed;
      hazeMat.uniforms.uReveal.value = damp(
        hazeMat.uniforms.uReveal.value,
        session.sonarRevealTimer > 0 ? 1 : 0,
        5,
        dt
      );
      hazeMat.uniforms.uOpacity.value = damp(
        hazeMat.uniforms.uOpacity.value,
        session.sonarRevealTimer > 0 ? 0.22 : 0.36,
        6,
        dt
      );
    } else {
      titanHazeMesh.visible = false;
    }

    // 7. Sync Saved Best-Run Ghost Trail
    const anchor = session.bodyPositions?.get(session.level?.focusBodyId);
    if (Array.isArray(ghostPoints) && ghostPoints.length >= 2 && anchor) {
      if (ghostPoints !== cachedGhostPoints) {
        cachedGhostPoints = ghostPoints;
        const count = Math.min(ghostPoints.length, MAX_GHOST_POINTS);
        for (let i = 0; i < count; i++) {
          ghostPositions[i * 3] = ghostPoints[i][0];
          ghostPositions[i * 3 + 2] = ghostPoints[i][1];
        }
        ghostGeo.getAttribute('position').needsUpdate = true;
        ghostGeo.setDrawRange(0, count);
        const distances = ghostGeo.getAttribute('lineDistance');
        distances.array[0] = 0;
        for (let i = 1; i < count; i++) {
          const dx = ghostPositions[i * 3] - ghostPositions[(i - 1) * 3];
          const dz = ghostPositions[i * 3 + 2] - ghostPositions[(i - 1) * 3 + 2];
          distances.array[i] = distances.array[i - 1] + Math.hypot(dx, dz);
        }
        distances.needsUpdate = true;
      }
      ghostLine.position.set(anchor.x, planeY + 0.28, anchor.z);
      ghostLine.visible = true;
    } else {
      ghostLine.visible = false;
    }
  }

  function clear() {
    for (const entry of objectiveMeshes.values()) {
      root.remove(entry.group);
      disposeObject3D(entry.group);
    }
    objectiveMeshes.clear();
    for (const entry of hazardMeshes.values()) {
      root.remove(entry.group);
      disposeObject3D(entry.group);
    }
    hazardMeshes.clear();
    if (probeMesh) {
      root.remove(probeMesh.group);
      disposeObject3D(probeMesh.group);
      probeMesh = null;
    }
    dustInstanced.count = 0;
    ghostLine.visible = false;
    thermalShadowMesh.visible = false;
    titanHazeMesh.visible = false;
  }

  function dispose() {
    clear();
    scene.remove(root);
    dustGeo.dispose();
    dustMat.dispose();
    ghostGeo.dispose();
    ghostMat.dispose();
    shadowGeo.dispose();
    shadowMat.dispose();
    hazeGeo.dispose();
    hazeMat.dispose();
  }

  return {
    sync,
    clear,
    dispose,
  };
}

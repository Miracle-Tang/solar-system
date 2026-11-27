import * as THREE from 'three';
import { TAU, clamp, damp, mulberry32 } from '../core/math.js';
import { BODIES, BODIES_BY_ID } from '../core/codexData.js';
import { getBodyPosition3D, getOrbitPoints3D } from '../game/orbits.js';
import {
  getBodyTextures,
  getRadialGlowTexture,
  getNebulaSkyTexture,
} from './textures.js';
import {
  createSunMaterial,
  createEarthMaterial,
  createSaturnRingMaterial,
  createAtmosphereMaterial,
  createStarfieldMaterial,
} from './shaders.js';

const ASTEROID_BELT_COUNT = 760;
const KUIPER_BELT_COUNT = 420;
const SATURN_PEBBLE_COUNT = 540;
const MAX_STARDUST_INSTANCES = 64;
const EAGER_TEXTURE_BODIES = new Set(['earth', 'moon', 'saturn']);

/**
 * Helper to build a radial-UV flat ring geometry where uv.x runs 0 (inner) -> 1 (outer).
 */
function createRadialRingGeometry(innerR, outerR, segments = 128) {
  const geo = new THREE.RingGeometry(innerR, outerR, segments, 1);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const span = Math.max(0.0001, outerR - innerR);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const r = Math.hypot(x, y);
    const u = clamp((r - innerR) / span, 0, 1);
    uv.setXY(i, u, 0.5);
  }
  geo.rotateX(-Math.PI / 2);
  return geo;
}

/**
 * Build irregular displaced rock geometry for asteroids & comet nucleus.
 */
function createIrregularRockGeometry(radius, detail = 1, seed = 42, roughness = 0.28) {
  const geo = new THREE.IcosahedronGeometry(radius, detail);
  const pos = geo.attributes.position;
  const rng = mulberry32(seed);
  // Deterministic direction-based displacement so shared vertices stay welded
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
    // Slight triaxial elongation
    v.multiplyScalar(scale);
    v.x *= 1.18;
    v.y *= 0.84;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

function createStarfield(scene) {
  const count = 3600;
  const rng = mulberry32(202601);
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);

  // Realistic stellar spectral classes (O/B blue-white -> M warm orange)
  const spectral = [
    [0.65, 0.80, 1.00], // B blue-white
    [0.84, 0.91, 1.00], // A crisp white-blue
    [0.98, 0.98, 1.00], // F pure white
    [1.00, 0.95, 0.82], // G solar warm white
    [1.00, 0.84, 0.62], // K pale gold
    [1.00, 0.70, 0.48], // M soft amber
  ];

  for (let i = 0; i < count; i++) {
    const u = rng() * 2 - 1;
    const phi = rng() * TAU;
    const sinTheta = Math.sqrt(Math.max(0, 1 - u * u));
    const dist = 940 + rng() * 520;
    positions[i * 3] = Math.cos(phi) * sinTheta * dist;
    positions[i * 3 + 1] = u * dist;
    positions[i * 3 + 2] = Math.sin(phi) * sinTheta * dist;

    // Bias slightly toward crisp white & pale blue with warm gold accents
    const pick = rng();
    const specIdx =
      pick < 0.14 ? 0 : pick < 0.34 ? 1 : pick < 0.60 ? 2 : pick < 0.80 ? 3 : pick < 0.93 ? 4 : 5;
    const col = spectral[specIdx];
    const bright = 0.62 + Math.pow(rng(), 2.2) * 0.52;
    colors[i * 3] = col[0] * bright;
    colors[i * 3 + 1] = col[1] * bright;
    colors[i * 3 + 2] = col[2] * bright;

    sizes[i] = 1.2 + Math.pow(rng(), 3.4) * 5.8;
    phases[i] = rng() * TAU;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

  const mat = createStarfieldMaterial();
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  scene.add(points);
  return { points, geo, mat };
}

function createSolarProminences(sunRadius) {
  const group = new THREE.Group();
  const rng = mulberry32(9907);
  const promMat = new THREE.MeshBasicMaterial({
    color: 0xff8c2b,
    transparent: true,
    opacity: 0.58,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  for (let i = 0; i < 6; i++) {
    const lon = (i / 6) * TAU + rng() * 0.5;
    const lat = (rng() - 0.5) * 0.95;
    const span = 0.24 + rng() * 0.16;
    const archH = sunRadius * (1.28 + rng() * 0.24);

    const p0 = new THREE.Vector3(
      Math.cos(lon - span) * Math.cos(lat) * sunRadius * 0.96,
      Math.sin(lat) * sunRadius * 0.96,
      Math.sin(lon - span) * Math.cos(lat) * sunRadius * 0.96
    );
    const p3 = new THREE.Vector3(
      Math.cos(lon + span) * Math.cos(lat + 0.08) * sunRadius * 0.96,
      Math.sin(lat + 0.08) * sunRadius * 0.96,
      Math.sin(lon + span) * Math.cos(lat + 0.08) * sunRadius * 0.96
    );
    const midDir = p0.clone().add(p3).normalize();
    const tilt = new THREE.Vector3((rng() - 0.5) * 0.35, 0.35 + rng() * 0.3, (rng() - 0.5) * 0.35);
    const p1 = p0.clone().lerp(midDir.clone().multiplyScalar(archH), 0.65).addScaledVector(tilt, 2.2);
    const p2 = p3.clone().lerp(midDir.clone().multiplyScalar(archH), 0.65).addScaledVector(tilt, 2.2);

    const curve = new THREE.CubicBezierCurve3(p0, p1, p2, p3);
    const tubeGeo = new THREE.TubeGeometry(curve, 24, 0.28 + rng() * 0.22, 6, false);
    const mesh = new THREE.Mesh(tubeGeo, promMat);
    group.add(mesh);
  }
  return { group, material: promMat };
}

function createGravityRingGroup(bodySize) {
  const group = new THREE.Group();
  const innerR = bodySize * 1.9 + 5.5;
  const outerR = bodySize * 3.8 + 16;

  const rings = [];
  const radii = [innerR, (innerR + outerR) * 0.5, outerR];
  for (let i = 0; i < radii.length; i++) {
    const r = radii[i];
    const pts = [];
    const segs = 72;
    for (let s = 0; s <= segs; s++) {
      const a = (s / segs) * TAU;
      pts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineDashedMaterial({
      color: i === 0 ? 0xff9f66 : 0xffd288,
      transparent: true,
      opacity: 0,
      dashSize: 2.0 + i * 0.8,
      gapSize: 1.4 + i * 0.6,
      depthWrite: false,
    });
    const line = new THREE.Line(geo, mat);
    line.computeLineDistances();
    group.add(line);
    rings.push({ line, mat, weight: 1.0 - i * 0.24 });
  }
  group.visible = false;
  return { group, rings, currentOpacity: 0 };
}

/**
 * Builds the entire 3D Solar System:
 * Nebula skybox, 3,600 spectral stars, animated boiling Sun + corona + 3D prominences,
 * all 16 textured planets/moons/comet with axial tilts, rings, atmospheres,
 * InstancedMesh main asteroid belt (760 rocks) & Saturn ring ice pebbles (540),
 * orbital lines, and proximity gravity-well rings.
 */
export function createSolarSystem(scene) {
  const root = new THREE.Group();
  root.name = 'SolarSystemRoot';
  scene.add(root);

  // 1. Deep-space procedural nebula sky sphere
  const skyGeo = new THREE.SphereGeometry(1650, 32, 24);
  const skyMat = new THREE.MeshBasicMaterial({
    map: getNebulaSkyTexture(),
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  root.add(skyMesh);

  // 2. Twinkling spectral starfield
  const starfield = createStarfield(root);

  // 3. Build every celestial body
  const bodyEntries = new Map();
  const orbitLines = [];
  const pendingTextureIds = [];
  let sunMat = null;
  let sunCoronaSprites = [];
  let sunProminences = null;
  let saturnRingMat = null;
  let saturnPebbles = null;

  for (const body of BODIES) {
    const bodyRoot = new THREE.Group();
    bodyRoot.name = `Body_${body.id}`;
    root.add(bodyRoot);

    const tiltGroup = new THREE.Group();
    tiltGroup.rotation.z = body.axialTilt || 0;
    bodyRoot.add(tiltGroup);

    const entry = {
      body,
      root: bodyRoot,
      tiltGroup,
      spinMesh: null,
      cloudMesh: null,
      gravityRings: null,
      hydrated: true,
      ringAdded: false,
      pos: { x: 0, y: 0, z: 0 },
    };

    if (body.id === 'sun') {
      sunMat = createSunMaterial();
      const sunGeo = new THREE.SphereGeometry(body.size, 64, 48);
      const sunMesh = new THREE.Mesh(sunGeo, sunMat);
      tiltGroup.add(sunMesh);
      entry.spinMesh = sunMesh;

      // Multi-layer volumetric corona sprites
      const innerCoronaTex = getRadialGlowTexture('sun_inner', [
        [0.0, 'rgba(255, 252, 232, 0.95)'],
        [0.24, 'rgba(255, 212, 118, 0.65)'],
        [0.58, 'rgba(255, 130, 36, 0.18)'],
        [1.0, 'rgba(255, 90, 16, 0.0)'],
      ]);
      const outerCoronaTex = getRadialGlowTexture('sun_outer', [
        [0.0, 'rgba(255, 198, 96, 0.42)'],
        [0.35, 'rgba(255, 132, 42, 0.16)'],
        [0.72, 'rgba(210, 74, 24, 0.04)'],
        [1.0, 'rgba(180, 40, 10, 0.0)'],
      ]);

      const layers = [
        { tex: innerCoronaTex, scale: body.size * 3.3, opacity: 0.82 },
        { tex: outerCoronaTex, scale: body.size * 5.6, opacity: 0.62 },
        { tex: outerCoronaTex, scale: body.size * 8.4, opacity: 0.32 },
      ];
      for (const l of layers) {
        const sMat = new THREE.SpriteMaterial({
          map: l.tex,
          transparent: true,
          opacity: l.opacity,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const sprite = new THREE.Sprite(sMat);
        sprite.scale.set(l.scale, l.scale, 1);
        bodyRoot.add(sprite);
        sunCoronaSprites.push({ sprite, baseScale: l.scale, baseOpacity: l.opacity });
      }

      // Chromosphere Fresnel rim shell
      const atmoGeo = new THREE.SphereGeometry(body.size * 1.07, 40, 28);
      const atmoMat = createAtmosphereMaterial(0xffaa3b, {
        intensity: 0.72,
        power: 2.6,
        sunAware: false,
      });
      bodyRoot.add(new THREE.Mesh(atmoGeo, atmoMat));

      // 3D Bezier magnetic prominence loops
      sunProminences = createSolarProminences(body.size);
      tiltGroup.add(sunProminences.group);
    } else if (body.id === 'earth') {
      const tex = getBodyTextures('earth');
      const geo = new THREE.SphereGeometry(body.size, 56, 40);
      const mat = createEarthMaterial(tex);
      const mesh = new THREE.Mesh(geo, mat);
      tiltGroup.add(mesh);
      entry.spinMesh = mesh;

      // Separate rotating semi-transparent cloud sphere
      const cloudGeo = new THREE.SphereGeometry(body.size * 1.022, 48, 36);
      const cloudMat = new THREE.MeshStandardMaterial({
        map: tex.cloudsMap,
        transparent: true,
        opacity: 0.84,
        roughness: 0.9,
        metalness: 0.0,
        depthWrite: false,
      });
      const cloudMesh = new THREE.Mesh(cloudGeo, cloudMat);
      tiltGroup.add(cloudMesh);
      entry.cloudMesh = cloudMesh;

      // Rayleigh blue atmospheric Fresnel shell
      const atmoGeo = new THREE.SphereGeometry(body.size * 1.075, 40, 28);
      const atmoMat = createAtmosphereMaterial(0x52b2ff, {
        intensity: 0.85,
        power: 3.1,
        sunAware: true,
      });
      bodyRoot.add(new THREE.Mesh(atmoGeo, atmoMat));
    } else if (body.id === 'comet') {
      const eager = EAGER_TEXTURE_BODIES.has(body.id);
      const tex = eager ? getBodyTextures('comet') : null;
      const rockGeo = createIrregularRockGeometry(body.size, 2, 8821, 0.32);
      const rockMat = new THREE.MeshStandardMaterial({
        color: eager ? 0xffffff : new THREE.Color(body.color || '#93c5fd'),
        map: tex?.map || null,
        bumpMap: tex?.bumpMap || null,
        bumpScale: 0.35,
        roughness: 0.88,
        metalness: 0.05,
        emissive: 0x16384d,
        emissiveIntensity: 0.35,
      });
      const mesh = new THREE.Mesh(rockGeo, rockMat);
      tiltGroup.add(mesh);
      entry.spinMesh = mesh;
      if (!eager) {
        entry.hydrated = false;
        pendingTextureIds.push(body.id);
      }

      // Glowing cyan-white coma halo
      const comaTex = getRadialGlowTexture('comet_coma', [
        [0.0, 'rgba(220, 250, 255, 0.95)'],
        [0.28, 'rgba(116, 224, 255, 0.58)'],
        [0.65, 'rgba(64, 165, 255, 0.14)'],
        [1.0, 'rgba(40, 120, 255, 0.0)'],
      ]);
      const comaSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: comaTex,
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      comaSprite.scale.set(body.size * 7.2, body.size * 7.2, 1);
      bodyRoot.add(comaSprite);
    } else {
      const eager = EAGER_TEXTURE_BODIES.has(body.id);
      const tex = eager ? getBodyTextures(body.id) : null;
      const segs = body.size >= 6 ? 56 : 36;
      const geo = new THREE.SphereGeometry(body.size, segs, Math.round(segs * 0.72));
      const mat = new THREE.MeshStandardMaterial({
        color: eager ? 0xffffff : new THREE.Color(body.color || '#cbd5e1'),
        map: tex?.map || null,
        bumpMap: tex?.bumpMap || null,
        bumpScale: body.id === 'mercury' || body.id === 'moon' || body.id === 'mars' ? 0.24 : 0.12,
        roughness: body.id === 'europa' ? 0.42 : body.size >= 6 ? 0.82 : 0.88,
        metalness: 0.04,
      });
      const mesh = new THREE.Mesh(geo, mat);
      tiltGroup.add(mesh);
      entry.spinMesh = mesh;
      if (!eager) {
        entry.hydrated = false;
        pendingTextureIds.push(body.id);
      }

      // Planetary & moon atmospheric Fresnel halos
      const atmoConfigs = {
        venus: { color: 0xffd076, intensity: 0.68, power: 2.7, scale: 1.075 },
        mars: { color: 0xf07d4c, intensity: 0.38, power: 3.5, scale: 1.06 },
        jupiter: { color: 0xf0c994, intensity: 0.36, power: 3.8, scale: 1.055 },
        saturn: { color: 0xf4dca4, intensity: 0.32, power: 3.9, scale: 1.055 },
        titan: { color: 0xffa63b, intensity: 0.94, power: 2.35, scale: 1.13 },
        enceladus: { color: 0xa2ecff, intensity: 0.58, power: 3.1, scale: 1.075 },
        uranus: { color: 0x8ef0f5, intensity: 0.56, power: 3.1, scale: 1.075 },
        neptune: { color: 0x4b8cff, intensity: 0.68, power: 3.0, scale: 1.08 },
      };
      const cfg = atmoConfigs[body.id];
      if (cfg) {
        const atmoGeo = new THREE.SphereGeometry(body.size * cfg.scale, 36, 26);
        const atmoMat = createAtmosphereMaterial(cfg.color, {
          intensity: cfg.intensity,
          power: cfg.power,
          sunAware: true,
        });
        bodyRoot.add(new THREE.Mesh(atmoGeo, atmoMat));
      }

      // Delicate Enceladus south-pole cryo-geyser mist plume
      if (body.id === 'enceladus') {
        const plumeTex = getRadialGlowTexture('enceladus_geyser', [
          [0.0, 'rgba(220, 248, 255, 0.85)'],
          [0.35, 'rgba(130, 224, 255, 0.38)'],
          [0.75, 'rgba(80, 185, 255, 0.08)'],
          [1.0, 'rgba(60, 160, 255, 0.0)'],
        ]);
        const geyser = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: plumeTex,
            transparent: true,
            opacity: 0.72,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        geyser.position.set(0, -body.size * 1.18, 0);
        geyser.scale.set(body.size * 2.2, body.size * 2.6, 1);
        tiltGroup.add(geyser);
      }

      // Saturn Rings (real planet-shadow shader + 540 InstancedMesh ring ice pebbles!)
      if (body.id === 'saturn' && tex?.ringMap) {
        const innerR = body.size * (body.ring?.inner || 1.32);
        const outerR = body.size * (body.ring?.outer || 2.38);
        const ringGeo = createRadialRingGeometry(innerR, outerR, 144);
        saturnRingMat = createSaturnRingMaterial(tex.ringMap, body.size);
        const ringMesh = new THREE.Mesh(ringGeo, saturnRingMat);
        tiltGroup.add(ringMesh);

        // Ring ice pebbles instanced mesh (delicate shimmering ice chunks)
        const pebbleGeo = new THREE.DodecahedronGeometry(0.11, 0);
        const pebbleMat = new THREE.MeshStandardMaterial({
          color: 0xf2ead9,
          roughness: 0.45,
          metalness: 0.14,
        });
        const pebbleMesh = new THREE.InstancedMesh(pebbleGeo, pebbleMat, SATURN_PEBBLE_COUNT);
        pebbleMesh.frustumCulled = false;
        const rng = mulberry32(6606);
        const pebbleData = [];
        for (let i = 0; i < SATURN_PEBBLE_COUNT; i++) {
          // Place mostly in B-ring & A-ring, skipping the Cassini Division!
          let frac = rng();
          if (frac > 0.54 && frac < 0.64) frac = rng() < 0.5 ? 0.38 + rng() * 0.14 : 0.66 + rng() * 0.24;
          const r = innerR + frac * (outerR - innerR);
          const angle = rng() * TAU;
          const speed = 0.08 + (1 - frac) * 0.12;
          const scale = 0.55 + rng() * 1.15;
          const yOff = (rng() - 0.5) * 0.26;
          pebbleData.push({ r, angle, speed, scale, yOff, rot: rng() * TAU });
        }
        tiltGroup.add(pebbleMesh);
        saturnPebbles = { mesh: pebbleMesh, data: pebbleData };
      }

      // Uranus thin tilted rings (inherits 98 deg tilt automatically from tiltGroup!)
      if (body.id === 'uranus' && tex?.ringMap) {
        const innerR = body.size * (body.ring?.inner || 1.45);
        const outerR = body.size * (body.ring?.outer || 1.9);
        const ringGeo = createRadialRingGeometry(innerR, outerR, 96);
        const ringMat = new THREE.MeshBasicMaterial({
          map: tex.ringMap,
          transparent: true,
          opacity: 0.62,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        tiltGroup.add(new THREE.Mesh(ringGeo, ringMat));
        entry.ringAdded = true;
      }
    }

    // Softened gravity-well rings for major bodies
    if (body.category === 'planet' || body.id === 'sun') {
      const gRings = createGravityRingGroup(body.size);
      bodyRoot.add(gRings.group);
      entry.gravityRings = gRings;
    }

    // Subtle glowing orbital path line
    if (body.id !== 'sun') {
      const pts3D = getOrbitPoints3D(body, body.id === 'comet' ? 180 : 144);
      if (pts3D.length > 2) {
        const vecs = pts3D.map((p) => new THREE.Vector3(p.x, p.y || 0, p.z));
        const oGeo = new THREE.BufferGeometry().setFromPoints(vecs);
        const oMat = new THREE.LineBasicMaterial({
          color: new THREE.Color(body.color || '#88a8d8'),
          transparent: true,
          opacity: body.parentId ? 0.22 : body.id === 'comet' ? 0.34 : 0.18,
          depthWrite: false,
        });
        const oLine = new THREE.Line(oGeo, oMat);
        if (body.parentId) {
          // Moon orbit will follow parent root group
          orbitLines.push({ line: oLine, parentId: body.parentId, baseOpacity: oMat.opacity });
        } else {
          root.add(oLine);
          orbitLines.push({ line: oLine, parentId: null, baseOpacity: oMat.opacity });
        }
      }
    }

    bodyEntries.set(body.id, entry);
  }

  // Attach moon orbit lines to their parent planets
  for (const item of orbitLines) {
    if (item.parentId) {
      const parentEntry = bodyEntries.get(item.parentId);
      if (parentEntry) parentEntry.root.add(item.line);
    }
  }

  // 4. Main Asteroid Belt (760 tumbling InstancedMesh rocks between Mars r=144 and Jupiter r=215)
  const beltRockGeo = createIrregularRockGeometry(0.68, 0, 4401, 0.35);
  const beltRockMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.95,
    metalness: 0.08,
  });
  const beltMesh = new THREE.InstancedMesh(beltRockGeo, beltRockMat, ASTEROID_BELT_COUNT);
  beltMesh.frustumCulled = false;
  const beltRng = mulberry32(4409);
  const beltData = [];
  const tmpColor = new THREE.Color();
  for (let i = 0; i < ASTEROID_BELT_COUNT; i++) {
    const r = 165 + beltRng() * 34;
    const angle = beltRng() * TAU;
    const y = (beltRng() - 0.5) * 11.5 * (1 - Math.abs(r - 182) / 24);
    const sx = 0.42 + Math.pow(beltRng(), 2.2) * 1.6;
    const sy = sx * (0.65 + beltRng() * 0.5);
    const sz = sx * (0.65 + beltRng() * 0.5);
    const orbitSpeed = 0.012 + (1 - (r - 165) / 34) * 0.014;
    const rotX = beltRng() * TAU;
    const rotY = beltRng() * TAU;
    const tumbleX = (beltRng() - 0.5) * 1.1;
    const tumbleY = (beltRng() - 0.5) * 1.1;
    beltData.push({ r, angle, y, sx, sy, sz, orbitSpeed, rotX, rotY, tumbleX, tumbleY });

    // Subtle dark carbonaceous/silicate asteroid tones (never distracting white popcorn)
    const tone = 0.28 + beltRng() * 0.26;
    const warmth = (beltRng() - 0.5) * 0.1;
    tmpColor.setRGB(tone + warmth, tone, tone - warmth * 0.8);
    beltMesh.setColorAt(i, tmpColor);
  }
  if (beltMesh.instanceColor) beltMesh.instanceColor.needsUpdate = true;
  root.add(beltMesh);

  // 5. Outer Icy Kuiper Belt (420 pale ice-blue rocks at r = 435..488 around Pluto's frontier)
  const kuiperGeo = createIrregularRockGeometry(0.84, 0, 11027, 0.34);
  const kuiperMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.52,
    metalness: 0.14,
    emissive: 0x102840,
    emissiveIntensity: 0.25,
  });
  const kuiperMesh = new THREE.InstancedMesh(kuiperGeo, kuiperMat, KUIPER_BELT_COUNT);
  kuiperMesh.frustumCulled = false;
  const kuiperRng = mulberry32(11083);
  const kuiperData = [];
  for (let i = 0; i < KUIPER_BELT_COUNT; i++) {
    const r = 434 + kuiperRng() * 54;
    const angle = kuiperRng() * TAU;
    const y = (kuiperRng() - 0.5) * 18.0;
    const sx = 0.55 + Math.pow(kuiperRng(), 1.9) * 2.1;
    const sy = sx * (0.62 + kuiperRng() * 0.52);
    const sz = sx * (0.62 + kuiperRng() * 0.52);
    const orbitSpeed = 0.004 + (1 - (r - 434) / 54) * 0.005;
    const rotX = kuiperRng() * TAU;
    const rotY = kuiperRng() * TAU;
    const tumbleX = (kuiperRng() - 0.5) * 0.7;
    const tumbleY = (kuiperRng() - 0.5) * 0.7;
    kuiperData.push({ r, angle, y, sx, sy, sz, orbitSpeed, rotX, rotY, tumbleX, tumbleY });

    // Frosted icy pale cyan-blue / silver-lavender Kuiper tones
    const iceBright = 0.58 + kuiperRng() * 0.36;
    tmpColor.setRGB(iceBright * 0.78, iceBright * 0.9, Math.min(1, iceBright * 1.04));
    kuiperMesh.setColorAt(i, tmpColor);
  }
  if (kuiperMesh.instanceColor) kuiperMesh.instanceColor.needsUpdate = true;
  root.add(kuiperMesh);

  function hydrateBody(id) {
    const entry = bodyEntries.get(id);
    if (!entry || entry.hydrated) return;
    entry.hydrated = true;

    const pendingIdx = pendingTextureIds.indexOf(id);
    if (pendingIdx >= 0) pendingTextureIds.splice(pendingIdx, 1);

    const tex = getBodyTextures(id);
    if (entry.spinMesh && entry.spinMesh.material) {
      const mat = entry.spinMesh.material;
      mat.color.setHex(0xffffff);
      mat.map = tex.map || null;
      mat.bumpMap = tex.bumpMap || null;
      mat.needsUpdate = true;
    }

    if (id === 'uranus' && tex.ringMap && !entry.ringAdded) {
      const innerR = entry.body.size * (entry.body.ring?.inner || 1.45);
      const outerR = entry.body.size * (entry.body.ring?.outer || 1.9);
      const ringGeo = createRadialRingGeometry(innerR, outerR, 96);
      const ringMat = new THREE.MeshBasicMaterial({
        map: tex.ringMap,
        transparent: true,
        opacity: 0.62,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      entry.tiltGroup.add(new THREE.Mesh(ringGeo, ringMat));
      entry.ringAdded = true;
    }
  }

  function ensureBodyTextures(idsOrId) {
    if (!idsOrId) return;
    if (Array.isArray(idsOrId)) {
      for (const id of idsOrId) hydrateBody(id);
    } else {
      hydrateBody(idsOrId);
    }
  }

  const dummy = new THREE.Object3D();
  let animTime = 0;
  let lastSimTime = null;
  let initializedInstances = false;
  let lastSaturnPebbleUpdate = -Infinity;
  let lastBeltUpdate = -Infinity;
  let lastKuiperUpdate = -Infinity;
  let lastTextureUpdate = -Infinity;
  let lastOrbitOpacity = 1;

  function update(
    simTimeSec,
    dt = 0.016,
    bodiesSnapshot = null,
    gravityInfo = null,
    reducedMotion = false,
    standardQuality = false,
    cameraPos = null
  ) {
    animTime += dt;
    const jumped = lastSimTime === null || Math.abs(simTimeSec - lastSimTime) > 8;
    lastSimTime = simTimeSec;

    // Fill in distant bodies while browsing. Flight loads only its featured bodies.
    if (!bodiesSnapshot && pendingTextureIds.length && !jumped && animTime - lastTextureUpdate >= 0.12) {
      lastTextureUpdate = animTime;
      hydrateBody(pendingTextureIds.shift());
    }

    const orbitOpacity = bodiesSnapshot ? 0.44 : 1;
    if (orbitOpacity !== lastOrbitOpacity) {
      lastOrbitOpacity = orbitOpacity;
      for (const { line, baseOpacity } of orbitLines) line.material.opacity = baseOpacity * orbitOpacity;
    }

    // Update shaders time
    if (sunMat) sunMat.uniforms.uTime.value = animTime;
    starfield.mat.uniforms.uTime.value = animTime;
    starfield.mat.uniforms.uReducedMotion.value = reducedMotion ? 1 : 0;

    // Pulse solar corona & slowly rotate prominences
    for (let i = 0; i < sunCoronaSprites.length; i++) {
      const c = sunCoronaSprites[i];
      const pulse = reducedMotion ? 1.0 : 1.0 + Math.sin(animTime * (1.2 + i * 0.4) + i) * 0.035;
      c.sprite.scale.set(c.baseScale * pulse, c.baseScale * pulse, 1);
    }
    if (sunProminences) {
      sunProminences.group.rotation.y = animTime * 0.06;
    }

    // Build quick lookup from snapshot if provided
    let snapMap = null;
    if (Array.isArray(bodiesSnapshot)) {
      snapMap = new Map(bodiesSnapshot.map((b) => [b.id, b]));
    } else if (bodiesSnapshot instanceof Map) {
      snapMap = bodiesSnapshot;
    }

    // Update every planet, moon, and comet
    for (const [id, entry] of bodyEntries) {
      const snap = snapMap ? snapMap.get(id) : null;
      const pos = snap
        ? { x: snap.x, y: snap.y || 0, z: snap.z }
        : getBodyPosition3D(entry.body, simTimeSec, BODIES_BY_ID);
      entry.pos = pos;
      entry.root.position.set(pos.x, pos.y || 0, pos.z);

      if (entry.spinMesh) {
        if (jumped && (id === 'jupiter' || id === 'pluto' || id === 'neptune')) {
          const sunAngle = Math.atan2(-pos.z, -pos.x);
          const targetWorldAngle = sunAngle + 0.34;
          if (id === 'jupiter') {
            // Great Red Spot at u=0.36 -> local angle 0.8796 rad
            entry.spinMesh.rotation.y = 0.8796 - targetWorldAngle;
          } else if (id === 'pluto') {
            // Tombaugh Regio heart at u=0.50 with axialTilt=2.138 -> orient sunlit & facing briefing camera
            entry.spinMesh.rotation.y = Math.PI + targetWorldAngle;
          } else if (id === 'neptune') {
            // Great Dark Spot at u=0.42 -> local angle 0.5026 rad
            entry.spinMesh.rotation.y = 0.5026 - targetWorldAngle;
          }
        } else {
          const spinMul = id === 'jupiter' || id === 'pluto' ? 0.35 : 1.0;
          entry.spinMesh.rotation.y += (entry.body.spinSpeed || 0.15) * spinMul * dt;
        }
      }
      if (entry.cloudMesh) {
        // Clouds super-rotate slightly faster than Earth's surface
        entry.cloudMesh.rotation.y += ((entry.body.spinSpeed || 0.26) * 1.28) * dt;
      }

      if (id === 'saturn' && saturnRingMat) {
        saturnRingMat.uniforms.uPlanetCenter.value.set(pos.x, pos.y || 0, pos.z);
      }

      // Fade gravity-well rings when spacecraft approaches this body
      if (entry.gravityRings) {
        const isNearest = gravityInfo && gravityInfo.id === id;
        const targetOpacity = isNearest ? clamp((gravityInfo.strength || 0) * 0.85, 0, 0.78) : 0;
        entry.gravityRings.currentOpacity = damp(entry.gravityRings.currentOpacity, targetOpacity, 6.5, dt);
        const cur = entry.gravityRings.currentOpacity;
        entry.gravityRings.group.visible = cur > 0.015;
        if (entry.gravityRings.group.visible) {
          entry.gravityRings.group.rotation.y += dt * 0.22;
          for (const r of entry.gravityRings.rings) {
            r.mat.opacity = cur * r.weight;
          }
        }
      }
    }

    const forceInstances = !initializedInstances || jumped;
    initializedInstances = true;
    const camR = cameraPos ? Math.hypot(cameraPos.x, cameraPos.z) : 0;

    // Update InstancedMesh Saturn ring ice pebbles (only when near Saturn or jumped)
    if (saturnPebbles) {
      const satPos = bodyEntries.get('saturn')?.pos;
      const satDist = cameraPos && satPos
        ? Math.hypot(cameraPos.x - satPos.x, (cameraPos.y || 0) - (satPos.y || 0), cameraPos.z - satPos.z)
        : 0;
      const pebbleInterval = standardQuality ? 1 / 30 : 0;
      if (forceInstances || ((!cameraPos || satDist < 220) && animTime - lastSaturnPebbleUpdate >= pebbleInterval - 0.001)) {
        lastSaturnPebbleUpdate = animTime;
        const { mesh, data } = saturnPebbles;
        for (let i = 0; i < data.length; i++) {
          const p = data[i];
          const a = p.angle + animTime * p.speed;
          dummy.position.set(Math.cos(a) * p.r, p.yOff, Math.sin(a) * p.r);
          dummy.rotation.set(p.rot + animTime * 0.4, a, p.rot * 0.7);
          dummy.scale.setScalar(p.scale);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
        }
        mesh.instanceMatrix.needsUpdate = true;
      }
    }

    // Update InstancedMesh Main Asteroid Belt (30 Hz near belt, 10 Hz when far)
    const beltInterval = cameraPos && (camR < 95 || camR > 290) ? 1 / 10 : 1 / 30;
    if (forceInstances || animTime - lastBeltUpdate >= beltInterval - 0.001) {
      lastBeltUpdate = animTime;
      for (let i = 0; i < beltData.length; i++) {
        const a = beltData[i];
        const ang = a.angle + simTimeSec * a.orbitSpeed * 0.28;
        dummy.position.set(Math.cos(ang) * a.r, a.y, Math.sin(ang) * a.r);
        dummy.rotation.set(a.rotX + animTime * a.tumbleX, a.rotY + animTime * a.tumbleY, 0);
        dummy.scale.set(a.sx, a.sy, a.sz);
        dummy.updateMatrix();
        beltMesh.setMatrixAt(i, dummy.matrix);
      }
      beltMesh.instanceMatrix.needsUpdate = true;
    }

    // Update InstancedMesh Outer Icy Kuiper Belt (only when outer frontier is in range or jumped)
    const kuiperInterval = standardQuality ? 1 / 15 : 1 / 20;
    if (forceInstances || ((!cameraPos || camR > 250) && animTime - lastKuiperUpdate >= kuiperInterval - 0.001)) {
      lastKuiperUpdate = animTime;
      for (let i = 0; i < kuiperData.length; i++) {
        const k = kuiperData[i];
        const ang = k.angle + simTimeSec * k.orbitSpeed * 0.25;
        dummy.position.set(Math.cos(ang) * k.r, k.y, Math.sin(ang) * k.r);
        dummy.rotation.set(k.rotX + animTime * k.tumbleX, k.rotY + animTime * k.tumbleY, 0);
        dummy.scale.set(k.sx, k.sy, k.sz);
        dummy.updateMatrix();
        kuiperMesh.setMatrixAt(i, dummy.matrix);
      }
      kuiperMesh.instanceMatrix.needsUpdate = true;
    }
  }

  function getBodyPosition(id) {
    const entry = bodyEntries.get(id);
    return entry ? entry.pos : { x: 0, y: 0, z: 0 };
  }

  function getBodySize(id) {
    const entry = bodyEntries.get(id);
    return entry ? entry.body.size : 4;
  }

  function setPixelRatio(dpr) {
    starfield.mat.uniforms.uPixelRatio.value = dpr;
  }

  function dispose() {
    scene.remove(root);
    root.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
  }

  return {
    root,
    update,
    ensureBodyTextures,
    getBodyPosition,
    getBodySize,
    setPixelRatio,
    dispose,
  };
}

// =========================================================================
// Mission Interactive 3D Props Manager (Objectives, Stardust, Probe, Hazards)
// =========================================================================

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

    // 4 docking beacon pillars around perimeter
    const pillarGeo = new THREE.CylinderGeometry(0.16, 0.22, 2.2, 8);
    const pillarMat = new THREE.MeshBasicMaterial({ color: 0x86efac });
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
    const torusGeo = new THREE.TorusGeometry(r, 0.42, 14, 48);
    const torusMat = new THREE.MeshStandardMaterial({
      color: isBoost ? 0xffd27a : 0x6ce5ff,
      emissive: isBoost ? 0xff9f2e : 0x2ec4ff,
      emissiveIntensity: 1.2,
      metalness: 0.6,
      roughness: 0.2,
    });
    const torus = new THREE.Mesh(torusGeo, torusMat);
    group.add(torus);

    const innerTorusGeo = new THREE.TorusGeometry(r * 0.78, 0.14, 10, 40);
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

    // Base XZ locator ring + subtle vertical holographic light pillar
    const baseGeo = new THREE.RingGeometry(r * 1.12, r * 1.28, 48);
    baseGeo.rotateX(-Math.PI / 2);
    const baseMat = new THREE.MeshBasicMaterial({
      color: isBoost ? 0xffd27a : 0x6ce5ff,
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    group.add(new THREE.Mesh(baseGeo, baseMat));

    const gateBeamGeo = new THREE.CylinderGeometry(0.18, 0.9, 15, 12, 1, true);
    const gateBeamMat = new THREE.MeshBasicMaterial({
      color: isBoost ? 0xffd27a : 0x6ce5ff,
      transparent: true,
      opacity: 0.14,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const gateBeam = new THREE.Mesh(gateBeamGeo, gateBeamMat);
    gateBeam.position.y = 7.5;
    group.add(gateBeam);

    let exitMark;
    if (isBoost) {
      const length = obj.radius * 1.7;
      const material = new THREE.MeshBasicMaterial({ color: 0xffd27a });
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
      // Sleek multi-spire crystalline cluster (refined proportions, never blocky)
      const crystalMat = new THREE.MeshStandardMaterial({
        color: 0xbef5ff,
        emissive: 0x38bdf8,
        emissiveIntensity: 1.15,
        roughness: 0.12,
        metalness: 0.28,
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

    const haloGeo = new THREE.TorusGeometry(1.55, 0.065, 8, 32);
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
    // Default holographic orbital beacon / relay / scan target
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

    const ring1Geo = new THREE.TorusGeometry(2.3, 0.12, 10, 36);
    const ring1Mat = new THREE.MeshBasicMaterial({
      color: 0x6ce5ff,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
    });
    const ring1 = new THREE.Mesh(ring1Geo, ring1Mat);
    ring1.position.y = 1.1;
    group.add(ring1);

    const ring2Geo = new THREE.TorusGeometry(3.1, 0.08, 8, 36);
    const ring2Mat = new THREE.MeshBasicMaterial({
      color: 0xffd288,
      transparent: true,
      opacity: 0.58,
      blending: THREE.AdditiveBlending,
    });
    const ring2 = new THREE.Mesh(ring2Geo, ring2Mat);
    ring2.position.y = 1.1;
    group.add(ring2);

    // Flat XZ scan radius indicator ring (brightens when ship enters range)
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

    // Subtle vertical holographic light pillar for instant 3D spatial clarity
    const beamGeo = new THREE.CylinderGeometry(0.14, 0.62, 16, 12, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0x6ce5ff,
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.y = 8.0;
    group.add(beam);

    // 4 rotating holographic lock brackets that tighten inward when ship enters scan range!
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

  // Satellite craft assembly
  const craft = new THREE.Group();
  const bus = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.85, 1.2, 8), goldFoil);
  craft.add(bus);

  // High-gain parabolic dish
  const dishGeo = new THREE.SphereGeometry(1.05, 16, 10, 0, TAU, 0, Math.PI * 0.42);
  const dish = new THREE.Mesh(dishGeo, dishMat);
  dish.position.y = 0.85;
  dish.rotation.x = Math.PI;
  craft.add(dish);

  // Twin solar array wings
  const wingGeo = new THREE.BoxGeometry(3.2, 0.08, 0.85);
  const leftWing = new THREE.Mesh(wingGeo, solarMat);
  leftWing.position.set(-2.2, 0, 0);
  const rightWing = new THREE.Mesh(wingGeo, solarMat);
  rightWing.position.set(2.2, 0, 0);
  craft.add(leftWing, rightWing);

  // Magnetometer boom
  const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.8, 6), goldFoil);
  boom.rotation.z = Math.PI / 3;
  boom.position.set(0.8, -0.8, 0);
  craft.add(boom);

  craft.scale.setScalar(0.72);
  craft.position.y = 1.25;
  group.add(craft);

  // Dual pulsing violet-gold relic signal rings (crisp fine silhouette)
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

  // Wide medium-range periodic violet-gold sonar ripple so explorers detect the relic from afar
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

    const coneGeo = new THREE.ConeGeometry(r * 0.55, r * 1.4, 18, 1, true);
    const coneMat = new THREE.MeshBasicMaterial({
      color: 0xff7b24,
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.y = r * 0.65;
    group.add(cone);
    meta.refs = { disc, discMat, cone, coneMat };
  } else if (type === 'solar_flare') {
    const minR = h.minR || 20;
    const maxR = h.maxR || 125;
    const halfW = h.arcHalfWidth || 0.34;
    const flareRoot = new THREE.Group();

    // Outer telegraph boundary wedge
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

    // Smooth radial charge-up fill wedge (expands radially from minR -> maxR during warning)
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
  } else if (type === 'wind') {
    const r = h.radius || 22;
    const zoneGeo = new THREE.RingGeometry(r * 0.9, r, 48);
    zoneGeo.rotateX(-Math.PI / 2);
    const zoneMat = new THREE.MeshBasicMaterial({
      color: 0x6ce5ff,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    group.add(new THREE.Mesh(zoneGeo, zoneMat));

    // Animated directional chevron flow arrows aligned with wind vector (forceX, forceZ)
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
    // rock / asteroid / ice_shard
    const isIce = type === 'ice_shard';
    const r = h.radius || 2.6;
    const seed = (h.id || '').split('').reduce((acc, c) => acc + c.charCodeAt(0) * 17, 131);
    const rockGeo = isIce
      ? createIrregularRockGeometry(r * 0.72, 1, seed + 19, 0.38)
      : createIrregularRockGeometry(r * 0.9, 1, seed, 0.3);
    const rockMat = new THREE.MeshStandardMaterial({
      color: isIce ? 0xc2f0ff : 0x8f6b5a,
      emissive: isIce ? 0x247aa8 : 0x5c1c12,
      emissiveIntensity: isIce ? 0.5 : 0.42,
      roughness: isIce ? 0.18 : 0.85,
      metalness: isIce ? 0.22 : 0.15,
    });
    const rock = new THREE.Mesh(rockGeo, rockMat);
    if (isIce) {
      rock.scale.set(1.25, 0.78, 0.82);
    }
    group.add(rock);

    // Subtle danger halo ring on XZ plane for crisp spatial readability
    const dangerRingGeo = new THREE.RingGeometry(r * 1.05, r * 1.18, 28);
    dangerRingGeo.rotateX(-Math.PI / 2);
    const dangerRingMat = new THREE.MeshBasicMaterial({
      color: isIce ? 0x7dd3fc : 0xff6b5c,
      transparent: true,
      opacity: 0.3,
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

  // InstancedMesh for all glowing stardust diamond crystals (sleek jewel scale)
  const dustGeo = new THREE.OctahedronGeometry(0.54, 0);
  const dustMat = new THREE.MeshStandardMaterial({
    color: 0xffe49e,
    emissive: 0xffbe42,
    emissiveIntensity: 1.3,
    roughness: 0.14,
    metalness: 0.38,
  });
  const dustInstanced = new THREE.InstancedMesh(dustGeo, dustMat, MAX_STARDUST_INSTANCES);
  dustInstanced.count = 0;
  dustInstanced.frustumCulled = false;
  root.add(dustInstanced);

  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();
  let elapsed = 0;

  function sync(session, dt = 0.016, vfx = null, reducedMotion = false, primaryTargetId = null) {
    if (!reducedMotion) elapsed += dt;
    if (!session) {
      root.visible = false;
      return;
    }
    root.visible = true;

    // 1. Sync phase objectives
    const objs = session.objectives || [];
    const activeObjIds = new Set();
    for (const obj of objs) {
      if (obj.kind === 'collect_stardust') continue; // Represented by stardust crystals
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
      entry.group.visible = true;
      entry.group.position.set(obj.x, obj.y || 0, obj.z);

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
        if (obj.locked) {
          torusMat.color.setHex(0x64748b);
          torusMat.emissiveIntensity = 0.18;
          discMat.opacity = 0.04;
          if (gateBeamMat) gateBeamMat.opacity = 0.03;
        } else {
          torusMat.color.setHex(isBoost ? 0xffd27a : 0x6ce5ff);
          torusMat.emissiveIntensity = 1.25 * pulse;
          discMat.opacity = 0.22 * pulse;
          if (gateBeamMat) gateBeamMat.opacity = 0.15 * pulse;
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
        if (beamMat) {
          beamMat.opacity = obj.inRange ? 0.16 : primary ? 0.10 : 0.035;
          beamMat.color.setHex(obj.inRange ? 0xffd288 : 0x6ce5ff);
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

    // 2. Sync Stardust Crystals (single InstancedMesh)
    const dustList = session.stardust || [];
    const ship = session.ship;
    let visibleDust = 0;
    for (let i = 0; i < dustList.length && visibleDust < MAX_STARDUST_INSTANCES; i++) {
      const d = dustList[i];
      if (d.collected) continue;
      const bob = Math.sin(elapsed * 3.8 + i * 0.9) * 0.35;
      const scale = d.magnetized ? 1.28 : 0.95 + 0.12 * Math.sin(elapsed * 5 + i);
      dummy.position.set(d.x, 0.55 + bob, d.z);
      dummy.rotation.set(elapsed * 1.1 + i, elapsed * 2.4 + i * 0.7, 0);
      dummy.scale.set(scale * 0.82, scale * 1.25, scale * 0.82);
      dummy.updateMatrix();
      dustInstanced.setMatrixAt(visibleDust, dummy.matrix);
      tmpColor.setHex(i % 2 === 0 ? 0xffd678 : 0x72ebff);
      dustInstanced.setColorAt(visibleDust, tmpColor);
      visibleDust++;

      if (d.magnetized && vfx && ship && Math.random() < 0.35) {
        vfx.emitMagnetTrail(d.x, d.z, ship.x, ship.z);
      }
    }
    dustInstanced.count = visibleDust;
    if (visibleDust > 0) {
      dustInstanced.instanceMatrix.needsUpdate = true;
      if (dustInstanced.instanceColor) dustInstanced.instanceColor.needsUpdate = true;
    }

    // 3. Sync Hidden Historical Probe Relic
    const probe = session.probe;
    if (probe?.visible && !probe.found) {
      if (!probeMesh) {
        probeMesh = buildProbeMesh();
        root.add(probeMesh.group);
      }
      probeMesh.group.visible = true;
      probeMesh.group.position.set(probe.x, probe.y || 0, probe.z);
      probeMesh.craft.rotation.y = elapsed * 0.55;
      probeMesh.craft.rotation.z = Math.sin(elapsed * 1.4) * 0.12;
      probeMesh.craft.position.y = 1.35 + Math.sin(elapsed * 2.4) * 0.25;

      const p1 = (elapsed * 0.9) % 1;
      const p2 = (elapsed * 0.9 + 0.5) % 1;
      probeMesh.ring1.scale.setScalar(0.8 + p1 * 1.6);
      probeMesh.ring1Mat.opacity = (1 - p1) * (probe.inRange ? 0.95 : 0.65);
      probeMesh.ring2.scale.setScalar(0.75 + p2 * 1.5);
      probeMesh.ring2Mat.opacity = (1 - p2) * (probe.inRange ? 0.85 : 0.45);

      // Gentle medium-range violet-gold sonar ripple (visible from afar every ~2.8s)
      const sonarPhase = (elapsed / 2.8) % 1;
      const sonarEase = 1 - Math.pow(1 - sonarPhase, 2.2);
      probeMesh.sonarRing.scale.setScalar(2.6 + sonarEase * 17.5);
      probeMesh.sonarMat.opacity = Math.pow(1 - sonarPhase, 1.8) * (probe.inRange ? 0.65 : 0.36);
    } else if (probeMesh) {
      probeMesh.group.visible = false;
    }

    // 4. Sync Hazards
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
      entry.group.position.set(h.x, h.y || 0, h.z);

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
          ringMat.opacity = 0.32 + 0.30 * h.warningProgress;
        } else {
          ring.visible = false;
        }
      } else if (h.type === 'plume') {
        const { discMat, cone, coneMat } = entry.refs;
        if (h.active) {
          entry.group.visible = true;
          discMat.color.setHex(0xff6b24);
          discMat.opacity = 0.65;
          cone.visible = true;
          cone.rotation.y = elapsed * 2.5;
          cone.scale.set(1, 0.9 + 0.2 * Math.sin(elapsed * 14), 1);
          coneMat.opacity = 0.58;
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
          // Smooth radial charge-up fill from minR -> maxR before eruption
          const wp = clamp(h.warningProgress || 0, 0, 1);
          chargeWedge.visible = true;
          chargeWedge.scale.setScalar(minR + (maxR - minR) * wp);
          chargeMat.color.setHex(0xffd270);
          chargeMat.opacity = 0.16 + wp * 0.32;
        } else {
          flareRoot.visible = false;
        }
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
  }

  function dispose() {
    clear();
    scene.remove(root);
    dustGeo.dispose();
    dustMat.dispose();
  }

  return {
    sync,
    clear,
    dispose,
  };
}

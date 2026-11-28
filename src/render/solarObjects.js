import * as THREE from 'three';
import { TAU, clamp, damp, mulberry32 } from '../core/math.js';
import { BODIES, BODIES_BY_ID } from '../core/codexData.js';
import { getBodyPosition3D, getOrbitPoints3D } from '../game/orbits.js';
import { getBodyTextures, getRadialGlowTexture } from './textures.js';
import {
  createSunMaterial,
  createProminenceMaterial,
  createEarthMaterial,
  createEarthCloudMaterial,
  createPlanetMaterial,
  createPlanetaryRingMaterial,
  createAtmosphereMaterial,
  createStarfieldMaterial,
} from './shaders.js';
import { createIrregularRockGeometry, createSessionPropsManager } from './sessionProps.js';

export { createSessionPropsManager };

const ASTEROID_BELT_COUNT = 760;
const KUIPER_BELT_COUNT = 420;
const SATURN_PEBBLE_COUNT = 540;
const EAGER_TEXTURE_BODIES = new Set(['earth', 'moon', 'saturn']);

function createGpuDebrisMaterial(materialParams) {
  const mat = new THREE.MeshStandardMaterial(materialParams);
  const uniforms = {
    uOrbitTime: { value: 0 },
    uAnimTime: { value: 0 },
  };
  mat.userData.debrisUniforms = uniforms;
  mat.customProgramCacheKey = () => 'solaris-gpu-debris-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uOrbitTime = uniforms.uOrbitTime;
    shader.uniforms.uAnimTime = uniforms.uAnimTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec4 aOrbit;
attribute vec4 aSpin;
attribute vec3 aScale;
uniform float uOrbitTime;
uniform float uAnimTime;
vec3 applyDebrisRot(vec3 v, float cx, float sx, float cy, float sy) {
  vec3 r1 = vec3(v.x, v.y * cx - v.z * sx, v.y * sx + v.z * cx);
  return vec3(r1.x * cy + r1.z * sy, r1.y, -r1.x * sy + r1.z * cy);
}`
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
float dOrbAng = aOrbit.y + uOrbitTime * aOrbit.w;
float dRx = aSpin.x + uAnimTime * aSpin.z;
float dRy = aSpin.y + uAnimTime * aSpin.w;
float dCx = cos(dRx);
float dSx = sin(dRx);
float dCy = cos(dRy);
float dSy = sin(dRy);
objectNormal = normalize(applyDebrisRot(objectNormal / max(aScale, vec3(0.001)), dCx, dSx, dCy, dSy));`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
transformed = applyDebrisRot(transformed * aScale, dCx, dSx, dCy, dSy) + vec3(cos(dOrbAng) * aOrbit.x, aOrbit.z, sin(dOrbAng) * aOrbit.x);`
      );
  };
  return mat;
}

function attachDebrisGpuAttributes(geo, count, orbitArray, spinArray, scaleArray) {
  geo.setAttribute('aOrbit', new THREE.InstancedBufferAttribute(orbitArray, 4));
  geo.setAttribute('aSpin', new THREE.InstancedBufferAttribute(spinArray, 4));
  geo.setAttribute('aScale', new THREE.InstancedBufferAttribute(scaleArray, 3));
  const identity = new THREE.Matrix4();
  return (mesh) => {
    for (let i = 0; i < count; i++) {
      mesh.setMatrixAt(i, identity);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
}

// Fill each ring in three passes so the performance-mode prefix still spans the full belt.
export function createDebrisOrbits(count, radii, heights, rng) {
  const tracks = radii.flatMap((r) => heights.map((y) => ({ r, y, phase: rng() * TAU })));
  const slots = Math.ceil(count / tracks.length);
  const spacing = TAU / slots;
  const orbits = [];
  for (let pass = 0; pass < 3; pass++) {
    for (let slot = pass; slot < slots; slot += 3) {
      for (const { r, y, phase } of tracks) {
        if (orbits.length === count) return orbits;
        orbits.push({ r, y, angle: phase + (slot + (rng() - 0.5) * 0.44) * spacing });
      }
    }
  }
  return orbits;
}

const PLANET_SHADER_CONFIGS = {
  mercury: { rimColor: 0xffd29a, rimIntensity: 0.18, rimPower: 3.6, bumpScale: 0.24, roughness: 0.9, specularStrength: 0.04 },
  venus: { rimColor: 0xffd47a, rimIntensity: 0.56, rimPower: 2.5, bumpScale: 0.1, roughness: 0.72, diffuseWrap: 0.22, terminatorStrength: 0.14 },
  mars: { rimColor: 0xf48454, rimIntensity: 0.36, rimPower: 3.2, bumpScale: 0.24, roughness: 0.88, terminatorStrength: 0.1 },
  ceres: { rimColor: 0xcbd5e1, rimIntensity: 0.16, rimPower: 3.8, bumpScale: 0.22, roughness: 0.9 },
  jupiter: { rimColor: 0xf5cc94, rimIntensity: 0.34, rimPower: 3.4, bumpScale: 0.12, roughness: 0.78, diffuseWrap: 0.16 },
  saturn: { rimColor: 0xf6e0ad, rimIntensity: 0.32, rimPower: 3.5, bumpScale: 0.08, roughness: 0.8, diffuseWrap: 0.16 },
  uranus: { rimColor: 0x8ef0f5, rimIntensity: 0.52, rimPower: 2.8, bumpScale: 0.06, roughness: 0.65, diffuseWrap: 0.18, specularStrength: 0.12 },
  neptune: { rimColor: 0x5294ff, rimIntensity: 0.64, rimPower: 2.7, bumpScale: 0.12, roughness: 0.62, diffuseWrap: 0.18, specularStrength: 0.14 },
  pluto: { rimColor: 0xdcc4a8, rimIntensity: 0.24, rimPower: 3.4, bumpScale: 0.18, roughness: 0.82, specularStrength: 0.1 },
  moon: { rimColor: 0xdbeafe, rimIntensity: 0.14, rimPower: 3.8, bumpScale: 0.24, roughness: 0.92, specularStrength: 0.03 },
  io: { rimColor: 0xffb84d, rimIntensity: 0.24, rimPower: 3.4, bumpScale: 0.16, roughness: 0.86 },
  europa: { rimColor: 0xbae6fd, rimIntensity: 0.36, rimPower: 3.1, bumpScale: 0.14, roughness: 0.28, specularStrength: 0.34 },
  ganymede: { rimColor: 0xd6d3d1, rimIntensity: 0.2, rimPower: 3.6, bumpScale: 0.16, roughness: 0.76, specularStrength: 0.1 },
  callisto: { rimColor: 0xbcb6aa, rimIntensity: 0.16, rimPower: 3.8, bumpScale: 0.18, roughness: 0.88 },
  enceladus: { rimColor: 0xa5f3fc, rimIntensity: 0.54, rimPower: 2.8, bumpScale: 0.14, roughness: 0.24, specularStrength: 0.38 },
  titan: { rimColor: 0xffa83e, rimIntensity: 0.78, rimPower: 2.35, bumpScale: 0.08, roughness: 0.74, diffuseWrap: 0.26, terminatorStrength: 0.18, isTitanHaze: true },
};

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

function createStarfield(scene) {
  const count = 5600;
  const rng = mulberry32(202601);
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);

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
    const dist = 940 + rng() * 540;
    positions[i * 3] = Math.cos(phi) * sinTheta * dist;
    positions[i * 3 + 1] = u * dist;
    positions[i * 3 + 2] = Math.sin(phi) * sinTheta * dist;

    const pick = rng();
    const specIdx =
      pick < 0.14 ? 0 : pick < 0.34 ? 1 : pick < 0.60 ? 2 : pick < 0.80 ? 3 : pick < 0.93 ? 4 : 5;
    const col = spectral[specIdx];
    const bright = 0.56 + Math.pow(rng(), 2.1) * 0.56;
    colors[i * 3] = col[0] * bright;
    colors[i * 3 + 1] = col[1] * bright;
    colors[i * 3 + 2] = col[2] * bright;

    sizes[i] = 1.1 + Math.pow(rng(), 3.6) * 6.4;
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
  const promMat = createProminenceMaterial();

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
    const tubeGeo = new THREE.TubeGeometry(curve, 24, 0.36 + rng() * 0.22, 8, false);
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

  // 1. Twinkling spectral starfield (Nebula skybox is baked once onto scene.background + PMREM IBL)
  const starfield = createStarfield(root);

  // 2. Build every celestial body
  const bodyEntries = new Map();
  const orbitLines = [];
  const pendingTextureIds = [];
  const priorityTextureIds = [];
  let sunMat = null;
  let sunCoronaSprites = [];
  let sunProminences = null;
  let saturnRingMat = null;
  let uranusRingMat = null;
  let saturnPebbles = null;
  let earthCloudMat = null;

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

      // Subtle anamorphic solar flare streak
      const flareTex = getRadialGlowTexture('sun_flare', [
        [0.0, 'rgba(255, 248, 224, 0.55)'],
        [0.35, 'rgba(255, 200, 118, 0.16)'],
        [1.0, 'rgba(255, 140, 40, 0.0)'],
      ]);
      const flareSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: flareTex,
          transparent: true,
          opacity: 0.42,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      flareSprite.scale.set(body.size * 10.5, body.size * 1.15, 1);
      bodyRoot.add(flareSprite);
      sunCoronaSprites.push({ sprite: flareSprite, baseScale: body.size * 10.5, baseScaleY: body.size * 1.15, baseOpacity: 0.42 });

      // Soft BackSide volumetric chromosphere halo (zero hard FrontSide shell!)
      const atmoGeo = new THREE.SphereGeometry(body.size * 1.18, 40, 28);
      const atmoMat = createAtmosphereMaterial(0xffaa3b, {
        intensity: 0.82,
        power: 2.3,
        sunAware: false,
        limbRatio: 0.53,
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

      // Separate rotating semi-transparent cloud sphere (sun-aware so night side city lights stay clear)
      const cloudGeo = new THREE.SphereGeometry(body.size * 1.022, 48, 36);
      const cloudMat = createEarthCloudMaterial(tex.cloudsMap);
      earthCloudMat = cloudMat;
      const cloudMesh = new THREE.Mesh(cloudGeo, cloudMat);
      cloudMesh.renderOrder = 1;
      tiltGroup.add(cloudMesh);
      entry.cloudMesh = cloudMesh;

      // Seamless BackSide Rayleigh blue atmospheric Fresnel glow halo
      const atmoGeo = new THREE.SphereGeometry(body.size * 1.18, 40, 28);
      const atmoMat = createAtmosphereMaterial(0x52b2ff, {
        intensity: 0.88,
        power: 2.6,
        sunAware: true,
        limbRatio: 0.53,
      });
      const atmoMesh = new THREE.Mesh(atmoGeo, atmoMat);
      atmoMesh.renderOrder = 2;
      bodyRoot.add(atmoMesh);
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
      const segs = body.size >= 6 ? 56 : 40;
      const geo = new THREE.SphereGeometry(body.size, segs, Math.round(segs * 0.72));
      const pCfg = PLANET_SHADER_CONFIGS[body.id] || {};
      const isSaturn = body.id === 'saturn';
      const satInner = isSaturn ? body.size * (body.ring?.inner || 1.32) : 1;
      const satOuter = isSaturn ? body.size * (body.ring?.outer || 2.38) : 2;
      const mat = createPlanetMaterial({
        map: tex?.map || null,
        bumpMap: tex?.bumpMap || null,
        fallbackColor: body.color || '#cbd5e1',
        bumpScale: pCfg.bumpScale ?? 0.14,
        roughness: pCfg.roughness ?? 0.84,
        specularStrength: pCfg.specularStrength ?? 0.08,
        diffuseWrap: pCfg.diffuseWrap ?? 0.08,
        rimColor: pCfg.rimColor ?? 0x67b8ff,
        rimPower: pCfg.rimPower ?? 3.2,
        rimIntensity: pCfg.rimIntensity ?? 0.28,
        terminatorStrength: pCfg.terminatorStrength ?? 0.08,
        hasRingShadow: isSaturn && Boolean(tex?.ringMap),
        ringMap: isSaturn ? tex?.ringMap : null,
        ringInner: satInner,
        ringOuter: satOuter,
        isTitanHaze: Boolean(pCfg.isTitanHaze),
      });
      if (isSaturn) {
        // Compute Saturn's world-space tilted ring plane normal
        const ringNormal = new THREE.Vector3(0, 1, 0).applyEuler(tiltGroup.rotation).normalize();
        mat.uniforms.uRingNormal.value.copy(ringNormal);
      }
      const texImg = tex?.bumpMap?.image || tex?.map?.image;
      if (mat.uniforms?.uTexelSize && texImg?.width && texImg?.height) {
        mat.uniforms.uTexelSize.value.set(1 / texImg.width, 1 / texImg.height);
      }
      const mesh = new THREE.Mesh(geo, mat);
      tiltGroup.add(mesh);
      entry.spinMesh = mesh;
      if (!eager) {
        entry.hydrated = false;
        pendingTextureIds.push(body.id);
      }

      // Seamless BackSide volumetric atmospheric halos (NO dark edge gap!)
      const atmoConfigs = {
        venus: { color: 0xffd076, intensity: 0.72, power: 2.35, scale: 1.19, limbRatio: 0.54 },
        mars: { color: 0xf07d4c, intensity: 0.42, power: 2.8, scale: 1.16, limbRatio: 0.5 },
        jupiter: { color: 0xf0c994, intensity: 0.36, power: 2.9, scale: 1.15, limbRatio: 0.49 },
        saturn: { color: 0xf4dca4, intensity: 0.32, power: 3.0, scale: 1.15, limbRatio: 0.49 },
        titan: { color: 0xffa63b, intensity: 0.92, power: 2.1, scale: 1.24, limbRatio: 0.59 },
        enceladus: { color: 0xa2ecff, intensity: 0.56, power: 2.6, scale: 1.17, limbRatio: 0.52 },
        uranus: { color: 0x8ef0f5, intensity: 0.54, power: 2.5, scale: 1.18, limbRatio: 0.53 },
        neptune: { color: 0x4b8cff, intensity: 0.68, power: 2.4, scale: 1.18, limbRatio: 0.53 },
      };
      const cfg = atmoConfigs[body.id];
      if (cfg) {
        const atmoGeo = new THREE.SphereGeometry(body.size * cfg.scale, 36, 26);
        const atmoMat = createAtmosphereMaterial(cfg.color, {
          intensity: cfg.intensity,
          power: cfg.power,
          sunAware: true,
          limbRatio: cfg.limbRatio,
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

      // Saturn Rings (real planet-shadow shader + 540 GPU-animated InstancedMesh ring ice pebbles!)
      if (body.id === 'saturn' && tex?.ringMap) {
        const innerR = body.size * (body.ring?.inner || 1.32);
        const outerR = body.size * (body.ring?.outer || 2.38);
        const ringGeo = createRadialRingGeometry(innerR, outerR, 144);
        saturnRingMat = createPlanetaryRingMaterial(tex.ringMap, body.size, {
          shadowTint: 0x101728,
          phaseBright: 1.08,
        });
        const ringMesh = new THREE.Mesh(ringGeo, saturnRingMat);
        ringMesh.renderOrder = 1;
        tiltGroup.add(ringMesh);

        const pebbleGeo = new THREE.DodecahedronGeometry(0.11, 0);
        const pebbleMat = createGpuDebrisMaterial({
          color: 0xf2ead9,
          roughness: 0.45,
          metalness: 0.14,
        });
        const rng = mulberry32(6606);
        const pebbleRadii = [0.05, 0.14, 0.23, 0.32, 0.41, 0.49, 0.69, 0.77, 0.86, 0.95]
          .map((fraction) => innerR + fraction * (outerR - innerR));
        const pebbleOrbit = new Float32Array(SATURN_PEBBLE_COUNT * 4);
        const pebbleSpin = new Float32Array(SATURN_PEBBLE_COUNT * 4);
        const pebbleScale = new Float32Array(SATURN_PEBBLE_COUNT * 3);
        const orbits = createDebrisOrbits(SATURN_PEBBLE_COUNT, pebbleRadii, [-0.25, 0.25], rng);
        for (let i = 0; i < orbits.length; i++) {
          const { r, y, angle } = orbits[i];
          const speed = 0.08 + ((outerR - r) / (outerR - innerR)) * 0.12;
          const scale = 0.55 + rng() * 1.15;
          const rot = rng() * TAU;
          pebbleOrbit[i * 4] = r;
          pebbleOrbit[i * 4 + 1] = angle;
          pebbleOrbit[i * 4 + 2] = y;
          pebbleOrbit[i * 4 + 3] = speed;
          pebbleSpin[i * 4] = rot;
          pebbleSpin[i * 4 + 1] = angle;
          pebbleSpin[i * 4 + 2] = 0.4;
          pebbleSpin[i * 4 + 3] = speed;
          pebbleScale[i * 3] = scale;
          pebbleScale[i * 3 + 1] = scale;
          pebbleScale[i * 3 + 2] = scale;
        }
        const initMatrices = attachDebrisGpuAttributes(pebbleGeo, SATURN_PEBBLE_COUNT, pebbleOrbit, pebbleSpin, pebbleScale);
        const pebbleMesh = new THREE.InstancedMesh(pebbleGeo, pebbleMat, SATURN_PEBBLE_COUNT);
        pebbleMesh.frustumCulled = false;
        initMatrices(pebbleMesh);
        tiltGroup.add(pebbleMesh);
        saturnPebbles = { mesh: pebbleMesh, mat: pebbleMat, totalCount: SATURN_PEBBLE_COUNT };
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

  // 4. Main asteroid belt (GPU-animated InstancedMesh)
  const beltRockGeo = createIrregularRockGeometry(0.68, 0, 4401, 0.35);
  const beltRockMat = createGpuDebrisMaterial({
    color: 0xffffff,
    roughness: 0.95,
    metalness: 0.08,
  });
  const beltRng = mulberry32(4409);
  const beltOrbits = createDebrisOrbits(ASTEROID_BELT_COUNT, [167, 174, 181, 188, 195], [-6, 0, 6], beltRng);
  const beltOrbitArr = new Float32Array(ASTEROID_BELT_COUNT * 4);
  const beltSpinArr = new Float32Array(ASTEROID_BELT_COUNT * 4);
  const beltScaleArr = new Float32Array(ASTEROID_BELT_COUNT * 3);
  const tmpColor = new THREE.Color();
  const beltColors = [];
  for (const [i, { r, y, angle }] of beltOrbits.entries()) {
    const sx = 0.42 + Math.pow(beltRng(), 2.2) * 1.6;
    const sy = sx * (0.65 + beltRng() * 0.5);
    const sz = sx * (0.65 + beltRng() * 0.5);
    const orbitSpeed = 0.012 + (1 - (r - 165) / 34) * 0.014;
    const rotX = beltRng() * TAU;
    const rotY = beltRng() * TAU;
    const tumbleX = (beltRng() - 0.5) * 1.1;
    const tumbleY = (beltRng() - 0.5) * 1.1;
    beltOrbitArr[i * 4] = r;
    beltOrbitArr[i * 4 + 1] = angle;
    beltOrbitArr[i * 4 + 2] = y;
    beltOrbitArr[i * 4 + 3] = orbitSpeed * 0.28;
    beltSpinArr[i * 4] = rotX;
    beltSpinArr[i * 4 + 1] = rotY;
    beltSpinArr[i * 4 + 2] = tumbleX;
    beltSpinArr[i * 4 + 3] = tumbleY;
    beltScaleArr[i * 3] = sx;
    beltScaleArr[i * 3 + 1] = sy;
    beltScaleArr[i * 3 + 2] = sz;

    // Subtle dark carbonaceous/silicate asteroid tones (never distracting white popcorn)
    const tone = 0.22 + beltRng() * 0.22;
    const warmth = (beltRng() - 0.5) * 0.08;
    beltColors.push([tone + warmth, tone, tone - warmth * 0.8]);
  }
  const initBeltMatrices = attachDebrisGpuAttributes(beltRockGeo, ASTEROID_BELT_COUNT, beltOrbitArr, beltSpinArr, beltScaleArr);
  const beltMesh = new THREE.InstancedMesh(beltRockGeo, beltRockMat, ASTEROID_BELT_COUNT);
  beltMesh.frustumCulled = false;
  initBeltMatrices(beltMesh);
  for (let i = 0; i < beltColors.length; i++) {
    tmpColor.setRGB(beltColors[i][0], beltColors[i][1], beltColors[i][2]);
    beltMesh.setColorAt(i, tmpColor);
  }
  if (beltMesh.instanceColor) beltMesh.instanceColor.needsUpdate = true;
  root.add(beltMesh);

  // 5. Outer Icy Kuiper Belt (420 GPU-animated pale ice-blue rocks at r = 435..488 around Pluto's frontier)
  const kuiperGeo = createIrregularRockGeometry(0.84, 0, 11027, 0.34);
  const kuiperMat = createGpuDebrisMaterial({
    color: 0xffffff,
    roughness: 0.52,
    metalness: 0.14,
    emissive: 0x102840,
    emissiveIntensity: 0.22,
  });
  const kuiperRng = mulberry32(11083);
  const kuiperOrbits = createDebrisOrbits(KUIPER_BELT_COUNT, [436, 446, 456, 466, 476, 486], [-9, 0, 9], kuiperRng);
  const kuiperOrbitArr = new Float32Array(KUIPER_BELT_COUNT * 4);
  const kuiperSpinArr = new Float32Array(KUIPER_BELT_COUNT * 4);
  const kuiperScaleArr = new Float32Array(KUIPER_BELT_COUNT * 3);
  const kuiperColors = [];
  for (const [i, { r, y, angle }] of kuiperOrbits.entries()) {
    const sx = 0.55 + Math.pow(kuiperRng(), 1.9) * 2.1;
    const sy = sx * (0.62 + kuiperRng() * 0.52);
    const sz = sx * (0.62 + kuiperRng() * 0.52);
    const orbitSpeed = 0.004 + (1 - (r - 434) / 54) * 0.005;
    const rotX = kuiperRng() * TAU;
    const rotY = kuiperRng() * TAU;
    const tumbleX = (kuiperRng() - 0.5) * 0.7;
    const tumbleY = (kuiperRng() - 0.5) * 0.7;
    kuiperOrbitArr[i * 4] = r;
    kuiperOrbitArr[i * 4 + 1] = angle;
    kuiperOrbitArr[i * 4 + 2] = y;
    kuiperOrbitArr[i * 4 + 3] = orbitSpeed * 0.25;
    kuiperSpinArr[i * 4] = rotX;
    kuiperSpinArr[i * 4 + 1] = rotY;
    kuiperSpinArr[i * 4 + 2] = tumbleX;
    kuiperSpinArr[i * 4 + 3] = tumbleY;
    kuiperScaleArr[i * 3] = sx;
    kuiperScaleArr[i * 3 + 1] = sy;
    kuiperScaleArr[i * 3 + 2] = sz;

    // Frosted icy pale cyan-blue / silver-lavender Kuiper tones
    const iceBright = 0.54 + kuiperRng() * 0.34;
    kuiperColors.push([iceBright * 0.78, iceBright * 0.9, Math.min(1, iceBright * 1.04)]);
  }
  const initKuiperMatrices = attachDebrisGpuAttributes(kuiperGeo, KUIPER_BELT_COUNT, kuiperOrbitArr, kuiperSpinArr, kuiperScaleArr);
  const kuiperMesh = new THREE.InstancedMesh(kuiperGeo, kuiperMat, KUIPER_BELT_COUNT);
  kuiperMesh.frustumCulled = false;
  initKuiperMatrices(kuiperMesh);
  for (let i = 0; i < kuiperColors.length; i++) {
    tmpColor.setRGB(kuiperColors[i][0], kuiperColors[i][1], kuiperColors[i][2]);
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
    const prioIdx = priorityTextureIds.indexOf(id);
    if (prioIdx >= 0) priorityTextureIds.splice(prioIdx, 1);

    const tex = getBodyTextures(id);
    if (entry.spinMesh && entry.spinMesh.material) {
      const mat = entry.spinMesh.material;
      if (mat.uniforms) {
        if (mat.uniforms.uMap) {
          mat.uniforms.uMap.value = tex.map || null;
          mat.uniforms.uHasMap.value = tex.map ? 1.0 : 0.0;
        }
        if (mat.uniforms.uBumpMap) {
          mat.uniforms.uBumpMap.value = tex.bumpMap || null;
          mat.uniforms.uHasBump.value = tex.bumpMap ? 1.0 : 0.0;
        }
        const texImg = tex.bumpMap?.image || tex.map?.image;
        if (mat.uniforms.uTexelSize && texImg?.width && texImg?.height) {
          mat.uniforms.uTexelSize.value.set(1 / texImg.width, 1 / texImg.height);
        }
      } else {
        mat.color.setHex(0xffffff);
        mat.map = tex.map || null;
        mat.bumpMap = tex.bumpMap || null;
        mat.needsUpdate = true;
      }
    }

    if (id === 'uranus' && tex.ringMap && !entry.ringAdded) {
      const innerR = entry.body.size * (entry.body.ring?.inner || 1.45);
      const outerR = entry.body.size * (entry.body.ring?.outer || 1.9);
      const ringGeo = createRadialRingGeometry(innerR, outerR, 112);
      uranusRingMat = createPlanetaryRingMaterial(tex.ringMap, entry.body.size, {
        shadowTint: 0x0b1626,
        phaseBright: 1.05,
        opacityScale: 0.72,
      });
      uranusRingMat.uniforms.uPlanetCenter.value.set(entry.pos.x, entry.pos.y || 0, entry.pos.z);
      entry.tiltGroup.add(new THREE.Mesh(ringGeo, uranusRingMat));
      entry.ringAdded = true;
    }
  }

  function ensureBodyTextures(idsOrId, { immediateFirstOnly = false } = {}) {
    if (!idsOrId) return;
    if (Array.isArray(idsOrId)) {
      if (immediateFirstOnly && idsOrId.length > 0) {
        hydrateBody(idsOrId[0]);
        for (let i = 1; i < idsOrId.length; i++) {
          const id = idsOrId[i];
          const entry = bodyEntries.get(id);
          if (entry && !entry.hydrated && !priorityTextureIds.includes(id)) {
            priorityTextureIds.push(id);
          }
        }
      } else {
        for (const id of idsOrId) hydrateBody(id);
      }
    } else {
      hydrateBody(idsOrId);
    }
  }

  let animTime = 0;
  let lastSimTime = null;
  let previousStandardQuality = null;
  let lastTextureUpdate = -Infinity;
  let lastOrbitOpacity = 1;
  const reusableSnapMap = new Map();

  function setPerformanceMode(standardQuality) {
    const std = Boolean(standardQuality);
    if (previousStandardQuality === std) return;
    previousStandardQuality = std;
    if (saturnPebbles) {
      saturnPebbles.mesh.count = std ? Math.ceil(saturnPebbles.totalCount / 3) : saturnPebbles.totalCount;
    }
    beltMesh.count = std ? Math.ceil(ASTEROID_BELT_COUNT / 3) : ASTEROID_BELT_COUNT;
    kuiperMesh.count = std ? Math.ceil(KUIPER_BELT_COUNT / 3) : KUIPER_BELT_COUNT;
  }

  function syncRingShipClearance(material, body, position, ship) {
    if (!material) return;
    const nearRing = Boolean(ship) &&
      Math.hypot(ship.x - position.x, (ship.y || 0) - (position.y || 0), ship.z - position.z)
        <= body.size * body.ring.outer + 6;
    material.uniforms.uClearAroundShip.value = nearRing;
    if (nearRing) material.uniforms.uShipPosition.value.set(ship.x, ship.y || 0, ship.z);
  }

  function update(
    simTimeSec,
    dt = 0.016,
    bodiesSnapshot = null,
    gravityInfo = null,
    reducedMotion = false,
    standardQuality = false,
    cameraPos = null,
    ship = null
  ) {
    animTime += dt;
    const jumped = lastSimTime === null || Math.abs(simTimeSec - lastSimTime) > 8;
    lastSimTime = simTimeSec;

    // Staggered texture hydration: always drain active cluster moons (even during live flight),
    // while deferring background solar bodies to non-flight frames in High mode.
    if (animTime - lastTextureUpdate >= 0.12) {
      if (priorityTextureIds.length) {
        lastTextureUpdate = animTime;
        hydrateBody(priorityTextureIds.shift());
      } else if (!bodiesSnapshot && !standardQuality && pendingTextureIds.length && !jumped) {
        lastTextureUpdate = animTime;
        hydrateBody(pendingTextureIds.shift());
      }
    }

    setPerformanceMode(standardQuality);

    const orbitOpacity = bodiesSnapshot ? 0.44 : 1;
    if (orbitOpacity !== lastOrbitOpacity) {
      lastOrbitOpacity = orbitOpacity;
      for (const { line, baseOpacity } of orbitLines) line.material.opacity = baseOpacity * orbitOpacity;
    }

    // Update shaders time & anchor distant starfield to camera so stars have uniform angular scale everywhere
    if (sunMat) sunMat.uniforms.uTime.value = animTime;
    if (sunProminences?.material?.uniforms) sunProminences.material.uniforms.uTime.value = animTime;
    starfield.mat.uniforms.uTime.value = animTime;
    starfield.mat.uniforms.uReducedMotion.value = reducedMotion ? 1 : 0;
    if (cameraPos && starfield.points) {
      starfield.points.position.copy(cameraPos);
    }

    // Pulse solar corona & slowly rotate prominences
    for (let i = 0; i < sunCoronaSprites.length; i++) {
      const c = sunCoronaSprites[i];
      const pulse = reducedMotion ? 1.0 : 1.0 + Math.sin(animTime * (1.2 + i * 0.4) + i) * 0.035;
      c.sprite.scale.set(c.baseScale * pulse, (c.baseScaleY || c.baseScale) * pulse, 1);
    }
    if (sunProminences) {
      sunProminences.group.rotation.y = animTime * 0.06;
    }

    // Build quick lookup from snapshot if provided (zero allocation)
    let snapMap = null;
    if (bodiesSnapshot instanceof Map) {
      snapMap = bodiesSnapshot;
    } else if (Array.isArray(bodiesSnapshot)) {
      reusableSnapMap.clear();
      for (let i = 0; i < bodiesSnapshot.length; i++) {
        reusableSnapMap.set(bodiesSnapshot[i].id, bodiesSnapshot[i]);
      }
      snapMap = reusableSnapMap;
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

      if (id === 'saturn') {
        if (saturnRingMat) {
          saturnRingMat.uniforms.uPlanetCenter.value.set(pos.x, pos.y || 0, pos.z);
          syncRingShipClearance(saturnRingMat, entry.body, pos, ship);
        }
        if (entry.spinMesh?.material?.uniforms?.uPlanetCenter) {
          entry.spinMesh.material.uniforms.uPlanetCenter.value.set(pos.x, pos.y || 0, pos.z);
        }
      } else if (id === 'uranus' && uranusRingMat) {
        uranusRingMat.uniforms.uPlanetCenter.value.set(pos.x, pos.y || 0, pos.z);
        syncRingShipClearance(uranusRingMat, entry.body, pos, ship);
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

    // Update GPU-driven InstancedMesh uniforms (0 CPU matrix work!)
    if (saturnPebbles) {
      const u = saturnPebbles.mat.userData.debrisUniforms;
      u.uOrbitTime.value = animTime;
      u.uAnimTime.value = animTime;
    }
    const beltU = beltRockMat.userData.debrisUniforms;
    beltU.uOrbitTime.value = simTimeSec;
    beltU.uAnimTime.value = animTime;

    const kuiperU = kuiperMat.userData.debrisUniforms;
    kuiperU.uOrbitTime.value = simTimeSec;
    kuiperU.uAnimTime.value = animTime;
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
    setPerformanceMode,
    ensureBodyTextures,
    getBodyPosition,
    getBodySize,
    setPixelRatio,
    dispose,
  };
}


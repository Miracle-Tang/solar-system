import * as THREE from 'three';
import { TAU, mulberry32 } from '../../core/math.js';
import { createIrregularRockGeometry } from '../constants.js';

export function createGpuDebrisMaterial(materialParams) {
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

/**
 * Reusable GPU-animated InstancedMesh debris belt factory (asteroid belt, Kuiper belt, Saturn pebbles).
 */
export function createGpuDebrisBelt({
  count,
  radii,
  heights,
  seed,
  geometry,
  materialParams,
  sampleInstance,
}) {
  const rng = mulberry32(seed);
  const mat = createGpuDebrisMaterial(materialParams);
  const orbits = createDebrisOrbits(count, radii, heights, rng);
  const orbitArr = new Float32Array(count * 4);
  const spinArr = new Float32Array(count * 4);
  const scaleArr = new Float32Array(count * 3);
  const colors = [];

  for (let i = 0; i < orbits.length; i++) {
    const inst = sampleInstance(orbits[i], rng, i);
    orbitArr[i * 4] = orbits[i].r;
    orbitArr[i * 4 + 1] = orbits[i].angle;
    orbitArr[i * 4 + 2] = orbits[i].y;
    orbitArr[i * 4 + 3] = inst.orbitSpeed;
    spinArr[i * 4] = inst.rotX;
    spinArr[i * 4 + 1] = inst.rotY;
    spinArr[i * 4 + 2] = inst.tumbleX;
    spinArr[i * 4 + 3] = inst.tumbleY;
    scaleArr[i * 3] = inst.sx;
    scaleArr[i * 3 + 1] = inst.sy;
    scaleArr[i * 3 + 2] = inst.sz;
    if (inst.color) colors.push(inst.color);
  }

  const initMatrices = attachDebrisGpuAttributes(geometry, count, orbitArr, spinArr, scaleArr);
  const mesh = new THREE.InstancedMesh(geometry, mat, count);
  mesh.frustumCulled = false;
  initMatrices(mesh);

  if (colors.length === count) {
    const tmpColor = new THREE.Color();
    for (let i = 0; i < colors.length; i++) {
      tmpColor.setRGB(colors[i][0], colors[i][1], colors[i][2]);
      mesh.setColorAt(i, tmpColor);
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  return { mesh, geo: geometry, mat, totalCount: count };
}

export function createSaturnPebblesBelt(innerR, outerR, count = 540) {
  const pebbleRadii = [0.05, 0.14, 0.23, 0.32, 0.41, 0.49, 0.69, 0.77, 0.86, 0.95]
    .map((fraction) => innerR + fraction * (outerR - innerR));
  return createGpuDebrisBelt({
    count,
    radii: pebbleRadii,
    heights: [-0.25, 0.25],
    seed: 6606,
    geometry: new THREE.DodecahedronGeometry(0.11, 0),
    materialParams: { color: 0xf2ead9, roughness: 0.45, metalness: 0.14 },
    sampleInstance({ r, angle }, rng) {
      const speed = 0.08 + ((outerR - r) / (outerR - innerR)) * 0.12;
      const scale = 0.55 + rng() * 1.15;
      return {
        orbitSpeed: speed,
        rotX: rng() * TAU,
        rotY: angle,
        tumbleX: 0.4,
        tumbleY: speed,
        sx: scale,
        sy: scale,
        sz: scale,
      };
    },
  });
}

export function createMainAsteroidBelt(count = 760) {
  return createGpuDebrisBelt({
    count,
    radii: [167, 174, 181, 188, 195],
    heights: [-6, 0, 6],
    seed: 4409,
    geometry: createIrregularRockGeometry(0.68, 0, 4401, 0.35),
    materialParams: { color: 0xffffff, roughness: 0.95, metalness: 0.08 },
    sampleInstance({ r }, rng) {
      const sx = 0.42 + Math.pow(rng(), 2.2) * 1.6;
      const orbitSpeed = (0.012 + (1 - (r - 165) / 34) * 0.014) * 0.28;
      const tone = 0.22 + rng() * 0.22;
      const warmth = (rng() - 0.5) * 0.08;
      return {
        orbitSpeed,
        rotX: rng() * TAU,
        rotY: rng() * TAU,
        tumbleX: (rng() - 0.5) * 1.1,
        tumbleY: (rng() - 0.5) * 1.1,
        sx,
        sy: sx * (0.65 + rng() * 0.5),
        sz: sx * (0.65 + rng() * 0.5),
        color: [tone + warmth, tone, tone - warmth * 0.8],
      };
    },
  });
}

export function createKuiperBelt(count = 420) {
  return createGpuDebrisBelt({
    count,
    radii: [436, 446, 456, 466, 476, 486],
    heights: [-9, 0, 9],
    seed: 11083,
    geometry: createIrregularRockGeometry(0.84, 0, 11027, 0.34),
    materialParams: {
      color: 0xffffff,
      roughness: 0.52,
      metalness: 0.14,
      emissive: 0x102840,
      emissiveIntensity: 0.22,
    },
    sampleInstance({ r }, rng) {
      const sx = 0.55 + Math.pow(rng(), 1.9) * 2.1;
      const orbitSpeed = (0.004 + (1 - (r - 434) / 54) * 0.005) * 0.25;
      const iceBright = 0.54 + rng() * 0.34;
      return {
        orbitSpeed,
        rotX: rng() * TAU,
        rotY: rng() * TAU,
        tumbleX: (rng() - 0.5) * 0.7,
        tumbleY: (rng() - 0.5) * 0.7,
        sx,
        sy: sx * (0.62 + rng() * 0.52),
        sz: sx * (0.62 + rng() * 0.52),
        color: [iceBright * 0.78, iceBright * 0.9, Math.min(1, iceBright * 1.04)],
      };
    },
  });
}

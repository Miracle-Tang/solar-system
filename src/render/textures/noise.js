import * as THREE from 'three';
import { TAU, clamp, lerp, mulberry32 } from '../../core/math.js';

const lonTrigCache = new Map();

export function getLonTrig(w) {
  let entry = lonTrigCache.get(w);
  if (entry) return entry;
  const lon = new Float32Array(w);
  const cosLon = new Float32Array(w);
  const sinLon = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    const l = ((x + 0.5) / w) * TAU;
    lon[x] = l;
    cosLon[x] = Math.cos(l);
    sinLon[x] = Math.sin(l);
  }
  entry = { lon, cosLon, sinLon };
  lonTrigCache.set(w, entry);
  return entry;
}

export function filterRowCraters(sy, craters, out) {
  out.length = 0;
  for (let i = 0; i < craters.length; i++) {
    const c = craters[i];
    const maxR = c.r * (c.ray > 0 ? 2.6 : 1.55);
    if (Math.abs(sy - c.y) <= maxR) {
      out.push(c);
    }
  }
  return out;
}

function hash3(ix, iy, iz, seed) {
  let h = (ix * 374761393 + iy * 668265263 + iz * 2147483647 + seed * 1597334677) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function fade(t) {
  return t * t * (3 - 2 * t);
}

export function noise3D(x, y, z, seed = 1) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = fade(x - ix);
  const fy = fade(y - iy);
  const fz = fade(z - iz);

  const c000 = hash3(ix, iy, iz, seed);
  const c100 = hash3(ix + 1, iy, iz, seed);
  const c010 = hash3(ix, iy + 1, iz, seed);
  const c110 = hash3(ix + 1, iy + 1, iz, seed);
  const c001 = hash3(ix, iy, iz + 1, seed);
  const c101 = hash3(ix + 1, iy, iz + 1, seed);
  const c011 = hash3(ix, iy + 1, iz + 1, seed);
  const c111 = hash3(ix + 1, iy + 1, iz + 1, seed);

  const x00 = c000 + (c100 - c000) * fx;
  const x10 = c010 + (c110 - c010) * fx;
  const x01 = c001 + (c101 - c001) * fx;
  const x11 = c011 + (c111 - c011) * fx;

  const y0 = x00 + (x10 - x00) * fy;
  const y1 = x01 + (x11 - x01) * fy;
  return y0 + (y1 - y0) * fz;
}

export function fbm3D(x, y, z, octaves = 5, seed = 1, lacunarity = 2.04, gain = 0.5) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise3D(x * freq, y * freq, z * freq, seed + i * 31);
    norm += amp;
    freq *= lacunarity;
    amp *= gain;
  }
  return sum / norm;
}

export function ridged3D(x, y, z, octaves = 4, seed = 1) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(noise3D(x * freq, y * freq, z * freq, seed + i * 47) * 2 - 1);
    sum += amp * n * n;
    norm += amp;
    freq *= 2.1;
    amp *= 0.52;
  }
  return sum / norm;
}

export function createCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

export function toTexture(canvas, { srgb = true, repeat = false, anisotropy = 4 } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
  }
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function mixRGBTo(out, a, b, t) {
  const k = t < 0 ? 0 : t > 1 ? 1 : t;
  out[0] = a[0] + (b[0] - a[0]) * k;
  out[1] = a[1] + (b[1] - a[1]) * k;
  out[2] = a[2] + (b[2] - a[2]) * k;
  return out;
}

export function mixRGBScalar(out, r, g, b, t) {
  const k = t < 0 ? 0 : t > 1 ? 1 : t;
  out[0] += (r - out[0]) * k;
  out[1] += (g - out[1]) * k;
  out[2] += (b - out[2]) * k;
  return out;
}

export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function expBand(d, w) {
  return Math.exp(-(d * d) / (w * w));
}

export function makeCraters(seed, count, minRad = 0.04, maxRad = 0.24) {
  const rng = mulberry32(seed);
  const craters = [];
  for (let i = 0; i < count; i++) {
    const u = rng() * 2 - 1;
    const phi = rng() * TAU;
    const s = Math.sqrt(Math.max(0, 1 - u * u));
    const r = lerp(minRad, maxRad, Math.pow(rng(), 2.3));
    craters.push({
      x: Math.cos(phi) * s,
      y: u,
      z: Math.sin(phi) * s,
      r,
      depth: lerp(0.35, 0.95, rng()),
      ray: rng() > 0.87 ? lerp(0.35, 0.9, rng()) : 0,
    });
  }
  return craters;
}

export function sampleCraters(sx, sy, sz, craters, out) {
  let height = 0;
  let ejecta = 0;
  for (let i = 0; i < craters.length; i++) {
    const c = craters[i];
    const dx = sx - c.x;
    const dy = sy - c.y;
    const dz = sz - c.z;
    const d2 = dx * dx + dy * dy + dz * dz;
    const maxR = c.r * (c.ray > 0 ? 2.6 : 1.55);
    if (d2 > maxR * maxR) continue;
    const d = Math.sqrt(d2) / c.r;
    if (d < 1.0) {
      const bowl = (d * d - 1.0) * c.depth;
      const peak = c.r > 0.14 ? Math.exp(-d * d * 28) * 0.28 * c.depth : 0;
      height += bowl + peak;
    } else if (d < 1.5) {
      const t = (d - 1.0) / 0.5;
      const rim = Math.sin(t * Math.PI) * (1 - t) * 0.42 * c.depth;
      height += rim;
    }
    if (c.ray > 0 && d > 0.85 && d < 2.6) {
      const fadeOut = 1 - (d - 0.85) / 1.75;
      ejecta = Math.max(ejecta, fadeOut * fadeOut * c.ray);
    }
  }
  out.height = height;
  out.ejecta = ejecta;
  return out;
}

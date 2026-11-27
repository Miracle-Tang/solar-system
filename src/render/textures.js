import * as THREE from 'three';
import { TAU, clamp, lerp, mulberry32 } from '../core/math.js';

const textureCache = new Map();
let cachedSoftParticle = null;
let cachedNebulaSky = null;
let cachedShipHull = null;
let cachedAsteroidTex = null;
let cachedIceTex = null;
const glowCache = new Map();
const lonTrigCache = new Map();

function getLonTrig(w) {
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

function filterRowCraters(sy, craters, out) {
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

// Fast deterministic 3D value noise for 100% seamless equirectangular sphere mapping
function hash3(ix, iy, iz, seed) {
  let h = (ix * 374761393 + iy * 668265263 + iz * 2147483647 + seed * 1597334677) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function fade(t) {
  return t * t * (3 - 2 * t);
}

function noise3D(x, y, z, seed = 1) {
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

function fbm3D(x, y, z, octaves = 5, seed = 1, lacunarity = 2.04, gain = 0.5) {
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

function ridged3D(x, y, z, octaves = 4, seed = 1) {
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

function createCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

function toTexture(canvas, { srgb = true, repeat = false, anisotropy = 4 } = {}) {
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

function mixRGBTo(out, a, b, t) {
  const k = t < 0 ? 0 : t > 1 ? 1 : t;
  out[0] = a[0] + (b[0] - a[0]) * k;
  out[1] = a[1] + (b[1] - a[1]) * k;
  out[2] = a[2] + (b[2] - a[2]) * k;
  return out;
}

function mixRGBScalar(out, r, g, b, t) {
  const k = t < 0 ? 0 : t > 1 ? 1 : t;
  out[0] += (r - out[0]) * k;
  out[1] += (g - out[1]) * k;
  out[2] += (b - out[2]) * k;
  return out;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

// Generate deterministic crater list on the unit sphere
function makeCraters(seed, count, minRad = 0.04, maxRad = 0.24) {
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

function sampleCraters(sx, sy, sz, craters, out) {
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
      // Smooth bowl depression
      const bowl = (d * d - 1.0) * c.depth;
      // Subtle central peak for large craters
      const peak = c.r > 0.14 ? Math.exp(-d * d * 28) * 0.28 * c.depth : 0;
      height += bowl + peak;
    } else if (d < 1.5) {
      // Raised crater rim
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

function generateEarthTextures() {
  const w = 1024;
  const h = 512;
  const albedoCanvas = createCanvas(w, h);
  const bumpCanvas = createCanvas(w, h);
  const roughCanvas = createCanvas(w, h);
  const nightCanvas = createCanvas(w, h);
  const cloudsCanvas = createCanvas(w, h);

  const aCtx = albedoCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const rCtx = roughCanvas.getContext('2d');
  const nCtx = nightCanvas.getContext('2d');
  const cCtx = cloudsCanvas.getContext('2d');

  const aImg = aCtx.createImageData(w, h);
  const bImg = bCtx.createImageData(w, h);
  const rImg = rCtx.createImageData(w, h);
  const nImg = nCtx.createImageData(w, h);
  const cImg = cCtx.createImageData(w, h);

  const deepOcean = [10, 32, 82];
  const midOcean = [18, 66, 128];
  const shallowOcean = [32, 118, 166];
  const lushForest = [38, 102, 54];
  const savanna = [108, 134, 62];
  const desert = [196, 162, 108];
  const highland = [126, 114, 98];
  const snow = [238, 244, 250];
  const rgb = [0, 0, 0];
  const { cosLon, sinLon } = getLonTrig(w);

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    const lat = v * Math.PI;
    const sinLat = Math.sin(lat);
    const sy = Math.cos(lat);
    const absLat = Math.abs(sy);

    for (let x = 0; x < w; x++) {
      const sx = cosLon[x] * sinLat;
      const sz = sinLon[x] * sinLat;
      const idx = (y * w + x) * 4;

      // Domain-warped continents
      const wx = fbm3D(sx * 1.9 + 3.1, sy * 1.9, sz * 1.9 - 1.4, 3, 11) * 0.55;
      const wz = fbm3D(sx * 1.9 - 2.3, sy * 1.9 + 1.8, sz * 1.9, 3, 19) * 0.55;
      const continent = fbm3D((sx + wx) * 2.15, (sy + wx * 0.3) * 2.15, (sz + wz) * 2.15, 5, 101);
      const detail = fbm3D(sx * 7.5, sy * 7.5, sz * 7.5, 4, 211);
      const ridge = ridged3D(sx * 5.2, sy * 5.2, sz * 5.2, 4, 307);

      const elevation = continent * 0.82 + detail * 0.18 + ridge * 0.08;
      const seaLevel = 0.535;

      // Polar ice caps
      const iceNoise = fbm3D(sx * 5.0, sy * 5.0, sz * 5.0, 3, 409) * 0.08;
      const iceFactor = smoothstep(0.84, 0.91, absLat + iceNoise);

      let bumpVal = 110;
      let roughVal = 66;
      let cityVal = 0;

      if (elevation < seaLevel) {
        const depth = clamp((seaLevel - elevation) / 0.24, 0, 1);
        const shelf = smoothstep(0.28, 0.0, depth);
        mixRGBTo(rgb, deepOcean, midOcean, 1 - depth);
        mixRGBScalar(rgb, shallowOcean[0], shallowOcean[1], shallowOcean[2], shelf * 0.72);
        bumpVal = 100;
        roughVal = Math.round(lerp(56, 80, detail));
      } else {
        const hNorm = clamp((elevation - seaLevel) / 0.34, 0, 1);
        const moisture = fbm3D(sx * 3.4 - 4.1, sy * 3.4, sz * 3.4 + 2.2, 4, 503);
        const aridBand = smoothstep(0.14, 0.42, absLat) * smoothstep(0.68, 0.42, absLat);
        const desertness = clamp(aridBand * 1.15 + (0.55 - moisture) * 0.9, 0, 1);

        mixRGBTo(rgb, lushForest, savanna, smoothstep(0.32, 0.68, desertness));
        mixRGBScalar(rgb, desert[0], desert[1], desert[2], smoothstep(0.54, 0.85, desertness));
        mixRGBScalar(rgb, highland[0], highland[1], highland[2], smoothstep(0.45, 0.78, hNorm + ridge * 0.25));
        mixRGBScalar(rgb, snow[0], snow[1], snow[2], smoothstep(0.78, 0.94, hNorm + ridge * 0.3));

        bumpVal = Math.round(clamp(124 + hNorm * 95 + ridge * 36, 0, 255));
        roughVal = Math.round(lerp(195, 238, 1 - hNorm * 0.4));

        // Realistic coastal & temperate metropolitan clusters for night lights
        if (absLat < 0.78 && hNorm < 0.45) {
          const coastBias = smoothstep(0.22, 0.02, hNorm);
          const urbanRegion = fbm3D(sx * 6.5, sy * 6.5, sz * 6.5, 3, 613);
          const fineHub = fbm3D(sx * 24.0, sy * 24.0, sz * 24.0, 2, 701);
          const sparkle = noise3D(sx * 54.0, sy * 54.0, sz * 54.0, 811);
          const cluster = smoothstep(0.52, 0.74, urbanRegion + coastBias * 0.16);
          const hub = smoothstep(0.56, 0.78, fineHub);
          const filaments = smoothstep(0.68, 0.86, sparkle) * 0.55;
          cityVal = clamp(cluster * (hub * 1.35 + filaments), 0, 1);
        }
      }

      if (iceFactor > 0.01) {
        mixRGBScalar(rgb, snow[0], snow[1], snow[2], iceFactor);
        roughVal = Math.round(lerp(roughVal, 118, iceFactor));
        bumpVal = Math.round(lerp(bumpVal, 150, iceFactor));
        cityVal *= 1 - iceFactor;
      }

      aImg.data[idx] = Math.round(clamp(rgb[0], 0, 255));
      aImg.data[idx + 1] = Math.round(clamp(rgb[1], 0, 255));
      aImg.data[idx + 2] = Math.round(clamp(rgb[2], 0, 255));
      aImg.data[idx + 3] = 255;

      bImg.data[idx] = bumpVal;
      bImg.data[idx + 1] = bumpVal;
      bImg.data[idx + 2] = bumpVal;
      bImg.data[idx + 3] = 255;

      rImg.data[idx] = roughVal;
      rImg.data[idx + 1] = roughVal;
      rImg.data[idx + 2] = roughVal;
      rImg.data[idx + 3] = 255;

      // Golden warm sodium-vapor city lights
      const glow = Math.pow(cityVal, 1.35);
      nImg.data[idx] = Math.round(clamp(glow * 255, 0, 255));
      nImg.data[idx + 1] = Math.round(clamp(glow * 204, 0, 255));
      nImg.data[idx + 2] = Math.round(clamp(glow * 112, 0, 255));
      nImg.data[idx + 3] = 255;

      // Swirling planetary clouds
      const swirl = fbm3D(sx * 3.1, sy * 4.5, sz * 3.1, 3, 911) * 0.75;
      const c1 = fbm3D((sx + swirl * 0.45) * 4.2, sy * 6.0, (sz - swirl * 0.45) * 4.2, 5, 977);
      const c2 = fbm3D(sx * 11.0 + swirl, sy * 11.0, sz * 11.0 - swirl, 3, 1021);
      const cloudMask = smoothstep(0.49, 0.76, c1 * 0.78 + c2 * 0.22);
      cImg.data[idx] = 248;
      cImg.data[idx + 1] = 251;
      cImg.data[idx + 2] = 255;
      cImg.data[idx + 3] = Math.round(clamp(cloudMask * 235, 0, 255));
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  nCtx.putImageData(nImg, 0, 0);
  cCtx.putImageData(cImg, 0, 0);

  return {
    map: toTexture(albedoCanvas, { srgb: true, repeat: true }),
    bumpMap: toTexture(bumpCanvas, { srgb: false, repeat: true }),
    roughnessMap: toTexture(roughCanvas, { srgb: false, repeat: true }),
    nightMap: toTexture(nightCanvas, { srgb: true, repeat: true }),
    cloudsMap: toTexture(cloudsCanvas, { srgb: true, repeat: true }),
  };
}

function generateJupiterTextures() {
  const w = 1024;
  const h = 512;
  const albedoCanvas = createCanvas(w, h);
  const bumpCanvas = createCanvas(w, h);
  const aCtx = albedoCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const aImg = aCtx.createImageData(w, h);
  const bImg = bCtx.createImageData(w, h);

  const palette = [
    [242, 228, 200], // cream zone
    [214, 152, 92],  // warm ochre belt
    [154, 84, 48],   // sienna dark belt
    [232, 212, 182], // ivory zone
    [186, 114, 70],  // terracotta band
    [118, 124, 138], // blue-grey festoon
    [224, 188, 138], // champagne band
  ];

  // Great Red Spot center (lon ~ 0.38 * TAU, lat ~ -22 deg -> sy ~ -0.37)
  const grsLon = 0.36 * TAU;
  const grsLat = -0.37;

  // Smaller white oval storms
  const ovals = [
    { lon: 0.74 * TAU, lat: -0.52, rx: 0.14, ry: 0.055 },
    { lon: 0.16 * TAU, lat: 0.31, rx: 0.11, ry: 0.045 },
    { lon: 0.56 * TAU, lat: -0.55, rx: 0.10, ry: 0.04 },
  ];

  const rgb = [0, 0, 0];
  const spotCol = [0, 0, 0];
  const { lon: lonArr, cosLon, sinLon } = getLonTrig(w);

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    const latAngle = v * Math.PI;
    const sinLat = Math.sin(latAngle);
    const sy = Math.cos(latAngle);

    for (let x = 0; x < w; x++) {
      const lon = lonArr[x];
      const sx = cosLon[x] * sinLat;
      const sz = sinLon[x] * sinLat;
      const idx = (y * w + x) * 4;

      // Domain-warped zonal flow
      const warp1 = fbm3D(sx * 2.6, sy * 7.5, sz * 2.6, 4, 1201) - 0.5;
      const eddy = fbm3D(sx * 6.5 + warp1 * 1.4, sy * 15.0, sz * 6.5 - warp1 * 1.4, 4, 1277) - 0.5;
      const fine = fbm3D(sx * 14.0, sy * 22.0, sz * 14.0, 3, 1361) - 0.5;

      const warpedY = sy + warp1 * 0.12 + eddy * 0.065;
      const bandCoord = (warpedY + 1) * 5.8 + Math.sin(warpedY * 18.0) * 0.35;
      const bIdx = Math.abs(Math.floor(bandCoord)) % palette.length;
      const bNext = (bIdx + 1) % palette.length;
      const frac = smoothstep(0.15, 0.85, bandCoord - Math.floor(bandCoord));
      mixRGBTo(rgb, palette[bIdx], palette[bNext], frac);

      // Subtle turbulent marbling & polar darkening
      const marble = clamp(0.5 + eddy * 0.9 + fine * 0.5, 0, 1);
      mixRGBScalar(rgb, 246, 234, 212, marble * 0.18);
      const polar = smoothstep(0.68, 0.96, Math.abs(sy));
      mixRGBScalar(rgb, 112, 108, 122, polar * 0.55);

      // Swirling Great Red Spot
      let dLon = lon - grsLon;
      if (dLon > Math.PI) dLon -= TAU;
      if (dLon < -Math.PI) dLon += TAU;
      const dLat = sy - grsLat;
      const grsRx = 0.25;
      const grsRy = 0.105;
      const gx = dLon / grsRx;
      const gy = dLat / grsRy;
      const gd = Math.sqrt(gx * gx + gy * gy);

      let stormHeight = 0;
      if (gd < 1.35) {
        const theta = Math.atan2(gy, gx) + (1.35 - gd) * 4.2;
        const swirlNoise = fbm3D(
          Math.cos(theta) * 2.5 + sx * 4.0,
          Math.sin(theta) * 2.5 + sy * 4.0,
          sz * 4.0,
          3,
          1451
        );
        if (gd < 1.0) {
          const core = smoothstep(1.0, 0.12, gd);
          const ring = smoothstep(0.2, 0.72, gd) * smoothstep(1.0, 0.72, gd);
          const grsCore = [194, 58, 34];
          const grsSwirl = [232, 118, 62];
          mixRGBTo(spotCol, grsCore, grsSwirl, clamp(ring * 1.4 + swirlNoise * 0.55, 0, 1));
          mixRGBScalar(spotCol, 245, 168, 112, smoothstep(0.32, 0.0, gd) * 0.45);
          mixRGBTo(rgb, rgb, spotCol, smoothstep(1.0, 0.75, gd));
          stormHeight = core * 70;
        } else {
          // Pale collar around GRS
          const collar = smoothstep(1.35, 1.0, gd) * 0.45;
          mixRGBScalar(rgb, 242, 232, 214, collar);
        }
      }

      // White oval anticyclones
      for (let i = 0; i < ovals.length; i++) {
        const ov = ovals[i];
        let oLon = lon - ov.lon;
        if (oLon > Math.PI) oLon -= TAU;
        if (oLon < -Math.PI) oLon += TAU;
        const ox = oLon / ov.rx;
        const oy = (sy - ov.lat) / ov.ry;
        const od = Math.sqrt(ox * ox + oy * oy);
        if (od < 1.0) {
          const m = smoothstep(1.0, 0.25, od);
          mixRGBScalar(rgb, 246, 238, 224, m * 0.82);
          stormHeight = Math.max(stormHeight, m * 35);
        }
      }

      aImg.data[idx] = Math.round(clamp(rgb[0], 0, 255));
      aImg.data[idx + 1] = Math.round(clamp(rgb[1], 0, 255));
      aImg.data[idx + 2] = Math.round(clamp(rgb[2], 0, 255));
      aImg.data[idx + 3] = 255;

      const bv = Math.round(clamp(124 + eddy * 42 + fine * 22 + stormHeight, 0, 255));
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  return {
    map: toTexture(albedoCanvas, { srgb: true, repeat: true }),
    bumpMap: toTexture(bumpCanvas, { srgb: false, repeat: true }),
  };
}

function generateSaturnTextures() {
  const w = 1024;
  const h = 512;
  const albedoCanvas = createCanvas(w, h);
  const aCtx = albedoCanvas.getContext('2d');
  const aImg = aCtx.createImageData(w, h);

  const bands = [
    [246, 232, 192],
    [232, 206, 152],
    [210, 178, 120],
    [238, 220, 175],
    [194, 160, 108],
    [226, 202, 154],
  ];

  const rgb = [0, 0, 0];
  const { cosLon, sinLon } = getLonTrig(w);

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    const latAngle = v * Math.PI;
    const sinLat = Math.sin(latAngle);
    const sy = Math.cos(latAngle);

    for (let x = 0; x < w; x++) {
      const sx = cosLon[x] * sinLat;
      const sz = sinLon[x] * sinLat;
      const idx = (y * w + x) * 4;

      const gentleWarp = (fbm3D(sx * 3.0, sy * 9.0, sz * 3.0, 3, 2101) - 0.5) * 0.045;
      const yw = sy + gentleWarp;
      const coord = (yw + 1) * 4.5 + Math.sin(yw * 16) * 0.2;
      const bi = Math.abs(Math.floor(coord)) % bands.length;
      const bn = (bi + 1) % bands.length;
      const f = smoothstep(0.1, 0.9, coord - Math.floor(coord));
      mixRGBTo(rgb, bands[bi], bands[bn], f);

      // Subtle north polar hexagonal slate tint
      const northPole = smoothstep(0.76, 0.97, sy);
      const southPole = smoothstep(0.78, 0.97, -sy);
      mixRGBScalar(rgb, 132, 146, 152, northPole * 0.55);
      mixRGBScalar(rgb, 168, 154, 124, southPole * 0.35);

      aImg.data[idx] = Math.round(clamp(rgb[0], 0, 255));
      aImg.data[idx + 1] = Math.round(clamp(rgb[1], 0, 255));
      aImg.data[idx + 2] = Math.round(clamp(rgb[2], 0, 255));
      aImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);

  // High-res radial Saturn ring texture (u=0 inner edge, u=1 outer edge)
  const rw = 1024;
  const rh = 32;
  const ringCanvas = createCanvas(rw, rh);
  const rCtx = ringCanvas.getContext('2d');
  const rImg = rCtx.createImageData(rw, rh);
  const rng = mulberry32(2207);

  // Precompute crisp micro-ringlets across radius
  const ringletProfile = new Float32Array(rw);
  const colorShift = new Float32Array(rw);
  for (let x = 0; x < rw; x++) {
    const t = x / (rw - 1);
    const fine1 = Math.sin(t * 210) * 0.5 + 0.5;
    const fine2 = Math.sin(t * 530 + 1.3) * 0.5 + 0.5;
    const fine3 = Math.sin(t * 89 + 0.4) * 0.5 + 0.5;
    const jitter = (rng() - 0.5) * 0.08;
    ringletProfile[x] = clamp(0.55 + fine1 * 0.2 + fine2 * 0.15 + fine3 * 0.1 + jitter, 0, 1);
    colorShift[x] = fine3 * 0.6 + fine1 * 0.4;
  }

  for (let x = 0; x < rw; x++) {
    const t = x / (rw - 1);
    let alpha = 0;
    rgb[0] = 226; rgb[1] = 206; rgb[2] = 170;

    if (t < 0.04) {
      alpha = 0;
    } else if (t < 0.22) {
      // Translucent dusty C-Ring (Crepe Ring)
      const edge = smoothstep(0.04, 0.09, t);
      alpha = edge * lerp(0.14, 0.34, ringletProfile[x]);
      mixRGBTo(rgb, [164, 150, 130], [198, 180, 152], colorShift[x]);
    } else if (t < 0.565) {
      // Dense luminous B-Ring
      const innerRamp = smoothstep(0.21, 0.26, t);
      const outerRamp = smoothstep(0.57, 0.555, t);
      alpha = innerRamp * outerRamp * lerp(0.68, 0.96, ringletProfile[x]);
      mixRGBTo(rgb, [212, 186, 140], [248, 236, 210], colorShift[x]);
    } else if (t < 0.63) {
      // Iconic Cassini Division — crisp dark translucent gap!
      const rim = Math.min(smoothstep(0.565, 0.575, t), smoothstep(0.63, 0.62, t));
      alpha = lerp(0.16, 0.045, rim);
      rgb[0] = 132; rgb[1] = 124; rgb[2] = 114;
    } else if (t < 0.915) {
      // Crisp A-Ring with Encke Gap at ~0.845
      const inA = smoothstep(0.625, 0.64, t) * smoothstep(0.92, 0.905, t);
      let aVal = inA * lerp(0.46, 0.74, ringletProfile[x]);
      // Encke gap
      if (t > 0.836 && t < 0.854) {
        const encke = Math.min(smoothstep(0.836, 0.841, t), smoothstep(0.854, 0.849, t));
        aVal *= lerp(1.0, 0.06, encke);
      }
      // Keeler gap near outer edge
      if (t > 0.896 && t < 0.903) {
        aVal *= 0.18;
      }
      alpha = aVal;
      mixRGBTo(rgb, [198, 182, 158], [234, 222, 198], colorShift[x]);
    } else if (t > 0.945 && t < 0.972) {
      // Faint outer F-Ring braid
      const fBell = Math.sin(((t - 0.945) / 0.027) * Math.PI);
      alpha = fBell * 0.34;
      rgb[0] = 232; rgb[1] = 224; rgb[2] = 210;
    }

    for (let y = 0; y < rh; y++) {
      const idx = (y * rw + x) * 4;
      rImg.data[idx] = Math.round(rgb[0]);
      rImg.data[idx + 1] = Math.round(rgb[1]);
      rImg.data[idx + 2] = Math.round(rgb[2]);
      rImg.data[idx + 3] = Math.round(clamp(alpha * 255, 0, 255));
    }
  }
  rCtx.putImageData(rImg, 0, 0);

  return {
    map: toTexture(albedoCanvas, { srgb: true, repeat: true }),
    ringMap: toTexture(ringCanvas, { srgb: true, repeat: false }),
  };
}

function generateCrateredBodyTextures({
  seed,
  baseLight,
  baseDark,
  accentColor = null,
  craterCount = 85,
  polarCaps = false,
  brightCraters = false,
  marineris = false,
  occatorSpot = false,
  width = 768,
  height = 384,
}) {
  const w = width;
  const h = height;
  const albedoCanvas = createCanvas(w, h);
  const bumpCanvas = createCanvas(w, h);
  const aCtx = albedoCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const aImg = aCtx.createImageData(w, h);
  const bImg = bCtx.createImageData(w, h);

  const craters = makeCraters(seed, craterCount, 0.035, 0.22);
  const rowCraters = [];
  const craterOut = { height: 0, ejecta: 0 };
  const rgb = [0, 0, 0];
  const { lon: lonArr, cosLon, sinLon } = getLonTrig(w);

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    const latAngle = v * Math.PI;
    const sinLat = Math.sin(latAngle);
    const sy = Math.cos(latAngle);
    const absLat = Math.abs(sy);
    filterRowCraters(sy, craters, rowCraters);

    for (let x = 0; x < w; x++) {
      const lon = lonArr[x];
      const sx = cosLon[x] * sinLat;
      const sz = sinLon[x] * sinLat;
      const idx = (y * w + x) * 4;

      const macro = fbm3D(sx * 2.4, sy * 2.4, sz * 2.4, 4, seed + 13);
      const micro = fbm3D(sx * 9.5, sy * 9.5, sz * 9.5, 4, seed + 71);
      sampleCraters(sx, sy, sz, rowCraters, craterOut);
      const cH = craterOut.height;
      const ejecta = craterOut.ejecta;

      mixRGBTo(rgb, baseDark, baseLight, smoothstep(0.28, 0.74, macro * 0.75 + micro * 0.25));
      if (accentColor) {
        const dust = fbm3D(sx * 4.1 + 2.0, sy * 4.1, sz * 4.1 - 1.5, 3, seed + 131);
        mixRGBScalar(rgb, accentColor[0], accentColor[1], accentColor[2], smoothstep(0.48, 0.8, dust) * 0.55);
      }

      // Valles Marineris canyon scar for Mars
      let canyon = 0;
      if (marineris) {
        let dLon = lon - 1.85;
        if (dLon > Math.PI) dLon -= TAU;
        if (dLon < -Math.PI) dLon += TAU;
        const scarY = sy + 0.14 + Math.sin(dLon * 3.5) * 0.04;
        if (Math.abs(dLon) < 0.58 && Math.abs(scarY) < 0.055) {
          canyon = smoothstep(0.58, 0.1, Math.abs(dLon)) * smoothstep(0.055, 0.01, Math.abs(scarY));
          mixRGBScalar(rgb, 92, 42, 28, canyon * 0.72);
        }
      }

      // Crater floor shading + rim highlight
      if (cH < 0) {
        const shade = clamp(-cH * 0.52, 0, 0.45);
        if (brightCraters) {
          mixRGBScalar(rgb, 235, 240, 248, shade * 0.95);
        } else {
          mixRGBScalar(rgb, rgb[0] * 0.58, rgb[1] * 0.58, rgb[2] * 0.6, shade);
        }
      } else if (cH > 0) {
        mixRGBScalar(rgb, 242, 238, 232, clamp(cH * 0.55, 0, 0.35));
      }

      if (ejecta > 0) {
        mixRGBScalar(rgb, 235, 236, 240, ejecta * (brightCraters ? 0.65 : 0.38));
      }

      if (polarCaps) {
        const capNoise = fbm3D(sx * 6.0, sy * 6.0, sz * 6.0, 3, seed + 221) * 0.06;
        const cap = smoothstep(0.87, 0.93, absLat + capNoise);
        mixRGBScalar(rgb, 246, 248, 252, cap);
      }

      // Ceres bright Occator Crater salt faculae (Cerealia & Vinalia Faculae)
      if (occatorSpot) {
        let dLon = lon - 2.45;
        if (dLon > Math.PI) dLon -= TAU;
        if (dLon < -Math.PI) dLon += TAU;
        const dLat = sy - 0.34;
        const d = Math.hypot(dLon * 0.85, dLat);
        if (d < 0.14) {
          const rim = smoothstep(0.14, 0.08, d);
          const core = smoothstep(0.065, 0.015, d);
          mixRGBScalar(rgb, 232, 240, 248, rim * 0.45 + core * 0.92);
        }
      }

      aImg.data[idx] = Math.round(clamp(rgb[0], 0, 255));
      aImg.data[idx + 1] = Math.round(clamp(rgb[1], 0, 255));
      aImg.data[idx + 2] = Math.round(clamp(rgb[2], 0, 255));
      aImg.data[idx + 3] = 255;

      const bump = Math.round(clamp(128 + (macro - 0.5) * 44 + (micro - 0.5) * 32 + cH * 78 - canyon * 70, 0, 255));
      bImg.data[idx] = bump;
      bImg.data[idx + 1] = bump;
      bImg.data[idx + 2] = bump;
      bImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  return {
    map: toTexture(albedoCanvas, { srgb: true, repeat: true }),
    bumpMap: toTexture(bumpCanvas, { srgb: false, repeat: true }),
  };
}

function generateVenusTextures() {
  const w = 1024;
  const h = 512;
  const canvas = createCanvas(w, h);
  const bumpCanvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  const bImg = bCtx.createImageData(w, h);

  const cream = [250, 228, 166];
  const gold = [226, 174, 88];
  const amber = [178, 114, 44];
  const rgb = [0, 0, 0];
  const { lon: lonArr } = getLonTrig(w);

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    const lat = v * Math.PI;
    const sinLat = Math.sin(lat);
    const sy = Math.cos(lat);
    const chevronShift = Math.abs(sy) * 1.45;
    for (let x = 0; x < w; x++) {
      // Classic Venus V-shaped chevron super-rotation shift
      const chevronLon = lonArr[x] + chevronShift;
      const sx = Math.cos(chevronLon) * sinLat;
      const sz = Math.sin(chevronLon) * sinLat;
      const idx = (y * w + x) * 4;

      const w1 = fbm3D(sx * 2.5, sy * 6.0, sz * 2.5, 4, 3101);
      const w2 = fbm3D(sx * 5.2 + w1, sy * 11.0, sz * 5.2 - w1, 4, 3187);
      const fine = fbm3D(sx * 12.0, sy * 22.0, sz * 12.0, 3, 3251);
      mixRGBTo(rgb, amber, gold, smoothstep(0.25, 0.65, w1));
      mixRGBScalar(rgb, cream[0], cream[1], cream[2], smoothstep(0.42, 0.84, w2 * 0.78 + fine * 0.22));

      img.data[idx] = Math.round(rgb[0]);
      img.data[idx + 1] = Math.round(rgb[1]);
      img.data[idx + 2] = Math.round(rgb[2]);
      img.data[idx + 3] = 255;

      const bv = Math.round(clamp(128 + (w2 - 0.5) * 38 + (fine - 0.5) * 18, 0, 255));
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  return {
    map: toTexture(canvas, { srgb: true, repeat: true }),
    bumpMap: toTexture(bumpCanvas, { srgb: false, repeat: true }),
  };
}

function generateUranusTextures() {
  const w = 768;
  const h = 384;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);

  const rgb = [0, 0, 0];
  const uLow = [102, 198, 214];
  const uHigh = [174, 240, 244];
  const { cosLon, sinLon } = getLonTrig(w);

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    const lat = v * Math.PI;
    const sinLat = Math.sin(lat);
    const sy = Math.cos(lat);
    const band = Math.sin(sy * 12.0) * 0.5 + 0.5;
    const collar = expBand(sy - 0.62, 0.14);
    const polar = smoothstep(0.58, 0.96, sy);
    for (let x = 0; x < w; x++) {
      const sx = cosLon[x] * sinLat;
      const sz = sinLon[x] * sinLat;
      const idx = (y * w + x) * 4;

      const haze = fbm3D(sx * 2.4, sy * 6.5, sz * 2.4, 3, 4109);
      const streak = fbm3D(sx * 5.2, sy * 14.0, sz * 5.2, 3, 4159);
      mixRGBTo(rgb, uLow, uHigh, band * 0.48 + haze * 0.38 + streak * 0.14);
      // Bright polar methane hood & crisp bright collar
      mixRGBScalar(rgb, 216, 250, 252, polar * 0.55 + collar * 0.25);

      img.data[idx] = Math.round(rgb[0]);
      img.data[idx + 1] = Math.round(rgb[1]);
      img.data[idx + 2] = Math.round(rgb[2]);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Delicate Uranus rings (epsilon ring brighter + multiple sharp narrow ringlets)
  const rw = 768;
  const rh = 16;
  const rCanvas = createCanvas(rw, rh);
  const rCtx = rCanvas.getContext('2d');
  const rImg = rCtx.createImageData(rw, rh);
  const ringPositions = [0.18, 0.28, 0.38, 0.49, 0.63, 0.78, 0.87];
  for (let x = 0; x < rw; x++) {
    const t = x / (rw - 1);
    let a = 0;
    for (let i = 0; i < ringPositions.length; i++) {
      const d = Math.abs(t - ringPositions[i]);
      const width = i === 6 ? 0.026 : 0.011;
      if (d < width) {
        a = Math.max(a, (1 - d / width) * (i === 6 ? 0.68 : 0.34));
      }
    }
    for (let y = 0; y < rh; y++) {
      const idx = (y * rw + x) * 4;
      rImg.data[idx] = 186;
      rImg.data[idx + 1] = 230;
      rImg.data[idx + 2] = 242;
      rImg.data[idx + 3] = Math.round(a * 255);
    }
  }
  rCtx.putImageData(rImg, 0, 0);

  return {
    map: toTexture(canvas, { srgb: true, repeat: true }),
    ringMap: toTexture(rCanvas, { srgb: true, repeat: false }),
  };
}

function expBand(d, w) {
  return Math.exp(-(d * d) / (w * w));
}

function generateNeptuneTextures() {
  const w = 1024;
  const h = 512;
  const canvas = createCanvas(w, h);
  const bumpCanvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  const bImg = bCtx.createImageData(w, h);

  const spotLon = 0.42 * TAU;
  const spotLat = -0.34;
  const rgb = [0, 0, 0];
  const nepDark = [22, 56, 158];
  const nepLight = [64, 134, 240];
  const { lon: lonArr, cosLon, sinLon } = getLonTrig(w);

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    const lat = v * Math.PI;
    const sinLat = Math.sin(lat);
    const sy = Math.cos(lat);
    const latFade = smoothstep(0.82, 0.14, Math.abs(sy));
    for (let x = 0; x < w; x++) {
      const lon = lonArr[x];
      const sx = cosLon[x] * sinLat;
      const sz = sinLon[x] * sinLat;
      const idx = (y * w + x) * 4;

      const wind = fbm3D(sx * 3.0, sy * 11.0, sz * 3.0, 4, 5107);
      const streak = fbm3D(sx * 7.5, sy * 24.0, sz * 7.5, 3, 5209);
      const band = Math.sin(sy * 13.0 + wind * 2.4) * 0.5 + 0.5;
      mixRGBTo(rgb, nepDark, nepLight, band * 0.54 + wind * 0.46);

      // Bright high-altitude white methane cirrus streaks
      const cirrus = smoothstep(0.65, 0.84, streak) * latFade;
      mixRGBScalar(rgb, 224, 244, 255, cirrus * 0.72);

      // Great Dark Spot
      let dLon = lon - spotLon;
      if (dLon > Math.PI) dLon -= TAU;
      if (dLon < -Math.PI) dLon += TAU;
      const dx = dLon / 0.22;
      const dy = (sy - spotLat) / 0.11;
      const gd = Math.sqrt(dx * dx + dy * dy);
      if (gd < 1.0) {
        mixRGBScalar(rgb, 12, 24, 82, smoothstep(1.0, 0.25, gd) * 0.88);
      } else if (gd < 1.32 && dy < 0.2) {
        mixRGBScalar(rgb, 232, 246, 255, smoothstep(1.32, 1.0, gd) * 0.62);
      }

      img.data[idx] = Math.round(rgb[0]);
      img.data[idx + 1] = Math.round(rgb[1]);
      img.data[idx + 2] = Math.round(rgb[2]);
      img.data[idx + 3] = 255;

      const bv = Math.round(clamp(128 + cirrus * 44 + (wind - 0.5) * 26, 0, 255));
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  return {
    map: toTexture(canvas, { srgb: true, repeat: true }),
    bumpMap: toTexture(bumpCanvas, { srgb: false, repeat: true }),
  };
}

function generatePlutoTextures() {
  const w = 1024;
  const h = 512;
  const canvas = createCanvas(w, h);
  const bumpCanvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  const bImg = bCtx.createImageData(w, h);

  const craters = makeCraters(6011, 56, 0.032, 0.15);
  const rowCraters = [];
  const craterOut = { height: 0, ejecta: 0 };
  const rgb = [0, 0, 0];
  const plutoLight = [216, 198, 176];
  const plutoDark = [110, 62, 48];
  const { lon: lonArr, cosLon, sinLon } = getLonTrig(w);
  const heartLon = 0.5 * TAU;

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    const lat = v * Math.PI;
    const sinLat = Math.sin(lat);
    const sy = Math.cos(lat);
    filterRowCraters(sy, craters, rowCraters);
    for (let x = 0; x < w; x++) {
      const lon = lonArr[x];
      const sx = cosLon[x] * sinLat;
      const sz = sinLon[x] * sinLat;
      const idx = (y * w + x) * 4;

      const n = fbm3D(sx * 3.0, sy * 3.0, sz * 3.0, 4, 6037);
      const fine = fbm3D(sx * 11.0, sy * 11.0, sz * 11.0, 3, 6101);
      sampleCraters(sx, sy, sz, rowCraters, craterOut);
      const cH = craterOut.height;
      // Tholin reddish-brown equatorial dark belt (Cthulhu Macula)
      const macula = smoothstep(0.55, 0.1, Math.abs(sy + 0.12)) * smoothstep(0.32, 0.68, n);
      mixRGBTo(rgb, plutoLight, plutoDark, macula * 0.88);
      mixRGBScalar(rgb, 234, 222, 208, smoothstep(0.58, 0.9, n * 0.7 + fine * 0.3) * 0.45);

      // Iconic heart-shaped Tombaugh Regio ice plain with polygonal nitrogen-ice convection texture!
      let dLon = lon - heartLon;
      if (dLon > Math.PI) dLon -= TAU;
      if (dLon < -Math.PI) dLon += TAU;
      const hx = dLon / 0.36;
      const hy = (sy - 0.06) / 0.30;
      const a = hx * hx + hy * hy - 0.72;
      const heartVal = a * a * a - hx * hx * hy * hy * hy * 1.45;
      const heartEdgeNoise = (fine - 0.5) * 0.08;
      const heartMask = smoothstep(0.08, -0.06, heartVal + heartEdgeNoise);

      const iceCell = ridged3D(sx * 18.0, sy * 18.0, sz * 18.0, 2, 6221);
      const nitrogenTone = 236 + iceCell * 18;
      mixRGBScalar(rgb, nitrogenTone, nitrogenTone - 4, nitrogenTone - 12, heartMask * 0.94);

      img.data[idx] = Math.round(clamp(rgb[0], 0, 255));
      img.data[idx + 1] = Math.round(clamp(rgb[1], 0, 255));
      img.data[idx + 2] = Math.round(clamp(rgb[2], 0, 255));
      img.data[idx + 3] = 255;

      const bv = Math.round(clamp(128 + (n - 0.5) * 40 + (fine - 0.5) * 20 + cH * 65 * (1 - heartMask), 0, 255));
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  return {
    map: toTexture(canvas, { srgb: true, repeat: true }),
    bumpMap: toTexture(bumpCanvas, { srgb: false, repeat: true }),
  };
}

function generateIoTextures() {
  const w = 512;
  const h = 256;
  const canvas = createCanvas(w, h);
  const bumpCanvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  const bImg = bCtx.createImageData(w, h);
  const calderas = makeCraters(7103, 24, 0.03, 0.11);
  const rowCalderas = [];
  const craterOut = { height: 0, ejecta: 0 };
  const rgb = [0, 0, 0];
  const ioYellow = [236, 206, 78];
  const ioOrange = [216, 124, 42];
  const { cosLon, sinLon } = getLonTrig(w);

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    const lat = v * Math.PI;
    const sinLat = Math.sin(lat);
    const sy = Math.cos(lat);
    filterRowCraters(sy, calderas, rowCalderas);
    for (let x = 0; x < w; x++) {
      const sx = cosLon[x] * sinLat;
      const sz = sinLon[x] * sinLat;
      const idx = (y * w + x) * 4;

      const n1 = fbm3D(sx * 3.8, sy * 3.8, sz * 3.8, 4, 7121);
      const n2 = fbm3D(sx * 8.5, sy * 8.5, sz * 8.5, 3, 7187);
      mixRGBTo(rgb, ioYellow, ioOrange, smoothstep(0.32, 0.72, n1));
      mixRGBScalar(rgb, 142, 114, 40, smoothstep(0.55, 0.85, n2) * 0.55);
      mixRGBScalar(rgb, 248, 242, 204, smoothstep(0.7, 0.9, n1 * n2 * 1.6) * 0.65);

      sampleCraters(sx, sy, sz, rowCalderas, craterOut);
      const cH = craterOut.height;
      if (cH < -0.1) {
        // Dark volcanic caldera pit with orange sulfur halo
        mixRGBScalar(rgb, 46, 32, 22, clamp(-cH * 1.2, 0, 0.92));
      } else if (cH > 0.04) {
        mixRGBScalar(rgb, 238, 102, 34, clamp(cH * 2.2, 0, 0.7));
      }

      img.data[idx] = Math.round(rgb[0]);
      img.data[idx + 1] = Math.round(rgb[1]);
      img.data[idx + 2] = Math.round(rgb[2]);
      img.data[idx + 3] = 255;

      const bv = Math.round(clamp(128 + (n2 - 0.5) * 44 + cH * 64, 0, 255));
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  return {
    map: toTexture(canvas, { srgb: true, repeat: true }),
    bumpMap: toTexture(bumpCanvas, { srgb: false, repeat: true }),
  };
}

function generateEuropaTextures() {
  const w = 512;
  const h = 256;
  const canvas = createCanvas(w, h);
  const bumpCanvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  const bImg = bCtx.createImageData(w, h);

  // Great-circle tectonic crack planes
  const rng = mulberry32(7307);
  const planes = [];
  for (let i = 0; i < 18; i++) {
    const a = rng() * TAU;
    const b = (rng() * 2 - 1) * 0.95;
    const s = Math.sqrt(1 - b * b);
    planes.push({ x: Math.cos(a) * s, y: b, z: Math.sin(a) * s, width: lerp(0.012, 0.032, rng()) });
  }

  const rgb = [0, 0, 0];
  const eurDark = [194, 212, 226];
  const eurLight = [236, 244, 248];
  const { cosLon, sinLon } = getLonTrig(w);

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    const lat = v * Math.PI;
    const sinLat = Math.sin(lat);
    const sy = Math.cos(lat);
    for (let x = 0; x < w; x++) {
      const sx = cosLon[x] * sinLat;
      const sz = sinLon[x] * sinLat;
      const idx = (y * w + x) * 4;

      const ice = fbm3D(sx * 3.5, sy * 3.5, sz * 3.5, 4, 7331);
      const warp = (fbm3D(sx * 6.0, sy * 6.0, sz * 6.0, 3, 7393) - 0.5) * 0.08;
      mixRGBTo(rgb, eurDark, eurLight, ice);

      let crack = 0;
      for (let i = 0; i < planes.length; i++) {
        const p = planes[i];
        const dist = Math.abs(sx * p.x + sy * p.y + sz * p.z + warp);
        if (dist < p.width) {
          crack = Math.max(crack, 1 - dist / p.width);
        }
      }

      mixRGBScalar(rgb, 146, 84, 56, crack * 0.85);
      img.data[idx] = Math.round(rgb[0]);
      img.data[idx + 1] = Math.round(rgb[1]);
      img.data[idx + 2] = Math.round(rgb[2]);
      img.data[idx + 3] = 255;

      const bv = Math.round(clamp(142 - crack * 62 + (ice - 0.5) * 20, 0, 255));
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  return {
    map: toTexture(canvas, { srgb: true, repeat: true }),
    bumpMap: toTexture(bumpCanvas, { srgb: false, repeat: true }),
  };
}

function generateGanymedeTextures() {
  const w = 512;
  const h = 256;
  const canvas = createCanvas(w, h);
  const bumpCanvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  const bImg = bCtx.createImageData(w, h);
  const craters = makeCraters(7507, 50, 0.03, 0.16);
  const rowCraters = [];
  const craterOut = { height: 0, ejecta: 0 };
  const rgb = [0, 0, 0];
  const ganyDark = [96, 88, 78];
  const ganyLight = [186, 178, 168];
  const { cosLon, sinLon } = getLonTrig(w);

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    const lat = v * Math.PI;
    const sinLat = Math.sin(lat);
    const sy = Math.cos(lat);
    filterRowCraters(sy, craters, rowCraters);
    for (let x = 0; x < w; x++) {
      const sx = cosLon[x] * sinLat;
      const sz = sinLon[x] * sinLat;
      const idx = (y * w + x) * 4;

      const patch = fbm3D(sx * 2.5, sy * 2.5, sz * 2.5, 4, 7523);
      const groove = Math.sin((sx * 18 + sy * 12 + sz * 16) + patch * 5.0) * 0.5 + 0.5;
      sampleCraters(sx, sy, sz, rowCraters, craterOut);
      const cH = craterOut.height;
      const ejecta = craterOut.ejecta;

      const isLight = smoothstep(0.45, 0.62, patch);
      mixRGBTo(rgb, ganyDark, ganyLight, isLight);
      mixRGBScalar(rgb, 212, 206, 198, isLight * groove * 0.25 + ejecta * 0.45);

      img.data[idx] = Math.round(rgb[0]);
      img.data[idx + 1] = Math.round(rgb[1]);
      img.data[idx + 2] = Math.round(rgb[2]);
      img.data[idx + 3] = 255;

      const bv = Math.round(clamp(128 + isLight * (groove - 0.5) * 34 + cH * 66, 0, 255));
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  return {
    map: toTexture(canvas, { srgb: true, repeat: true }),
    bumpMap: toTexture(bumpCanvas, { srgb: false, repeat: true }),
  };
}

function generateTitanTextures() {
  const w = 768;
  const h = 384;
  const canvas = createCanvas(w, h);
  const bumpCanvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  const bImg = bCtx.createImageData(w, h);

  const brightGold = [248, 206, 122];
  const warmAmber = [224, 152, 66];
  const deepOchre = [166, 94, 34];
  const polarHood = [118, 86, 62];
  const rgb = [0, 0, 0];
  const { cosLon, sinLon } = getLonTrig(w);

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    const lat = v * Math.PI;
    const sinLat = Math.sin(lat);
    const sy = Math.cos(lat);
    for (let x = 0; x < w; x++) {
      const sx = cosLon[x] * sinLat;
      const sz = sinLon[x] * sinLat;
      const idx = (y * w + x) * 4;

      // Swirling golden-amber methane haze bands
      const swirl = (fbm3D(sx * 2.6, sy * 6.2, sz * 2.6, 4, 8311) - 0.5) * 0.14;
      const haze1 = fbm3D(sx * 3.4 + swirl, (sy + swirl) * 7.5, sz * 3.4 - swirl, 4, 8377);
      const haze2 = fbm3D(sx * 7.2, sy * 12.0, sz * 7.2, 3, 8443);
      const band = Math.sin((sy + swirl) * 10.5) * 0.5 + 0.5;

      mixRGBTo(rgb, deepOchre, warmAmber, smoothstep(0.2, 0.72, haze1 * 0.7 + band * 0.3));
      mixRGBScalar(rgb, brightGold[0], brightGold[1], brightGold[2], smoothstep(0.45, 0.85, haze2 * 0.65 + (1 - Math.abs(sy)) * 0.35));

      // Iconic north polar dark detached haze hood
      const northHood = smoothstep(0.68, 0.94, sy + (haze1 - 0.5) * 0.08);
      mixRGBScalar(rgb, polarHood[0], polarHood[1], polarHood[2], northHood * 0.62);

      img.data[idx] = Math.round(clamp(rgb[0], 0, 255));
      img.data[idx + 1] = Math.round(clamp(rgb[1], 0, 255));
      img.data[idx + 2] = Math.round(clamp(rgb[2], 0, 255));
      img.data[idx + 3] = 255;

      const bv = Math.round(clamp(128 + (haze2 - 0.5) * 32, 0, 255));
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  return {
    map: toTexture(canvas, { srgb: true, repeat: true }),
    bumpMap: toTexture(bumpCanvas, { srgb: false, repeat: true }),
  };
}

function generateEnceladusTextures() {
  const w = 512;
  const h = 256;
  const canvas = createCanvas(w, h);
  const bumpCanvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  const bImg = bCtx.createImageData(w, h);
  const craters = makeCraters(8609, 32, 0.03, 0.12);
  const rowCraters = [];
  const craterOut = { height: 0, ejecta: 0 };
  const rgb = [0, 0, 0];
  const encDark = [212, 232, 246];
  const encLight = [248, 252, 255];
  const { cosLon, sinLon } = getLonTrig(w);

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    const lat = v * Math.PI;
    const sinLat = Math.sin(lat);
    const sy = Math.cos(lat);
    const craterMask = smoothstep(-0.3, 0.25, sy);
    filterRowCraters(sy, craters, rowCraters);
    for (let x = 0; x < w; x++) {
      const sx = cosLon[x] * sinLat;
      const sz = sinLon[x] * sinLat;
      const idx = (y * w + x) * 4;

      const frost = fbm3D(sx * 4.0, sy * 4.0, sz * 4.0, 4, 8627);
      const ridge = ridged3D(sx * 7.5, sy * 7.5, sz * 7.5, 3, 8693);
      sampleCraters(sx, sy, sz, rowCraters, craterOut);
      const cH = craterOut.height;

      mixRGBTo(rgb, encDark, encLight, smoothstep(0.25, 0.78, frost));
      mixRGBScalar(rgb, 176, 214, 238, smoothstep(0.68, 0.9, ridge) * 0.35);

      // Iconic cyan-blue south-pole "Tiger Stripes" cryo-geyser fissures (Alexandria, Cairo, Baghdad, Damascus)
      let tigerStripe = 0;
      if (sy < -0.45) {
        const southMask = smoothstep(-0.45, -0.68, sy);
        const warp = (fbm3D(sx * 6.5, sy * 6.5, sz * 6.5, 3, 8741) - 0.5) * 0.12;
        const coord = sx * 0.85 + sz * 0.52 + warp;
        // 4 parallel glowing cyan tectonic fissures
        const stripeOffsets = [-0.24, -0.08, 0.08, 0.24];
        for (let s = 0; s < stripeOffsets.length; s++) {
          const d = Math.abs(coord - stripeOffsets[s]);
          if (d < 0.032) {
            tigerStripe = Math.max(tigerStripe, (1 - d / 0.032) * southMask);
          }
        }
      }

      if (tigerStripe > 0.01) {
        mixRGBScalar(rgb, 56, 186, 252, tigerStripe * 0.92);
      }

      img.data[idx] = Math.round(clamp(rgb[0], 0, 255));
      img.data[idx + 1] = Math.round(clamp(rgb[1], 0, 255));
      img.data[idx + 2] = Math.round(clamp(rgb[2], 0, 255));
      img.data[idx + 3] = 255;

      const bv = Math.round(
        clamp(134 + (ridge - 0.5) * 32 + cH * 52 * craterMask - tigerStripe * 74, 0, 255)
      );
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  return {
    map: toTexture(canvas, { srgb: true, repeat: true }),
    bumpMap: toTexture(bumpCanvas, { srgb: false, repeat: true }),
  };
}

function generateCometTextures() {
  const w = 256;
  const h = 128;
  const canvas = createCanvas(w, h);
  const bumpCanvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  const bImg = bCtx.createImageData(w, h);

  const rgb = [0, 0, 0];
  const rockDark = [54, 58, 66];
  const rockLight = [108, 114, 124];
  const { cosLon, sinLon } = getLonTrig(w);

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    const lat = v * Math.PI;
    const sinLat = Math.sin(lat);
    const sy = Math.cos(lat);
    for (let x = 0; x < w; x++) {
      const sx = cosLon[x] * sinLat;
      const sz = sinLon[x] * sinLat;
      const idx = (y * w + x) * 4;

      const rock = fbm3D(sx * 4.5, sy * 4.5, sz * 4.5, 4, 8111);
      const ridge = ridged3D(sx * 7.5, sy * 7.5, sz * 7.5, 3, 8191);
      const iceVent = smoothstep(0.73, 0.88, ridge);

      mixRGBTo(rgb, rockDark, rockLight, rock);
      mixRGBScalar(rgb, 168, 228, 252, iceVent * 0.72);

      img.data[idx] = Math.round(rgb[0]);
      img.data[idx + 1] = Math.round(rgb[1]);
      img.data[idx + 2] = Math.round(rgb[2]);
      img.data[idx + 3] = 255;

      const bv = Math.round(clamp(128 + (rock - 0.5) * 90 + (ridge - 0.5) * 70, 0, 255));
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  return {
    map: toTexture(canvas, { srgb: true, repeat: true }),
    bumpMap: toTexture(bumpCanvas, { srgb: false, repeat: true }),
  };
}

export function getBodyTextures(bodyId) {
  if (textureCache.has(bodyId)) {
    return textureCache.get(bodyId);
  }

  let result;
  switch (bodyId) {
    case 'earth':
      result = generateEarthTextures();
      break;
    case 'jupiter':
      result = generateJupiterTextures();
      break;
    case 'saturn':
      result = generateSaturnTextures();
      break;
    case 'mercury':
      result = generateCrateredBodyTextures({
        seed: 1009,
        baseLight: [168, 162, 154],
        baseDark: [92, 88, 84],
        craterCount: 120,
        width: 768,
        height: 384,
      });
      break;
    case 'mars':
      result = generateCrateredBodyTextures({
        seed: 2003,
        baseLight: [226, 128, 76],
        baseDark: [118, 50, 32],
        accentColor: [240, 158, 100],
        craterCount: 78,
        polarCaps: true,
        marineris: true,
        width: 1024,
        height: 512,
      });
      break;
    case 'ceres':
      result = generateCrateredBodyTextures({
        seed: 4519,
        baseLight: [150, 148, 144],
        baseDark: [82, 80, 78],
        craterCount: 95,
        occatorSpot: true,
        width: 512,
        height: 256,
      });
      break;
    case 'venus':
      result = generateVenusTextures();
      break;
    case 'uranus':
      result = generateUranusTextures();
      break;
    case 'neptune':
      result = generateNeptuneTextures();
      break;
    case 'pluto':
      result = generatePlutoTextures();
      break;
    case 'moon':
      result = generateCrateredBodyTextures({
        seed: 3019,
        baseLight: [208, 206, 202],
        baseDark: [108, 110, 116],
        craterCount: 95,
      });
      break;
    case 'io':
      result = generateIoTextures();
      break;
    case 'europa':
      result = generateEuropaTextures();
      break;
    case 'ganymede':
      result = generateGanymedeTextures();
      break;
    case 'callisto':
      result = generateCrateredBodyTextures({
        seed: 7817,
        baseLight: [112, 102, 92],
        baseDark: [66, 58, 52],
        craterCount: 115,
        brightCraters: true,
      });
      break;
    case 'titan':
      result = generateTitanTextures();
      break;
    case 'enceladus':
      result = generateEnceladusTextures();
      break;
    case 'comet':
      result = generateCometTextures();
      break;
    default:
      result = generateCrateredBodyTextures({
        seed: 9001,
        baseLight: [176, 178, 186],
        baseDark: [102, 106, 118],
        craterCount: 55,
      });
      break;
  }

  textureCache.set(bodyId, result);
  return result;
}

export function getRadialGlowTexture(key = 'sun', stops = [
  [0.0, 'rgba(255, 252, 232, 1.0)'],
  [0.18, 'rgba(255, 214, 128, 0.85)'],
  [0.45, 'rgba(255, 138, 42, 0.34)'],
  [0.75, 'rgba(210, 74, 18, 0.08)'],
  [1.0, 'rgba(180, 40, 10, 0.0)'],
]) {
  if (glowCache.has(key)) return glowCache.get(key);
  const size = 256;
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [offset, color] of stops) {
    grad.addColorStop(offset, color);
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = toTexture(canvas, { srgb: true, repeat: false, anisotropy: 1 });
  glowCache.set(key, tex);
  return tex;
}

export function getSoftParticleTexture() {
  if (cachedSoftParticle) return cachedSoftParticle;
  cachedSoftParticle = getRadialGlowTexture('soft_particle', [
    [0.0, 'rgba(255, 255, 255, 1.0)'],
    [0.32, 'rgba(255, 255, 255, 0.72)'],
    [0.68, 'rgba(255, 255, 255, 0.18)'],
    [1.0, 'rgba(255, 255, 255, 0.0)'],
  ]);
  return cachedSoftParticle;
}

export function getNebulaSkyTexture() {
  if (cachedNebulaSky) return cachedNebulaSky;
  const w = 512;
  const h = 256;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  const { cosLon, sinLon } = getLonTrig(w);

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    const lat = v * Math.PI;
    const sinLat = Math.sin(lat);
    const sy = Math.cos(lat);
    for (let x = 0; x < w; x++) {
      const sx = cosLon[x] * sinLat;
      const sz = sinLon[x] * sinLat;
      const idx = (y * w + x) * 4;

      // Tilted galactic plane
      const galPlane = sy * 0.78 + sx * 0.44 - sz * 0.44;
      const bandMask = Math.exp(-galPlane * galPlane * 6.8);

      const n1 = fbm3D(sx * 2.4, sy * 2.4, sz * 2.4, 4, 9203);
      const n2 = fbm3D(sx * 5.2 + n1 * 0.7, sy * 5.2, sz * 5.2 - n1 * 0.7, 4, 9311);
      const dustLane = smoothstep(0.46, 0.74, fbm3D(sx * 7.8, sy * 7.8, sz * 7.8, 3, 9419));

      // Deep observatory navy-obsidian base
      let r = 3.5;
      let g = 5.5;
      let b = 14.0;

      // Indigo-violet Milky Way glow
      const mw = bandMask * smoothstep(0.28, 0.84, n1) * (1 - dustLane * 0.58);
      r += mw * 32;
      g += mw * 28;
      b += mw * 66;

      // Warm golden-amber core nebula wisps
      const goldCloud = bandMask * smoothstep(0.52, 0.86, n2) * (1 - dustLane * 0.45);
      r += goldCloud * 42;
      g += goldCloud * 26;
      b += goldCloud * 18;

      // Subtle cyan-teal deep nebula pockets
      const tealCloud = smoothstep(0.58, 0.88, n1 * n2 * 1.9) * (0.4 + 0.6 * bandMask);
      r += tealCloud * 10;
      g += tealCloud * 34;
      b += tealCloud * 46;

      img.data[idx] = Math.round(clamp(r, 0, 255));
      img.data[idx + 1] = Math.round(clamp(g, 0, 255));
      img.data[idx + 2] = Math.round(clamp(b, 0, 255));
      img.data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  cachedNebulaSky = toTexture(canvas, { srgb: true, repeat: true, anisotropy: 1 });
  return cachedNebulaSky;
}

export function getShipHullTexture() {
  if (cachedShipHull) return cachedShipHull;
  const w = 256;
  const h = 256;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#eef3fa';
  ctx.fillRect(0, 0, w, h);

  // Subtle brushed aerospace panel seams & rivet micro-grid
  ctx.strokeStyle = 'rgba(130, 155, 195, 0.34)';
  ctx.lineWidth = 2;
  for (let i = 32; i < w; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, h);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(w, i);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = 1;
  for (let i = 34; i < w; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, h);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(180, 200, 232, 0.22)';
  ctx.fillRect(32, 32, 64, 64);
  ctx.fillRect(160, 160, 64, 64);

  cachedShipHull = toTexture(canvas, { srgb: true, repeat: true });
  return cachedShipHull;
}

export function getHazardSurfaceTexture(kind = 'rock') {
  if (kind === 'ice' && cachedIceTex) return cachedIceTex;
  if (kind !== 'ice' && cachedAsteroidTex) return cachedAsteroidTex;

  const w = 128;
  const h = 128;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  const isIce = kind === 'ice';
  const seed = isIce ? 9811 : 9721;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const nx = Math.cos((x / w) * TAU);
      const nz = Math.sin((x / w) * TAU);
      const ny = (y / h) * 2 - 1;
      const n = fbm3D(nx * 2.8, ny * 2.8, nz * 2.8, 3, seed);
      const ridge = ridged3D(nx * 5.2, ny * 5.2, nz * 5.2, 2, seed + 29);
      if (isIce) {
        const bright = 0.65 + n * 0.25 + ridge * 0.2;
        img.data[idx] = Math.round(clamp(165 * bright, 0, 255));
        img.data[idx + 1] = Math.round(clamp(225 * bright, 0, 255));
        img.data[idx + 2] = Math.round(clamp(250 * bright, 0, 255));
      } else {
        const tone = 0.48 + n * 0.36 + ridge * 0.16;
        img.data[idx] = Math.round(clamp(168 * tone, 0, 255));
        img.data[idx + 1] = Math.round(clamp(142 * tone, 0, 255));
        img.data[idx + 2] = Math.round(clamp(124 * tone, 0, 255));
      }
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = toTexture(canvas, { srgb: true, repeat: true, anisotropy: 2 });
  if (isIce) cachedIceTex = tex;
  else cachedAsteroidTex = tex;
  return tex;
}

export function disposeAllCachedTextures() {
  for (const set of textureCache.values()) {
    for (const tex of Object.values(set)) {
      if (tex && typeof tex.dispose === 'function') tex.dispose();
    }
  }
  textureCache.clear();
  for (const tex of glowCache.values()) {
    tex.dispose();
  }
  glowCache.clear();
  cachedSoftParticle = null;
  if (cachedShipHull) {
    cachedShipHull.dispose();
    cachedShipHull = null;
  }
  if (cachedAsteroidTex) {
    cachedAsteroidTex.dispose();
    cachedAsteroidTex = null;
  }
  if (cachedIceTex) {
    cachedIceTex.dispose();
    cachedIceTex = null;
  }
  if (cachedNebulaSky) {
    cachedNebulaSky.dispose();
    cachedNebulaSky = null;
  }
}

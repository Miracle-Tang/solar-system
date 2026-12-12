import { TAU, clamp, lerp } from '../../core/math.js';
import { LANDMARK_LON } from '../constants.js';
import {
  getLonTrig,
  filterRowCraters,
  noise3D,
  fbm3D,
  ridged3D,
  createCanvas,
  toTexture,
  mixRGBTo,
  mixRGBScalar,
  smoothstep,
  makeCraters,
  sampleCraters,
} from './noise.js';

export function generateEarthTextures() {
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

  const deepOcean = [18, 32, 106];
  const midOcean = [20, 104, 176];
  const shallowOcean = [62, 215, 222];
  const lushForest = [37, 121, 105];
  const savanna = [124, 172, 105];
  const desert = [231, 171, 117];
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

      const wx = fbm3D(sx * 1.9 + 3.1, sy * 1.9, sz * 1.9 - 1.4, 3, 11) * 0.55;
      const wz = fbm3D(sx * 1.9 - 2.3, sy * 1.9 + 1.8, sz * 1.9, 3, 19) * 0.55;
      const continent = fbm3D((sx + wx) * 2.15, (sy + wx * 0.3) * 2.15, (sz + wz) * 2.15, 5, 101);
      const detail = fbm3D(sx * 7.5, sy * 7.5, sz * 7.5, 4, 211);
      const ridge = ridged3D(sx * 5.2, sy * 5.2, sz * 5.2, 4, 307);

      const coastDetail = noise3D(sx * 23, sy * 23, sz * 23, 249) - 0.5;
      const elevation = continent * 0.82 + detail * 0.18 + ridge * 0.08 + coastDetail * 0.023;
      const seaLevel = 0.535;

      const iceNoise = fbm3D(sx * 5.0, sy * 5.0, sz * 5.0, 3, 409) * 0.08;
      const iceFactor = smoothstep(0.84, 0.91, absLat + iceNoise);

      let bumpVal = 110;
      let roughVal = 66;
      let cityVal = 0;

      if (elevation < seaLevel) {
        const depth = clamp((seaLevel - elevation) / 0.24, 0, 1);
        const shelf = smoothstep(0.19, 0.0, depth);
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

        if (absLat < 0.78 && hNorm < 0.45) {
          const coastBias = smoothstep(0.22, 0.02, hNorm);
          const urbanRegion = fbm3D(sx * 6.5, sy * 6.5, sz * 6.5, 3, 613);
          const fineHub = fbm3D(sx * 24.0, sy * 24.0, sz * 24.0, 2, 701);
          const sparkle = noise3D(sx * 54.0, sy * 54.0, sz * 54.0, 811);
          const cluster = smoothstep(0.52, 0.74, urbanRegion + coastBias * 0.16);
          const hub = smoothstep(0.61, 0.81, fineHub);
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

      const windowLight = cityVal > 0 ? noise3D(sx * 196, sy * 196, sz * 196, 832) : 0;
      const glow = Math.pow(cityVal, 1.12) * (0.34 + smoothstep(0.42, 0.75, windowLight) * 0.94);
      nImg.data[idx] = Math.round(clamp(glow * 255, 0, 255));
      nImg.data[idx + 1] = Math.round(clamp(glow * 204, 0, 255));
      nImg.data[idx + 2] = Math.round(clamp(glow * 112, 0, 255));
      nImg.data[idx + 3] = 255;

      const swirl = fbm3D(sx * 3.1, sy * 4.5, sz * 3.1, 3, 911) * 0.75;
      const c1 = fbm3D((sx + swirl * 0.45) * 4.2, sy * 6.0, (sz - swirl * 0.45) * 4.2, 5, 977);
      const c2 = fbm3D(sx * 11.0 + swirl, sy * 11.0, sz * 11.0 - swirl, 3, 1021);
      const ribbon = Math.sin(sy * 35 + swirl * 29 + c2 * 7);
      const cloudMask = smoothstep(0.425, 0.735, c1 * 0.64 + c2 * 0.36 + ribbon * 0.046);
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

export function generateCrateredBodyTextures({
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

export function generateVenusTextures() {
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

export function generatePlutoTextures() {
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
  const heartLon = LANDMARK_LON.plutoTombaughHeart;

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
      const macula = smoothstep(0.55, 0.1, Math.abs(sy + 0.12)) * smoothstep(0.32, 0.68, n);
      mixRGBTo(rgb, plutoLight, plutoDark, macula * 0.88);
      mixRGBScalar(rgb, 234, 222, 208, smoothstep(0.58, 0.9, n * 0.7 + fine * 0.3) * 0.45);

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

export function generateCometTextures() {
  const w = 512;
  const h = 256;
  const canvas = createCanvas(w, h);
  const bumpCanvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  const bImg = bCtx.createImageData(w, h);

  const rgb = [0, 0, 0];
  const rockDark = [27, 29, 87];
  const rockLight = [85, 147, 205];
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
      const fracture = Math.abs(rock - 0.48 + (ridge - 0.5) * 0.055);
      const branch = smoothstep(0.38, 0.58, ridge) * smoothstep(0.028, 0.003, fracture);
      const iceVent = Math.max(branch, smoothstep(0.70, 0.91, ridge));

      mixRGBTo(rgb, rockDark, rockLight, rock);
      mixRGBScalar(rgb, 155, 251, 255, iceVent);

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

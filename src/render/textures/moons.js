import { TAU, clamp, lerp, mulberry32 } from '../../core/math.js';
import {
  getLonTrig,
  filterRowCraters,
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

export function generateIoTextures() {
  const w = 512;
  const h = 256;
  const canvas = createCanvas(w, h);
  const bumpCanvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  const bImg = bCtx.createImageData(w, h);
  const calderas = makeCraters(7103, 25, 0.024, 0.135);
  const rowCalderas = [];
  const craterOut = { height: 0, ejecta: 0 };
  const rgb = [0, 0, 0];
  const ioYellow = [238, 211, 110];
  const ioOrange = [201, 131, 54];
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
      mixRGBScalar(rgb, 246, 235, 199, smoothstep(0.60, 0.88, n1 * n2 * 1.7) * 0.62);

      sampleCraters(sx, sy, sz, rowCalderas, craterOut);
      const cH = craterOut.height;
      const vent = smoothstep(0.11, 0.44, -cH);
      const halo = smoothstep(0.016, 0.13, Math.max(cH, craterOut.ejecta));
      mixRGBScalar(rgb, 167, 71, 40, halo * 0.65);
      mixRGBScalar(rgb, 57, 39, 31, vent * 0.88);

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

export function generateEuropaTextures() {
  const w = 512;
  const h = 256;
  const canvas = createCanvas(w, h);
  const bumpCanvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  const bImg = bCtx.createImageData(w, h);

  const rng = mulberry32(7307);
  const planes = [];
  for (let i = 0; i < 28; i++) {
    const a = rng() * TAU;
    const b = (rng() * 2 - 1) * 0.95;
    const s = Math.sqrt(1 - b * b);
    const major = i < 9;
    const width = major ? lerp(0.013, 0.025, rng()) : lerp(0.004, 0.011, rng());
    planes.push({ x: Math.cos(a) * s, y: b, z: Math.sin(a) * s, width, strength: major ? 1 : 0.34 });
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
      const frost = smoothstep(0.40, 0.72, ice + warp * 2);
      mixRGBScalar(rgb, 244, 247, 241, frost * 0.28);

      let crack = 0;
      let ridge = 0;
      for (let i = 0; i < planes.length; i++) {
        const p = planes[i];
        const dist = Math.abs(sx * p.x + sy * p.y + sz * p.z + warp);
        if (dist < p.width) {
          const centerDist = dist / p.width;
          crack = Math.max(crack, (1 - centerDist) * p.strength);
          ridge = Math.max(ridge, smoothstep(0.28, 0.55, centerDist) * (1 - smoothstep(0.55, 0.96, centerDist)) * p.strength);
        }
      }

      mixRGBScalar(rgb, 125, 78, 62, crack * 0.9);
      mixRGBScalar(rgb, 246, 250, 251, ridge * 0.36);
      img.data[idx] = Math.round(rgb[0]);
      img.data[idx + 1] = Math.round(rgb[1]);
      img.data[idx + 2] = Math.round(rgb[2]);
      img.data[idx + 3] = 255;

      const bv = Math.round(clamp(142 - crack * 62 + ridge * 24 + (ice - 0.5) * 20, 0, 255));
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

export function generateGanymedeTextures() {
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

export function generateTitanTextures() {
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

      const swirl = (fbm3D(sx * 2.6, sy * 6.2, sz * 2.6, 4, 8311) - 0.5) * 0.14;
      const haze1 = fbm3D(sx * 3.4 + swirl, (sy + swirl) * 7.5, sz * 3.4 - swirl, 4, 8377);
      const haze2 = fbm3D(sx * 7.2, sy * 12.0, sz * 7.2, 3, 8443);
      const band = Math.sin((sy + swirl) * 10.5) * 0.5 + 0.5;

      mixRGBTo(rgb, deepOchre, warmAmber, smoothstep(0.2, 0.72, haze1 * 0.7 + band * 0.3));
      mixRGBScalar(rgb, brightGold[0], brightGold[1], brightGold[2], smoothstep(0.45, 0.85, haze2 * 0.65 + (1 - Math.abs(sy)) * 0.35));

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

export function generateEnceladusTextures() {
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

      let tigerStripe = 0;
      if (sy < -0.45) {
        const southMask = smoothstep(-0.45, -0.68, sy);
        const warp = (fbm3D(sx * 6.5, sy * 6.5, sz * 6.5, 3, 8741) - 0.5) * 0.12;
        const coord = sx * 0.85 + sz * 0.52 + warp;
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

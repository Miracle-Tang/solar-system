import { TAU, clamp } from '../../core/math.js';
import { fbm3D, ridged3D, createCanvas, toTexture } from './noise.js';

let cachedShipHull = null;
let cachedAsteroidTex = null;
let cachedIceTex = null;
const glowCache = new Map();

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

export function getShipHullTexture() {
  if (cachedShipHull) return cachedShipHull;
  const w = 256;
  const h = 256;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#eef3fa';
  ctx.fillRect(0, 0, w, h);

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

export function disposeMiscTextures() {
  for (const tex of glowCache.values()) {
    tex.dispose();
  }
  glowCache.clear();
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
}

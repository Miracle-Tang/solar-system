import { TAU, clamp, lerp, mulberry32 } from '../../core/math.js';
import { LANDMARK_LON } from '../constants.js';
import {
  getLonTrig,
  fbm3D,
  createCanvas,
  toTexture,
  mixRGBTo,
  mixRGBScalar,
  smoothstep,
  expBand,
} from './noise.js';

export function generateJupiterTextures() {
  const w = 1024;
  const h = 512;
  const albedoCanvas = createCanvas(w, h);
  const bumpCanvas = createCanvas(w, h);
  const aCtx = albedoCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const aImg = aCtx.createImageData(w, h);
  const bImg = bCtx.createImageData(w, h);

  const palette = [
    [242, 228, 200],
    [255, 155, 94],
    [169, 66, 76],
    [232, 212, 182],
    [217, 100, 62],
    [123, 110, 167],
    [224, 188, 138],
  ];

  const grsLon = LANDMARK_LON.jupiterGreatRedSpot;
  const grsLat = -0.37;
  const grsCore = [194, 58, 34];
  const grsSwirl = [232, 118, 62];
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

      const warp1 = fbm3D(sx * 2.6, sy * 7.5, sz * 2.6, 4, 1201) - 0.5;
      const eddy = fbm3D(sx * 6.5 + warp1 * 1.4, sy * 15.0, sz * 6.5 - warp1 * 1.4, 4, 1277) - 0.5;
      const fine = fbm3D(sx * 14.0, sy * 22.0, sz * 14.0, 3, 1361) - 0.5;

      const warpedY = sy + warp1 * 0.12 + eddy * 0.065;
      const bandCoord = (warpedY + 1) * 5.8 + Math.sin(warpedY * 18.0) * 0.35;
      const bIdx = Math.abs(Math.floor(bandCoord)) % palette.length;
      const bNext = (bIdx + 1) % palette.length;
      const frac = smoothstep(0.15, 0.85, bandCoord - Math.floor(bandCoord));
      mixRGBTo(rgb, palette[bIdx], palette[bNext], frac);

      const marble = clamp(0.5 + eddy * 0.9 + fine * 0.5, 0, 1);
      mixRGBScalar(rgb, 246, 234, 212, marble * 0.18);
      // Stretch the existing eddies into thin filaments along the zonal jets.
      const jet = warpedY * 124 + eddy * 5 + fine * 2;
      const strands = Math.sin(jet) + 0.45 * Math.sin(jet * 2.3 + warp1 * 9);
      mixRGBScalar(rgb, 255, 239, 210, smoothstep(0.28, 1.42, strands) * 0.22);
      mixRGBScalar(rgb, 98, 55, 38, smoothstep(-0.22, -1.35, strands) * 0.16);
      const polar = smoothstep(0.68, 0.96, Math.abs(sy));
      mixRGBScalar(rgb, 112, 108, 122, polar * 0.55);

      let dLon = lon - grsLon;
      if (dLon > Math.PI) dLon -= TAU;
      if (dLon < -Math.PI) dLon += TAU;
      const dLat = sy - grsLat;
      const gx = dLon / 0.25;
      const gy = dLat / 0.105;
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
          const spiral = Math.sin(theta * 3 + gd * 19 + swirlNoise * 5);
          mixRGBTo(spotCol, grsCore, grsSwirl, clamp(ring * 1.4 + swirlNoise * 0.55, 0, 1));
          mixRGBScalar(spotCol, 245, 168, 112, smoothstep(0.32, 0.0, gd) * 0.45);
          mixRGBScalar(spotCol, 255, 210, 157, (spiral + 1) * 0.15 * ring);
          mixRGBTo(rgb, rgb, spotCol, smoothstep(1.0, 0.75, gd));
          stormHeight = core * 70;
        }
        if (gd > 0.85) {
          const collar = smoothstep(0.85, 1, gd) * smoothstep(1.35, 1.0, gd) * 0.45;
          mixRGBScalar(rgb, 242, 232, 214, collar);
        }
      }

      for (let i = 0; i < ovals.length; i++) {
        const ov = ovals[i];
        let oLon = lon - ov.lon;
        if (oLon > Math.PI) oLon -= TAU;
        if (oLon < -Math.PI) oLon += TAU;
        if (Math.abs(sy - ov.lat) >= ov.ry || Math.abs(oLon) >= ov.rx) continue;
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

export function generateSaturnTextures() {
  const w = 1024;
  const h = 512;
  const albedoCanvas = createCanvas(w, h);
  const aCtx = albedoCanvas.getContext('2d');
  const aImg = aCtx.createImageData(w, h);

  const bands = [
    [250, 214, 147],
    [255, 180, 127],
    [197, 123, 146],
    [255, 222, 166],
    [244, 159, 107],
    [255, 204, 163],
  ];

  const rgb = [0, 0, 0];
  const { cosLon, sinLon } = getLonTrig(w);

  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    const latAngle = v * Math.PI;
    const sinLat = Math.sin(latAngle);
    const sy = Math.cos(latAngle);

    const northPole = smoothstep(0.76, 0.97, sy);
    const southPole = smoothstep(0.78, 0.97, -sy);
    for (let x = 0; x < w; x++) {
      const sx = cosLon[x] * sinLat;
      const sz = sinLon[x] * sinLat;
      const idx = (y * w + x) * 4;

      const gentleWarp = (fbm3D(sx * 3.0, sy * 9.0, sz * 3.0, 3, 2101) - 0.5) * 0.079;
      const yw = sy + gentleWarp;
      const coord = (yw + 1) * 4.5 + Math.sin(yw * 16) * 0.2;
      const bi = Math.abs(Math.floor(coord)) % bands.length;
      const bn = (bi + 1) % bands.length;
      const f = smoothstep(0.32, 0.78, coord - Math.floor(coord));
      mixRGBTo(rgb, bands[bi], bands[bn], f);
      const fineBands = Math.sin(yw * 125 + gentleWarp * 13) * 0.6 + Math.sin(yw * 218) * 0.4;
      const haze = 0.071 * (1 + fineBands);
      mixRGBScalar(rgb, 141, 112, 85, haze);
      mixRGBScalar(rgb, 249, 236, 203, (0.145 - haze) * 0.72);

      mixRGBScalar(rgb, 132, 146, 152, northPole * 0.55);
      mixRGBScalar(rgb, 168, 154, 124, southPole * 0.35);
      if (sy > 0.94) {
        // Distance to six jet fronts in the polar plane, continuous at the UV seam.
        const edge = Math.max(Math.abs(sx), 0.5 * Math.abs(sx) + 0.8660254 * Math.abs(sz));
        const jet = edge - 0.22 + gentleWarp * 0.45;
        mixRGBScalar(rgb, 57, 115, 126, smoothstep(0.012, -0.018, jet) * 0.72);
        mixRGBScalar(rgb, 211, 232, 204, expBand(jet, 0.009) * 0.72);
        mixRGBScalar(rgb, 211, 177, 119, expBand(sinLat - 0.052, 0.014) * 0.76);
        mixRGBScalar(rgb, 37, 57, 70, smoothstep(0.05, 0.025, sinLat) * 0.9);
      }

      aImg.data[idx] = Math.round(clamp(rgb[0], 0, 255));
      aImg.data[idx + 1] = Math.round(clamp(rgb[1], 0, 255));
      aImg.data[idx + 2] = Math.round(clamp(rgb[2], 0, 255));
      aImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);

  const rw = 1024;
  const rh = 32;
  const ringCanvas = createCanvas(rw, rh);
  const rCtx = ringCanvas.getContext('2d');
  const rImg = rCtx.createImageData(rw, rh);
  const rng = mulberry32(2207);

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
      const edge = smoothstep(0.04, 0.09, t);
      alpha = edge * lerp(0.14, 0.34, ringletProfile[x]);
      mixRGBTo(rgb, [164, 150, 130], [198, 180, 152], colorShift[x]);
    } else if (t < 0.565) {
      const innerRamp = smoothstep(0.21, 0.26, t);
      const outerRamp = smoothstep(0.57, 0.555, t);
      alpha = innerRamp * outerRamp * lerp(0.68, 0.96, ringletProfile[x]);
      mixRGBTo(rgb, [212, 186, 140], [248, 236, 210], colorShift[x]);
    } else if (t < 0.63) {
      const rim = Math.min(smoothstep(0.565, 0.575, t), smoothstep(0.63, 0.62, t));
      alpha = lerp(0.16, 0.045, rim);
      rgb[0] = 132; rgb[1] = 124; rgb[2] = 114;
    } else if (t < 0.915) {
      const inA = smoothstep(0.625, 0.64, t) * smoothstep(0.92, 0.905, t);
      let aVal = inA * lerp(0.46, 0.74, ringletProfile[x]);
      if (t > 0.836 && t < 0.854) {
        const encke = Math.min(smoothstep(0.836, 0.841, t), smoothstep(0.854, 0.849, t));
        aVal *= lerp(1.0, 0.06, encke);
      }
      if (t > 0.896 && t < 0.903) {
        aVal *= 0.18;
      }
      alpha = aVal;
      mixRGBTo(rgb, [198, 182, 158], [234, 222, 198], colorShift[x]);
    } else if (t > 0.945 && t < 0.972) {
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

export function generateUranusTextures() {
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
      mixRGBScalar(rgb, 216, 250, 252, polar * 0.55 + collar * 0.25);

      img.data[idx] = Math.round(rgb[0]);
      img.data[idx + 1] = Math.round(rgb[1]);
      img.data[idx + 2] = Math.round(rgb[2]);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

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

export function generateNeptuneTextures() {
  const w = 1024;
  const h = 512;
  const canvas = createCanvas(w, h);
  const bumpCanvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  const bImg = bCtx.createImageData(w, h);

  const spotLon = LANDMARK_LON.neptuneDarkSpot;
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

      const stream = Math.sin(sy * 64 + wind * 7 + streak * 4);
      const cirrus = smoothstep(0.62, 0.76, streak + stream * 0.05) * latFade;
      mixRGBScalar(rgb, 99, 58, 200, smoothstep(-0.25, -0.97, stream) * wind * 0.47);
      mixRGBScalar(rgb, 60, 226, 255, smoothstep(0.38, 0.96, stream) * streak * 0.4);
      mixRGBScalar(rgb, 224, 244, 255, cirrus * 0.72);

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

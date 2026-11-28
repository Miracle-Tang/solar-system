import {
  generateEarthTextures,
  generateCrateredBodyTextures,
  generateVenusTextures,
  generatePlutoTextures,
  generateCometTextures,
} from './terrestrial.js';
import {
  generateJupiterTextures,
  generateSaturnTextures,
  generateUranusTextures,
  generateNeptuneTextures,
} from './gasGiants.js';
import {
  generateIoTextures,
  generateEuropaTextures,
  generateGanymedeTextures,
  generateTitanTextures,
  generateEnceladusTextures,
} from './moons.js';
import {
  getRadialGlowTexture,
  getShipHullTexture,
  getHazardSurfaceTexture,
  disposeMiscTextures,
} from './misc.js';

export { getRadialGlowTexture, getShipHullTexture, getHazardSurfaceTexture };

const textureCache = new Map();

export const BODY_TEXTURE_GENERATORS = {
  earth: generateEarthTextures,
  jupiter: generateJupiterTextures,
  saturn: generateSaturnTextures,
  venus: generateVenusTextures,
  uranus: generateUranusTextures,
  neptune: generateNeptuneTextures,
  pluto: generatePlutoTextures,
  io: generateIoTextures,
  europa: generateEuropaTextures,
  ganymede: generateGanymedeTextures,
  titan: generateTitanTextures,
  enceladus: generateEnceladusTextures,
  comet: generateCometTextures,
  mercury: () => generateCrateredBodyTextures({
    seed: 1009,
    baseLight: [168, 162, 154],
    baseDark: [92, 88, 84],
    craterCount: 120,
    width: 768,
    height: 384,
  }),
  mars: () => generateCrateredBodyTextures({
    seed: 2003,
    baseLight: [226, 128, 76],
    baseDark: [118, 50, 32],
    accentColor: [240, 158, 100],
    craterCount: 78,
    polarCaps: true,
    marineris: true,
    width: 1024,
    height: 512,
  }),
  ceres: () => generateCrateredBodyTextures({
    seed: 4519,
    baseLight: [150, 148, 144],
    baseDark: [82, 80, 78],
    craterCount: 95,
    occatorSpot: true,
    width: 512,
    height: 256,
  }),
  moon: () => generateCrateredBodyTextures({
    seed: 3019,
    baseLight: [208, 206, 202],
    baseDark: [108, 110, 116],
    craterCount: 95,
  }),
  callisto: () => generateCrateredBodyTextures({
    seed: 7817,
    baseLight: [112, 102, 92],
    baseDark: [66, 58, 52],
    craterCount: 115,
    brightCraters: true,
  }),
};

const DEFAULT_CRATERED_OPTIONS = {
  seed: 9001,
  baseLight: [176, 178, 186],
  baseDark: [102, 106, 118],
  craterCount: 55,
};

export function getBodyTextures(bodyId) {
  if (textureCache.has(bodyId)) {
    return textureCache.get(bodyId);
  }
  const generator = BODY_TEXTURE_GENERATORS[bodyId];
  const result = generator ? generator() : generateCrateredBodyTextures(DEFAULT_CRATERED_OPTIONS);
  textureCache.set(bodyId, result);
  return result;
}

export function disposeAllCachedTextures() {
  for (const set of textureCache.values()) {
    for (const tex of Object.values(set)) {
      if (tex && typeof tex.dispose === 'function') tex.dispose();
    }
  }
  textureCache.clear();
  disposeMiscTextures();
}

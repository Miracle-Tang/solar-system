// Compatibility barrel: procedural textures live in src/render/textures/
export {
  BODY_TEXTURE_GENERATORS,
  getBodyTextures,
  getRadialGlowTexture,
  getShipHullTexture,
  getHazardSurfaceTexture,
  disposeAllCachedTextures,
} from './textures/index.js';

/**
 * Declarative visual & framing profiles for celestial bodies (SSOT for solarObjects + sceneManager).
 * Adding a new body only requires adding an optional entry here; omitted bodies use clean defaults.
 */

export const EAGER_TEXTURE_BODIES = new Set(['earth', 'moon', 'saturn']);

export const PLANET_SHADER_CONFIGS = {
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
  io: { rimColor: 0xffcf72, rimIntensity: 0.20, rimPower: 3.4, bumpScale: 0.16, roughness: 0.87, diffuseWrap: 0.13 },
  europa: { rimColor: 0xbae6fd, rimIntensity: 0.29, rimPower: 3.1, bumpScale: 0.19, roughness: 0.45, specularStrength: 0.25, diffuseWrap: 0.12 },
  ganymede: { rimColor: 0xd6d3d1, rimIntensity: 0.2, rimPower: 3.6, bumpScale: 0.16, roughness: 0.76, specularStrength: 0.1 },
  callisto: { rimColor: 0xbcb6aa, rimIntensity: 0.16, rimPower: 3.8, bumpScale: 0.18, roughness: 0.88 },
  enceladus: { rimColor: 0xa5f3fc, rimIntensity: 0.54, rimPower: 2.8, bumpScale: 0.14, roughness: 0.24, specularStrength: 0.38 },
  titan: { rimColor: 0xffa83e, rimIntensity: 0.78, rimPower: 2.35, bumpScale: 0.08, roughness: 0.74, diffuseWrap: 0.26, terminatorStrength: 0.18, isTitanHaze: true },
};

export const ATMO_CONFIGS = {
  venus: { color: 0xffd076, intensity: 0.72, power: 2.35, scale: 1.19, limbRatio: 0.54 },
  mars: { color: 0xf07d4c, intensity: 0.42, power: 2.8, scale: 1.16, limbRatio: 0.5 },
  jupiter: { color: 0xf0c994, intensity: 0.36, power: 2.9, scale: 1.15, limbRatio: 0.49 },
  saturn: { color: 0xf4dca4, intensity: 0.32, power: 3.0, scale: 1.15, limbRatio: 0.49 },
  titan: { color: 0xffa63b, intensity: 0.92, power: 2.1, scale: 1.24, limbRatio: 0.59 },
  enceladus: { color: 0xa2ecff, intensity: 0.56, power: 2.6, scale: 1.17, limbRatio: 0.52 },
  uranus: { color: 0x8ef0f5, intensity: 0.54, power: 2.5, scale: 1.18, limbRatio: 0.53 },
  neptune: { color: 0x4b8cff, intensity: 0.68, power: 2.4, scale: 1.18, limbRatio: 0.53 },
};

function jupiterMoonCamera(side, distanceInRadii) {
  return ({ pos, size, sweep, isPreview, getBodyPosition }) => {
    const jupiter = getBodyPosition('jupiter');
    const outward = Math.atan2(pos.z - jupiter.z, pos.x - jupiter.x);
    return {
      dist: size * distanceInRadii,
      height: size * 1.8,
      camAngle: outward + side * 1.13 + sweep * 0.25,
      rightBias: isPreview ? 0.035 : 0.29,
    };
  };
}

/**
 * Briefing, star-map preview, and observatory camera presets keyed by bodyId.
 */
export const BRIEFING_CAMERA_PRESETS = {
  saturn: ({ size, sunAngle, sweep, isPreview }) => ({
    dist: size * 4.9 + 16,
    height: size * 2.55 + 15,
    camAngle: sunAngle - 0.86 + sweep,
    rightBias: isPreview ? 0.07 : 0.17,
  }),
  titan: ({ pos, sweep, isPreview, getBodyPosition }) => {
    const satPos = getBodyPosition('saturn');
    const awaySatAngle = Math.atan2(pos.z - satPos.z, pos.x - satPos.x);
    return {
      dist: 17.5,
      height: 7.4,
      camAngle: awaySatAngle + 0.34 + sweep * 0.65,
      rightBias: isPreview ? 0.06 : 0.17,
    };
  },
  enceladus: ({ sunAngle, sweep, isPreview }) => ({
    dist: 11.5,
    height: 4.8,
    camAngle: sunAngle + 1.12 + sweep * 0.5,
    rightBias: isPreview ? 0.12 : 0.34,
  }),
  io: jupiterMoonCamera(1, 5.5),
  europa: jupiterMoonCamera(-1, 5.9),
  mercury: ({ sunAngle, sweep, isPreview }) => ({
    dist: 18.5,
    height: 6.2,
    camAngle: sunAngle + 1.15 + sweep * 0.6,
    rightBias: isPreview ? 0.06 : 0.18,
  }),
  uranus: ({ size, sunAngle, sweep, isPreview }) => {
    const candA = sunAngle + 0.58;
    const candB = sunAngle + 1.18;
    const candC = sunAngle - 1.18;
    const best =
      Math.abs(Math.cos(candA)) >= 0.66
        ? candA
        : Math.abs(Math.cos(candB)) >= Math.abs(Math.cos(candC))
          ? candB
          : candC;
    return {
      dist: size * 4.3 + 13,
      height: size * 1.4 + 6.5,
      camAngle: best + sweep * 0.7,
      rightBias: isPreview ? 0.07 : 0.18,
    };
  },
  neptune: ({ size, sunAngle, sweep, isPreview }) => ({
    dist: size * 4.1 + 12,
    height: size * 1.35 + 6.5,
    camAngle: sunAngle + 0.52 + sweep,
    rightBias: isPreview ? 0.08 : 0.185,
  }),
  ceres: ({ sunAngle, sweep, isPreview }) => ({
    dist: 15.5,
    height: 5.2,
    camAngle: sunAngle + 0.52 + sweep * 0.7,
    rightBias: isPreview ? 0.06 : 0.175,
  }),
  pluto: ({ sunAngle, sweep, isPreview }) => ({
    dist: 16.5,
    height: 5.4,
    camAngle: sunAngle + 0.44 + sweep * 0.7,
    rightBias: isPreview ? 0.06 : 0.175,
  }),
  comet: ({ sunAngle, sweep, isPreview }) => ({
    dist: 28,
    height: 14.5,
    camAngle: sunAngle + 0.72 + sweep,
    rightBias: isPreview ? 0.06 : 0.16,
  }),
};

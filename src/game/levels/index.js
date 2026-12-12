export { CHAPTERS, CHAPTERS_BY_ID } from './chapters.js';
export { validateLevel, validateCampaign } from './validator.js';
export { stardustLine, stardustArc, orbitHazard, scanObjective, gateSequence } from './builders.js';

import { STAGE_01_EARTH_MOON } from './chapter1/stage01-earth-moon.js';
import { STAGE_02_MERCURY } from './chapter1/stage02-mercury.js';
import { STAGE_03_VENUS } from './chapter1/stage03-venus.js';
import { STAGE_04_MARS } from './chapter1/stage04-mars.js';
import { STAGE_05_CERES_BELT } from './chapter2/stage05-ceres-belt.js';
import { STAGE_06_JUPITER } from './chapter2/stage06-jupiter.js';
import { STAGE_07_SATURN } from './chapter2/stage07-saturn.js';
import { STAGE_08_TITAN } from './chapter2/stage08-titan.js';
import { STAGE_09_URANUS } from './chapter3/stage09-uranus.js';
import { STAGE_10_NEPTUNE } from './chapter3/stage10-neptune.js';
import { STAGE_11_PLUTO } from './chapter3/stage11-pluto.js';
import { STAGE_12_PARKER_HALLEY } from './chapter3/stage12-parker-halley.js';
import { EX_LEVEL } from './ex/stage13-heliopause.js';
import { STAGE_14_ENCELADUS } from './ex/stage14-enceladus.js';
import { STAGE_15_EUROPA } from './ex/stage15-europa.js';
import { STAGE_16_HEXAGON } from './ex/stage16-saturn-hexagon.js';

export const LEVELS = [
  STAGE_01_EARTH_MOON,
  STAGE_02_MERCURY,
  STAGE_03_VENUS,
  STAGE_04_MARS,
  STAGE_05_CERES_BELT,
  STAGE_06_JUPITER,
  STAGE_07_SATURN,
  STAGE_08_TITAN,
  STAGE_09_URANUS,
  STAGE_10_NEPTUNE,
  STAGE_11_PLUTO,
  STAGE_12_PARKER_HALLEY,
];

export const EX_LEVELS = [EX_LEVEL, STAGE_14_ENCELADUS, STAGE_15_EUROPA, STAGE_16_HEXAGON];
export { EX_LEVEL };
export const ALL_LEVELS = [...LEVELS, ...EX_LEVELS];

export function getLevelById(id) {
  const numeric = Number(id);
  return ALL_LEVELS.find((lvl) => lvl.id === numeric) || null;
}

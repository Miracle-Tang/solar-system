// Compatibility re-export: all stages live in src/game/levels/{chapter1,chapter2,chapter3,ex}/
export {
  CHAPTERS,
  CHAPTERS_BY_ID,
  LEVELS,
  EX_LEVEL,
  EX_LEVELS,
  ALL_LEVELS,
  getLevelById,
  validateLevel,
  validateCampaign,
  stardustLine,
  stardustArc,
  orbitHazard,
  scanObjective,
  gateSequence,
} from './levels/index.js';

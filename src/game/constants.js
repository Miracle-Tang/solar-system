/**
 * Single Source of Truth (SSOT) for gameplay constants, scoring, docking, ghosting,
 * objective/hazard enums, and mastery rules.
 */

export const MAX_GHOST_POINTS = 180;
export const GHOST_SAMPLE_INTERVAL_SEC = 0.45;
export const RADAR_MAX_RANGE = 135;

export const VALID_OBJECTIVE_KINDS = new Set([
  'scan',
  'dock',
  'gate',
  'boost',
  'collect_stardust',
  'pickup_cell',
  'collect_crystal',
]);

export const VALID_HAZARD_TYPES = new Set([
  'wind',
  'heatwave',
  'plume',
  'solar_flare',
  'slipstream',
  'rock',
  'asteroid',
  'ice_shard',
]);

export const STARDUST_CONFIG = {
  magnetRadius: 11.5,
  collectRadius: 3.9,
  comboTimeoutSec: 4.2,
};

export const SCAN_CONFIG = {
  defaultRadius: 14.5,
  defaultProbeRadius: 15,
  cooldownSec: 0.42,
  sonarDurationSec: 4.5,
};

export const DOCK_CONFIG = {
  defaultHoldSec: 1.5,
  maxRelSpeed: 7.0,
  graceWindowSec: 0.22,
  decayRatePerSec: 0.75,
  tickIntervalSec: 0.35,
};

export const THERMAL_SHADOW_CONFIG = {
  extraWidth: 3.6,
  length: 36,
};

export const SCORE_CONFIG = {
  scanObjective: 350,
  pickupCrystalOrCell: 300,
  dockObjective: 450,
  boostObjective: 400,
  gateObjective: 400,
  stardustObjective: 300,
  phaseBonus: 500,
  probeDiscovery: 800,
  victoryBaseBonus: 1000,
  shieldRemainingBonus: 250,
  speedBonusPerSec: 18,
  energyCellRestore: 65,
  boostEnergyRestore: 40,
  galileanBoostEnergyRestore: 20,
};

export const MASTERY_RULES = {
  'no-damage': {
    id: 'no-damage',
    label: '零受伤完成本关',
    evaluate: (stats) => stats.damageTaken === 0,
  },
  dock: {
    id: 'dock',
    label: '零失误低速停泊',
    evaluate: (stats) => stats.dockCorrections === 0,
  },
  tangent: {
    id: 'tangent',
    label: '沿切线高速进入弹弓环',
    evaluate: (stats) => stats.precisionBoost,
  },
  'clean-dock': {
    id: 'clean-dock',
    label: '零受伤且零失误停泊',
    evaluate: (stats) => stats.damageTaken === 0 && stats.dockCorrections === 0,
  },
  'cool-run': {
    id: 'cool-run',
    label: '在影廊飞行至少 1 秒，且热负荷不超过 75%',
    evaluate: (stats) => stats.shadowTimeSec >= 1 && stats.maxHeatReached <= 75,
  },
  'ring-flow': {
    id: 'ring-flow',
    label: '零受伤且集齐 ≥80% 星尘',
    evaluate: (stats) => stats.damageTaken === 0 && stats.stardustRatio >= 0.8,
  },
  'energy-reserve': {
    id: 'energy-reserve',
    label: '通关时保持 ≥45% 剩余能量',
    evaluate: (stats) => stats.finalEnergy >= 45,
  },
  'grand-slingshot': {
    id: 'grand-slingshot',
    label: '精准切入弹弓且零受伤',
    evaluate: (stats) => stats.precisionBoost && stats.damageTaken === 0,
  },
};

export function getMasteryRule(level) {
  const key = level?.mastery || 'no-damage';
  return MASTERY_RULES[key] || MASTERY_RULES['no-damage'];
}

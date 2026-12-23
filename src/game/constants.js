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

export const BOOST_CONFIG = {
  approachRadiusMultiplier: 3,
  minPrecisionSpeed: 24,
  minPrecisionAlignment: 0.78,
};

export const DOCK_CONFIG = {
  defaultHoldSec: 1.5,
  maxRelSpeed: 7.0,
  approachMargin: 6,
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

const RING_FLOW_STARDUST_RATIO = 0.8;
const COOL_RUN_SHADOW_SEC = 1;
const COOL_RUN_MAX_HEAT = 75;
const ENERGY_RESERVE_MIN = 45;
const GATE_CHAIN_LIMIT_SEC = 12;

function describeBoostApproach(stats) {
  if (stats.lastBoostApproach === 'too-slow') return '入环速度不足';
  if (stats.lastBoostApproach === 'off-angle') return '实际航迹偏离弹射方向';
  return '本次没有精准切入助推环';
}

export const MASTERY_RULES = {
  'no-damage': {
    id: 'no-damage',
    label: '零受伤完成本关',
    evaluate: (stats) => stats.damageTaken === 0,
    explain: (stats) => `本次受击 ${stats.damageTaken} 次`,
  },
  dock: {
    id: 'dock',
    label: '零失误低速停泊',
    evaluate: (stats) => stats.dockCorrections === 0,
    explain: (stats) => `捕获进度中断 ${stats.dockCorrections} 次`,
  },
  tangent: {
    id: 'tangent',
    label: '沿切线高速进入弹弓环',
    evaluate: (stats) => stats.precisionBoost,
    explain: describeBoostApproach,
  },
  'clean-dock': {
    id: 'clean-dock',
    label: '零受伤且零失误停泊',
    evaluate: (stats) => stats.damageTaken === 0 && stats.dockCorrections === 0,
    explain: (stats) => `受击 ${stats.damageTaken} 次，捕获进度中断 ${stats.dockCorrections} 次`,
  },
  'cool-run': {
    id: 'cool-run',
    label: '在影廊飞行至少 1 秒，且热负荷不超过 75%',
    evaluate: (stats) => stats.shadowTimeSec >= COOL_RUN_SHADOW_SEC && stats.maxHeatReached <= COOL_RUN_MAX_HEAT,
    explain: (stats) => `影廊 ${stats.shadowTimeSec.toFixed(2)} 秒，最高热量 ${Math.ceil(stats.maxHeatReached)}%`,
  },
  'ring-flow': {
    id: 'ring-flow',
    label: '零受伤且集齐 ≥80% 星尘',
    minStardustRatio: RING_FLOW_STARDUST_RATIO,
    evaluate: (stats) => stats.damageTaken === 0 && stats.stardustRatio >= RING_FLOW_STARDUST_RATIO,
    explain: (stats) => {
      const required = Math.ceil(stats.stardustTotal * RING_FLOW_STARDUST_RATIO);
      return `星尘 ${stats.stardustCollected}/${required}，受击 ${stats.damageTaken} 次`;
    },
  },
  'gate-chain': {
    id: 'gate-chain',
    label: `首门到末门用时不超过 ${GATE_CHAIN_LIMIT_SEC} 秒`,
    gateChainLimitSec: GATE_CHAIN_LIMIT_SEC,
    evaluate: (stats) => Number.isFinite(stats.gateChainSec) && stats.gateChainSec <= GATE_CHAIN_LIMIT_SEC,
    explain: (stats) => Number.isFinite(stats.gateChainSec)
      ? `首门到末门用时 ${stats.gateChainSec.toFixed(2)} 秒`
      : '未记录到完整的连门计时',
  },
  'energy-reserve': {
    id: 'energy-reserve',
    label: `通关时保持 ≥${ENERGY_RESERVE_MIN}% 剩余能量`,
    minFinalEnergy: ENERGY_RESERVE_MIN,
    evaluate: (stats) => stats.finalEnergy >= ENERGY_RESERVE_MIN,
    explain: (stats) => `完赛能量剩余 ${Math.floor(stats.finalEnergy)}%`,
  },
  'grand-slingshot': {
    id: 'grand-slingshot',
    label: '精准切入弹弓且零受伤',
    evaluate: (stats) => stats.precisionBoost && stats.damageTaken === 0,
    explain: (stats) => {
      const parts = [];
      if (!stats.precisionBoost) parts.push(describeBoostApproach(stats));
      if (stats.damageTaken > 0) parts.push(`受击 ${stats.damageTaken} 次`);
      return parts.join('，') || '精准切入弹弓且零受伤';
    },
  },
};

export function getMasteryRule(level) {
  const key = level?.mastery || 'no-damage';
  return MASTERY_RULES[key] || MASTERY_RULES['no-damage'];
}

/**
 * Single Source of Truth (SSOT) for Hangar Skins & Ship Modules.
 * Consumed by save.js, codexModal.js, shipMesh.js, and main.js.
 */

export const HANGAR_SKINS = [
  {
    id: 'solaris',
    name: 'SOLARIS 经典白金',
    desc: '航宇陶瓷白与太阳金色镀层，原厂平衡涂装。',
    color: 'linear-gradient(90deg,#f8fbff,#ffd48a)',
    req: () => true,
    reqLabel: '默认解锁',
    palette: {
      hull: 0xeef3fa,
      trim: 0xf4c878,
      trimEmissive: 0x3b2608,
      canopy: 0x58dcff,
      flame: 0x45d8ff,
      dashFlame: 0xffd27a,
      trailRgb: [0.28, 0.84, 1.0],
    },
  },
  {
    id: 'cassini',
    name: 'CASSINI 金环典藏',
    desc: '皇家暖金与深琥珀边翼涂装，纪念土星探测器。',
    color: 'linear-gradient(90deg,#ffd782,#7c4714)',
    req: (s) => s.stars >= 6,
    reqLabel: '累计 6 ★ 解锁',
    palette: {
      hull: 0x1e293b,
      trim: 0xffd48a,
      trimEmissive: 0x6b450b,
      canopy: 0xfbbf24,
      flame: 0xffb84d,
      dashFlame: 0xfff0c2,
      trailRgb: [1.0, 0.72, 0.3],
    },
  },
  {
    id: 'voyager',
    name: 'VOYAGER 深空星际',
    desc: '午夜钛青与电浆银饰面，极寒深空专用版。',
    color: 'linear-gradient(90deg,#38bdf8,#1e293b)',
    req: (s) => s.stars >= 15 || s.probes >= 4,
    reqLabel: '15 ★ 或 4 枚探测器解锁',
    palette: {
      hull: 0xcbeafe,
      trim: 0x38bdf8,
      trimEmissive: 0x0b4a6e,
      canopy: 0xa78bfa,
      flame: 0x818cf8,
      dashFlame: 0x67e8f9,
      trailRgb: [0.55, 0.58, 1.0],
    },
  },
  {
    id: 'parker',
    name: 'PARKER 日冕暗影',
    desc: '曜石碳盾与高能电弧红涂装，致敬触日先锋。',
    color: 'linear-gradient(90deg,#fb7185,#0f172a)',
    req: (s) => s.stars >= 27 || s.probes >= 8,
    reqLabel: '27 ★ 或 8 枚探测器解锁',
    palette: {
      hull: 0x261d24,
      trim: 0xff7b42,
      trimEmissive: 0x7c2d12,
      canopy: 0xffedd5,
      flame: 0xff6b35,
      dashFlame: 0xffe082,
      trailRgb: [1.0, 0.48, 0.24],
    },
  },
];

export const HANGAR_MODULES = [
  {
    id: 'balanced',
    name: '标准均衡核心',
    desc: '全能均衡校准：护盾自动回充速度 +15%，制动与稳定性最均衡。',
    req: () => true,
    reqLabel: '默认解锁',
    modifiers: { shieldRegenScale: 1.15 },
  },
  {
    id: 'scanner',
    name: '广域测绘阵列',
    desc: '深空扫描脉冲半径 +20%、声呐显影延长 +25%，远距锁定更轻松。',
    req: (s) => s.stars >= 9,
    reqLabel: '累计 9 ★ 解锁',
    modifiers: { scanRadiusScale: 1.2, sonarDurationScale: 1.25 },
  },
  {
    id: 'magnet',
    name: '星尘引力捕获器',
    desc: '星尘磁吸捕获半径 +30%、停泊宽容窗延长，连击与停泊更顺手。',
    req: (s) => s.stars >= 18,
    reqLabel: '累计 18 ★ 解锁',
    modifiers: { magnetRadiusScale: 1.3, dockGraceBonus: 0.15 },
  },
  {
    id: 'warp',
    name: '高效曲速回收',
    desc: '曲速能量恢复 +20%、寒域深空耗能降低，连续冲刺更持久。',
    req: (s) => s.stars >= 24,
    reqLabel: '累计 24 ★ 解锁',
    modifiers: { energyRegenScale: 1.2 },
  },
];

export const VALID_SKINS = new Set(HANGAR_SKINS.map((s) => s.id));
export const VALID_MODULES = new Set(HANGAR_MODULES.map((m) => m.id));

export const SHIP_SKINS = Object.fromEntries(
  HANGAR_SKINS.map((s) => [s.id, { id: s.id, name: s.name, ...s.palette }])
);

const MODULES_BY_ID = new Map(HANGAR_MODULES.map((m) => [m.id, m]));

export function getModuleModifiers(moduleId) {
  return { ...(MODULES_BY_ID.get(moduleId)?.modifiers || {}) };
}

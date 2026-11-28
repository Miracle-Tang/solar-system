import { gateSequence, scanObjective, stardustLine } from '../builders.js';

export const STAGE_15_EUROPA = {
  id: 15,
  saveId: 'europa-ice-survey',
  code: '15',
  chapter: 2,
  chapterName: '额外深空挑战',
  requiresLevelId: 6,
  name: '欧罗巴冰壳测绘',
  en: 'EUROPA · ICE SURVEY',
  region: '木星外侧 · 欧罗巴交会航线',
  difficulty: 4,
  focusBodyId: 'europa',
  accentColor: '#b9e5df',
  recommendedTimeSec: 45,
  startSimTimeSec: 2,
  mastery: 'tangent',
  unlockBodyIds: ['europa'],
  briefing: '从木星外侧进入加速环，沿出射方向飞掠欧罗巴，扫描冰壳测绘点，再依次穿过两座中继门传回观测数据。',
  tip: '想拿精通星，先沿金色出射箭头加速切入。过环后注意留出制动距离，避免冲过测绘点。',
  spawn: {
    anchorBodyId: 'europa',
    offset: { radial: 12, tangent: -43 },
    lookAtObjectiveId: 'l15_boost',
  },
  stardust: stardustLine('l15', 'europa', 'jupiter', {
    count: 7, tStart: -0.72, tEnd: -0.38, zigzagPerp: 10,
  }),
  phases: [
    {
      id: 'l15_injection',
      title: '校准飞掠入射方向',
      subtitle: '飞入金色助推环。沿出射箭头高速切入可达成精通。',
      objectives: [{
        id: 'l15_boost', kind: 'boost', label: '欧罗巴交会助推环', anchorBodyId: 'europa',
        offset: { radial: 12, tangent: -14 }, radius: 6, boostSpeed: 43,
        boostDuration: 0.75, boostTowardObjectiveId: 'l15_survey',
      }],
    },
    {
      id: 'l15_survey_phase',
      title: '冰壳近掠测绘',
      subtitle: '进入扫描范围后按 Space，横穿冰裂纹测绘航带。',
      objectives: [
        scanObjective('l15_survey', '冰裂纹测绘点', 'europa', { radial: 12, tangent: 6 }, 9),
      ],
    },
    {
      id: 'l15_relay',
      title: '传回冰壳测绘数据',
      subtitle: '依序穿过两座中继门，经外侧弧线离开欧罗巴。',
      objectives: gateSequence('l15_relay', 'europa', [
        { radial: 16, tangent: 20 },
        { radial: 34, tangent: 25 },
      ], { radius: 7, labelPrefix: '测绘中继门' }),
    },
  ],
  hazards: [
    {
      id: 'l15_drift', type: 'ice_shard', anchorBodyId: 'europa',
      offset: { radial: 6, tangent: 16 }, radius: 2.3,
      drift: { ampRadial: 2, ampTangent: 3, speed: 1.1, phase: 0.6 },
    },
    {
      id: 'l15_jupiter_shear', type: 'wind', phaseMin: 2, anchorBodyId: 'europa',
      offset: { radial: 22, tangent: 26 }, radius: 13, forceRadial: 6, forceTangent: 9,
    },
  ],
};

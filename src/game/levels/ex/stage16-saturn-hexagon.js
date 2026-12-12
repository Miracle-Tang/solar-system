import { gateSequence, orbitHazard, scanObjective, stardustArc } from '../builders.js';

const turn = Math.PI / 3;
const corners = Array.from({ length: 6 }, (_, i) => ({ orbitRadius: 24, orbitAngle: i * turn }));

export const STAGE_16_HEXAGON = {
  id: 16,
  code: '16',
  saveId: 'saturn-hexagon',
  flightRuleset: 4,
  chapter: 2,
  chapterName: '额外深空挑战',
  requiresLevelId: 7,
  name: '土星六角风暴',
  en: 'SATURN · HEXAGON RELAY',
  region: '土星环外缘 · 极区气象阵列',
  difficulty: 5,
  focusBodyId: 'saturn',
  accentColor: '#8be0d0',
  recommendedTimeSec: 36,
  startSimTimeSec: 320,
  mastery: 'gate-chain',
  showPhaseSplits: true,
  unlockBodyIds: ['saturn'],
  briefing: '六座气象门沿土星北极风暴的轮廓排列。按序激活阵列，再向外飞离环面，扫描接收站回传风场数据。',
  tip: '每过一门就要转向 60°。星尘标出内侧切线，贴近内圈能缩短航程，但要留意逆行的冰块。',
  spawn: {
    anchorBodyId: 'saturn',
    offset: { orbitRadius: 34, orbitAngle: -0.45 },
    lookAtObjectiveId: 'l16_g1',
  },
  stardust: stardustArc('l16', 'saturn', {
    count: 5, orbitRadius: 24 * Math.cos(turn / 2), startAngle: turn / 2, stepAngle: turn,
  }),
  phases: [
    {
      id: 'l16_relay',
      title: '接通六角气象阵列',
      subtitle: '首门开始计时。沿星尘切弯，超时仍可完成任务。',
      objectives: gateSequence('l16', 'saturn', corners, { radius: 7, labelPrefix: '气象门' })
        .map((gate) => ({ ...gate, showWorldLabel: true, timedGateChain: true })),
    },
    {
      id: 'l16_transmit',
      title: '回传风暴数据',
      subtitle: '从第六门切向飞出，在接收站附近扫描。',
      objectives: [scanObjective('l16_receiver', '风场接收站', 'saturn', { orbitRadius: 40, orbitAngle: -0.32 }, 10)],
    },
  ],
  hazards: [
    orbitHazard('l16_inner', 'ice_shard', 'saturn', { orbitRadius: 18, orbitAngle: 3, orbitSpeed: -0.4, radius: 2 }),
    orbitHazard('l16_outer', 'ice_shard', 'saturn', { orbitRadius: 28, orbitAngle: 1, orbitSpeed: 0.22, radius: 2.4 }),
  ],
};

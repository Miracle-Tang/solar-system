import { stardustArc } from '../builders.js';

export const STAGE_14_ENCELADUS = {
  id: 14,
  saveId: 'enceladus-plume',
  flightRuleset: 4,
  code: '14',
  chapter: 2,
  chapterName: '额外深空挑战',
  requiresLevelId: 8,
  name: '土卫二冰泉取样',
  en: 'ENCELADUS · PLUME SAMPLING',
  region: '南极虎纹裂缝 · 冰羽流',
  difficulty: 4,
  focusBodyId: 'enceladus',
  accentColor: '#a5f3fc',
  recommendedTimeSec: 38,
  startSimTimeSec: 320,
  mastery: 'clean-dock',
  unlockBodyIds: ['enceladus'],
  briefing: '驶入土卫二南极外缘，趁喷流间歇近距离掠取两份冰粒，沿外侧航线把样本送回捕获环。',
  tip: '冰粒必须靠飞船掠过才能获取。预警环亮起时先减速，等喷流退去再穿过。',
  spawn: {
    anchorBodyId: 'enceladus',
    offset: { radial: 26, tangent: -20 },
    lookAtObjectiveId: 'l14_g1',
  },
  stardust: stardustArc('l14', 'enceladus', {
    count: 7, orbitRadius: 18, startAngle: -0.8, stepAngle: 0.2,
  }),
  phases: [
    {
      id: 'l14_approach',
      title: '抵达冰羽流外缘',
      subtitle: '沿外侧入口靠近虎纹裂缝，观察冰羽流的喷发预警。',
      objectives: [{
        id: 'l14_g1', kind: 'gate', label: '采样航线入口', anchorBodyId: 'enceladus',
        offset: { radial: 18, tangent: -10 }, radius: 7,
      }],
    },
    {
      id: 'l14_sampling',
      title: '掠取两份冰羽样本',
      subtitle: '依次飞过两枚冰粒，预警环亮起时留在羽流边缘。',
      objectives: [
        {
          id: 'l14_sample1', kind: 'collect_crystal', label: '羽流样本 01',
          sequential: true, scanCollect: false, clearHazardId: 'l14_plume', anchorBodyId: 'enceladus',
          offset: { radial: 14, tangent: -4 }, radius: 4.5,
        },
        {
          id: 'l14_sample2', kind: 'collect_crystal', label: '羽流样本 02',
          sequential: true, scanCollect: false, clearHazardId: 'l14_plume', anchorBodyId: 'enceladus',
          offset: { radial: 15, tangent: 5 }, radius: 4.5,
        },
      ],
    },
    {
      id: 'l14_return',
      title: '把样本送回捕获环',
      subtitle: '离开喷流区，按住制动，匹配捕获环速度直至完成停泊。',
      objectives: [{
        id: 'l14_dock', kind: 'dock', label: '冰羽样本回收环', anchorBodyId: 'enceladus',
        offset: { radial: 24, tangent: 16 }, radius: 7.5,
      }],
    },
  ],
  hazards: [{
    id: 'l14_plume', type: 'plume', anchorBodyId: 'enceladus',
    offset: { radial: 9, tangent: 0 }, radius: 9.5,
    cycle: 4.65, warningDuration: 1.5, activeDuration: 1.7,
  }],
};

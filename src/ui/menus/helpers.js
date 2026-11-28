import { BODIES_BY_ID } from '../../core/codexData.js';
import { LEVELS } from '../../game/levels.js';
import { getLevelRecord } from '../../core/save.js';

export function getBodyColors(bodyId, fallbackAccent = '#67e8f9') {
  const body = BODIES_BY_ID.get(bodyId);
  return {
    color: body?.color || fallbackAccent,
    darkColor: body?.darkColor || '#132042',
  };
}

export function renderDifficultyStars(difficulty = 1) {
  const count = Math.max(1, Math.min(5, Math.round(Number(difficulty) || 1)));
  return '★'.repeat(count) + '☆'.repeat(5 - count);
}

export function getStageNumStr(level, index) {
  if (level?.code) return String(level.code);
  const num = Number(level?.id) || index + 1;
  return String(num).padStart(2, '0');
}

export function getLevelChapter(level, index) {
  const ch = Number(level?.chapter);
  if (Number.isInteger(ch) && ch >= 1) return ch;
  return Math.floor(index / 4) + 1;
}

export function getLevelRegion(level) {
  return level?.region || level?.stageRegion || level?.subtitle || level?.en || '太阳系星域';
}

export function getFocusBodyId(level) {
  return level?.focusBodyId || level?.focusBody || level?.focus || 'earth';
}

export function isLevelUnlocked(level, index, save) {
  if (index === 0 || save?.settings?.unlockAll) return true;
  const rec = getLevelRecord(save, level);
  if (rec?.completed) return true;
  const prevLevel = LEVELS[index - 1];
  if (!prevLevel) return true;
  return Boolean(getLevelRecord(save, prevLevel)?.completed);
}

export function getContinueLevel(save) {
  for (let i = 0; i < LEVELS.length; i++) {
    const lv = LEVELS[i];
    if (!getLevelRecord(save, lv)?.completed) {
      return { level: lv, index: i, hasProgress: i > 0 };
    }
  }
  const last = LEVELS[LEVELS.length - 1];
  return { level: last, index: LEVELS.length - 1, hasProgress: true, allCleared: true };
}

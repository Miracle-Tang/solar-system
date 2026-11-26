export const SAVE_KEY = 'solaris-odyssey-save-v1';

export const DEFAULT_SETTINGS = {
  sound: true,
  volume: 0.7,
  quality: 'high',
  reducedMotion: false,
  unlockAll: false,
};

function resolveStorage(storage) {
  if (storage && typeof storage.getItem === 'function' && typeof storage.setItem === 'function') {
    return storage;
  }
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function createEmptySave() {
  return {
    version: 1,
    levels: {},
    unlockedCodex: [],
    settings: { ...DEFAULT_SETTINGS },
  };
}

function normalizeSave(raw) {
  const base = createEmptySave();
  if (!raw || typeof raw !== 'object') return base;

  if (raw.levels && typeof raw.levels === 'object') {
    for (const [key, val] of Object.entries(raw.levels)) {
      if (!val || typeof val !== 'object') continue;
      base.levels[key] = {
        completed: Boolean(val.completed),
        stars: Math.max(0, Math.min(3, Math.floor(Number(val.stars) || 0))),
        bestTimeSec: Number.isFinite(val.bestTimeSec) ? val.bestTimeSec : null,
        bestScore: Number.isFinite(val.bestScore) ? Math.max(0, Math.floor(val.bestScore)) : 0,
        probeFound: Boolean(val.probeFound),
      };
    }
  }

  if (Array.isArray(raw.unlockedCodex)) {
    const seen = new Set();
    for (const id of raw.unlockedCodex) {
      if (typeof id === 'string' && id.trim() && !seen.has(id)) {
        seen.add(id);
        base.unlockedCodex.push(id);
      }
    }
  }

  if (raw.settings && typeof raw.settings === 'object') {
    const s = raw.settings;
    base.settings = {
      sound: typeof s.sound === 'boolean' ? s.sound : DEFAULT_SETTINGS.sound,
      volume: Number.isFinite(s.volume) ? Math.max(0, Math.min(1, s.volume)) : DEFAULT_SETTINGS.volume,
      quality: s.quality === 'standard' ? 'standard' : 'high',
      reducedMotion:
        typeof s.reducedMotion === 'boolean' ? s.reducedMotion : DEFAULT_SETTINGS.reducedMotion,
      unlockAll: typeof s.unlockAll === 'boolean' ? s.unlockAll : DEFAULT_SETTINGS.unlockAll,
    };
  }

  return base;
}

export function loadSave(storage) {
  const target = resolveStorage(storage);
  if (!target) return createEmptySave();
  try {
    const raw = target.getItem(SAVE_KEY);
    if (!raw) return createEmptySave();
    return normalizeSave(JSON.parse(raw));
  } catch {
    return createEmptySave();
  }
}

export function writeSave(save, storage) {
  const normalized = normalizeSave(save);
  const target = resolveStorage(storage);
  if (target) {
    try {
      target.setItem(SAVE_KEY, JSON.stringify(normalized));
    } catch {
      // Ignore quota / private-mode storage errors gracefully
    }
  }
  return normalized;
}

export function unlockCodexIds(save, ids = []) {
  if (!save || typeof save !== 'object') return [];
  if (!Array.isArray(save.unlockedCodex)) save.unlockedCodex = [];
  const existing = new Set(save.unlockedCodex);
  const newlyUnlocked = [];

  for (const id of ids) {
    if (typeof id === 'string' && id.trim() && !existing.has(id)) {
      existing.add(id);
      save.unlockedCodex.push(id);
      newlyUnlocked.push(id);
    }
  }
  return newlyUnlocked;
}

export function recordLevelResult(
  save,
  levelId,
  { stars = 1, timeSec = 0, score = 0, probeFound = false, unlockIds = [] } = {}
) {
  if (!save.levels || typeof save.levels !== 'object') save.levels = {};
  const key = String(levelId);
  const prev = save.levels[key] || {
    completed: false,
    stars: 0,
    bestTimeSec: null,
    bestScore: 0,
    probeFound: false,
  };

  const clampedStars = Math.max(0, Math.min(3, Math.floor(Number(stars) || 0)));
  const cleanScore = Math.max(0, Math.floor(Number(score) || 0));
  const cleanTime = Number.isFinite(timeSec) && timeSec >= 0 ? timeSec : null;

  const updatedRecord = {
    completed: true,
    stars: Math.max(prev.stars, clampedStars),
    bestTimeSec:
      cleanTime === null
        ? prev.bestTimeSec
        : prev.bestTimeSec === null
          ? cleanTime
          : Math.min(prev.bestTimeSec, cleanTime),
    bestScore: Math.max(prev.bestScore, cleanScore),
    probeFound: Boolean(prev.probeFound || probeFound),
  };

  save.levels[key] = updatedRecord;
  const newlyUnlocked = unlockCodexIds(save, unlockIds);
  return { save, levelRecord: updatedRecord, newlyUnlocked };
}

export function resetSave(storage) {
  const target = resolveStorage(storage);
  if (target) {
    try {
      if (typeof target.removeItem === 'function') {
        target.removeItem(SAVE_KEY);
      } else {
        target.setItem(SAVE_KEY, JSON.stringify(createEmptySave()));
      }
    } catch {
      // Ignore storage errors
    }
  }
  return createEmptySave();
}

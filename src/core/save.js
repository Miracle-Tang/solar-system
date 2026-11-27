import { LEVELS, getLevelById } from '../game/levels.js';

export const SAVE_KEY = 'solaris-odyssey-save-v2';
export const FLIGHT_RULESET_VERSION = 2;
const LEGACY_SAVE_KEY = 'solaris-odyssey-save-v1';

// The two campaigns both wrote v1 with numbered slots. Each completed
// mission atomically wrote its dossier unlocks, which identify the layout.
const EIGHT_STAGE_CAMPAIGN = [
  ['earth-moon', 'apollo11', ['earth', 'moon']],
  ['venus', 'magellan', ['venus']],
  ['mars', 'ingenuity', ['mars']],
  ['asteroid-belt', 'bepicolombo', ['mercury']],
  ['jupiter', 'juno', ['jupiter', 'io', 'europa', 'ganymede', 'callisto']],
  ['saturn', 'cassini', ['saturn']],
  [null, 'voyager2', ['uranus', 'neptune']],
  [null, 'parker', ['comet', 'sun', 'pluto']],
];
const TWELVE_STAGE_CAMPAIGN = LEVELS.map((level) => [
  level.saveId, level.hiddenProbeId, level.unlockBodyIds,
]);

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
    version: 2,
    levels: {},
    unlockedCodex: [],
    settings: { ...DEFAULT_SETTINGS },
  };
}

function normalizeFlightRecord(value) {
  return {
    stars: Math.max(0, Math.min(3, Math.floor(Number(value.stars) || 0))),
    bestTimeSec: Number.isFinite(value.bestTimeSec) && value.bestTimeSec >= 0 ? value.bestTimeSec : null,
    bestScore: Number.isFinite(value.bestScore) ? Math.max(0, Math.floor(value.bestScore)) : 0,
  };
}

function normalizeSave(raw, { legacy = false } = {}) {
  const base = createEmptySave();
  if (!raw || typeof raw !== 'object') return base;

  if (raw.levels && typeof raw.levels === 'object') {
    const keys = legacy
      ? Object.keys(raw.levels).filter((key) => /^[1-9]\d*$/.test(key))
      : LEVELS.map((level) => level.saveId);
    for (const key of keys) {
      const val = raw.levels[key];
      if (!val || typeof val !== 'object') continue;
      base.levels[key] = {
        completed: Boolean(val.completed),
        ...normalizeFlightRecord(val),
      };
      if (Number.isInteger(val.ruleset) && val.ruleset > 0) base.levels[key].ruleset = val.ruleset;
      if (val.earlierRulesets && !legacy) {
        const earlier = Object.entries(val.earlierRulesets).filter(([version, entry]) =>
          /^[1-9]\d*$/.test(version) && entry && typeof entry === 'object'
        );
        if (earlier.length) {
          base.levels[key].earlierRulesets = Object.fromEntries(
            earlier.map(([version, entry]) => [version, normalizeFlightRecord(entry)])
          );
        }
      }
      if (legacy) base.levels[key].probeFound = Boolean(val.probeFound);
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

function migrateLegacySave(raw) {
  const save = normalizeSave(raw, { legacy: true });
  const records = save.levels;
  const unlocked = new Set(save.unlockedCodex);
  const fitsCampaign = (campaign) => Object.entries(records).every(([id, record]) => {
    const stage = campaign[Number(id) - 1];
    return Boolean(stage) &&
      (!record.completed || stage[2].every((body) => unlocked.has(body))) &&
      (!record.probeFound || unlocked.has(stage[1]));
  });
  const fitsEight = fitsCampaign(EIGHT_STAGE_CAMPAIGN);
  const fitsTwelve = fitsCampaign(TWELVE_STAGE_CAMPAIGN);
  const campaign = fitsEight === fitsTwelve
    ? EIGHT_STAGE_CAMPAIGN.slice(0, 1)
    : fitsEight
      ? EIGHT_STAGE_CAMPAIGN
      : TWELVE_STAGE_CAMPAIGN;

  save.levels = {};
  for (const [id, record] of Object.entries(records)) {
    const saveId = campaign[Number(id) - 1]?.[0];
    if (saveId) save.levels[saveId] = record;
  }
  return save;
}

export function getLevelRecord(save, level) {
  return save.levels?.[level.saveId];
}

export function loadSave(storage) {
  const target = resolveStorage(storage);
  if (!target) return createEmptySave();
  try {
    const raw = target.getItem(SAVE_KEY);
    if (raw) return normalizeSave(JSON.parse(raw));
    const legacy = target.getItem(LEGACY_SAVE_KEY);
    if (!legacy) return createEmptySave();
    // Keep the original as a backup, including scores for redesigned or ambiguous stages.
    return writeSave(migrateLegacySave(JSON.parse(legacy)), target);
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
  { stars = 1, timeSec = 0, score = 0, unlockIds = [] } = {}
) {
  if (!save.levels || typeof save.levels !== 'object') save.levels = {};
  const level = getLevelById(levelId);
  if (!level) throw new RangeError(`Unknown level: ${levelId}`);
  const key = level.saveId;
  const prev = save.levels[key] || {
    completed: false,
    stars: 0,
    bestTimeSec: null,
    bestScore: 0,
  };

  const clampedStars = Math.max(0, Math.min(3, Math.floor(Number(stars) || 0)));
  const cleanScore = Math.max(0, Math.floor(Number(score) || 0));
  const cleanTime = Number.isFinite(timeSec) && timeSec >= 0 ? timeSec : null;
  const previousRuleset = prev.ruleset ?? 1;
  const isFirstUnderRules = prev.completed && previousRuleset !== FLIGHT_RULESET_VERSION;
  const comparableTime = isFirstUnderRules ? null : prev.bestTimeSec;
  const comparableScore = isFirstUnderRules ? 0 : prev.bestScore;

  const updatedRecord = {
    completed: true,
    ruleset: FLIGHT_RULESET_VERSION,
    stars: Math.max(prev.stars, clampedStars),
    bestTimeSec:
      cleanTime === null
        ? comparableTime
        : comparableTime === null
          ? cleanTime
          : Math.min(comparableTime, cleanTime),
    bestScore: Math.max(comparableScore, cleanScore),
  };
  if (isFirstUnderRules) {
    updatedRecord.earlierRulesets = {
      ...prev.earlierRulesets,
      [previousRuleset]: normalizeFlightRecord(prev),
    };
  } else if (prev.earlierRulesets) {
    updatedRecord.earlierRulesets = prev.earlierRulesets;
  }

  save.levels[key] = updatedRecord;
  const newlyUnlocked = unlockCodexIds(save, unlockIds);
  return { save, levelRecord: updatedRecord, newlyUnlocked };
}

export function resetSave(storage) {
  const target = resolveStorage(storage);
  if (target) {
    try {
      if (typeof target.removeItem === 'function') {
        target.removeItem(LEGACY_SAVE_KEY);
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

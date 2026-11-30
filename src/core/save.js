import { ALL_LEVELS, getLevelById } from '../game/levels.js';
import { VALID_SKINS, VALID_MODULES } from './hangarData.js';
import { MAX_GHOST_POINTS } from '../game/constants.js';

export const SAVE_KEY = 'solaris-odyssey-save-v2';
export const FLIGHT_RULESET_VERSION = 3;
export function getFlightRuleset(level) {
  return level?.flightRuleset ?? FLIGHT_RULESET_VERSION;
}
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
const TWELVE_STAGE_CAMPAIGN = [
  ['earth-moon', 'apollo11', ['earth', 'moon']],
  ['mercury', 'bepicolombo', ['mercury']],
  ['venus', 'magellan', ['venus']],
  ['mars', 'ingenuity', ['mars']],
  ['asteroid-belt', 'dawn', []],
  ['jupiter', 'juno', ['jupiter', 'io', 'europa', 'ganymede', 'callisto']],
  ['saturn', 'cassini', ['saturn', 'enceladus']],
  ['titan', 'huygens', ['titan']],
  ['uranus', 'voyager2', ['uranus']],
  ['neptune', 'voyager1', ['neptune']],
  ['pluto', 'newhorizons', ['pluto']],
  ['comet-finale', 'parker', ['comet', 'sun']],
];

export const DEFAULT_SETTINGS = {
  sound: true,
  volume: 0.7,
  quality: 'standard',
  qualitySelected: false,
  reducedMotion: false,
  cameraShake: true,
  speedLines: true,
  unlockAll: false,
  showGhost: true,
};

export const DEFAULT_HANGAR = {
  skin: 'solaris',
  module: 'balanced',
};

const COMPATIBLE_EX_IDS = new Map([
  ['enceladus-plume-ex', 'enceladus-plume'],
  ['europa-flyby-ex', 'europa-ice-survey'],
]);
const STABLE_SAVE_IDS = new Set(ALL_LEVELS.map((level) => level.saveId));

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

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
    hangar: { ...DEFAULT_HANGAR },
    ghosts: {},
  };
}

function normalizeFlightRecord(value) {
  const routeTimes = Object.fromEntries(Object.entries(value.routeTimes || {}).filter(([id, time]) =>
    /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(id) && Number.isFinite(time) && time >= 0
  ));
  return {
    stars: Math.max(0, Math.min(3, Math.floor(Number(value.stars) || 0))),
    bestTimeSec: Number.isFinite(value.bestTimeSec) && value.bestTimeSec >= 0 ? value.bestTimeSec : null,
    bestScore: Number.isFinite(value.bestScore) ? Math.max(0, Math.floor(value.bestScore)) : 0,
    ...(Object.keys(routeTimes).length ? { routeTimes } : {}),
  };
}

function normalizeSave(raw, { legacy = false } = {}) {
  const base = createEmptySave();
  if (!raw || typeof raw !== 'object') return base;

  if (raw.levels && typeof raw.levels === 'object') {
    const keys = legacy
      ? Object.keys(raw.levels).filter((key) => /^[1-9]\d*$/.test(key))
      : STABLE_SAVE_IDS;
    for (const key of keys) {
      const previousKey = legacy ? null : [...COMPATIBLE_EX_IDS].find(([, stable]) => stable === key)?.[0];
      const val = raw.levels[key] ?? (previousKey ? raw.levels[previousKey] : undefined);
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
      quality: s.quality === 'high' && s.qualitySelected === true ? 'high' : DEFAULT_SETTINGS.quality,
      qualitySelected: s.qualitySelected === true,
      reducedMotion:
        typeof s.reducedMotion === 'boolean' ? s.reducedMotion : DEFAULT_SETTINGS.reducedMotion,
      cameraShake: typeof s.cameraShake === 'boolean' ? s.cameraShake : DEFAULT_SETTINGS.cameraShake,
      speedLines: typeof s.speedLines === 'boolean' ? s.speedLines : DEFAULT_SETTINGS.speedLines,
      unlockAll: typeof s.unlockAll === 'boolean' ? s.unlockAll : DEFAULT_SETTINGS.unlockAll,
      showGhost: typeof s.showGhost === 'boolean' ? s.showGhost : DEFAULT_SETTINGS.showGhost,
    };
  }

  if (raw.hangar && typeof raw.hangar === 'object' && !legacy) {
    base.hangar = {
      skin: VALID_SKINS.has(raw.hangar.skin) ? raw.hangar.skin : DEFAULT_HANGAR.skin,
      module: VALID_MODULES.has(raw.hangar.module) ? raw.hangar.module : DEFAULT_HANGAR.module,
    };
  }

  if (raw.ghosts && typeof raw.ghosts === 'object' && !legacy) {
    for (const [storedKey, entry] of Object.entries(raw.ghosts)) {
      const key = COMPATIBLE_EX_IDS.get(storedKey) ?? storedKey;
      if (storedKey !== key && raw.ghosts[key]) continue;
      if (!STABLE_SAVE_IDS.has(key) || !entry || typeof entry !== 'object') continue;
      if (!Array.isArray(entry.points) || entry.points.length < 2) continue;
      const cleanPoints = [];
      for (let i = 0; i < entry.points.length && cleanPoints.length < MAX_GHOST_POINTS; i++) {
        const pt = entry.points[i];
        if (Array.isArray(pt) && Number.isFinite(pt[0]) && Number.isFinite(pt[1])) {
          cleanPoints.push([Math.round(pt[0] * 100) / 100, Math.round(pt[1] * 100) / 100]);
        }
      }
      if (cleanPoints.length >= 2) {
        base.ghosts[key] = {
          timeSec: Number.isFinite(entry.timeSec) && entry.timeSec >= 0 ? entry.timeSec : null,
          points: cleanPoints,
        };
      }
    }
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
    const legacy = target.getItem(LEGACY_SAVE_KEY);
    if (!raw) {
      if (!legacy) return createEmptySave();
      // Keep the original as a backup, including scores for redesigned or ambiguous stages.
      return writeSave(migrateLegacySave(JSON.parse(legacy)), target);
    }

    let parsedRaw = null;
    try {
      parsedRaw = JSON.parse(raw);
    } catch {
      if (legacy) {
        try {
          return writeSave(migrateLegacySave(JSON.parse(legacy)), target);
        } catch {
          return createEmptySave();
        }
      }
      return createEmptySave();
    }

    const save = normalizeSave(parsedRaw);
    if (!legacy) return save;
    let backup;
    try {
      backup = migrateLegacySave(JSON.parse(legacy));
    } catch {
      return save;
    }

    // Recover progress skipped by the release that required Ceres in pre-Ceres saves.
    if (!backup.levels['asteroid-belt']?.completed || backup.unlockedCodex.includes('ceres')) return save;
    const missing = Object.entries(backup.levels).filter(([id]) => !save.levels[id]);
    if (!missing.length) return save;
    Object.assign(save.levels, Object.fromEntries(missing));
    return writeSave(save, target);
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
  { stars = 1, timeSec = 0, score = 0, unlockIds = [], levelOverride = null, ghostPoints = null, routeId = null } = {}
) {
  if (!save.levels || typeof save.levels !== 'object') save.levels = {};
  const level = levelOverride || getLevelById(levelId);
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
  const ruleset = getFlightRuleset(level);
  const previousRuleset = prev.ruleset ?? 1;
  const isFirstUnderRules = prev.completed && previousRuleset !== ruleset;
  const comparableTime = isFirstUnderRules ? null : prev.bestTimeSec;
  const comparableScore = isFirstUnderRules ? 0 : prev.bestScore;
  const isNewBestTime = cleanTime !== null && (comparableTime === null || cleanTime <= comparableTime);

  const updatedRecord = {
    completed: true,
    ruleset,
    stars: Math.max(prev.stars, clampedStars),
    bestTimeSec:
      cleanTime === null
        ? comparableTime
        : comparableTime === null
          ? cleanTime
          : Math.min(comparableTime, cleanTime),
    bestScore: Math.max(comparableScore, cleanScore),
  };
  const routeTimes = isFirstUnderRules ? {} : { ...prev.routeTimes };
  if (cleanTime !== null && level.phases.some((phase) => phase.objectives.some((obj) => obj.route && obj.id === routeId))) {
    routeTimes[routeId] = Math.min(routeTimes[routeId] ?? Infinity, cleanTime);
  }
  if (Object.keys(routeTimes).length) updatedRecord.routeTimes = routeTimes;
  if (isFirstUnderRules) {
    updatedRecord.earlierRulesets = {
      ...prev.earlierRulesets,
      [previousRuleset]: normalizeFlightRecord(prev),
    };
  } else if (prev.earlierRulesets) {
    updatedRecord.earlierRulesets = prev.earlierRulesets;
  }

  save.levels[key] = updatedRecord;
  if (isFirstUnderRules && save.ghosts) delete save.ghosts[key];
  if (isNewBestTime && Array.isArray(ghostPoints) && ghostPoints.length >= 2) {
    const cleanPoints = [];
    for (let i = 0; i < ghostPoints.length; i++) {
      const pt = ghostPoints[i];
      if (Array.isArray(pt) && Number.isFinite(pt[0]) && Number.isFinite(pt[1])) {
        cleanPoints.push([Math.round(pt[0] * 100) / 100, Math.round(pt[1] * 100) / 100]);
      }
    }
    if (cleanPoints.length >= 2) {
      let bounded = cleanPoints;
      if (cleanPoints.length > MAX_GHOST_POINTS) {
        // Preserve start and finish points when bounding ghost samples
        bounded = [];
        for (let i = 0; i < MAX_GHOST_POINTS; i++) {
          const idx = Math.round((i / (MAX_GHOST_POINTS - 1)) * (cleanPoints.length - 1));
          bounded.push(cleanPoints[idx]);
        }
      }
      if (!save.ghosts || typeof save.ghosts !== 'object') save.ghosts = {};
      save.ghosts[key] = {
        timeSec: cleanTime,
        points: bounded,
      };
    }
  }
  const newlyUnlocked = unlockCodexIds(save, unlockIds);
  return { save, levelRecord: updatedRecord, newlyUnlocked };
}

export function serializeSaveForExport(save) {
  return JSON.stringify(normalizeSave(save), null, 2);
}

export function parseImportedSave(jsonText) {
  if (typeof jsonText !== 'string' || !jsonText.trim()) return null;
  try {
    const raw = JSON.parse(jsonText);
    if (!isRecord(raw) || !isRecord(raw.levels)) return null;
    if (raw.version !== undefined && raw.version !== 1 && raw.version !== 2) return null;
    if (raw.unlockedCodex !== undefined && (!Array.isArray(raw.unlockedCodex) ||
      raw.unlockedCodex.some((id) => typeof id !== 'string'))) return null;
    if (['settings', 'hangar', 'ghosts'].some((key) => raw[key] !== undefined && !isRecord(raw[key]))) return null;

    const records = Object.entries(raw.levels);
    if (records.some(([, record]) => !isRecord(record) || typeof record.completed !== 'boolean')) return null;
    const numbered = records.every(([key]) => /^[1-9]\d*$/.test(key) && Number(key) <= TWELVE_STAGE_CAMPAIGN.length);
    const stable = records.every(([key]) => STABLE_SAVE_IDS.has(key) || COMPATIBLE_EX_IDS.has(key));
    if (raw.version === 1 || (raw.version === undefined && records.length > 0 && numbered)) {
      return numbered ? migrateLegacySave(raw) : null;
    }
    if (!stable || (raw.version === undefined && records.length === 0)) return null;
    return normalizeSave(raw);
  } catch {
    return null;
  }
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

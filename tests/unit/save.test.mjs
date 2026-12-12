import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SAVE_KEY,
  DEFAULT_SETTINGS,
  loadSave,
  getLevelRecord,
  writeSave,
  recordLevelResult,
  unlockCodexIds,
  resetSave,
  parseImportedSave,
  serializeSaveForExport,
} from '../../src/core/save.js';
import { getLevelById } from '../../src/game/levels.js';
import { createMemoryStorage } from './testHelpers.mjs';

test('graphics: defaults existing and new saves to performance mode until high is explicitly selected', () => {
  const storage = createMemoryStorage();
  assert.equal(loadSave(storage).settings.quality, 'standard');
  storage.setItem(SAVE_KEY, JSON.stringify({ settings: { quality: 'high' } }));
  const save = loadSave(storage);
  assert.equal(save.settings.quality, 'standard');
  save.settings.quality = 'high';
  save.settings.qualitySelected = true;
  writeSave(save, storage);
  assert.equal(loadSave(storage).settings.quality, 'high');
});

test('save: persistence, level records, codex deduplication, and reset', () => {
  const storage = createMemoryStorage();
  const initial = loadSave(storage);
  assert.deepEqual(initial.settings, DEFAULT_SETTINGS);
  assert.deepEqual(initial.unlockedCodex, []);

  const rec = recordLevelResult(initial, 8, {
    stars: 3,
    timeSec: 54.2,
    score: 6100,
    unlockIds: ['titan', 'huygens'],
  });
  assert.deepEqual(rec.newlyUnlocked, ['titan', 'huygens']);
  initial.settings.cameraShake = false;
  initial.settings.speedLines = false;
  writeSave(initial, storage);

  const reloaded = loadSave(storage);
  assert.ok(storage.getItem(SAVE_KEY));
  assert.equal(reloaded.settings.cameraShake, false);
  assert.equal(reloaded.settings.speedLines, false);
  assert.equal(getLevelRecord(reloaded, getLevelById(8)).stars, 3);
  assert.equal(getLevelRecord(reloaded, getLevelById(8)).bestTimeSec, 54.2);
  assert.equal(getLevelRecord(reloaded, getLevelById(8)).bestScore, 6100);
  assert.deepEqual(reloaded.unlockedCodex, ['titan', 'huygens']);

  assert.deepEqual(unlockCodexIds(reloaded, ['titan', 'pluto']), ['pluto']);
  const wiped = resetSave(storage);
  assert.deepEqual(wiped.unlockedCodex, []);
  assert.deepEqual(loadSave(storage).levels, {});
});

test('save: migrates both numbered campaigns without reassigning ambiguous results', () => {
  const storage = createMemoryStorage();
  const legacyKey = 'solaris-odyssey-save-v1';
  const record = { completed: true, stars: 3, bestTimeSec: 37, probeFound: true };
  const original = JSON.stringify({
    version: 1, levels: { 2: record }, unlockedCodex: ['venus', 'magellan'],
    settings: { quality: 'standard' },
  });
  storage.setItem(legacyKey, original);
  const migrated = loadSave(storage);
  assert.equal(migrated.version, 2);
  assert.equal(getLevelRecord(migrated, getLevelById(2)), undefined);
  assert.equal(getLevelRecord(migrated, getLevelById(3)).bestTimeSec, 37);
  assert.deepEqual(migrated.unlockedCodex, ['venus', 'magellan']);
  assert.equal(migrated.settings.quality, 'standard');
  assert.equal(storage.getItem(legacyKey), original);
  assert.deepEqual(loadSave(storage), migrated);

  resetSave(storage);
  assert.equal(storage.getItem(legacyKey), null);
  storage.setItem(legacyKey, JSON.stringify({
    levels: { 2: record }, unlockedCodex: ['mercury', 'bepicolombo'],
  }));
  assert.equal(getLevelRecord(loadSave(storage), getLevelById(2)).stars, 3);

  resetSave(storage);
  const ambiguous = JSON.stringify({
    levels: { 2: { ...record, probeFound: false } }, unlockedCodex: ['mercury', 'venus'],
  });
  storage.setItem(legacyKey, ambiguous);
  assert.deepEqual(loadSave(storage).levels, {});
  assert.equal(storage.getItem(legacyKey), ambiguous);
});

test('save: migrates pre-Ceres progress and restores records skipped by the previous release', () => {
  const storage = createMemoryStorage();
  const legacyKey = 'solaris-odyssey-save-v1';
  const record = { completed: true, stars: 3, bestTimeSec: 37 };
  const original = JSON.stringify({
    version: 1,
    levels: { 1: record, 2: record, 5: record },
    unlockedCodex: ['earth', 'moon', 'mercury'],
  });
  storage.setItem(legacyKey, original);
  const migrated = loadSave(storage);
  assert.equal(getLevelRecord(migrated, getLevelById(5)).bestTimeSec, 37);
  assert.equal(getLevelRecord(migrated, getLevelById(2)).stars, 3);

  storage.setItem(SAVE_KEY, JSON.stringify({
    levels: { 'earth-moon': { ...record, bestTimeSec: 20 } },
  }));
  const recovered = loadSave(storage);
  assert.equal(getLevelRecord(recovered, getLevelById(1)).bestTimeSec, 20);
  assert.equal(getLevelRecord(recovered, getLevelById(2)).bestTimeSec, 37);
  assert.equal(getLevelRecord(recovered, getLevelById(5)).bestTimeSec, 37);
  assert.deepEqual(loadSave(storage), recovered);
  assert.equal(storage.getItem(legacyKey), original);
});

test('save: current flight records do not erase or compete with older rulesets', () => {
  const storage = createMemoryStorage();
  const level = getLevelById(1);
  storage.setItem(SAVE_KEY, JSON.stringify({
    levels: {
      [level.saveId]: {
        completed: true, ruleset: 2, stars: 3, bestTimeSec: 4, bestScore: 9000,
        earlierRulesets: { 1: { stars: 2, bestTimeSec: 8, bestScore: 7000 } },
      },
    },
  }));
  const save = loadSave(storage);
  const ghostPoints = [[1, 2], [3, 4]];
  recordLevelResult(save, level.id, { stars: 2, timeSec: 12, score: 6000, ghostPoints });
  recordLevelResult(save, level.id, { stars: 1, timeSec: 14, score: 5000 });
  writeSave(save, storage);
  const latest = loadSave(storage);
  const record = getLevelRecord(latest, level);
  assert.deepEqual(record.earlierRulesets[1], { stars: 2, bestTimeSec: 8, bestScore: 7000 });
  assert.deepEqual(record.earlierRulesets[2], { stars: 3, bestTimeSec: 4, bestScore: 9000 });
  assert.deepEqual(latest.ghosts[level.saveId], { timeSec: 12, points: ghostPoints });
  assert.equal(record.stars, 3);
  assert.equal(record.bestTimeSec, 12);
  assert.equal(record.bestScore, 6000);
});

test('save: revised routes and mastery archive old times while retaining earned stars', () => {
  const storage = createMemoryStorage();
  const prior = { completed: true, ruleset: 3, stars: 3, bestTimeSec: 4, bestScore: 9000 };
  storage.setItem(SAVE_KEY, JSON.stringify({
    levels: { saturn: prior, titan: prior, uranus: prior, pluto: prior, jupiter: prior },
    ghosts: { titan: { timeSec: 4, points: [[1, 2], [3, 4]] } },
  }));
  const save = loadSave(storage);
  for (const id of [7, 8, 9, 11]) {
    recordLevelResult(save, id, { stars: 2, timeSec: 9, score: 6000 });
    const record = getLevelRecord(save, getLevelById(id));
    assert.equal(record.stars, 3);
    assert.equal(record.bestTimeSec, 9);
    assert.equal(record.earlierRulesets[3].bestTimeSec, 4);
  }
  assert.equal(save.ghosts.titan, undefined);
  assert.deepEqual(getLevelRecord(save, getLevelById(6)), prior);
});

test('save: best times for branch routes survive separately and archive with their ruleset', () => {
  const storage = createMemoryStorage();
  const level = getLevelById(2);
  const save = loadSave(storage);
  const finish = (routeId, timeSec, levelOverride = level) =>
    recordLevelResult(save, level.id, { stars: 2, timeSec, levelOverride, routeId });
  finish('l2m_sun_gate', 7);
  finish('l2m_shadow_gate', 11);
  finish('l2m_sun_gate', 9);
  writeSave(save, storage);
  const record = getLevelRecord(loadSave(storage), level);
  assert.deepEqual(record.routeTimes, { l2m_sun_gate: 7, l2m_shadow_gate: 11 });
  finish('l2m_sun_gate', 10, { ...level, flightRuleset: record.ruleset + 1 });
  const updated = getLevelRecord(save, level);
  assert.deepEqual(updated.routeTimes, { l2m_sun_gate: 10 });
  assert.deepEqual(updated.earlierRulesets[record.ruleset].routeTimes, record.routeTimes);
});

test('save import rejects unrelated JSON and preserves old numbered and current backups', () => {
  for (const raw of [{}, [], { weather: 'sunny' }, { version: 900, levels: {} },
    { version: 2, levels: [] }, { version: 2, levels: { invoice: {} } }]) {
    assert.equal(parseImportedSave(JSON.stringify(raw)), null);
  }
  const storage = createMemoryStorage();
  const save = loadSave(storage);
  for (const id of [1, 14, 15, 16]) recordLevelResult(save, id, { stars: 3, timeSec: 12 });
  assert.deepEqual(parseImportedSave(serializeSaveForExport(save)), save);

  const legacy = { version: 1, levels: { 2: { completed: true, stars: 3 } },
    unlockedCodex: ['mercury', 'bepicolombo'] };
  assert.equal(parseImportedSave(JSON.stringify(legacy)).levels.mercury.stars, 3);
});

test('retuned stages keep old records and replace scores under their own ruleset', () => {
  const save = loadSave(createMemoryStorage());
  save.levels.mercury = { completed: true, ruleset: 3, stars: 3, bestTimeSec: 2, bestScore: 3000 };
  save.ghosts.mercury = { timeSec: 2, points: [[0, 0], [1, 1]] };
  recordLevelResult(save, 2, { stars: 2, timeSec: 14, score: 1000 });
  assert.equal(save.levels.mercury.ruleset, 4);
  assert.equal(save.levels.mercury.bestTimeSec, 14);
  assert.equal(save.levels.mercury.stars, 3);
  assert.equal(save.levels.mercury.earlierRulesets[3].bestTimeSec, 2);
  assert.equal(save.ghosts.mercury, undefined);
  recordLevelResult(save, 1);
  assert.equal(save.levels['earth-moon'].ruleset, 3);
});

test('published side-mission IDs take priority over local preview aliases', () => {
  const save = parseImportedSave(JSON.stringify({
    version: 2,
    levels: {
      'enceladus-plume-ex': { completed: true, stars: 2, bestTimeSec: 41 },
      'europa-flyby-ex': { completed: true, stars: 3 },
      'europa-ice-survey': { completed: true, stars: 1, bestTimeSec: 33 },
    },
  }));
  assert.equal(save.levels['enceladus-plume'].stars, 2);
  assert.equal(save.levels['europa-ice-survey'].bestTimeSec, 33);
  assert.equal(save.levels['europa-flyby-ex'], undefined);
});

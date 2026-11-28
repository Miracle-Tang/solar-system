/**
 * Declarative level & campaign configuration validator for tests and dev-time contract checks.
 */

import { VALID_OBJECTIVE_KINDS, VALID_HAZARD_TYPES, MASTERY_RULES } from '../constants.js';
import { CHAPTERS } from './chapters.js';

const VALID_CHAPTER_IDS = new Set(CHAPTERS.map((c) => c.id));

export function validateLevel(level, bodiesById, codexById = null) {
  const errors = [];
  if (!level || typeof level !== 'object') {
    return ['Level must be an object'];
  }
  const tag = `Stage ${level.code || level.id}`;

  if (!Number.isInteger(level.id) || level.id <= 0) errors.push(`${tag}: invalid id "${level.id}"`);
  if (!level.saveId || typeof level.saveId !== 'string') errors.push(`${tag}: missing saveId`);
  if (!level.name || typeof level.name !== 'string') errors.push(`${tag}: missing name`);
  if (!Number.isFinite(level.recommendedTimeSec) || level.recommendedTimeSec <= 0) {
    errors.push(`${tag}: invalid recommendedTimeSec "${level.recommendedTimeSec}"`);
  }
  if (level.chapter != null && !VALID_CHAPTER_IDS.has(Number(level.chapter))) {
    errors.push(`${tag}: invalid chapter "${level.chapter}"`);
  }
  if (level.mastery && !MASTERY_RULES[level.mastery]) {
    errors.push(`${tag}: unknown mastery "${level.mastery}"`);
  }
  if (!bodiesById.has(level.focusBodyId)) errors.push(`${tag}: invalid focusBodyId "${level.focusBodyId}"`);
  if (!level.spawn || !bodiesById.has(level.spawn.anchorBodyId)) {
    errors.push(`${tag}: invalid spawn anchorBodyId "${level.spawn?.anchorBodyId}"`);
  }
  if (level.thermal && !bodiesById.has(level.thermal.anchorBodyId)) {
    errors.push(`${tag}: invalid thermal anchorBodyId "${level.thermal.anchorBodyId}"`);
  }
  for (const bodyId of level.unlockBodyIds || []) {
    if (!bodiesById.has(bodyId)) errors.push(`${tag}: invalid unlockBodyId "${bodyId}"`);
  }
  if (level.hiddenProbeId) {
    if (codexById && !codexById.has(level.hiddenProbeId)) {
      errors.push(`${tag}: unknown hiddenProbeId "${level.hiddenProbeId}"`);
    }
    if (level.hiddenProbe && level.hiddenProbe.id !== level.hiddenProbeId) {
      errors.push(`${tag}: hiddenProbe.id "${level.hiddenProbe.id}" mismatches hiddenProbeId "${level.hiddenProbeId}"`);
    }
  }
  if (!Array.isArray(level.phases) || level.phases.length === 0) {
    errors.push(`${tag}: must define at least 1 phase`);
    return errors;
  }

  const objIds = new Set();
  for (const phase of level.phases) {
    if (!Array.isArray(phase.objectives) || phase.objectives.length === 0) {
      errors.push(`${tag}/${phase.id}: phase has no objectives`);
      continue;
    }
    for (const obj of phase.objectives) {
      if (!obj.id) errors.push(`${tag}/${phase.id}: objective missing id`);
      if (objIds.has(obj.id)) errors.push(`${tag}: duplicate objective id "${obj.id}"`);
      objIds.add(obj.id);
      if (!VALID_OBJECTIVE_KINDS.has(obj.kind)) {
        errors.push(`${tag}/${obj.id}: invalid objective kind "${obj.kind}"`);
      }
      if (obj.anchorBodyId && !bodiesById.has(obj.anchorBodyId)) {
        errors.push(`${tag}/${obj.id}: invalid anchorBodyId "${obj.anchorBodyId}"`);
      }
    }
  }

  if (level.spawn?.lookAtObjectiveId && !objIds.has(level.spawn.lookAtObjectiveId)) {
    errors.push(`${tag}: unknown spawn.lookAtObjectiveId "${level.spawn.lookAtObjectiveId}"`);
  }

  for (const phase of level.phases) {
    for (const obj of phase.objectives || []) {
      if (obj.boostTowardObjectiveId && !objIds.has(obj.boostTowardObjectiveId)) {
        errors.push(`${tag}/${obj.id}: unknown boostTowardObjectiveId "${obj.boostTowardObjectiveId}"`);
      }
    }
  }

  for (const dust of level.stardust || []) {
    if (!bodiesById.has(dust.anchorBodyId)) {
      errors.push(`${tag}/${dust.id}: invalid stardust anchorBodyId "${dust.anchorBodyId}"`);
    }
  }

  for (const hazard of level.hazards || []) {
    if (!VALID_HAZARD_TYPES.has(hazard.type)) {
      errors.push(`${tag}/${hazard.id}: invalid hazard type "${hazard.type}"`);
    }
    if (hazard.anchorBodyId && !bodiesById.has(hazard.anchorBodyId)) {
      errors.push(`${tag}/${hazard.id}: invalid hazard anchorBodyId "${hazard.anchorBodyId}"`);
    }
  }

  if (level.hiddenProbe && !bodiesById.has(level.hiddenProbe.anchorBodyId)) {
    errors.push(`${tag}: invalid hiddenProbe anchorBodyId "${level.hiddenProbe.anchorBodyId}"`);
  }

  return errors;
}

export function validateCampaign(levels, extraLevels, bodiesById, codexById = null) {
  const errors = [];
  const seenIds = new Set();
  const seenSaveIds = new Set();
  for (const level of [...levels, ...extraLevels]) {
    if (seenIds.has(level.id)) errors.push(`Duplicate level id: ${level.id}`);
    seenIds.add(level.id);
    if (seenSaveIds.has(level.saveId)) errors.push(`Duplicate level saveId: ${level.saveId}`);
    seenSaveIds.add(level.saveId);
    errors.push(...validateLevel(level, bodiesById, codexById));
  }
  for (const level of extraLevels) {
    if (level.requiresLevelId != null && !levels.some((main) => main.id === level.requiresLevelId)) {
      errors.push(`Stage ${level.code}: invalid main mission prerequisite "${level.requiresLevelId}"`);
    }
  }
  return errors;
}

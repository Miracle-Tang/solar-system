/**
 * Declarative level & campaign configuration validator for tests and dev-time contract checks.
 */

import { VALID_OBJECTIVE_KINDS, VALID_HAZARD_TYPES, MASTERY_RULES } from '../constants.js';
import { CHAPTERS } from './chapters.js';

const VALID_CHAPTER_IDS = new Set(CHAPTERS.map((c) => c.id));
const OFFSET_NUMBERS = ['t', 'perp', 'antiSun', 'orbitRadius', 'orbitAngle', 'orbitSpeed', 'radial', 'tangent', 'dx', 'dz'];

function validateOffset(offset, tag, bodiesById, errors) {
  if (offset == null) return;
  if (typeof offset !== 'object' || Array.isArray(offset)) {
    errors.push(`${tag}: invalid offset`);
    return;
  }
  if ('towardBodyId' in offset && !bodiesById.has(offset.towardBodyId)) {
    errors.push(`${tag}: unknown offset.towardBodyId "${offset.towardBodyId}"`);
  }
  for (const key of OFFSET_NUMBERS) {
    if (key in offset && (!Number.isFinite(offset[key]) || (key === 'orbitRadius' && offset[key] < 0))) {
      errors.push(`${tag}: invalid offset.${key}`);
    }
  }
}

function validatePositiveFields(def, fields, tag, errors) {
  for (const key of fields) {
    if (key in def && (!Number.isFinite(def[key]) || def[key] <= 0)) {
      errors.push(`${tag}: invalid ${key}`);
    }
  }
}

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
  validateOffset(level.spawn?.offset, `${tag}/spawn`, bodiesById, errors);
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

  const phases = new Set();
  const objIds = new Set();
  const hazardIds = new Map((level.hazards || []).map((hazard) => [hazard.id, hazard]));
  for (const [index, phase] of level.phases.entries()) {
    const phaseTag = `${tag}/${phase?.id ?? index}`;
    if (typeof phase?.id !== 'string' || !phase.id) errors.push(`${phaseTag}: phase missing id`);
    else if (phases.has(phase.id)) errors.push(`${phaseTag}: duplicate phase id`);
    else phases.add(phase.id);

    if (!Array.isArray(phase?.objectives) || phase.objectives.length === 0) {
      errors.push(`${phaseTag}: phase has no objectives`);
      continue;
    }
    let required = 0;
    for (const obj of phase.objectives) {
      if (!obj || typeof obj !== 'object') {
        errors.push(`${phaseTag}: invalid objective`);
        continue;
      }
      const objectiveTag = `${tag}/${obj.id}`;
      if (!obj.optional) required += 1;
      if (obj.optional && obj.sequential) errors.push(`${objectiveTag}: optional objective cannot be sequential`);
      validateOffset(obj.offset, objectiveTag, bodiesById, errors);
      validatePositiveFields(obj, ['radius', 'scanRadius', 'holdDuration', 'maxRelativeSpeed',
        'boostSpeed', 'precisionBoostSpeed', 'boostDuration'], objectiveTag, errors);
      if (obj.kind === 'collect_stardust') {
        const available = level.stardust?.length ?? 0;
        const target = obj.targetCount ?? available;
        if (!Number.isInteger(target) || target <= 0 || target > available) {
          errors.push(`${objectiveTag}: invalid targetCount (${target} for ${available} stardust)`);
        }
      }
      if (obj.clearHazardId) {
        const plume = hazardIds.get(obj.clearHazardId);
        if (obj.kind !== 'collect_crystal' || plume?.type !== 'plume' || (plume.phaseMin ?? 0) > index) {
          errors.push(`${objectiveTag}: invalid clearHazardId "${obj.clearHazardId}"`);
        }
      }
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
    const target = phase.requiredCount ?? required;
    if (!Number.isInteger(target) || target < 1 || target > required) {
      errors.push(`${phaseTag}: invalid requiredCount (${target} for ${required} required objectives)`);
    }
  }

  if (level.spawn?.lookAtObjectiveId &&
      !level.phases[0]?.objectives?.some?.((obj) => obj?.id === level.spawn.lookAtObjectiveId)) {
    errors.push(`${tag}: unknown spawn.lookAtObjectiveId "${level.spawn.lookAtObjectiveId}"`);
  }

  for (const phase of level.phases) {
    if (!Array.isArray(phase?.objectives)) continue;
    for (const obj of phase.objectives) {
      if (obj?.boostTowardObjectiveId && !objIds.has(obj.boostTowardObjectiveId)) {
        errors.push(`${tag}/${obj.id}: unknown boostTowardObjectiveId "${obj.boostTowardObjectiveId}"`);
      }
    }
  }

  for (const dust of level.stardust || []) {
    validateOffset(dust.offset, `${tag}/${dust.id}`, bodiesById, errors);
    if (!bodiesById.has(dust.anchorBodyId)) {
      errors.push(`${tag}/${dust.id}: invalid stardust anchorBodyId "${dust.anchorBodyId}"`);
    }
  }

  for (const hazard of level.hazards || []) {
    validateOffset(hazard.offset, `${tag}/${hazard.id}`, bodiesById, errors);
    validatePositiveFields(hazard, ['radius', 'cycle', 'period'], `${tag}/${hazard.id}`, errors);
    if (hazard.trackBodyId && !bodiesById.has(hazard.trackBodyId)) {
      errors.push(`${tag}/${hazard.id}: invalid trackBodyId "${hazard.trackBodyId}"`);
    }
    if (!VALID_HAZARD_TYPES.has(hazard.type)) {
      errors.push(`${tag}/${hazard.id}: invalid hazard type "${hazard.type}"`);
    }
    if (hazard.anchorBodyId && !bodiesById.has(hazard.anchorBodyId)) {
      errors.push(`${tag}/${hazard.id}: invalid hazard anchorBodyId "${hazard.anchorBodyId}"`);
    }
  }

  if (level.hiddenProbe) {
    validateOffset(level.hiddenProbe.offset, `${tag}/probe`, bodiesById, errors);
    validatePositiveFields(level.hiddenProbe, ['scanRadius'], `${tag}/probe`, errors);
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

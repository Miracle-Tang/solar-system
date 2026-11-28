/**
 * Declarative level configuration validator for tests and dev-time contract checks.
 */

const VALID_OBJECTIVE_KINDS = new Set([
  'scan',
  'dock',
  'gate',
  'boost',
  'collect_stardust',
  'pickup_cell',
  'collect_crystal',
]);

const VALID_HAZARD_TYPES = new Set([
  'wind',
  'heatwave',
  'plume',
  'solar_flare',
  'slipstream',
  'rock',
  'asteroid',
  'ice_shard',
]);

export function validateLevel(level, bodiesById) {
  const errors = [];
  if (!level || typeof level !== 'object') {
    return ['Level must be an object'];
  }
  const tag = `Stage ${level.code || level.id}`;

  if (!level.saveId || typeof level.saveId !== 'string') errors.push(`${tag}: missing saveId`);
  if (!bodiesById.has(level.focusBodyId)) errors.push(`${tag}: invalid focusBodyId "${level.focusBodyId}"`);
  if (!level.spawn || !bodiesById.has(level.spawn.anchorBodyId)) {
    errors.push(`${tag}: invalid spawn anchorBodyId "${level.spawn?.anchorBodyId}"`);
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

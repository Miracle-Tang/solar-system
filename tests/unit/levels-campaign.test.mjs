import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { angleDiff, clamp } from '../../src/core/math.js';
import { BODIES_BY_ID, CODEX_BY_ID } from '../../src/core/codexData.js';
import { HANGAR_SKINS, HANGAR_MODULES, VALID_SKINS, VALID_MODULES, getModuleModifiers } from '../../src/core/hangarData.js';
import { SAVE_KEY, loadSave, serializeSaveForExport, parseImportedSave } from '../../src/core/save.js';
import { getBodyPosition3D } from '../../src/game/orbits.js';
import { SHIP_CONFIG, createShipState, stepShipPhysics } from '../../src/game/physics.js';
import { ALL_LEVELS, CHAPTERS, LEVELS, EX_LEVEL, getLevelById, validateLevel } from '../../src/game/levels.js';
import { MASTERY_RULES, getMasteryRule } from '../../src/game/constants.js';
import { createGameSession } from '../../src/game/gameSession.js';
import { createMemoryStorage } from './testHelpers.mjs';
import { createCampaignPilot } from '../campaign-pilot.mjs';

function walkJsFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkJsFiles(full, out);
    else if (entry.isFile() && entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

test('levels: all 12 stages (3 chapters) valid, safe spawns across all 19 bodies, and scenic alignments', () => {
  assert.equal(CHAPTERS.length, 3, '3 campaign chapters');
  assert.equal(LEVELS.length, 12, '12 campaign stages');

  const seenProbes = new Set();
  for (let i = 0; i < 12; i++) {
    const lvl = LEVELS[i];
    assert.equal(lvl.id, i + 1);
    assert.equal(getLevelById(lvl.id), lvl);
    assert.ok(lvl.chapter >= 1 && lvl.chapter <= 3, `L${lvl.id} valid chapter`);
    assert.ok(typeof lvl.chapterName === 'string' && lvl.chapterName.length > 0);
    assert.ok(BODIES_BY_ID.has(lvl.focusBodyId), `L${lvl.id} valid focusBodyId ${lvl.focusBodyId}`);
    assert.ok(lvl.recommendedTimeSec >= 45 && lvl.recommendedTimeSec <= 95);
    assert.ok(lvl.phases.length >= 2, `L${lvl.id} multi-phase`);
    assert.ok(lvl.stardust.length >= 8, `L${lvl.id} stardust`);
    assert.ok(CODEX_BY_ID.has(lvl.hiddenProbeId), `L${lvl.id} valid probe ${lvl.hiddenProbeId}`);
    assert.ok(!seenProbes.has(lvl.hiddenProbeId), `L${lvl.id} unique probe ${lvl.hiddenProbeId}`);
    seenProbes.add(lvl.hiddenProbeId);

    for (const uid of lvl.unlockBodyIds) {
      assert.ok(CODEX_BY_ID.has(uid), `L${lvl.id} unlock ${uid} in codex`);
    }

    const session = createGameSession(lvl);
    assert.ok(session.getHudSnapshot().activePrimaryTarget, `L${lvl.id} initializes activePrimaryTarget`);
    for (const body of session.bodies) {
      const dist = Math.hypot(session.ship.x - body.x, session.ship.z - body.z);
      assert.ok(
        dist > body.size + SHIP_CONFIG.atmospherePadding,
        `L${lvl.id} spawn too close to ${body.id} (dist=${dist.toFixed(1)})`
      );
    }
    const firstObj = session.objectives[0];
    const startDist = Math.hypot(firstObj.x - session.ship.x, firstObj.z - session.ship.z);
    assert.ok(startDist < 75, `L${lvl.id} starts in the action (dist=${startDist.toFixed(1)})`);
  }

  const l8 = getLevelById(8);
  const encPos = getBodyPosition3D(BODIES_BY_ID.get('enceladus'), l8.startSimTimeSec, BODIES_BY_ID);
  const titPos = getBodyPosition3D(BODIES_BY_ID.get('titan'), l8.startSimTimeSec, BODIES_BY_ID);
  const etDist = Math.hypot(titPos.x - encPos.x, titPos.z - encPos.z);
  assert.ok(etDist < 20, `Stage 08 Enceladus-Titan alignment dist=${etDist.toFixed(1)} < 20`);

  const l10 = getLevelById(10);
  const uPos = getBodyPosition3D(BODIES_BY_ID.get('uranus'), l10.startSimTimeSec, BODIES_BY_ID);
  const nPos = getBodyPosition3D(BODIES_BY_ID.get('neptune'), l10.startSimTimeSec, BODIES_BY_ID);
  assert.ok(Math.hypot(nPos.x - uPos.x, nPos.z - uPos.z) < 65, 'Stage 10 Uranus-Neptune conjunction');

  const l12 = getLevelById(12);
  const cPos = getBodyPosition3D(BODIES_BY_ID.get('comet'), l12.startSimTimeSec, BODIES_BY_ID);
  assert.ok(Math.hypot(cPos.x, cPos.z) < 95, 'Stage 12 Comet near perihelion');
});

test('debris: collidable rocks and ice have clearance even after later phases activate', () => {
  const debrisTypes = new Set(['asteroid', 'rock', 'ice_shard']);
  for (const level of ALL_LEVELS) {
    const hazards = level.hazards
      .filter((hazard) => debrisTypes.has(hazard.type))
      .map((hazard) => ({ ...hazard, phaseMin: 0 }));
    if (hazards.length < 2) continue;
    const run = createGameSession({ ...level, hazards }, { freeRoam: true });
    run.start();
    for (let frame = 0; frame < 6000; frame++) {
      const rocks = run.hazards;
      for (const [i, first] of rocks.entries()) {
        for (let j = i + 1; j < rocks.length; j++) {
          const second = rocks[j];
          const gap = Math.hypot(first.x - second.x, first.z - second.z) - first.radius - second.radius;
          assert.ok(
            gap >= 0.3,
            `${first.id} and ${second.id} have ${gap.toFixed(2)} clearance at ${run.elapsedSec.toFixed(2)}s`
          );
        }
      }
      run.step(0.05, {});
    }
  }
});

test('campaign: an input-driven baseline completes every main and EX mission', () => {
  const stepSec = 0.016;
  const maxFrames = Math.ceil(120 / stepSec);

  for (const level of ALL_LEVELS) {
    const completedPhases = [];
    const run = createGameSession(level, {
      onEvent(type, payload) {
        if (type === 'phase_complete') completedPhases.push(payload.phaseIndex);
      },
    });
    run.start();
    const pilot = createCampaignPilot(stepSec);

    for (let frame = 0; frame < maxFrames && run.state === 'playing'; frame++) {
      run.step(stepSec, pilot(run, frame));
    }

    assert.equal(run.state, 'victory', `Stage ${level.id} ended in phase ${run.phaseIndex + 1}`);
    if (level.showPhaseSplits) {
      assert.equal(run.result.phaseSplits.length, level.phases.length);
      const total = run.result.phaseSplits.reduce((sum, split) => sum + split.durationSec, 0);
      assert.ok(Math.abs(total - run.elapsedSec) < 1e-8);
    }
    assert.deepEqual(
      completedPhases,
      level.phases.map((_, index) => index),
      `Stage ${level.id} completes phases in order`
    );
  }
});

test('Uranus gate-chain timing starts at gate one and does not block victory when late', () => {
  const dt = 0.016;
  for (const delay of [0, 13]) {
    const run = createGameSession({ ...getLevelById(9), noDamage: true });
    run.start();
    for (let i = 0; i < 30; i++) run.step(dt, { brake: true });
    assert.equal(run.getHudSnapshot().gateChain.elapsedSec, null);

    const flyThrough = (gateIndex) => {
      const gate = run.objectives[gateIndex];
      Object.assign(run.ship, { x: gate.x, z: gate.z, vx: 0, vz: 0 });
      run.step(dt);
      assert.ok(gate.completed);
    };
    flyThrough(0);
    assert.equal(run.getHudSnapshot().gateChain.elapsedSec, 0);
    for (let i = 0; i < delay / dt; i++) {
      Object.assign(run.ship, { x: 1000, z: 1000, vx: 0, vz: 0 });
      run.step(dt);
    }
    flyThrough(1);
    flyThrough(2);
    assert.equal(run.getHudSnapshot().gateChain.active, false);

    const pilot = createCampaignPilot(dt);
    for (let i = 0; i < 2500 && run.state === 'playing'; i++) run.step(dt, pilot(run, i));
    assert.equal(run.state, 'victory');
    assert.equal(run.result.mastery.earned, delay === 0);
    if (delay > 0) assert.match(run.result.mastery.detail, /首门到末门用时 13/);
  }
});

test('Mercury and Europa each accept both flight routes', () => {
  const runs = new Map();
  for (const [id, route] of [[2, 'l2m_sun_gate'], [2, 'l2m_shadow_gate'],
    [15, 'l15_boost'], [15, 'l15_outer']]) {
    const completed = [];
    const run = createGameSession(getLevelById(id), {
      onEvent(type, payload) {
        if (type === 'objective_complete') completed.push(payload.id);
      },
    });
    run.start();
    const pilot = createCampaignPilot(0.016, route);
    for (let frame = 0; frame < 2500 && run.state === 'playing'; frame++) {
      run.step(0.016, pilot(run, frame));
    }
    assert.equal(run.state, 'victory', route);
    assert.equal(completed[0], route);
    assert.equal(run.result.selectedRoute, getLevelById(id).phases[0].objectives.find((obj) => obj.id === route).route.label);
    runs.set(route, run);
  }
  assert.equal(runs.get('l2m_sun_gate').result.mastery.earned, false);
  assert.match(runs.get('l2m_sun_gate').result.mastery.detail, /影廊.*最高热量/);
  assert.equal(runs.get('l15_boost').result.mastery.earned, true);
  assert.equal(runs.get('l15_outer').result.mastery.earned, false);
  assert.equal(runs.get('l2m_shadow_gate').result.mastery.earned, true);
  assert.ok(runs.get('l2m_sun_gate').elapsedSec < runs.get('l2m_shadow_gate').elapsedSec);
});

test('Venus and Ceres can clear either exit after completing their preceding objectives', () => {
  const dt = 0.016;
  for (const [id, exit] of [[3, 'l3v_gate'], [3, 'l3v_outer_gate'], [5, 'l5b_exit'], [5, 'l5b_outer_exit']]) {
    const level = getLevelById(id);
    const run = createGameSession(level);
    const pilot = createCampaignPilot(dt, exit);
    run.start();
    for (let i = 0; i < 5000 && run.state === 'playing'; i++) run.step(dt, pilot(run, i));
    assert.equal(run.state, 'victory', exit);
    assert.equal(run.result.selectedRoute, level.phases.at(-1).objectives.find((obj) => obj.id === exit).route.label);
  }
});

test('Finale practice starts and completes the selected segment, including after a reset', () => {
  const dt = 0.016;
  for (const [levelId, practicePhase] of [[12, 2], [13, 1]]) {
    const run = createGameSession(getLevelById(levelId), { practicePhase });
    assert.equal(run.isPractice, true);
    assert.equal(run.phaseIndex, practicePhase);
    for (let attempt = 0; attempt < 2; attempt++) {
      run.restart({ autoStart: true });
      assert.equal(run.phaseIndex, practicePhase);
      const pilot = createCampaignPilot(dt);
      for (let i = 0; i < 2500 && run.state === 'playing'; i++) run.step(dt, pilot(run, i));
      assert.equal(run.state, 'victory');
      assert.equal(run.result.phaseSplits.length, 1);
      assert.equal(run.probe, null);
    }
  }
});

test('level validation rejects unreachable goals and invalid route coordinates', () => {
  const level = structuredClone(LEVELS[0]);
  const scan = level.phases[0].objectives[0];
  scan.scanRadius = -50;
  scan.offset = { towardBodyId: 'unknown-planet', t: 'not a number' };
  level.phases[1].id = level.phases[0].id;
  level.phases[1].requiredCount = 99;
  level.phases[1].objectives[0].targetCount = level.stardust.length + 1;
  const errors = validateLevel(level, BODIES_BY_ID).join('\n');
  for (const field of ['scanRadius', 'offset.towardBodyId', 'offset.t', 'duplicate phase id', 'requiredCount', 'targetCount']) {
    assert.ok(errors.includes(field), errors);
  }
});

test('EX Saturn boost aims at the Neptune objective in the next phase', () => {
  const run = createGameSession(EX_LEVEL);
  const origin = run.objectives.find(({ id }) => id === 'l13_sat_boost');
  const destinationPhase = createGameSession({ ...EX_LEVEL, phases: [EX_LEVEL.phases[1]] });
  const target = destinationPhase.objectives.find(({ id }) => id === 'l13_nep_scan');
  const expected = Math.atan2(target.z - origin.z, target.x - origin.x);
  assert.ok(Math.abs(angleDiff(origin.exitHeading, expected)) < 1e-9);
});

test('Enceladus samples require ordered close passes even when the scan pulse reaches them', () => {
  const session = createGameSession(getLevelById(14));
  session.start();
  session.ship.x = session.objectives[0].x;
  session.ship.z = session.objectives[0].z;
  session.step(0.016, {});
  assert.equal(session.phaseIndex, 1);

  const [first, second] = session.objectives;
  session.ship.x = second.x;
  session.ship.z = second.z;
  assert.equal(session.triggerScan().hits, 0);
  session.step(0.016, {});
  assert.equal(second.completed, false);

  session.ship.x = first.x;
  session.ship.z = first.z;
  session.step(0.016, {});
  assert.equal(first.completed, true);
  assert.equal(second.locked, false);

  session.ship.x = second.x;
  session.ship.z = second.z;
  session.step(0.016, {});
  assert.equal(session.phaseIndex, 2);
  assert.equal(session.objectives[0].kind, 'dock');
});

test('contracts: all 16 stages pass validateLevel, SSOT hangar/mastery sync, and HTML DOM IDs match JS', () => {
  assert.equal(ALL_LEVELS.length, 16);
  for (const level of ALL_LEVELS) {
    const errors = validateLevel(level, BODIES_BY_ID);
    assert.deepEqual(errors, [], `Stage ${level.code || level.id} validation failed: ${errors.join('; ')}`);
    const rule = getMasteryRule(level);
    assert.ok(rule && typeof rule.evaluate === 'function', `Stage ${level.id} mastery rule valid`);
  }

  assert.equal(HANGAR_SKINS.length, VALID_SKINS.size);
  assert.equal(HANGAR_MODULES.length, VALID_MODULES.size);
  assert.ok(getModuleModifiers('balanced').shieldRegenScale > 1);
  assert.ok(getModuleModifiers('scanner').scanRadiusScale > 1);
  assert.ok(getModuleModifiers('magnet').magnetRadiusScale > 1);
  assert.ok(getModuleModifiers('warp').energyRegenScale > 1);
  assert.ok(Object.keys(MASTERY_RULES).length >= 7);

  assert.equal(clamp(NaN, 0, 10), 0);

  // DOM ID contract: every getElementById(...) across ALL src/**/*.js must exist in index.html
  const html = fs.readFileSync(path.resolve('index.html'), 'utf8');
  const htmlIds = new Set([...html.matchAll(/\bid=["']([^"']+)["']/g)].map((m) => m[1]));
  const srcFiles = walkJsFiles(path.resolve('src'));
  for (const full of srcFiles) {
    const rel = path.relative(path.resolve('.'), full).replace(/\\/g, '/');
    const code = fs.readFileSync(full, 'utf8');
    for (const m of code.matchAll(/getElementById\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      assert.ok(htmlIds.has(m[1]), `${rel} references missing HTML id="${m[1]}"`);
    }
  }
});

test('Phase 1-4 regressions: Mercury sun-outward wind, Neptune warp mod, Saturn slipstreamTimer, Pluto drift, save backup/import', () => {
  const s2 = createGameSession(getLevelById(2));
  s2.start();
  s2.step(0.016, {});
  const wind = s2.hazards.find((h) => h.id === 'l2m_wind1');
  assert.ok(wind, 'Mercury l2m_wind1 exists');
  assert.ok(wind.forceX * wind.x + wind.forceZ * wind.z > 0, 'Mercury solar wind must push radially away from Sun');

  const shipNormal = createShipState({ x: 0, z: 0 });
  const shipWarp = createShipState({ x: 0, z: 0 });
  stepShipPhysics(shipNormal, {}, 0.5, [], [], { energyDrainPerSec: 6.5, energyRegenScale: 1 });
  stepShipPhysics(shipWarp, {}, 0.5, [], [], { energyDrainPerSec: 6.5, energyRegenScale: 1.2 });
  assert.ok(shipWarp.energy > shipNormal.energy, 'warp module must slow Neptune cold-sector drain');

  const shipRing = createShipState({ x: 19.4, z: 0, vx: 0, vz: 10 });
  const slip = [{ type: 'slipstream', anchorPos: { x: 0, z: 0 }, orbitRadius: 19.4, halfWidth: 3.4, direction: 1 }];
  stepShipPhysics(shipRing, {}, 0.016, [], slip);
  assert.ok(shipRing.inSlipstream && shipRing.slipstreamTimer > 1.0, 'slipstreamTimer activates inside Cassini gap');

  const shipEarth = createShipState({ x: 0, z: 0, vx: 25, vz: 0 });
  const shipPluto = createShipState({ x: 0, z: 0, vx: 25, vz: 0 });
  stepShipPhysics(shipEarth, {}, 0.4, [], [], { linearDragScale: 1 });
  stepShipPhysics(shipPluto, {}, 0.4, [], [], { linearDragScale: getLevelById(11).linearDragScale });
  assert.ok(shipPluto.vx > shipEarth.vx, 'Pluto low-drag preserves more drift momentum');

  const mem = createMemoryStorage();
  mem.setItem('solaris-odyssey-save-v1', JSON.stringify({
    version: 1,
    levels: { '1': { completed: true, stars: 3, bestTimeSec: 25, bestScore: 3000 } },
    unlockedCodex: ['earth', 'moon', 'apollo11'],
  }));
  mem.setItem(SAVE_KEY, '{corrupted json!!!');
  const recovered = loadSave(mem);
  assert.equal(recovered.levels['earth-moon']?.stars, 3);
  const exported = serializeSaveForExport(recovered);
  const imported = parseImportedSave(exported);
  assert.equal(imported?.levels['earth-moon']?.stars, 3);
  assert.equal(parseImportedSave('not-json'), null);
});

test('all hangar modules can finish every mission, using the flare warning to dash out of the finale', () => {
  const dt = 0.016;
  for (const moduleId of VALID_MODULES) {
    for (const level of ALL_LEVELS) {
      const run = createGameSession(level, { modifiers: getModuleModifiers(moduleId) });
      const pilot = createCampaignPilot(dt);
      run.start();
      for (let frame = 0; frame < 7500 && run.state === 'playing'; frame++) {
        const input = pilot(run, frame);
        if (level.saveId === 'comet-finale' && run.phaseIndex === 2 && input.thrust) {
          input.dash = run.hazards.some(h => h.type === 'solar_flare' && h.visible && h.warning);
        }
        run.step(dt, input, 1, { skipSnapshot: true });
      }
      assert.equal(run.state, 'victory', level.saveId + ' / ' + moduleId);
    }
  }
});

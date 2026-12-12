import test from 'node:test';
import assert from 'node:assert/strict';

import { PerspectiveCamera, Vector3 } from 'three';
import { createFrameBudget, getWallpaperFrame, getWallpaperProjection, projectViewPoint } from '../../src/render/sceneManager.js';
import { createPlaytestRecorder } from '../../src/core/playtest.js';
import { mulberry32, TAU } from '../../src/core/math.js';
import { createDebrisOrbits } from '../../src/render/solarObjects.js';
import { findClearMarker } from '../../src/render/sessionProps.js';
import { BODIES_BY_ID } from '../../src/core/codexData.js';
import { ALL_LEVELS } from '../../src/game/levels.js';
import { createGameSession } from '../../src/game/gameSession.js';

test('graphics: scales down on sustained drops and recovers after a longer stable stretch', () => {
  const budget = createFrameBudget();
  for (let frame = 0; frame < 35; frame++) {
    assert.equal(budget.sample(frame === 0 ? 0.4 : 0.016), false);
  }
  assert.equal(budget.sample(0.016), false);
  assert.equal(budget.scale, 1);
  for (let frame = 0; frame < 35; frame++) assert.equal(budget.sample(0.028), false);
  assert.equal(budget.sample(0.028), true);
  assert.equal(budget.scale, 0.85);
  for (let frame = 0; frame < 179; frame++) assert.equal(budget.sample(0.016), false);
  assert.equal(budget.sample(0.016), true);
  assert.equal(budget.scale, 1);
  for (let frame = 0; frame < 36 * 12; frame++) budget.sample(0.09);
  assert.equal(budget.scale, 0.5);
});

test('wallpaper crops use the same centered frame for landscape, portrait and cinema', () => {
  assert.deepEqual(getWallpaperFrame(1920, 1080, 16 / 9), { x: 0, y: 0, width: 1920, height: 1080 });
  assert.deepEqual(getWallpaperFrame(1920, 1080, 9 / 16), { x: 656, y: 0, width: 608, height: 1080 });
  assert.deepEqual(getWallpaperFrame(1080, 1920, 16 / 9), { x: 0, y: 656, width: 1080, height: 608 });
  assert.deepEqual(getWallpaperFrame(1920, 1080, 2.39), { x: 0, y: 138, width: 1920, height: 803 });
});

test('projection preserves left/right behind the camera and distinguishes depth clipping', () => {
  const camera = new PerspectiveCamera(52, 1, 0.5, 100);
  const project = (x, y, z) => projectViewPoint(new Vector3(x, y, z), camera, 100, 100);
  assert.ok(project(2, 0, 5).x > 50);
  assert.ok(project(-2, 0, 5).x < 50);
  assert.equal(project(2, 0, 5).inFront, false);
  assert.ok(project(2, 0, -105).inFront, true);
  assert.equal(project(2, 0, -105).visible, false);
  assert.ok(Number.isFinite(project(2, 0, 0).x));
});

test('playtest: isolates foreground frame timing and keeps restart and victory as separate attempts', () => {
  const recorder = createPlaytestRecorder();
  recorder.sampleFrame(10, 14, false, 'high');
  recorder.start(1, 20, {});
  assert.equal(recorder.report(0).attempts.length, 0);
  recorder.setEnabled(true, 0);
  recorder.start(1, 100, { width: 390, height: 844 });
  recorder.sampleFrame(105, 112, true, 'high');
  recorder.sampleFrame(121.6, 130, true, 'high');
  recorder.resetFrameClock();
  recorder.sampleFrame(5010, 5019, true, 'high');
  recorder.sampleFrame(5033, 5040, true, 'high');
  recorder.sampleFrame(5049, 5054, true, 'standard');
  recorder.sampleFrame(5069, 5074, true, 'standard');
  recorder.event('phase_complete', { phaseIndex: 0 }, { elapsedSec: 1.5 });
  recorder.event('damage', { source: 'heatwave' }, { elapsedSec: 1.7, phaseIndex: 1 });
  recorder.finish('restart', 2);
  recorder.start(1, 6000, {});
  recorder.event('victory', { stars: 3, selectedRoute: '背日影廊', mastery: { earned: true } }, { elapsedSec: 8 });

  const report = recorder.report(0);
  assert.equal(report.pageFirstRenderMs, 14);
  assert.equal(report.attempts[0].firstFlightRenderMs, 12);
  assert.equal(report.attempts[0].outcome, 'restart');
  assert.deepEqual(report.attempts[0].frames, [
    { quality: 'high', samples: 2, p95Ms: 23 },
    { quality: 'standard', samples: 1, p95Ms: 20 },
  ]);
  assert.deepEqual(report.attempts[0].phases, [{ phase: 1, elapsedSec: 1.5 }]);
  assert.deepEqual(report.attempts[0].damage, [{ phase: 2, elapsedSec: 1.7, source: 'heatwave' }]);
  assert.equal(report.attempts[1].outcome, 'victory');
  assert.equal(report.attempts[1].stars, 3);
  assert.equal(report.attempts[1].selectedRoute, '背日影廊');
  assert.equal(report.attempts[1].masteryEarned, true);
});

test('mission markers stay clear of surfaces, foreground debris and adjacent markers', () => {
  const candidate = new Vector3();
  const view = {
    eye: new Vector3(0, 0, 18),
    offsetDirections: [new Vector3(0, 1, 0), new Vector3(1, 0, 0), new Vector3(-1, 0, 0)],
  };
  const origin = new Vector3();
  assert.equal(findClearMarker(origin, 3.6, [], view, candidate), 'full');

  const blockers = [{ x: 0, y: 0, z: 0, radius: 1.8 }, { x: 0, y: 0, z: 9, radius: 2.6 }];
  assert.equal(findClearMarker(origin, 3.6, blockers, view, candidate), 'compact');
  assert.ok(candidate.y > 5);
  blockers.push({ x: candidate.x, y: candidate.y, z: candidate.z, radius: 1.35 });
  const previousMarker = candidate.clone();
  assert.equal(findClearMarker(origin, 3.6, blockers, view, candidate), 'compact');
  assert.ok(candidate.distanceTo(previousMarker) > 2.7);
  assert.equal(findClearMarker(origin, 3.6, [{ x: 0, y: 0, z: 0, radius: 100 }], view, candidate), 'hidden');
  assert.deepEqual(origin, new Vector3(), 'Display layout preserves the gameplay anchor');
});

test('mission markers resolve intersecting scene geometry across the campaign', () => {
  const sizes = new Map([['scan', 3.6], ['collect_crystal', 1.7], ['pickup_cell', 1.7]]);
  const rockTypes = new Set(['rock', 'asteroid', 'ice_shard']);
  const candidate = new Vector3();
  const anchor = new Vector3();
  const camera = new PerspectiveCamera();
  const view = { eye: camera.position, offsetDirections: [new Vector3(), new Vector3(), new Vector3(), new Vector3()] };
  for (const level of ALL_LEVELS) {
    for (const [phaseIndex, phase] of level.phases.entries()) {
      const hazards = level.hazards
        .filter((hazard) => (hazard.phaseMin ?? 0) <= phaseIndex && rockTypes.has(hazard.type))
        .map((hazard) => ({ ...hazard, phaseMin: 0 }));
      const hiddenProbe =
        level.hiddenProbe && (level.hiddenProbe.phaseMin ?? 0) <= phaseIndex
          ? { ...level.hiddenProbe, phaseMin: 0 }
          : null;
      const run = createGameSession({ ...level, phases: [phase], hazards, hiddenProbe }, { freeRoam: true });
      run.start();
      for (let sample = 0; sample < 20; sample++) {
        const blockers = [...run.bodyPositions.values()];
        blockers.push(...run.hazards);
        const focus = run.bodyPositions.get(level.focusBodyId);
        camera.position.set(focus.x + 16, focus.y + 22, focus.z + 28);
        camera.lookAt(focus.x, focus.y, focus.z);
        camera.updateMatrixWorld(true);
        view.offsetDirections[0].setFromMatrixColumn(camera.matrixWorld, 1);
        view.offsetDirections[1].setFromMatrixColumn(camera.matrixWorld, 0);
        view.offsetDirections[2].copy(view.offsetDirections[1]).negate();
        view.offsetDirections[3].copy(view.offsetDirections[0]).negate();
        const markers = run.probe ? [...run.objectives, { ...run.probe, kind: 'probe' }] : run.objectives;
        for (const obj of markers) {
          if (obj.kind === 'collect_stardust') continue;
          anchor.set(obj.x, obj.y, obj.z);
          const radius = obj.kind === 'probe' ? 3.3 : sizes.get(obj.kind) ?? obj.radius + 0.3;
          const style = findClearMarker(anchor, radius, blockers, view, candidate);
          assert.notEqual(style, 'hidden', `Stage ${level.id}, phase ${phaseIndex + 1}, ${obj.id}`);
          const position = style === 'full' ? anchor : candidate;
          blockers.push({ x: position.x, y: position.y, z: position.z, radius: style === 'full' ? radius : 1.35 });
        }
        for (let step = 0; step < 120; step++) run.step(0.05, {});
      }
    }
  }
});

test('debris: background orbits keep a minimum separation and the sparse prefix spans each track', () => {
  const saturn = BODIES_BY_ID.get('saturn');
  const saturnRadii = [0.05, 0.14, 0.23, 0.32, 0.41, 0.49, 0.69, 0.77, 0.86, 0.95].map(
    (fraction) => saturn.size * (saturn.ring.inner + fraction * (saturn.ring.outer - saturn.ring.inner))
  );
  const layouts = [
    { count: 760, radii: [167, 174, 181, 188, 195], heights: [-6, 0, 6], clearance: 4.4 },
    { count: 420, radii: [436, 446, 456, 466, 476, 486], heights: [-9, 0, 9], clearance: 6.7 },
    { count: 540, radii: saturnRadii, heights: [-0.25, 0.25], clearance: 0.38 },
  ];
  for (const { count, radii, heights, clearance } of layouts) {
    const debris = createDebrisOrbits(count, radii, heights, mulberry32(901));
    assert.equal(debris.length, count);
    for (const [i, first] of debris.entries()) {
      for (let j = i + 1; j < debris.length; j++) {
        const second = debris[j];
        const trackGap = Math.hypot(first.r - second.r, first.y - second.y);
        const distance = trackGap || 2 * first.r * Math.abs(Math.sin((first.angle - second.angle) / 2));
        assert.ok(distance > clearance);
      }
    }
    const sparse = debris.slice(0, Math.ceil(count / 3));
    for (const r of radii) {
      for (const y of heights) {
        const angles = sparse
          .filter((rock) => rock.r === r && rock.y === y)
          .map((rock) => (rock.angle + TAU) % TAU)
          .sort((a, b) => a - b);
        assert.ok(angles.length > 1);
        for (const [index, angle] of angles.entries()) {
          const next = angles[index + 1] ?? angles[0] + TAU;
          assert.ok(next - angle < Math.PI * 0.55, 'Performance mode should cover the whole ring');
        }
      }
    }
  }
});

test('wallpaper projection keeps framing across devices and budgets the final image only', () => {
  for (const [width, height] of [[1280, 800], [390, 844], [2560, 1440]]) {
    for (const [aspect, w, h] of [[16 / 9, 3840, 2160], [9 / 16, 2160, 3840], [2.39, 3840, 1607]]) {
      const frame = getWallpaperProjection(width, height, aspect, 45);
      assert.deepEqual([frame.width, frame.height], [w, h]);
      const scale = Math.tan(frame.fov * Math.PI / 360) / Math.tan(Math.PI / 8);
      assert.ok(Math.abs(scale * height - getWallpaperFrame(width, height, aspect).height) <= 0.51);
    }
  }
  const square = getWallpaperProjection(900, 900, 0, 42);
  assert.equal(square.width, square.height);
  assert.equal(square.width, 2880);
});

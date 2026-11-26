const assert = require("node:assert/strict");
const { test } = require("node:test");

for (const file of ["core", "catalog", "simulation", "camera", "scene-link"]) {
  require(`../js/${file}.js`);
}
const { TAU, catalog, time, orbits, createSimulation, createCamera, sceneLink } = globalThis.Solaris;

function near(actual, expected, epsilon = 1e-7) {
  assert.ok(Math.abs(actual - expected) < epsilon, `${actual} differs from ${expected}`);
}

test("one date gives the same positions after playback, direct seeking and reset", () => {
  const sim = createSimulation();
  const from = Date.UTC(2020, 1, 29);
  sim.seek(from);
  const initial = [...catalog.byId.values()].map(body => sim.point(body));
  for (let i = 0; i < 10; i++) sim.step(0.1);
  const later = [...catalog.byId.values()].map(body => sim.point(body));
  assert.notDeepEqual(later, initial);
  for (const [i, body] of [...catalog.byId.values()].entries()) {
    assert.deepEqual(later[i], orbits.bodyPosition(body, sim.time));
  }
  sim.seek(from);
  assert.deepEqual([...catalog.byId.values()].map(body => sim.point(body)), initial);
});

test("calendar operations clamp the range and handle leap days", () => {
  assert.equal(time.parseDate("2024-02-30"), null);
  assert.equal(time.parseDate("1899-12-31"), null);
  const leap = time.parseDate("2024-02-29");
  assert.equal(time.dateText(time.addYears(leap, 1)), "2025-02-28");
  assert.equal(time.dateText(time.addYears(leap, -1)), "2023-02-28");
  assert.equal(time.addYears(time.MAX_TIME, 1), time.MAX_TIME);
  assert.equal(time.addYears(time.MIN_TIME, -1), time.MIN_TIME);
});

test("pause and zero speed freeze the clock and last day stops playback", () => {
  const sim = createSimulation();
  const start = sim.time;
  sim.paused = true;
  sim.step(1);
  assert.equal(sim.time, start);
  sim.paused = false;
  sim.speed = 0;
  sim.step(1);
  assert.equal(sim.time, start);
  assert.equal(sim.animationTime, 0);
  sim.speed = 1;
  sim.seek(time.MAX_TIME - 1);
  sim.step(1);
  assert.equal(sim.time, time.MAX_TIME);
  assert.equal(sim.paused, true);
});

test("satellites share their parent position and run a deterministic orbit", () => {
  const stamp = time.parseDate("2026-11-26");
  for (const moon of catalog.moons) {
    const parent = orbits.bodyPosition(moon.parent, stamp);
    const point = orbits.bodyPosition(moon, stamp);
    near(Math.hypot(point.x - parent.x, point.y - parent.y), moon.r);
    assert.notDeepEqual(point, orbits.bodyPosition(moon, stamp + time.DAY));
  }
});

test("comet track uses a solar focus and detects each perihelion crossing", () => {
  const { comet } = catalog;
  const closest = orbits.orbitPoint(comet, 0);
  const farthest = orbits.orbitPoint(comet, Math.PI);
  near(Math.hypot(closest.x, closest.y), comet.a * (1 - comet.e));
  near(Math.hypot(farthest.x, farthest.y), comet.a * (1 + comet.e));
  assert.ok(closest.x * farthest.x + closest.y * farthest.y < 0);
  for (const orbit of [0, 1, 2, -1]) {
    const crossing = time.EPOCH + (orbit - comet.phase / TAU) * comet.periodYears * time.YEAR;
    assert.equal(orbits.crossesPerihelion(crossing - 1000, crossing + 1000), true);
    assert.equal(orbits.crossesPerihelion(crossing + 1000, crossing - 1000), false);
    assert.equal(orbits.crossesPerihelion(crossing - 1000, crossing - 1), false);
  }
});

test("zoom keeps the screen anchor during interpolation, tilt and zoom limits", () => {
  const camera = createCamera();
  camera.resize(1280, 800, 100);
  camera.moveTo(22, -19);
  const point = camera.toWorld(925, 190);
  camera.zoomAt(925, 190, 30);
  for (let i = 0; i < 180; i++) {
    camera.step(1 / 60, 0.45, null, false);
    const screen = camera.toScreen(point);
    near(screen.x, 925);
    near(screen.y, 190);
  }
  assert.equal(camera.zoom, 10);
  camera.place(point, 700, 400, .01);
  assert.equal(camera.zoom, .25);
  near(camera.toScreen(point).x, 700);
  near(camera.toScreen(point).y, 400);
});

test("scene URLs preserve target and free camera and validate malformed values", () => {
  const url = "https://example.test/solar/index.html?ref=local";
  const body = catalog.byId.get("europa");
  const original = { body, time:time.parseDate("2034-06-17"), tilt:true, zoom:7.24, x:20, y:12 };
  const link = sceneLink.write(url, original);
  assert.ok(link.startsWith(url + "#scene=1"));
  assert.deepEqual(sceneLink.read(link), { ...original, x:0, y:0 });
  assert.deepEqual(sceneLink.read(sceneLink.write(url, { ...original, body:null })), { ...original, body:null });
  const bad = sceneLink.read(url + "#scene=1&target=missing&z=Infinity&t=-9e20&x=&y=NaN");
  assert.deepEqual(bad, { body:null, time:time.MIN_TIME, tilt:false, zoom:null, x:0, y:0 });
  assert.equal(sceneLink.read(url + "#other"), null);
});

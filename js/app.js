(() => {
"use strict";

const { catalog, time, zoom, clamp, lerp, mod, audio } = Solaris;
const SETTINGS_KEY = "solaris-settings-v1";
const defaults = { orbits:true, labels:true, sound:false, tilt:false, fps:false, speed:1 };
const settings = readSettings();
const sim = Solaris.createSimulation();
const camera = Solaris.createCamera();
const canvas = document.getElementById("stage");
const dock = document.getElementById("dock");
const renderer = Solaris.createRenderer(canvas);
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const pickable = [...catalog.primary, ...catalog.moons];

let target = null, hovered = null, navHovered = null, pointer = null;
let frame = 0, lastFrame = 0, renderNeeded = true, overview = true;
let warpAmount = 0, flightRemaining = 0;
let elapsed = 0, frameCount = 0;

function readSettings() {
  const result = { ...defaults };
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY));
    for (const key of Object.keys(result)) {
      if (typeof saved?.[key] === "boolean" && typeof result[key] === "boolean") result[key] = saved[key];
    }
    if (Number.isFinite(saved?.speed)) result.speed = clamp(saved.speed, 0, 10);
  } catch { /* 文件模式或隐私设置可能禁用存储。 */ }
  return result;
}

function setSetting(key, value) {
  settings[key] = value;
  sim.speed = settings.speed;
  if (key === "sound") audio.setEnabled(value, true);
  if (key === "fps") ui.displayFPS("— FPS");
  ui.updateSettings(settings);
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* 当前会话可继续使用。 */ }
  invalidate();
}

function resizeCanvas() {
  renderer.resize();
  layoutScene();
}

function layoutScene() {
  const height = dock.getBoundingClientRect().height;
  document.documentElement.style.setProperty("--dock-height", `${height}px`);
  camera.resize(renderer.width, renderer.height, height + 24);
  if (overview) camera.aim(0, 0, fittedZoom());
  invalidate();
}

function fittedZoom() {
  return camera.fit(renderer.width, Math.max(110, camera.cy * 2));
}

function invalidate() {
  renderNeeded = true;
  if (!frame && !document.hidden) frame = requestAnimationFrame(tick);
}

function pause(value = true) {
  sim.paused = value;
  ui.setPlay(value);
  invalidate();
}

function togglePlay() {
  audio.activate();
  if (sim.paused && sim.time === time.MAX_TIME) seek(time.today());
  if (sim.speed === 0) setSetting("speed", 1);
  pause(!sim.paused);
  audio.blip(sim.paused ? 380 : 620);
}

function seek(stamp, pausePlayback = false) {
  if (pausePlayback) pause();
  sim.seek(stamp);
  renderer.seek();
  ui.updateDate(sim.time, true);
  invalidate();
}

function focus(body, { guided = false, silent = false } = {}) {
  if (!guided) ui.stopTour();
  if (!silent) audio.activate();
  if (body && body === target) return;
  target = body;
  overview = !body;
  ui.setTarget(body);
  if (body) {
    const point = sim.point(body);
    camera.aim(point.x, point.y * camera.tilt, body.viewZoom);
    if (!silent) {
      if (!reducedMotion.matches) renderer.lock(body);
      flightRemaining = 0.85;
      audio.whoosh();
      audio.blip(body.note || 660, 0.3, 0.09);
    }
  } else {
    flightRemaining = 0;
    camera.aim(0, 0, fittedZoom());
  }
  invalidate();
}

function freeCamera() {
  overview = false;
  if (!target) return;
  target = null;
  flightRemaining = 0;
  camera.aim(camera.x, camera.y, camera.zoom);
  ui.stopTour();
  ui.setTarget(null);
  invalidate();
}

function zoomBy(multiplier) {
  const next = zoom.limit(camera.targetZoom * multiplier);
  if (next === camera.targetZoom) return;
  overview = false;
  if (target) camera.targetZoom = next;
  else camera.zoomAt(camera.cx, camera.cy, next);
  invalidate();
}

function cycle(direction, from = target) {
  const index = catalog.primary.indexOf(from?.parent || from);
  focus(catalog.primary[index < 0 ? 0 : mod(index + direction, catalog.primary.length)]);
}

function pickBody(x, y) {
  let best = Infinity, hit = null;
  for (const body of pickable) {
    if (body.parent && camera.zoom < 1.35 && target !== body.parent && target !== body) continue;
    const point = camera.toScreen(sim.point(body));
    const distance = Math.hypot(point.x - x, point.y - y);
    const visibleRadius = Math.max(2, body.size * camera.zoom);
    const hitRadius = Math.max(10, visibleRadius + 5);
    if (distance > hitRadius) continue;
    const score = distance <= visibleRadius ? distance / visibleRadius : 2 + distance / hitRadius;
    if (score < best) { best = score; hit = body; }
  }
  return hit;
}

function share() {
  return Solaris.sceneLink.write(location.href, {
    body:target, time:sim.time, tilt:settings.tilt, zoom:camera.targetZoom,
    x:camera.tx, y:camera.ty / camera.tilt,
  });
}

function loadScene() {
  const scene = Solaris.sceneLink.read(location.href);
  if (!scene) return false;
  settings.tilt = scene.tilt;
  camera.tilt = settings.tilt ? 0.45 : 1;
  ui.updateSettings(settings);
  seek(scene.time, true);
  focus(scene.body, { silent:true });
  if (!scene.body && scene.zoom !== null) {
    overview = false;
    camera.aim(scene.x, scene.y * camera.tilt, scene.zoom);
  } else if (scene.zoom !== null) {
    camera.targetZoom = scene.zoom;
  }
  camera.step(0, camera.tilt, target && sim.point(target), true);
  return true;
}

function tick(now) {
  frame = 0;
  const realDt = lastFrame ? (now - lastFrame) / 1000 : 1 / 60;
  const dt = clamp(realDt, 0.001, 0.1);
  lastFrame = now;
  const wasMoving = sim.moving;
  if (sim.step(dt)) {
    if (!reducedMotion.matches) renderer.flash();
    ui.toast("彗星掠过近日点");
  }
  if (wasMoving && !sim.moving) ui.setPlay(sim.paused);

  const movement = camera.step(dt, settings.tilt ? 0.45 : 1, target && sim.point(target), reducedMotion.matches);
  flightRemaining = Math.max(0, flightRemaining - dt);
  const inFlight = !!target && flightRemaining > 0 && !reducedMotion.matches;
  const desiredWarp = inFlight ? clamp((movement.distance / dt - 1000) / 10000, 0, 1) : 0;
  const previousWarp = warpAmount;
  warpAmount = lerp(warpAmount, desiredWarp, 1 - Math.pow(0.008, dt));
  if (warpAmount < 0.01 && !desiredWarp) warpAmount = 0;

  const hadEffects = renderer.animating;
  renderer.update(dt, sim, reducedMotion.matches);
  const nextHover = pointer ? pickBody(pointer.x, pointer.y) : null;
  if (!canvas.classList.contains("dragging")) canvas.style.cursor = nextHover ? "pointer" : "grab";
  if (renderNeeded || wasMoving || movement.changed || hadEffects || previousWarp !== warpAmount || nextHover !== hovered) {
    renderer.render({ sim, camera, settings, focus:target, hover:navHovered || nextHover,
      reducedMotion:reducedMotion.matches, warpAmount });
    renderNeeded = false;
  }
  hovered = nextHover;
  ui.updateDate(sim.time);

  if (sim.moving || movement.settling || renderer.animating || warpAmount > 0) {
    if (settings.fps) {
      elapsed += realDt;
      frameCount++;
      if (elapsed >= .6) {
        ui.displayFPS(`${Math.round(frameCount / elapsed)} FPS`);
        elapsed = frameCount = 0;
      }
    }
    if (!frame && !document.hidden) frame = requestAnimationFrame(tick);
  } else {
    lastFrame = elapsed = frameCount = 0;
    if (settings.fps) ui.displayFPS("画面静止");
  }
}

const ui = Solaris.createUI({
  focus, share, pause, seek, zoomBy,
  play:togglePlay,
  tilt:() => setSetting("tilt", !settings.tilt),
  setting:setSetting,
  jump:years => seek(time.addYears(sim.time, years)),
  navHover:body => { navHovered = body; invalidate(); },
});

Solaris.bindInput(canvas, camera, {
  freeCamera, invalidate, zoomBy, cycle,
  activateAudio:audio.activate,
  hover:point => { pointer = point; invalidate(); },
  pick(x, y) {
    const hit = pickBody(x, y);
    if (hit && hit !== target) focus(hit);
    else if (!hit && target) focus(null);
  },
  escape() {
    if (!ui.stopTour(true)) focus(null);
  },
  help:() => ui.showDialog("help"),
  play:togglePlay,
  tilt:() => setSetting("tilt", !settings.tilt),
});

document.getElementById("nav").addEventListener("keydown", event => {
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  const buttons = [...event.currentTarget.querySelectorAll("button")];
  const index = buttons.indexOf(event.target);
  if (index < 0) return;
  event.preventDefault();
  const next = buttons[mod(index + (event.key === "ArrowRight" ? 1 : -1), buttons.length)];
  next.focus();
  next.click();
});

window.addEventListener("resize", resizeCanvas);
new ResizeObserver(layoutScene).observe(dock);
reducedMotion.addEventListener("change", invalidate);
window.addEventListener("hashchange", loadScene);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    cancelAnimationFrame(frame);
    frame = lastFrame = elapsed = frameCount = 0;
  } else invalidate();
});

sim.speed = settings.speed;
camera.tilt = settings.tilt ? 0.45 : 1;
audio.setEnabled(settings.sound);
ui.updateSettings(settings);
resizeCanvas();
if (!loadScene()) camera.zoom = reducedMotion.matches ? fittedZoom() : Math.max(zoom.min, fittedZoom() * .5);
})();

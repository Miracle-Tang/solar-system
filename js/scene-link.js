(() => {
"use strict";

const { catalog, time, zoom, clamp } = Solaris;

function readScene(url) {
  const params = new URL(url).hash;
  if (!params.startsWith("#scene=")) return null;
  const fields = new URLSearchParams(params.slice(1));
  if (fields.get("scene") !== "1") return null;
  function number(key, fallback, min, max) {
    const raw = fields.get(key);
    const value = raw?.trim() ? Number(raw) : NaN;
    return Number.isFinite(value) ? clamp(value, min, max) : fallback;
  }

  return {
    body:catalog.byId.get(fields.get("target")) ?? null,
    time:number("t", time.today(), time.MIN_TIME, time.MAX_TIME),
    tilt:fields.get("view") === "tilt",
    zoom:number("z", null, zoom.min, zoom.max),
    x:number("x", 0, -10_000, 10_000),
    y:number("y", 0, -10_000, 10_000),
  };
}

function sceneURL(url, scene) {
  const target = new URL(url);
  const params = new URLSearchParams({
    scene:"1",
    target:scene.body?.id || "overview",
    t:Math.round(scene.time),
    view:scene.tilt ? "tilt" : "top",
    z:scene.zoom.toFixed(4),
  });
  if (!scene.body) {
    params.set("x", scene.x.toFixed(3));
    params.set("y", scene.y.toFixed(3));
  }
  target.hash = params.toString();
  return target.href;
}

Solaris.sceneLink = { read:readScene, write:sceneURL };
})();

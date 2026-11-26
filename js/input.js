(() => {
"use strict";

const { zoom } = Solaris;

function bindInput(canvas, camera, actions) {
  const pointers = new Map();
  let drag = null, pinch = null, blockClick = false;
  const readPoint = event => ({ x:event.clientX, y:event.clientY });

  function pinchGeometry() {
    const [a, b] = pointers.values();
    return { x:(a.x + b.x) / 2, y:(a.y + b.y) / 2, distance:Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  }

  canvas.addEventListener("pointerdown", event => {
    if (event.button !== 0 || pointers.size >= 2) return;
    actions.activateAudio();
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, readPoint(event));
    if (pointers.size === 1) {
      blockClick = false;
      drag = { origin:readPoint(event), point:camera.toWorld(event.clientX, event.clientY), moving:false };
      return;
    }
    const geometry = pinchGeometry();
    pinch = { ...geometry, zoom:camera.zoom, point:camera.toWorld(geometry.x, geometry.y) };
    blockClick = true;
    drag = null;
    actions.freeCamera();
    actions.hover(null);
  });

  canvas.addEventListener("pointermove", event => {
    const point = readPoint(event);
    if (pointers.has(event.pointerId)) {
      pointers.set(event.pointerId, point);
      if (pinch && pointers.size === 2) {
        const current = pinchGeometry();
        camera.place(pinch.point, current.x, current.y, pinch.zoom * current.distance / pinch.distance);
        actions.invalidate();
        return;
      }
      if (drag) {
        const distance = Math.hypot(point.x - drag.origin.x, point.y - drag.origin.y);
        if (!drag.moving && distance > 4) {
          drag.moving = blockClick = true;
          actions.freeCamera();
          actions.hover(null);
        }
        if (drag.moving) {
          canvas.classList.add("dragging");
          canvas.style.cursor = "grabbing";
          camera.place(drag.point, point.x, point.y, camera.zoom);
          actions.invalidate();
        }
      }
      return;
    }
    if (event.pointerType !== "touch" && pointers.size === 0) actions.hover(point);
  });

  function finish(event) {
    if (!pointers.delete(event.pointerId)) return;
    if (pointers.size === 0) {
      drag = pinch = null;
      canvas.classList.remove("dragging");
      if (event.type === "pointerup" && event.pointerType !== "touch") actions.hover(readPoint(event));
      else actions.hover(null);
      return;
    }
    pinch = null;
    const [point] = pointers.values();
    drag = { origin:point, point:camera.toWorld(point.x, point.y), moving:true };
  }

  canvas.addEventListener("pointerup", finish);
  canvas.addEventListener("pointercancel", finish);
  canvas.addEventListener("lostpointercapture", finish);
  canvas.addEventListener("pointerleave", () => { if (!pointers.size) actions.hover(null); });
  canvas.addEventListener("click", event => {
    if (blockClick) return;
    actions.pick(event.clientX, event.clientY);
  });
  canvas.addEventListener("wheel", event => {
    event.preventDefault();
    if (event.deltaY === 0) return;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1;
    actions.freeCamera();
    const next = zoom.limit(camera.targetZoom * Math.exp(-.0016 * event.deltaY * unit));
    if (next === camera.targetZoom) return;
    camera.zoomAt(event.clientX, event.clientY, next);
    actions.invalidate();
  }, { passive:false });

  window.addEventListener("keydown", event => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || document.querySelector("dialog[open]")) return;
    if (event.key === "Escape") {
      actions.escape();
      return;
    }
    if (event.target instanceof Element && event.target.closest("input, select, button, a, summary, textarea, [contenteditable]")) return;
    if (event.code === "Space" && !event.repeat) actions.play();
    else if (event.key === "v" || event.key === "V") actions.tilt();
    else if (event.key === "?" || event.key === "h" || event.key === "H") actions.help();
    else if (event.key === "+" || event.key === "=") actions.zoomBy(1.3);
    else if (event.key === "-" || event.key === "_") actions.zoomBy(1 / 1.3);
    else if (event.key === "ArrowRight" || event.key === "ArrowLeft") actions.cycle(event.key === "ArrowRight" ? 1 : -1);
    else return;
    event.preventDefault();
  });
}

Solaris.bindInput = bindInput;
})();

(() => {
"use strict";

const { clamp, lerp } = Solaris;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 10;
const limitZoom = zoom => clamp(zoom, MIN_ZOOM, MAX_ZOOM);

function createCamera() {
  let anchor = null;
  let previousFocus = null;

  return {
    x:0, y:0, tx:0, ty:0, zoom:1, targetZoom:1, tilt:1, cx:0, cy:0,
    resize(width, height, dockHeight) {
      this.cx = width / 2;
      this.cy = (height - dockHeight) / 2;
    },
    fit(width, height) {
      return limitZoom(Math.min(width, height) * 0.47 / 530);
    },
    toScreen(point) {
      return { x:(point.x - this.x) * this.zoom + this.cx, y:(point.y * this.tilt - this.y) * this.zoom + this.cy };
    },
    toWorld(x, y) {
      return { x:(x - this.cx) / this.zoom + this.x, y:((y - this.cy) / this.zoom + this.y) / this.tilt };
    },
    zoomAt(x, y, zoom) {
      anchor = { point:this.toWorld(x, y), x, y };
      this.targetZoom = limitZoom(zoom);
    },
    place(point, x, y, zoom) {
      this.zoom = this.targetZoom = limitZoom(zoom);
      this.moveTo(point.x - (x - this.cx) / this.zoom, point.y * this.tilt - (y - this.cy) / this.zoom);
    },
    moveTo(x, y) {
      anchor = null;
      previousFocus = null;
      this.x = this.tx = x;
      this.y = this.ty = y;
    },
    aim(x, y, zoom) {
      anchor = null;
      previousFocus = null;
      this.tx = x;
      this.ty = y;
      this.targetZoom = limitZoom(zoom);
    },
    step(dt, tiltTarget, focusPoint, instant) {
      const amount = instant ? 1 : 1 - Math.pow(0.0022, dt);
      const nextTilt = lerp(this.tilt, tiltTarget, amount);
      const nextZoom = Math.exp(lerp(Math.log(this.zoom), Math.log(this.targetZoom), amount));
      const settle = (next, target) => Math.abs(next - target) < 0.0001 ? target : next;
      const previousX = this.x, previousY = this.y, previousZoom = this.zoom, previousTilt = this.tilt;
      this.tilt = settle(nextTilt, tiltTarget);
      this.zoom = settle(nextZoom, this.targetZoom);

      if (focusPoint) {
        this.tx = focusPoint.x;
        this.ty = focusPoint.y * this.tilt;
        if (previousFocus) {
          this.x += focusPoint.x - previousFocus.x;
          this.y += (focusPoint.y - previousFocus.y) * this.tilt;
        }
      }
      previousFocus = focusPoint;
      if (anchor) {
        const { point, x, y } = anchor;
        this.x = this.tx = point.x - (x - this.cx) / this.zoom;
        this.y = this.ty = point.y * this.tilt - (y - this.cy) / this.zoom;
        if (this.zoom === this.targetZoom && this.tilt === tiltTarget) anchor = null;
      } else {
        this.x = settle(lerp(this.x, this.tx, amount), this.tx);
        this.y = settle(lerp(this.y, this.ty, amount), this.ty);
      }

      return {
        changed: this.x !== previousX || this.y !== previousY || this.zoom !== previousZoom || this.tilt !== previousTilt,
        settling: this.x !== this.tx || this.y !== this.ty || this.zoom !== this.targetZoom || this.tilt !== tiltTarget,
        distance: Math.hypot(this.x - previousX, this.y - previousY) * this.zoom,
      };
    },
  };
}

Solaris.zoom = { min:MIN_ZOOM, max:MAX_ZOOM, limit:limitZoom };
Solaris.createCamera = createCamera;
})();

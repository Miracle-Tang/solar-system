import { RADAR_MAX_RANGE } from '../../game/constants.js';

/**
 * Local 2D Canvas mini-radar renderer with cached offscreen concentric grid & DPR support.
 */
export function createMiniRadar(radarCanvas, readCoords) {
  const radarCtx = radarCanvas ? radarCanvas.getContext('2d') : null;
  let radarDpr = 1;
  let radarBgCanvas = null;
  let radarBgDpr = 0;
  let radarConeGrad = null;
  let radarConeDpr = 0;
  let lastRadarDrawMs = 0;
  let radarVisible = true;

  if (radarCanvas && typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const box = entry.contentRect;
      radarVisible = box.width > 0 && box.height > 0;
    });
    ro.observe(radarCanvas);
  }

  function setupDpi() {
    if (!radarCanvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetSize = Math.round(112 * dpr);
    if (dpr === radarDpr && radarCanvas.width === targetSize && radarBgDpr === dpr) return;
    radarDpr = dpr;
    radarCanvas.width = targetSize;
    radarCanvas.height = targetSize;

    radarBgCanvas = document.createElement('canvas');
    radarBgCanvas.width = targetSize;
    radarBgCanvas.height = targetSize;
    const bgCtx = radarBgCanvas.getContext('2d');
    if (bgCtx) {
      const size = 112;
      const cx = size / 2;
      const cy = size / 2;
      const radius = 50;
      bgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      bgCtx.strokeStyle = 'rgba(103, 232, 249, 0.16)';
      bgCtx.lineWidth = 1;
      for (const frac of [0.36, 0.7, 1]) {
        bgCtx.beginPath();
        bgCtx.arc(cx, cy, radius * frac, 0, Math.PI * 2);
        bgCtx.stroke();
      }
      bgCtx.strokeStyle = 'rgba(170, 200, 255, 0.1)';
      bgCtx.beginPath();
      bgCtx.moveTo(cx - radius, cy);
      bgCtx.lineTo(cx + radius, cy);
      bgCtx.moveTo(cx, cy - radius);
      bgCtx.lineTo(cx, cy + radius);
      bgCtx.stroke();
      radarBgDpr = dpr;
    }
  }

  function reset() {
    lastRadarDrawMs = 0;
  }

  function draw(snapshot) {
    if (!radarCtx || !radarCanvas || !radarVisible) return;
    const now = performance.now();
    if (lastRadarDrawMs > 0 && now - lastRadarDrawMs < 33) return;
    lastRadarDrawMs = now;
    setupDpi();

    const size = 112;
    const cx = size / 2;
    const cy = size / 2;
    const radius = 50;
    const radarRange = RADAR_MAX_RANGE;

    radarCtx.save();
    radarCtx.setTransform(radarDpr, 0, 0, radarDpr, 0, 0);
    radarCtx.clearRect(0, 0, size, size);
    if (radarBgCanvas) {
      radarCtx.drawImage(radarBgCanvas, 0, 0, size, size);
    }

    const ship = snapshot?.ship || {};
    const shipX = Number(ship.x) || 0;
    const shipZ = Number(ship.z) || 0;
    const heading = Number.isFinite(ship.angle)
      ? ship.angle
      : Number.isFinite(ship.heading)
        ? ship.heading
        : 0;

    if (!radarConeGrad || radarConeDpr !== radarDpr) {
      radarConeGrad = radarCtx.createRadialGradient(0, 0, 2, 0, 0, radius * 0.85);
      radarConeGrad.addColorStop(0, 'rgba(103, 232, 249, 0.24)');
      radarConeGrad.addColorStop(1, 'rgba(103, 232, 249, 0)');
      radarConeDpr = radarDpr;
    }
    radarCtx.save();
    radarCtx.translate(cx, cy);
    radarCtx.rotate(heading);
    radarCtx.fillStyle = radarConeGrad;
    radarCtx.beginPath();
    radarCtx.moveTo(0, 0);
    radarCtx.arc(0, 0, radius * 0.85, -0.45, 0.45);
    radarCtx.closePath();
    radarCtx.fill();
    radarCtx.restore();

    const toRadar = (wx, wz, clampEdge = false) => {
      const dx = wx - shipX;
      const dz = wz - shipZ;
      const dist = Math.hypot(dx, dz);
      const scale = radius / radarRange;
      if (!clampEdge && dist > radarRange) return null;
      const clampedDist = Math.min(dist, radarRange - 4);
      const k = dist > 0.001 ? (clampedDist * scale) / dist : 0;
      return { x: cx + dx * k, y: cy + dz * k, clamped: dist > radarRange };
    };

    const blips = Array.isArray(snapshot?.radarBlips) ? snapshot.radarBlips : [];
    for (const blip of blips) {
      const kind = blip.kind || blip.type || 'body';
      let wx;
      let wz;
      if (Number.isFinite(blip.dx) && Number.isFinite(blip.dz)) {
        wx = shipX + blip.dx;
        wz = shipZ + blip.dz;
      } else {
        wx = Number(blip.x) || 0;
        wz = Number(blip.z) || 0;
      }

      const pt = toRadar(wx, wz, kind === 'target' || kind === 'objective');
      if (!pt) continue;

      if (kind === 'body' || kind === 'planet') {
        const bodyRadius = Number(blip.size ?? blip.radius) || 4;
        const r = Math.max(3, Math.min(11, (bodyRadius / radarRange) * radius * 1.4));
        radarCtx.fillStyle = blip.color || 'rgba(170, 200, 255, 0.42)';
        radarCtx.globalAlpha = 0.48;
        radarCtx.beginPath();
        radarCtx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
        radarCtx.fill();
        radarCtx.globalAlpha = 1;
      } else if (kind === 'hazard' || kind === 'danger') {
        radarCtx.fillStyle = blip.color || '#fb7185';
        radarCtx.beginPath();
        radarCtx.arc(pt.x, pt.y, 2.2, 0, Math.PI * 2);
        radarCtx.fill();
      } else if (kind === 'stardust' || kind === 'dust') {
        radarCtx.fillStyle = 'rgba(255, 212, 138, 0.72)';
        radarCtx.fillRect(pt.x - 1, pt.y - 1, 2, 2);
      } else if (kind === 'probe' || kind === 'relic') {
        radarCtx.fillStyle = '#c4b5fd';
        radarCtx.beginPath();
        radarCtx.arc(pt.x, pt.y, 3, 0, Math.PI * 2);
        radarCtx.fill();
      }
    }

    const targets = Array.isArray(snapshot?.activeTargets) ? snapshot.activeTargets : [];
    for (const t of targets) {
      if (t.completed || t.done || t.locked) continue;
      const c = readCoords(t);
      if (!c) continue;
      const pt = toRadar(c.x, c.z, true);
      if (!pt) continue;
      const isGate = t.kind === 'dock' || t.kind === 'gate' || t.type === 'dock' || t.type === 'gate';
      radarCtx.strokeStyle = isGate ? '#6ee7b7' : '#67e8f9';
      radarCtx.fillStyle = isGate ? 'rgba(110, 231, 183, 0.35)' : 'rgba(103, 232, 249, 0.35)';
      radarCtx.lineWidth = 1.5;
      radarCtx.beginPath();
      radarCtx.arc(pt.x, pt.y, pt.clamped ? 3.2 : 3.8, 0, Math.PI * 2);
      radarCtx.fill();
      radarCtx.stroke();
    }

    const probeCoords = !snapshot?.probeFound ? readCoords(snapshot?.probePos) : null;
    if (probeCoords) {
      const dist = Math.hypot(probeCoords.x - shipX, probeCoords.z - shipZ);
      if (dist <= radarRange * 1.15) {
        const pt = toRadar(probeCoords.x, probeCoords.z, true);
        if (pt) {
          const pulse = 3 + Math.sin(performance.now() * 0.008) * 1.5;
          radarCtx.strokeStyle = 'rgba(196, 181, 253, 0.88)';
          radarCtx.fillStyle = '#c4b5fd';
          radarCtx.lineWidth = 1.2;
          radarCtx.beginPath();
          radarCtx.arc(pt.x, pt.y, pulse + 1.5, 0, Math.PI * 2);
          radarCtx.stroke();
          radarCtx.beginPath();
          radarCtx.moveTo(pt.x, pt.y - 3);
          radarCtx.lineTo(pt.x + 3, pt.y);
          radarCtx.lineTo(pt.x, pt.y + 3);
          radarCtx.lineTo(pt.x - 3, pt.y);
          radarCtx.closePath();
          radarCtx.fill();
        }
      }
    }

    radarCtx.save();
    radarCtx.translate(cx, cy);
    radarCtx.rotate(heading);
    radarCtx.fillStyle = '#ffd48a';
    radarCtx.beginPath();
    radarCtx.moveTo(6.5, 0);
    radarCtx.lineTo(-4.2, -3.8);
    radarCtx.lineTo(-2.2, 0);
    radarCtx.lineTo(-4.2, 3.8);
    radarCtx.closePath();
    radarCtx.fill();
    radarCtx.restore();

    radarCtx.restore();
  }

  return { setupDpi, reset, draw };
}

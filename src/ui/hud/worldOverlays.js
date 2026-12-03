const VALID_TONES = new Set(['gold', 'cyan', 'violet', 'coral', 'emerald']);
const MAX_CALLOUTS = 12;

/**
 * Pooled 3D -> 2D offscreen directional target pointers and floating action callouts.
 */
export function createWorldOverlays({
  targetPointersEl,
  floatingCalloutsEl,
  bottomLeftCluster,
  readCoords,
  isVisible,
  isReducedMotionActive,
}) {
  let bottomLeftRect = null;
  const pointerWidths = new WeakMap();
  const layoutObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      if (entry.target === bottomLeftCluster) {
        bottomLeftRect = null;
      } else {
        pointerWidths.set(entry.target, entry.borderBoxSize?.[0]?.inlineSize || entry.contentRect.width + 20);
      }
    }
  });
  if (bottomLeftCluster) layoutObserver.observe(bottomLeftCluster);
  window.addEventListener('resize', () => { bottomLeftRect = null; });

  const pointerPool = [];
  function ensurePointerNode(index) {
    if (pointerPool[index]) return pointerPool[index];
    const el = document.createElement('div');
    el.className = 'target-pointer';
    el.hidden = true;

    const arrow = document.createElement('span');
    arrow.className = 'target-pointer-arrow';
    arrow.textContent = '➤';

    const label = document.createElement('span');
    label.className = 'target-pointer-label';

    const dist = document.createElement('span');
    dist.className = 'target-pointer-dist num';

    el.append(arrow, label, dist);
    targetPointersEl?.appendChild(el);
    layoutObserver.observe(el);
    const entry = {
      el,
      arrow,
      label,
      dist,
      lastClass: 'target-pointer',
      lastLabel: '',
      lastDist: '',
      lastTransform: '',
      lastArrowTransform: '',
    };
    pointerPool[index] = entry;
    return entry;
  }

  const calloutPool = [];
  let calloutCursor = 0;

  function ensureCalloutNode(index) {
    if (calloutPool[index]) return calloutPool[index];
    const el = document.createElement('div');
    el.className = 'floating-callout tone-cyan';
    el.hidden = true;
    floatingCalloutsEl?.appendChild(el);
    const entry = { el, timer: null, anim: null, x: 0, y: 0, expiresAt: 0 };
    calloutPool[index] = entry;
    return entry;
  }

  function clearCallouts() {
    for (const c of calloutPool) {
      if (c.timer) {
        clearTimeout(c.timer);
        c.timer = null;
      }
      if (c.anim) {
        c.anim.cancel();
        c.anim = null;
      }
      c.expiresAt = 0;
      c.el.hidden = true;
    }
  }

  function clearPointers() {
    for (const p of pointerPool) {
      p.el.hidden = true;
    }
  }

  function invalidateLayout() {
    bottomLeftRect = null;
  }

  function spawnCallout(screenX, screenY, text, tone = 'cyan') {
    if (!floatingCalloutsEl || !isVisible() || !text) return;
    if (!Number.isFinite(screenX) || !Number.isFinite(screenY)) return;

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const x = Math.max(64, Math.min(vw - 64, screenX));
    let y = Math.max(70, Math.min(vh - 76, screenY - 28));
    const safeTone = VALID_TONES.has(tone) ? tone : 'cyan';

    const now = performance.now();
    for (let pass = 0; pass < 8; pass++) {
      let collided = false;
      for (const other of calloutPool) {
        if (other.el.hidden || now > other.expiresAt) continue;
        if (Math.abs(x - other.x) < 126 && Math.abs(y - other.y) < 34) {
          y = Math.max(64, other.y - 34);
          collided = true;
          break;
        }
      }
      if (!collided) break;
    }

    const entry = ensureCalloutNode(calloutCursor);
    calloutCursor = (calloutCursor + 1) % MAX_CALLOUTS;

    if (entry.timer) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }
    if (entry.anim) {
      entry.anim.cancel();
      entry.anim = null;
    }

    entry.x = x;
    entry.y = y;
    entry.expiresAt = now + 960;
    entry.el.hidden = false;
    entry.el.className = `floating-callout tone-${safeTone}`;
    entry.el.textContent = String(text);
    entry.el.style.left = `${Math.round(x)}px`;
    entry.el.style.top = `${Math.round(y)}px`;

    if (typeof entry.el.animate === 'function') {
      const reduced = isReducedMotionActive();
      const keyframes = reduced
        ? [
            { opacity: 0, transform: 'translate(-50%, -100%)' },
            { opacity: 1, transform: 'translate(-50%, -100%)', offset: 0.16 },
            { opacity: 1, transform: 'translate(-50%, -100%)', offset: 0.8 },
            { opacity: 0, transform: 'translate(-50%, -100%)' },
          ]
        : [
            { opacity: 0, transform: 'translate(-50%, -20%) scale(0.88)' },
            { opacity: 1, transform: 'translate(-50%, -62%) scale(1.04)', offset: 0.18 },
            { opacity: 0.95, transform: 'translate(-50%, -135%) scale(1)', offset: 0.75 },
            { opacity: 0, transform: 'translate(-50%, -185%) scale(0.96)' },
          ];
      entry.anim = entry.el.animate(keyframes, {
        duration: 940,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'forwards',
      });
    }

    entry.timer = setTimeout(() => {
      if (entry.anim) {
        entry.anim.cancel();
        entry.anim = null;
      }
      entry.el.hidden = true;
      entry.timer = null;
    }, 960);
  }

  function updateOffscreenPointers(snapshot, projectToScreen) {
    if (!targetPointersEl || typeof projectToScreen !== 'function') {
      clearPointers();
      return;
    }

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const isCompact = vw <= 740;
    const padX = isCompact ? 96 : 114;
    const padTop = isCompact ? (snapshot?.routeOptions?.length ? 232 : 136) : 86;
    const padBottom = isCompact ? 228 : 104;
    const cx = vw / 2;
    const cy = vh / 2;

    if (bottomLeftCluster && !bottomLeftRect) bottomLeftRect = bottomLeftCluster.getBoundingClientRect();
    const blRect = bottomLeftRect;
    const blAvoidRight = blRect && blRect.width > 0 ? blRect.right + 14 : 0;
    const blAvoidTop = blRect && blRect.height > 0 ? blRect.top - 18 : vh;

    const ship = snapshot?.ship || {};
    const shipX = Number(ship.x) || 0;
    const shipZ = Number(ship.z) || 0;

    const items = [];
    const targets = Array.isArray(snapshot?.activeTargets) ? snapshot.activeTargets : [];
    const dock = snapshot?.dockingTarget;
    for (const t of targets) {
      if (t.completed || t.done || t.locked) continue;
      const c = readCoords(t);
      if (!c) continue;
      const docking = !isCompact && dock?.inRange && dock.id === t.id;
      items.push({
        coords: c,
        label: t.route?.label || t.label || t.name || '目标',
        showWorldLabel: Boolean(t.route || t.showWorldLabel || docking),
        remainingDockSec: docking && dock.speedQualified ? dock.remainingSec : null,
        kind: t.kind || t.type || 'objective',
        primary: t.id === snapshot.activePrimaryTarget?.id,
      });
    }

    if (!snapshot?.probeFound) {
      const pCoords = readCoords(snapshot?.probePos);
      if (pCoords) {
        const dist = Math.hypot(pCoords.x - shipX, pCoords.z - shipZ);
        if (dist <= 155) {
          items.push({
            coords: pCoords,
            label: '历史信号',
            kind: 'probe',
          });
        }
      }
    }

    items.sort((a, b) => Number(Boolean(b.primary)) - Number(Boolean(a.primary)));
    let used = 0;
    const maxPointers = isCompact ? 2 : 3;
    const placed = [];

    for (const item of items) {
      if (used >= maxPointers) break;
      const proj = projectToScreen(item.coords.x, item.coords.y, item.coords.z);
      if (!proj) continue;

      const inBounds =
        proj.inFront !== false &&
        proj.visible !== false &&
        proj.x >= 44 &&
        proj.x <= vw - 44 &&
        proj.y >= 64 &&
        proj.y <= vh - 64;

      if (inBounds && !item.showWorldLabel) continue;

      const dx = proj.x - cx;
      const dy = proj.y - cy;
      const len = Math.hypot(dx, dy);
      const ux = len > 0.001 ? dx / len : 0;
      const uy = len > 0.001 ? dy / len : 1;

      const halfW = Math.max(60, cx - padX);
      const halfHTop = Math.max(60, cy - padTop);
      const halfHBot = Math.max(60, cy - padBottom);
      const tx = Math.abs(ux) > 0.0001 ? halfW / Math.abs(ux) : Infinity;
      const ty =
        uy < -0.0001
          ? halfHTop / Math.abs(uy)
          : uy > 0.0001
            ? halfHBot / Math.abs(uy)
            : Infinity;
      const scale = Math.min(tx, ty);

      const anchorOnTarget = inBounds && item.showWorldLabel;
      let px = anchorOnTarget ? proj.x : cx + ux * scale;
      let py = anchorOnTarget ? proj.y - 24 : cy + uy * scale;

      const node = ensurePointerNode(used);
      const worldDist = Math.hypot(item.coords.x - shipX, item.coords.z - shipZ);
      const distText = anchorOnTarget && Number.isFinite(item.remainingDockSec)
        ? `还需 ${(Math.ceil(item.remainingDockSec * 10) / 10).toFixed(1)} 秒`
        : `${Math.round(worldDist)} 航距`;
      const nextClass = `target-pointer kind-${item.kind}${item.primary ? ' is-primary' : ''}${anchorOnTarget ? ' on-world-target' : ''}`;

      if (node.el.hidden) node.el.hidden = false;
      if (node.lastClass !== nextClass) {
        node.lastClass = nextClass;
        node.el.className = nextClass;
      }
      if (node.lastLabel !== item.label) {
        node.lastLabel = item.label;
        node.label.textContent = item.label;
      }
      if (node.lastDist !== distText) {
        node.lastDist = distText;
        node.dist.textContent = distText;
      }

      const pillHalfW = Math.min(104, Math.max(58, (pointerWidths.get(node.el) || 192) / 2 + 8));
      const pillHalfH = 16;
      px = Math.max(pillHalfW + 8, Math.min(vw - pillHalfW - 8, px));
      py = Math.max(padTop, Math.min(vh - padBottom, py));

      if (blAvoidRight > 0 && px - pillHalfW < blAvoidRight && py + pillHalfH > blAvoidTop) {
        if (blAvoidTop - pillHalfH - 8 >= padTop) {
          py = blAvoidTop - pillHalfH - 8;
        } else {
          px = Math.min(vw - pillHalfW - 8, blAvoidRight + pillHalfW + 8);
        }
      }

      for (const prev of placed) {
        if (Math.abs(px - prev.x) < 130 && Math.abs(py - prev.y) < 30) {
          py = py >= prev.y ? Math.min(vh - padBottom, prev.y + 32) : Math.max(padTop, prev.y - 32);
        }
      }
      placed.push({ x: px, y: py });

      const angleDeg = (Math.atan2(uy, ux) * 180) / Math.PI;
      const nextTransform = `translate3d(${Math.round(px)}px, ${Math.round(py)}px, 0) translate(-50%, -50%)`;
      const nextArrowTransform = `rotate(${angleDeg.toFixed(1)}deg)`;
      if (node.lastTransform !== nextTransform) {
        node.lastTransform = nextTransform;
        node.el.style.transform = nextTransform;
      }
      if (node.lastArrowTransform !== nextArrowTransform) {
        node.lastArrowTransform = nextArrowTransform;
        node.arrow.style.transform = nextArrowTransform;
      }
      used += 1;
    }

    for (let i = used; i < pointerPool.length; i++) {
      pointerPool[i].el.hidden = true;
    }
  }

  return {
    invalidateLayout,
    clearPointers,
    clearCallouts,
    spawnCallout,
    updateOffscreenPointers,
  };
}

function formatHudTimer(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const mins = Math.floor(s / 60);
  const rem = s - mins * 60;
  const whole = Math.floor(rem);
  const tenths = Math.floor((rem - whole) * 10);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${tenths}`;
}

function formatShortTime(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return '--:--';
  const mins = Math.floor(sec / 60);
  const whole = Math.floor(sec - mins * 60);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}`;
}

function parseProgressFraction(text, fallback) {
  if (typeof text === 'string') {
    const match = text.match(/(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/);
    if (match) {
      const a = Number(match[1]);
      const b = Number(match[2]);
      if (b > 0) return Math.max(0, Math.min(1, a / b));
    }
    const pctMatch = text.match(/(\d+(?:\.\d+)?)\s*%/);
    if (pctMatch) {
      return Math.max(0, Math.min(1, Number(pctMatch[1]) / 100));
    }
  }
  return Math.max(0, Math.min(1, Number(fallback) || 0));
}

function readCoords(obj) {
  if (!obj) return null;
  if (obj.pos && Number.isFinite(obj.pos.x)) {
    return { x: obj.pos.x, y: obj.pos.y || 0, z: obj.pos.z || 0 };
  }
  if (Number.isFinite(obj.x) && Number.isFinite(obj.z)) {
    return { x: obj.x, y: obj.y || 0, z: obj.z };
  }
  return null;
}

const VALID_TONES = new Set(['gold', 'cyan', 'violet', 'coral', 'emerald']);

export function createHud(callbacks = {}) {
  const hudRoot = document.getElementById('hud');
  const stageBadgeEl = document.getElementById('hudStageBadge');
  const stageNameEl = document.getElementById('hudStageName');
  const phasePillsEl = document.getElementById('hudPhasePills');
  const phaseTitleEl = document.getElementById('hudPhaseTitle');
  const phaseProgressEl = document.getElementById('hudPhaseProgress');
  const phaseBarEl = document.getElementById('hudPhaseBar');

  const timerEl = document.getElementById('hudTimer');
  const recTimeEl = document.getElementById('hudRecTime');
  const scoreEl = document.getElementById('hudScore');
  const comboWrapEl = document.getElementById('hudComboWrap');
  const comboEl = document.getElementById('hudCombo');
  const comboBarWrapEl = document.getElementById('hudComboBarWrap');
  const comboBarEl = document.getElementById('hudComboBar');

  const viewBtn = document.getElementById('hudViewBtn');
  const viewLabelEl = document.getElementById('hudViewLabel');
  const soundBtn = document.getElementById('hudSoundBtn');
  const soundIconEl = document.getElementById('hudSoundIcon');
  const codexBtn = document.getElementById('hudCodexBtn');
  const pauseBtn = document.getElementById('hudPauseBtn');

  const radarCanvas = document.getElementById('hudRadar');
  const radarCtx = radarCanvas ? radarCanvas.getContext('2d') : null;
  const bottomLeftCluster = hudRoot?.querySelector('.hud-bottom-left') || null;

  const shieldValEl = document.getElementById('hudShieldVal');
  const shieldBarsEl = document.getElementById('hudShieldBars');
  const energyValEl = document.getElementById('hudEnergyVal');
  const energyBarEl = document.getElementById('hudEnergyBar');
  const speedValEl = document.getElementById('hudSpeedVal');
  const stardustValEl = document.getElementById('hudStardustVal');
  const relicPillEl = document.getElementById('hudRelicPill');
  const relicTextEl = document.getElementById('hudRelicText');

  const keyHintEl = document.getElementById('hudKeyHint');
  const scanPromptEl = document.getElementById('hudScanPrompt');
  const targetPointersEl = document.getElementById('targetPointers');
  const floatingCalloutsEl = document.getElementById('floatingCallouts');
  const phaseBannerEl = document.getElementById('phaseBanner');
  const phaseBannerTitleEl = document.getElementById('phaseBannerTitle');
  const phaseBannerSubtitleEl = document.getElementById('phaseBannerSubtitle');
  const toastEl = document.getElementById('toast');
  const damageVignetteEl = document.getElementById('damageVignette');
  const touchControlsEl = document.getElementById('touchControls');

  // Wire HUD toolbar buttons
  viewBtn?.addEventListener('click', () => callbacks.onToggleView?.());
  soundBtn?.addEventListener('click', () => callbacks.onToggleSound?.());
  codexBtn?.addEventListener('click', () => callbacks.onOpenCodex?.());
  pauseBtn?.addEventListener('click', () => callbacks.onPause?.());

  const pressedPointers = new Map();

  function clearTouchControls() {
    for (const button of pressedPointers.values()) button.classList.remove('is-pressed');
    pressedPointers.clear();
  }

  touchControlsEl?.querySelectorAll('[data-key]').forEach((button) => {
    const code = button.dataset.key;
    const release = (event) => {
      if (pressedPointers.get(event.pointerId) !== button) return;
      pressedPointers.delete(event.pointerId);
      if (![...pressedPointers.values()].includes(button)) button.classList.remove('is-pressed');
      callbacks.onTouchInput?.(code, event.pointerId, false);
    };
    button.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      pressedPointers.set(event.pointerId, button);
      button.classList.add('is-pressed');
      callbacks.onTouchInput?.(code, event.pointerId, true);
    });
    button.addEventListener('pointerup', release);
    button.addEventListener('pointercancel', release);
    button.addEventListener('lostpointercapture', release);
  });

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

  // Pooled offscreen directional pointer DOM elements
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
    const entry = { el, arrow, label, dist };
    pointerPool[index] = entry;
    return entry;
  }

  // Pooled 3D -> 2D floating callout DOM nodes (ring buffer, max 12 active)
  const MAX_CALLOUTS = 12;
  const calloutPool = [];
  let calloutCursor = 0;

  function ensureCalloutNode(index) {
    if (calloutPool[index]) return calloutPool[index];
    const el = document.createElement('div');
    el.className = 'floating-callout tone-cyan';
    el.hidden = true;
    floatingCalloutsEl?.appendChild(el);
    const entry = { el, timer: null };
    calloutPool[index] = entry;
    return entry;
  }

  function clearCallouts() {
    for (const c of calloutPool) {
      if (c.timer) {
        clearTimeout(c.timer);
        c.timer = null;
      }
      c.el.hidden = true;
    }
  }

  function spawnCallout(screenX, screenY, text, tone = 'cyan') {
    if (!floatingCalloutsEl || !visible || !text) return;
    if (!Number.isFinite(screenX) || !Number.isFinite(screenY)) return;

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const x = Math.max(58, Math.min(vw - 58, screenX));
    const y = Math.max(70, Math.min(vh - 76, screenY));
    const safeTone = VALID_TONES.has(tone) ? tone : 'cyan';

    const entry = ensureCalloutNode(calloutCursor);
    calloutCursor = (calloutCursor + 1) % MAX_CALLOUTS;

    if (entry.timer) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }

    entry.el.hidden = false;
    entry.el.className = `floating-callout tone-${safeTone}`;
    entry.el.textContent = String(text);
    entry.el.style.left = `${Math.round(x)}px`;
    entry.el.style.top = `${Math.round(y)}px`;
    entry.el.style.animation = 'none';
    void entry.el.offsetWidth;
    entry.el.style.animation = '';

    entry.timer = setTimeout(() => {
      entry.el.hidden = true;
      entry.timer = null;
    }, 960);
  }

  // State caches to prevent redundant DOM writes every frame
  let visible = false;
  let lastStageId = null;
  let lastPhaseCount = -1;
  let lastPhaseIndex = -1;
  let lastShield = -1;
  let lastMaxShield = -1;
  let lastAudio = null;
  let lastCameraMode = null;
  let hasFlown = false;
  let bannerTimer = null;
  let toastTimer = null;
  let radarDpr = 1;

  function setupRadarDpi() {
    if (!radarCanvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (dpr === radarDpr && radarCanvas.width === Math.round(112 * dpr)) return;
    radarDpr = dpr;
    radarCanvas.width = Math.round(112 * dpr);
    radarCanvas.height = Math.round(112 * dpr);
  }

  function clearPointers() {
    for (const p of pointerPool) {
      p.el.hidden = true;
    }
  }

  function setVisible(bool) {
    bottomLeftRect = null;
    visible = Boolean(bool);
    if (hudRoot) hudRoot.hidden = !visible;
    if (!visible) {
      clearPointers();
      clearCallouts();
      if (phaseBannerEl) phaseBannerEl.hidden = true;
      if (scanPromptEl) scanPromptEl.hidden = true;
    } else {
      hasFlown = false;
      keyHintEl?.classList.remove('is-faded');
      setupRadarDpi();
    }
  }

  function renderPhasePills(totalPhases, activeIndex) {
    if (!phasePillsEl) return;
    const total = Math.max(1, Number(totalPhases) || 1);
    if (total !== lastPhaseCount) {
      phasePillsEl.innerHTML = '';
      for (let i = 0; i < total; i++) {
        const pill = document.createElement('span');
        pill.className = 'hud-phase-pill';
        pill.textContent = `P${i + 1}`;
        phasePillsEl.appendChild(pill);
      }
      lastPhaseCount = total;
      lastPhaseIndex = -1;
    }

    if (activeIndex !== lastPhaseIndex) {
      const children = phasePillsEl.children;
      for (let i = 0; i < children.length; i++) {
        children[i].classList.toggle('is-done', i < activeIndex);
        children[i].classList.toggle('is-active', i === activeIndex);
      }
      lastPhaseIndex = activeIndex;
    }
  }

  function updateShieldSegments(shield, maxShield, regenProgress, timeSinceDamage) {
    if (!shieldBarsEl) return;
    const maxS = Math.max(1, Math.round(Number(maxShield) || 3));
    const curS = Math.max(0, Math.min(maxS, Math.round(Number(shield) || 0)));

    if (maxS !== lastMaxShield) {
      shieldBarsEl.innerHTML = '';
      for (let i = 0; i < maxS; i++) {
        const seg = document.createElement('span');
        seg.className = 'shield-seg';
        shieldBarsEl.appendChild(seg);
      }
      lastMaxShield = maxS;
      lastShield = -1;
    }

    const segs = shieldBarsEl.children;
    const regen01 = Number.isFinite(regenProgress)
      ? Math.max(0, Math.min(1, regenProgress))
      : curS < maxS && (Number(timeSinceDamage) || 0) > 1.5
        ? Math.min(1, (Number(timeSinceDamage) - 1.5) / 5)
        : 0;
    const isRegen = curS < maxS && regen01 > 0.01;

    for (let i = 0; i < segs.length; i++) {
      const active = i < curS;
      const regenThis = isRegen && i === curS;
      segs[i].classList.toggle('active', active);
      segs[i].classList.toggle('is-low', curS === 1);
      segs[i].classList.toggle('is-regen', regenThis);
      if (regenThis) {
        segs[i].style.setProperty('--regen', `${Math.round(regen01 * 100)}%`);
      } else {
        segs[i].style.removeProperty('--regen');
      }
    }

    if (curS !== lastShield && shieldValEl) {
      shieldValEl.textContent = `${curS}/${maxS}`;
      lastShield = curS;
    }
  }

  function drawMiniRadar(snapshot) {
    if (!radarCtx || !radarCanvas) return;
    setupRadarDpi();

    const size = 112;
    const cx = size / 2;
    const cy = size / 2;
    const radius = 50;
    const radarRange = 135;

    radarCtx.save();
    radarCtx.setTransform(radarDpr, 0, 0, radarDpr, 0, 0);
    radarCtx.clearRect(0, 0, size, size);

    // Concentric subtle range rings & crosshair
    radarCtx.strokeStyle = 'rgba(103, 232, 249, 0.16)';
    radarCtx.lineWidth = 1;
    for (const frac of [0.36, 0.7, 1]) {
      radarCtx.beginPath();
      radarCtx.arc(cx, cy, radius * frac, 0, Math.PI * 2);
      radarCtx.stroke();
    }

    radarCtx.strokeStyle = 'rgba(170, 200, 255, 0.1)';
    radarCtx.beginPath();
    radarCtx.moveTo(cx - radius, cy);
    radarCtx.lineTo(cx + radius, cy);
    radarCtx.moveTo(cx, cy - radius);
    radarCtx.lineTo(cx, cy + radius);
    radarCtx.stroke();

    const ship = snapshot?.ship || {};
    const shipX = Number(ship.x) || 0;
    const shipZ = Number(ship.z) || 0;
    const heading = Number.isFinite(ship.angle)
      ? ship.angle
      : Number.isFinite(ship.heading)
        ? ship.heading
        : 0;

    // Heading FOV cone (world XZ: +X right, +Z down on top-down map)
    radarCtx.save();
    radarCtx.translate(cx, cy);
    radarCtx.rotate(heading);
    const coneGrad = radarCtx.createRadialGradient(0, 0, 2, 0, 0, radius * 0.85);
    coneGrad.addColorStop(0, 'rgba(103, 232, 249, 0.24)');
    coneGrad.addColorStop(1, 'rgba(103, 232, 249, 0)');
    radarCtx.fillStyle = coneGrad;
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

    // Draw radarBlips (planets, hazards, stardust, etc.)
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

    // Active targets (clamped to radar edge so player never loses direction)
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

    // Hidden Probe relic ping when within sensor range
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

    // Center Ship Chevron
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

  function updateOffscreenPointers(snapshot, projectToScreen) {
    if (!targetPointersEl || typeof projectToScreen !== 'function') {
      clearPointers();
      return;
    }

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const isCompact = vw <= 740;
    const padX = isCompact ? 96 : 114;
    const padTop = isCompact ? 136 : 86;
    const padBottom = isCompact ? 228 : 104;
    const cx = vw / 2;
    const cy = vh / 2;

    // Re-measure only when the viewport or panel dimensions change.
    if (bottomLeftCluster && !bottomLeftRect) bottomLeftRect = bottomLeftCluster.getBoundingClientRect();
    const blRect = bottomLeftRect;
    const blAvoidRight = blRect && blRect.width > 0 ? blRect.right + 14 : 0;
    const blAvoidTop = blRect && blRect.height > 0 ? blRect.top - 18 : vh;

    const ship = snapshot?.ship || {};
    const shipX = Number(ship.x) || 0;
    const shipZ = Number(ship.z) || 0;

    const items = [];
    const targets = Array.isArray(snapshot?.activeTargets) ? snapshot.activeTargets : [];
    for (const t of targets) {
      if (t.completed || t.done || t.locked) continue;
      const c = readCoords(t);
      if (!c) continue;
      items.push({
        coords: c,
        label: t.label || t.name || '目标',
        kind: t.kind || t.type || 'objective',
      });
    }

    // Add nearby hidden probe signal pointer when within sensor range (~155 units)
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

    let used = 0;
    const maxPointers = 5;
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

      if (inBounds) continue;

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

      let px = cx + ux * scale;
      let py = cy + uy * scale;

      const node = ensurePointerNode(used);
      const worldDist = Math.hypot(item.coords.x - shipX, item.coords.z - shipZ);
      const distText = `${Math.round(worldDist * 12)} km`;

      node.el.hidden = false;
      node.el.className = `target-pointer kind-${item.kind}`;
      node.label.textContent = item.label;
      node.dist.textContent = distText;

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
      node.el.style.transform = `translate3d(${Math.round(px)}px, ${Math.round(py)}px, 0) translate(-50%, -50%)`;
      node.arrow.style.transform = `rotate(${angleDeg.toFixed(1)}deg)`;
      used += 1;
    }

    for (let i = used; i < pointerPool.length; i++) {
      pointerPool[i].el.hidden = true;
    }
  }

  function update(snapshot, projectToScreen, audioEnabled, cameraMode) {
    if (!visible || !snapshot) return;

    const level = snapshot.level;
    if (level && level.id !== lastStageId) {
      lastStageId = level.id;
      if (stageBadgeEl) stageBadgeEl.textContent = String(level.id).padStart(2, '0');
      if (stageNameEl) stageNameEl.textContent = level.title || level.name || '';
      if (recTimeEl) {
        recTimeEl.textContent = `/ ${formatShortTime(snapshot.recommendedTimeSec ?? level.recommendedTimeSec)}`;
      }
    }

    const totalPhases = snapshot.totalPhases ?? level?.phases?.length ?? 1;
    const phaseIndex = Math.max(0, Number(snapshot.phaseIndex) || 0);
    renderPhasePills(totalPhases, phaseIndex);

    const phaseTitleStr = snapshot.phaseTitle || '执行星域任务';
    const rawProgress = snapshot.phaseProgressText || '';
    if (phaseTitleEl) phaseTitleEl.textContent = phaseTitleStr;
    if (phaseProgressEl) {
      let compactProg = rawProgress;
      if (rawProgress.startsWith(phaseTitleStr)) {
        compactProg = rawProgress.slice(phaseTitleStr.length).trim();
      } else {
        const m = rawProgress.match(/(\d+\s*\/\s*\d+|\d+%)$/);
        if (m) compactProg = m[1];
      }
      phaseProgressEl.textContent = compactProg || rawProgress;
    }

    if (phaseBarEl) {
      const frac = Number.isFinite(snapshot.phaseProgress01)
        ? Math.max(0, Math.min(1, snapshot.phaseProgress01))
        : parseProgressFraction(rawProgress, (phaseIndex + 0.15) / totalPhases);
      phaseBarEl.style.width = `${Math.round(frac * 100)}%`;
    }

    // Scan-ready prompt pill
    if (scanPromptEl) {
      const showScan = Boolean(snapshot.scanHintVisible);
      scanPromptEl.hidden = !showScan;
      if (showScan) {
        const relicInRange = Boolean(snapshot.probePos && !snapshot.probeFound && snapshot.probePos.inRange);
        scanPromptEl.classList.toggle('is-relic', relicInRange);
      }
    }

    // Timer & recommended time color cues
    const elapsed = Number(snapshot.elapsedSec) || 0;
    const rec = Number(snapshot.recommendedTimeSec ?? level?.recommendedTimeSec) || 60;
    if (timerEl) {
      timerEl.textContent = formatHudTimer(elapsed);
      timerEl.classList.toggle('is-warn', elapsed >= rec * 0.85 && elapsed <= rec);
      timerEl.classList.toggle('is-over', elapsed > rec);
    }

    if (scoreEl) {
      scoreEl.textContent = Math.max(0, Math.round(Number(snapshot.score) || 0)).toLocaleString('en-US');
    }

    // Combo badge + slim decay bar
    const combo = Number(snapshot.combo) || 0;
    const showCombo = combo > 1;
    if (comboWrapEl) comboWrapEl.hidden = !showCombo;
    if (comboEl) {
      comboEl.hidden = !showCombo;
      if (showCombo) comboEl.textContent = `×${combo}`;
    }
    if (comboBarWrapEl && comboBarEl && showCombo) {
      const hasTimer = Number.isFinite(snapshot.comboTimer01);
      comboBarWrapEl.hidden = !hasTimer;
      if (hasTimer) {
        const pct = Math.max(0, Math.min(100, Math.round(snapshot.comboTimer01 * 100)));
        comboBarEl.style.width = `${pct}%`;
      }
    }

    // Audio & Camera toolbar states
    if (audioEnabled !== lastAudio) {
      lastAudio = audioEnabled;
      soundBtn?.classList.toggle('is-muted', !audioEnabled);
      soundBtn?.setAttribute('aria-pressed', String(Boolean(audioEnabled)));
      if (soundIconEl) soundIconEl.textContent = audioEnabled ? '♪' : '✕';
    }

    if (cameraMode && cameraMode !== lastCameraMode) {
      lastCameraMode = cameraMode;
      if (viewLabelEl) {
        viewLabelEl.textContent = cameraMode === 'tactical' ? '战术' : '追踪';
      }
    }

    // Ship instruments
    const ship = snapshot.ship || {};
    const shield = ship.shield ?? ship.shields ?? 3;
    const maxShield = ship.maxShield ?? 3;
    const regenProgress = snapshot.shieldRegenProgress ?? ship.shieldRegenProgress;
    updateShieldSegments(shield, maxShield, regenProgress, ship.timeSinceDamage);

    const energy = Math.max(0, Number(ship.energy ?? ship.warpEnergy ?? 100));
    const maxEnergy = Math.max(1, Number(ship.maxEnergy ?? 100));
    const energyPct = Math.round((energy / maxEnergy) * 100);
    if (energyValEl) energyValEl.textContent = `${energyPct}%`;
    if (energyBarEl) {
      energyBarEl.style.width = `${energyPct}%`;
      energyBarEl.classList.toggle('is-dashing', (Number(ship.dashTimer) || 0) > 0);
    }

    const speed = Number.isFinite(ship.speed)
      ? ship.speed
      : Math.hypot(Number(ship.vx) || 0, Number(ship.vz) || 0);
    if (speedValEl) speedValEl.textContent = `${(speed * 1.8).toFixed(0)} km/s`;

    if (stardustValEl) {
      stardustValEl.textContent = `${snapshot.stardustCollected ?? 0}/${snapshot.stardustTotal ?? 0}`;
    }

    // Relic status indicator
    if (relicPillEl && relicTextEl) {
      if (snapshot.probeFound) {
        relicPillEl.classList.add('is-found');
        relicPillEl.classList.remove('is-near');
        relicTextEl.textContent = '已解码';
      } else {
        relicPillEl.classList.remove('is-found');
        const pCoords = readCoords(snapshot.probePos);
        const dist = pCoords
          ? Math.hypot(pCoords.x - (Number(ship.x) || 0), pCoords.z - (Number(ship.z) || 0))
          : Infinity;
        const isNear = dist < 85;
        relicPillEl.classList.toggle('is-near', isNear);
        relicTextEl.textContent = isNear ? '强信号!' : '信号';
      }
    }

    // Fade keycap hint gently once the player starts flying
    if (!hasFlown && (speed > 4.5 || elapsed > 6.5)) {
      hasFlown = true;
      keyHintEl?.classList.add('is-faded');
    }

    drawMiniRadar(snapshot);
    updateOffscreenPointers(snapshot, projectToScreen);
  }

  function showPhaseBanner(title, subtitle = 'MISSION PHASE') {
    if (!phaseBannerEl || !phaseBannerTitleEl) return;
    if (bannerTimer) clearTimeout(bannerTimer);
    phaseBannerTitleEl.textContent = title || '';
    if (phaseBannerSubtitleEl) phaseBannerSubtitleEl.textContent = subtitle || 'MISSION PHASE';
    phaseBannerEl.hidden = false;
    const inner = phaseBannerEl.querySelector('.phase-banner-inner');
    if (inner) {
      inner.style.animation = 'none';
      void inner.offsetWidth;
      inner.style.animation = '';
    }
    bannerTimer = setTimeout(() => {
      phaseBannerEl.hidden = true;
      bannerTimer = null;
    }, 2600);
  }

  function showToast(msg) {
    if (!toastEl || !msg) return;
    if (toastTimer) clearTimeout(toastTimer);
    toastEl.textContent = msg;
    toastEl.classList.add('is-visible');
    toastTimer = setTimeout(() => {
      toastEl.classList.remove('is-visible');
      toastTimer = null;
    }, 2400);
  }

  function flashDamage() {
    if (!damageVignetteEl) return;
    damageVignetteEl.classList.remove('is-flashing');
    void damageVignetteEl.offsetWidth;
    damageVignetteEl.classList.add('is-flashing');
  }

  return {
    setVisible,
    clearTouchControls,
    update,
    spawnCallout,
    showPhaseBanner,
    showToast,
    flashDamage,
  };
}

import { formatHudTimer, formatShortTime } from '../core/format.js';
import { RADAR_MAX_RANGE } from '../game/gameSession.js';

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
  const photoBtn = document.getElementById('hudPhotoBtn');
  const soundBtn = document.getElementById('hudSoundBtn');
  const soundIconEl = document.getElementById('hudSoundIcon');
  const codexBtn = document.getElementById('hudCodexBtn');
  const pauseBtn = document.getElementById('hudPauseBtn');

  const radarCanvas = document.getElementById('hudRadar');
  const radarCtx = radarCanvas ? radarCanvas.getContext('2d') : null;
  const bottomLeftCluster = hudRoot?.querySelector('.hud-bottom-left') || null;

  const shieldValEl = document.getElementById('hudShieldVal');
  const shieldBarsEl = document.getElementById('hudShieldBars');
  const flightStateEl = document.getElementById('hudFlightState');
  const thermalRowEl = document.getElementById('hudThermalRow');
  const thermalValEl = document.getElementById('hudThermalVal');
  const thermalBarEl = document.getElementById('hudThermalBar');
  const energyTrackEl = document.getElementById('hudEnergyTrack');
  const energyValEl = document.getElementById('hudEnergyVal');
  const energyBarEl = document.getElementById('hudEnergyBar');
  const speedValEl = document.getElementById('hudSpeedVal');
  const stardustValEl = document.getElementById('hudStardustVal');
  const relicPillEl = document.getElementById('hudRelicPill');
  const relicTextEl = document.getElementById('hudRelicText');

  const keyHintEl = document.getElementById('hudKeyHint');
  const scanPromptEl = document.getElementById('hudScanPrompt');
  const scanPromptTextEl = document.getElementById('hudScanPromptText');
  const dockBarEl = document.getElementById('hudDockBar');
  const dockFillEl = document.getElementById('hudDockFill');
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
  photoBtn?.addEventListener('click', () => callbacks.onEnterPhoto?.());
  soundBtn?.addEventListener('click', () => callbacks.onToggleSound?.());
  codexBtn?.addEventListener('click', () => callbacks.onOpenCodex?.());
  pauseBtn?.addEventListener('click', () => callbacks.onPause?.());

  const coarseMedia = window.matchMedia?.('(pointer: coarse)') || null;
  let isCoarsePointer = Boolean(coarseMedia?.matches);
  coarseMedia?.addEventListener?.('change', (e) => {
    isCoarsePointer = Boolean(e.matches);
  });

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

  function isReducedMotionActive() {
    return (
      document.body.classList.contains('reduced-motion') ||
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches)
    );
  }

  function spawnCallout(screenX, screenY, text, tone = 'cyan') {
    if (!floatingCalloutsEl || !visible || !text) return;
    if (!Number.isFinite(screenX) || !Number.isFinite(screenY)) return;

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let x = Math.max(64, Math.min(vw - 64, screenX));
    let y = Math.max(70, Math.min(vh - 76, screenY - 28));
    const safeTone = VALID_TONES.has(tone) ? tone : 'cyan';

    // De-overlap against active callouts using full animation lifetime (960ms)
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
  let bannerAnim = null;
  let toastTimer = null;
  let deniedTimer = null;
  let radarDpr = 1;
  let radarBgCanvas = null;
  let radarBgDpr = 0;
  let radarConeGrad = null;
  let radarConeDpr = 0;
  let lastRadarDrawMs = 0;

  let lastPhaseTitle = '';
  let lastPhaseProgText = '';
  let lastPhaseBarPct = -1;
  let lastScanKey = '';
  let lastDockPct = -1;
  let lastTimerText = '';
  let lastTimerTone = '';
  let lastScoreText = '';
  let lastComboVal = -1;
  let lastComboPct = -1;
  let lastEnergyPct = -1;
  let lastEnergyLow = null;
  let lastDashing = null;
  let lastSpeedText = '';
  let lastSpeedTone = '';
  let lastStardustText = '';
  let lastRelicKey = '';
  let lastFlightStateKey = '';
  let lastThermalPct = -1;
  let lastThermalMode = '';

  function resetValueCaches() {
    lastPhaseTitle = '';
    lastPhaseProgText = '';
    lastPhaseBarPct = -1;
    lastScanKey = '';
    lastDockPct = -1;
    lastTimerText = '';
    lastTimerTone = '';
    lastScoreText = '';
    lastComboVal = -1;
    lastComboPct = -1;
    lastEnergyPct = -1;
    lastEnergyLow = null;
    lastDashing = null;
    lastSpeedText = '';
    lastSpeedTone = '';
    lastStardustText = '';
    lastRelicKey = '';
    lastFlightStateKey = '';
    lastThermalPct = -1;
    lastThermalMode = '';
    lastRadarDrawMs = 0;
  }

  function setupRadarDpi() {
    if (!radarCanvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetSize = Math.round(112 * dpr);
    if (dpr === radarDpr && radarCanvas.width === targetSize && radarBgDpr === dpr) return;
    radarDpr = dpr;
    radarCanvas.width = targetSize;
    radarCanvas.height = targetSize;

    // Pre-render static concentric radar rings & crosshairs offscreen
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
      if (bannerTimer) {
        clearTimeout(bannerTimer);
        bannerTimer = null;
      }
      if (bannerAnim) {
        bannerAnim.cancel();
        bannerAnim = null;
      }
      if (deniedTimer) {
        clearTimeout(deniedTimer);
        deniedTimer = null;
      }
      energyTrackEl?.classList.remove('is-denied');
      if (phaseBannerEl) phaseBannerEl.hidden = true;
      if (scanPromptEl) scanPromptEl.hidden = true;
      if (flightStateEl) flightStateEl.hidden = true;
      resetValueCaches();
    } else {
      hasFlown = false;
      keyHintEl?.classList.remove('is-faded');
      setupRadarDpi();
      lastRadarDrawMs = 0;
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
    if (!radarCtx || !radarCanvas || radarCanvas.offsetParent === null) return;
    const now = performance.now();
    if (lastRadarDrawMs > 0 && now - lastRadarDrawMs < 33) return;
    lastRadarDrawMs = now;
    setupRadarDpi();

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

    // Heading FOV cone (world XZ: +X right, +Z down on top-down map)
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
        primary: t.id === snapshot.activePrimaryTarget?.id,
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
      const distText = `${Math.round(worldDist)} 航距`;
      const nextClass = `target-pointer kind-${item.kind}${item.primary ? ' is-primary' : ''}`;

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

  function setCameraMode(cameraMode) {
    if (!cameraMode || cameraMode === lastCameraMode) return;
    lastCameraMode = cameraMode;
    if (viewLabelEl) viewLabelEl.textContent = cameraMode === 'tactical' ? '战术' : '追踪';
  }

  function update(snapshot, projectToScreen, audioEnabled, cameraMode) {
    if (!visible || !snapshot) return;

    const level = snapshot.level;
    if (level && level.id !== lastStageId) {
      lastStageId = level.id;
      if (stageBadgeEl) stageBadgeEl.textContent = level.code || String(level.id).padStart(2, '0');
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
    if (phaseTitleEl && phaseTitleStr !== lastPhaseTitle) {
      lastPhaseTitle = phaseTitleStr;
      phaseTitleEl.textContent = phaseTitleStr;
    }
    if (phaseProgressEl) {
      let compactProg = rawProgress;
      if (rawProgress.startsWith(phaseTitleStr)) {
        compactProg = rawProgress.slice(phaseTitleStr.length).trim();
      } else {
        const m = rawProgress.match(/(\d+\s*\/\s*\d+|\d+%)$/);
        if (m) compactProg = m[1];
      }
      const nextProgText = compactProg || rawProgress;
      if (nextProgText !== lastPhaseProgText) {
        lastPhaseProgText = nextProgText;
        phaseProgressEl.textContent = nextProgText;
      }
    }

    if (phaseBarEl) {
      const frac = Number.isFinite(snapshot.phaseProgress01)
        ? Math.max(0, Math.min(1, snapshot.phaseProgress01))
        : parseProgressFraction(rawProgress, (phaseIndex + 0.15) / totalPhases);
      const nextBarPct = Math.round(frac * 100);
      if (nextBarPct !== lastPhaseBarPct) {
        lastPhaseBarPct = nextBarPct;
        phaseBarEl.style.transform = `scaleX(${(nextBarPct / 100).toFixed(3)})`;
      }
    }

    // Scan-ready / Docking prompt pill
    if (scanPromptEl) {
      const dockInfo = snapshot.dockingTarget;
      const showScan = snapshot.scanHintVisible && !dockInfo;
      const relicInRange = snapshot.scanTargetKind === 'probe';

      const isCoarse = isCoarsePointer;

      if (showScan) {
        const label = snapshot.scanTargetLabel || (relicInRange ? snapshot.probePos?.name : '目标') || '目标';
        const scanKey = `scan:${relicInRange ? 'relic' : 'obj'}:${label}:${isCoarse ? 't' : 'k'}`;
        if (scanKey !== lastScanKey) {
          lastScanKey = scanKey;
          scanPromptEl.hidden = false;
          scanPromptEl.classList.toggle('is-relic', relicInRange);
          scanPromptEl.classList.remove('is-dock');
          if (dockBarEl) dockBarEl.hidden = true;
          if (scanPromptTextEl) {
            const actionCue = isCoarse ? '点击「扫描」' : '按空格扫描';
            scanPromptTextEl.textContent = relicInRange
              ? `◆ ${label} 已锁定 · ${actionCue}`
              : `${label} 已进入范围 · ${actionCue}`;
          }
        }
      } else if (dockInfo) {
        const pct = Math.max(0, Math.min(100, Math.round((dockInfo.progress || 0) * 100)));
        const scanKey = `dock:${dockInfo.label || ''}:${dockInfo.speedQualified}:${isCoarse ? 't' : 'k'}`;
        if (scanKey !== lastScanKey || pct !== lastDockPct) {
          lastScanKey = scanKey;
          lastDockPct = pct;
          scanPromptEl.hidden = false;
          scanPromptEl.classList.remove('is-relic');
          scanPromptEl.classList.add('is-dock');
          if (dockBarEl) dockBarEl.hidden = false;
          if (dockFillEl) dockFillEl.style.transform = `scaleX(${(pct / 100).toFixed(3)})`;
          if (scanPromptTextEl) {
            const brakeCue = isCoarse ? '按住下箭头减速' : '按住 S 减速';
            scanPromptTextEl.textContent = dockInfo.speedQualified
              ? `◎ 保持低速 ${dockInfo.holdDuration} 秒 · ${pct}%`
              : `◎ 速度过高 · ${brakeCue}`;
          }
        }
      } else if (lastScanKey !== 'none') {
        lastScanKey = 'none';
        lastDockPct = -1;
        scanPromptEl.hidden = true;
        scanPromptEl.classList.remove('is-relic', 'is-dock');
        if (dockBarEl) dockBarEl.hidden = true;
      }
    }

    // Timer & recommended time color cues
    const elapsed = Number(snapshot.elapsedSec) || 0;
    const rec = Number(snapshot.recommendedTimeSec ?? level?.recommendedTimeSec) || 60;
    if (timerEl) {
      const nextTimer = formatHudTimer(elapsed);
      if (nextTimer !== lastTimerText) {
        lastTimerText = nextTimer;
        timerEl.textContent = nextTimer;
      }
      const nextTone = elapsed > rec ? 'over' : elapsed >= rec * 0.85 ? 'warn' : 'norm';
      if (nextTone !== lastTimerTone) {
        lastTimerTone = nextTone;
        timerEl.classList.toggle('is-warn', nextTone === 'warn');
        timerEl.classList.toggle('is-over', nextTone === 'over');
      }
    }

    if (scoreEl) {
      const nextScore = Math.max(0, Math.round(Number(snapshot.score) || 0)).toLocaleString('en-US');
      if (nextScore !== lastScoreText) {
        lastScoreText = nextScore;
        scoreEl.textContent = nextScore;
      }
    }

    // Combo badge + slim decay bar
    const combo = Number(snapshot.combo) || 0;
    const showCombo = combo > 1;
    if (combo !== lastComboVal) {
      lastComboVal = combo;
      if (comboWrapEl) comboWrapEl.hidden = !showCombo;
      if (comboEl) {
        comboEl.hidden = !showCombo;
        if (showCombo) comboEl.textContent = `×${combo}`;
      }
    }
    if (comboBarWrapEl && comboBarEl && showCombo) {
      const hasTimer = Number.isFinite(snapshot.comboTimer01);
      comboBarWrapEl.hidden = !hasTimer;
      if (hasTimer) {
        const pct = Math.max(0, Math.min(100, Math.round(snapshot.comboTimer01 * 100)));
        if (pct !== lastComboPct) {
          lastComboPct = pct;
          comboBarEl.style.transform = `scaleX(${(pct / 100).toFixed(3)})`;
        }
      }
    }

    // Audio & Camera toolbar states
    if (audioEnabled !== lastAudio) {
      lastAudio = audioEnabled;
      soundBtn?.classList.toggle('is-muted', !audioEnabled);
      soundBtn?.setAttribute('aria-pressed', String(Boolean(audioEnabled)));
      if (soundIconEl) soundIconEl.textContent = audioEnabled ? '♪' : '✕';
    }

    setCameraMode(cameraMode);

    // Ship instruments
    const ship = snapshot.ship || {};
    const shield = ship.shield ?? ship.shields ?? 3;
    const maxShield = ship.maxShield ?? 3;
    const regenProgress = snapshot.shieldRegenProgress ?? ship.shieldRegenProgress;
    updateShieldSegments(shield, maxShield, regenProgress, ship.timeSinceDamage);

    const energy = Math.max(0, Number(ship.energy ?? ship.warpEnergy ?? 100));
    const maxEnergy = Math.max(1, Number(ship.maxEnergy ?? 100));
    const energyPct = Math.round((energy / maxEnergy) * 100);
    const isLowEnergy = energy < 35;
    const isDashing = (Number(ship.dashTimer) || 0) > 0;
    if (energyPct !== lastEnergyPct) {
      lastEnergyPct = energyPct;
      if (energyValEl) energyValEl.textContent = `${energyPct}%`;
      if (energyBarEl) energyBarEl.style.transform = `scaleX(${(energyPct / 100).toFixed(3)})`;
    }
    if (energyBarEl) {
      if (isLowEnergy !== lastEnergyLow) {
        lastEnergyLow = isLowEnergy;
        energyBarEl.classList.toggle('is-low', isLowEnergy);
      }
      if (isDashing !== lastDashing) {
        lastDashing = isDashing;
        energyBarEl.classList.toggle('is-dashing', isDashing);
      }
    }

    const speed = Number.isFinite(ship.speed)
      ? ship.speed
      : Math.hypot(Number(ship.vx) || 0, Number(ship.vz) || 0);
    const nextSpeedText = `${speed.toFixed(0)} 航速`;
    const isBoosting = isDashing || (Number(ship.boostTimer) || 0) > 0 || Boolean(snapshot.slingshotActive);
    const nextSpeedTone = isBoosting ? 'boost' : ship.braking ? 'brake' : 'norm';
    if (speedValEl) {
      if (nextSpeedText !== lastSpeedText) {
        lastSpeedText = nextSpeedText;
        speedValEl.textContent = nextSpeedText;
      }
      if (nextSpeedTone !== lastSpeedTone) {
        lastSpeedTone = nextSpeedTone;
        speedValEl.classList.toggle('is-boost', nextSpeedTone === 'boost');
        speedValEl.classList.toggle('is-brake', nextSpeedTone === 'brake');
      }
    }

    // Thermal Gauge (Mercury sunlit heat vs shadow corridor)
    if (thermalRowEl) {
      const hasThermal = Boolean(level?.thermal);
      thermalRowEl.hidden = !hasThermal;
      if (hasThermal) {
        const heatPct = Math.max(0, Math.min(100, Math.round(Number(ship.heat) || 0)));
        const mode = ship.inShadow ? 'cool' : heatPct >= 75 ? 'crit' : 'hot';
        if (heatPct !== lastThermalPct || mode !== lastThermalMode) {
          lastThermalPct = heatPct;
          lastThermalMode = mode;
          if (thermalValEl) {
            thermalValEl.textContent = ship.inShadow ? `影廊冷却 ${heatPct}%` : `${heatPct}%`;
          }
          if (thermalBarEl) {
            thermalBarEl.style.transform = `scaleX(${(heatPct / 100).toFixed(3)})`;
            thermalBarEl.classList.toggle('is-cool', mode === 'cool');
            thermalBarEl.classList.toggle('is-crit', mode === 'crit');
          }
        }
      }
    }

    // Flight telemetry badge (Slingshot / Slipstream / Gravity Well / Braking)
    if (flightStateEl) {
      let stateText = '';
      let stateTone = '';
      if (snapshot.slingshotActive || (Number(ship.boostTimer) || 0) > 0) {
        stateText = '⚡ 引力弹弓';
        stateTone = 'tone-gold';
      } else if (ship.inSlipstream) {
        stateText = '◈ 环缝滑流';
        stateTone = 'tone-cyan';
      } else if (ship.braking && speed > 1.5) {
        stateText = '惯性制动';
        stateTone = 'tone-cyan';
      } else if (snapshot.nearestGravityBody && (ship.gravityStrength || 0) > 0.25) {
        stateText = `${snapshot.nearestGravityBody.name}引力`;
        stateTone = 'tone-cyan';
      }
      const nextStateKey = `${stateTone}:${stateText}`;
      if (nextStateKey !== lastFlightStateKey) {
        lastFlightStateKey = nextStateKey;
        if (stateText) {
          flightStateEl.hidden = false;
          flightStateEl.className = `gauge-flight-state ${stateTone}`;
          flightStateEl.textContent = stateText;
        } else {
          flightStateEl.hidden = true;
        }
      }
    }

    if (stardustValEl) {
      const nextDustText = `${snapshot.stardustCollected ?? 0}/${snapshot.stardustTotal ?? 0}`;
      if (nextDustText !== lastStardustText) {
        lastStardustText = nextDustText;
        stardustValEl.textContent = nextDustText;
      }
    }

    // Relic status indicator (hidden on stages without a hidden probe such as EX)
    if (relicPillEl && relicTextEl) {
      const hasProbe = Boolean(level?.hiddenProbeId);
      relicPillEl.hidden = !hasProbe;
      if (hasProbe) {
        let relicKey = 'far';
        if (snapshot.probeFound) {
          relicKey = 'found';
        } else {
          const pCoords = readCoords(snapshot.probePos);
          const dist = pCoords
            ? Math.hypot(pCoords.x - (Number(ship.x) || 0), pCoords.z - (Number(ship.z) || 0))
            : Infinity;
          if (dist < 85) relicKey = 'near';
        }
        if (relicKey !== lastRelicKey) {
          lastRelicKey = relicKey;
          relicPillEl.classList.toggle('is-found', relicKey === 'found');
          relicPillEl.classList.toggle('is-near', relicKey === 'near');
          relicTextEl.textContent =
            relicKey === 'found' ? '已解码' : relicKey === 'near' ? '强信号!' : '信号';
        }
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
    if (bannerAnim) {
      bannerAnim.cancel();
      bannerAnim = null;
    }
    phaseBannerTitleEl.textContent = title || '';
    if (phaseBannerSubtitleEl) phaseBannerSubtitleEl.textContent = subtitle || 'MISSION PHASE';
    phaseBannerEl.hidden = false;
    const inner = phaseBannerEl.querySelector('.phase-banner-inner');
    const reduced = isReducedMotionActive();
    if (inner && typeof inner.animate === 'function') {
      bannerAnim = inner.animate(
        reduced
          ? [{ opacity: 0 }, { opacity: 1 }]
          : [
              { opacity: 0, transform: 'translateY(-10px) scale(0.95)' },
              { opacity: 1, transform: 'translateY(0) scale(1)' },
            ],
        { duration: reduced ? 120 : 380, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' }
      );
    }
    bannerTimer = setTimeout(() => {
      if (inner && typeof inner.animate === 'function' && !reduced) {
        bannerAnim = inner.animate(
          [
            { opacity: 1, transform: 'translateY(0) scale(1)' },
            { opacity: 0, transform: 'translateY(-6px) scale(0.97)' },
          ],
          { duration: 220, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' }
        );
        bannerTimer = setTimeout(() => {
          if (bannerAnim) {
            bannerAnim.cancel();
            bannerAnim = null;
          }
          phaseBannerEl.hidden = true;
          bannerTimer = null;
        }, 220);
      } else {
        if (bannerAnim) {
          bannerAnim.cancel();
          bannerAnim = null;
        }
        phaseBannerEl.hidden = true;
        bannerTimer = null;
      }
    }, 2400);
  }

  let damageAnim = null;

  function showToast(msg) {
    if (!toastEl || !msg) return;
    if (toastTimer) clearTimeout(toastTimer);
    toastEl.textContent = msg;
    if (typeof toastEl.showPopover === 'function') {
      try {
        if (!toastEl.matches(':popover-open')) toastEl.showPopover();
      } catch {
        // ignore if unsupported or detached
      }
    }
    toastEl.classList.add('is-visible');
    toastTimer = setTimeout(() => {
      toastEl.classList.remove('is-visible');
      if (typeof toastEl.hidePopover === 'function') {
        try {
          if (toastEl.matches(':popover-open')) toastEl.hidePopover();
        } catch {
          // ignore
        }
      }
      toastTimer = null;
    }, 2400);
  }

  function clearToast() {
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    toastEl?.classList.remove('is-visible');
    if (toastEl && typeof toastEl.hidePopover === 'function') {
      try {
        if (toastEl.matches(':popover-open')) toastEl.hidePopover();
      } catch {
        // ignore
      }
    }
  }

  function flashDamage() {
    if (!damageVignetteEl) return;
    if (typeof damageVignetteEl.animate === 'function') {
      if (damageAnim) {
        damageAnim.cancel();
        damageAnim = null;
      }
      const anim = damageVignetteEl.animate(
        [{ opacity: 0.92 }, { opacity: 0.52, offset: 0.4 }, { opacity: 0 }],
        { duration: 480, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
      );
      damageAnim = anim;
      anim.onfinish = () => {
        if (damageAnim === anim) damageAnim = null;
      };
    } else {
      damageVignetteEl.classList.remove('is-flashing');
      void damageVignetteEl.offsetWidth;
      damageVignetteEl.classList.add('is-flashing');
    }
  }

  function flashEnergyDenied() {
    if (!energyTrackEl) return;
    if (deniedTimer) clearTimeout(deniedTimer);
    energyTrackEl.classList.add('is-denied');
    if (!isReducedMotionActive() && typeof energyTrackEl.animate === 'function') {
      energyTrackEl.animate(
        [
          { transform: 'translateX(0)' },
          { transform: 'translateX(-4px)' },
          { transform: 'translateX(4px)' },
          { transform: 'translateX(-2px)' },
          { transform: 'translateX(0)' },
        ],
        { duration: 240, easing: 'ease-out' }
      );
    }
    deniedTimer = setTimeout(() => {
      energyTrackEl.classList.remove('is-denied');
      deniedTimer = null;
    }, 360);
  }

  return {
    setVisible,
    setCameraMode,
    clearTouchControls,
    update,
    spawnCallout,
    showPhaseBanner,
    showToast,
    clearToast,
    flashDamage,
    flashEnergyDenied,
  };
}

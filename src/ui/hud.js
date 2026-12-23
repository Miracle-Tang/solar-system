import { formatHudTimer, formatShortTime } from '../core/format.js';
import { createMiniRadar } from './hud/miniRadar.js';
import { createWorldOverlays } from './hud/worldOverlays.js';
import { createHudNotifications } from './hud/notifications.js';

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

function isReducedMotionActive() {
  return (
    document.body.classList.contains('reduced-motion') ||
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches)
  );
}

export function createHud(callbacks = {}) {
  const hudRoot = document.getElementById('hud');
  const stageBadgeEl = document.getElementById('hudStageBadge');
  const stageNameEl = document.getElementById('hudStageName');
  const phasePillsEl = document.getElementById('hudPhasePills');
  const phaseTitleEl = document.getElementById('hudPhaseTitle');
  const phaseProgressEl = document.getElementById('hudPhaseProgress');
  const phaseBarEl = document.getElementById('hudPhaseBar');
  const flightGuideEl = document.getElementById('hudFlightGuide');
  const routeOptionsEl = document.getElementById('hudRouteOptions');
  const flightInstructionEl = document.getElementById('hudFlightInstruction');
  const targetDistanceEl = document.getElementById('hudTargetDistance');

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
  const dockReadoutEl = document.getElementById('hudDockReadout');
  const shipMarker = document.getElementById('hudShipMarker');
  const touchControlsEl = document.getElementById('touchControls');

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
      try {
        button.setPointerCapture?.(event.pointerId);
      } catch {
        // ignore synthetic or cancelled pointer capture failures
      }
      pressedPointers.set(event.pointerId, button);
      button.classList.add('is-pressed');
      callbacks.onTouchInput?.(code, event.pointerId, true);
    });
    button.addEventListener('pointerup', release);
    button.addEventListener('pointercancel', release);
    button.addEventListener('lostpointercapture', release);
  });

  let visible = false;

  const radar = createMiniRadar(radarCanvas, readCoords);
  const overlays = createWorldOverlays({
    targetPointersEl: document.getElementById('targetPointers'),
    floatingCalloutsEl: document.getElementById('floatingCallouts'),
    bottomLeftCluster,
    readCoords,
    isVisible: () => visible,
    isReducedMotionActive,
  });
  const notifications = createHudNotifications({
    phaseBannerEl: document.getElementById('phaseBanner'),
    phaseBannerTitleEl: document.getElementById('phaseBannerTitle'),
    phaseBannerSubtitleEl: document.getElementById('phaseBannerSubtitle'),
    toastEl: document.getElementById('toast'),
    damageVignetteEl: document.getElementById('damageVignette'),
    energyTrackEl,
    isReducedMotionActive,
  });

  // Value caches to avoid redundant DOM writes each frame
  let lastStageId = null;
  let lastPhaseCount = -1;
  let lastPhaseIndex = -1;
  let lastShield = -1;
  let lastMaxShield = -1;
  let lastShieldRenderKey = '';
  let lastAudio = null;
  let lastCameraMode = null;
  let hasFlown = false;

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
    lastShieldRenderKey = '';
    radar.reset();
  }

  function setTouchControlsVisible(bool) {
    if (touchControlsEl) touchControlsEl.hidden = !bool;
    if (!bool) clearTouchControls();
  }

  function setVisible(bool) {
    overlays.invalidateLayout();
    visible = Boolean(bool);
    if (hudRoot) hudRoot.hidden = !visible;
    setTouchControlsVisible(visible);
    if (!visible) {
      overlays.clearPointers();
      overlays.clearCallouts();
      notifications.clearTransient();
      if (scanPromptEl) scanPromptEl.hidden = true;
      if (flightStateEl) flightStateEl.hidden = true;
      resetValueCaches();
    } else {
      hasFlown = false;
      keyHintEl?.classList.remove('is-faded');
      radar.setupDpi();
      radar.reset();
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
      lastShieldRenderKey = '';
    }

    const segs = shieldBarsEl.children;
    const regen01 = Number.isFinite(regenProgress)
      ? Math.max(0, Math.min(1, regenProgress))
      : curS < maxS && (Number(timeSinceDamage) || 0) > 1.5
        ? Math.min(1, (Number(timeSinceDamage) - 1.5) / 5)
        : 0;
    const isRegen = curS < maxS && regen01 > 0.01;
    const regenPct = isRegen ? Math.round(regen01 * 100) : -1;
    const shieldRenderKey = `${curS}:${maxS}:${regenPct}`;
    if (shieldRenderKey === lastShieldRenderKey) return;
    lastShieldRenderKey = shieldRenderKey;

    for (let i = 0; i < segs.length; i++) {
      const active = i < curS;
      const regenThis = isRegen && i === curS;
      segs[i].classList.toggle('active', active);
      segs[i].classList.toggle('is-low', curS === 1);
      segs[i].classList.toggle('is-regen', regenThis);
      if (regenThis) segs[i].style.setProperty('--regen', (regenPct / 100).toFixed(2));
      else segs[i].style.removeProperty('--regen');
    }

    if (curS !== lastShield && shieldValEl) {
      shieldValEl.textContent = `${curS}/${maxS}`;
      lastShield = curS;
    }
  }

  function setCameraMode(cameraMode) {
    if (!cameraMode || cameraMode === lastCameraMode) return;
    lastCameraMode = cameraMode;
    if (viewLabelEl) viewLabelEl.textContent = cameraMode === 'tactical' ? '战术' : '追踪';
  }

  function updateFlightGuide(snapshot, phaseIndex) {
    const tutorial = snapshot.level?.flightTutorial;
    const stage = tutorial ? (phaseIndex === 0 ? 'scan' : phaseIndex === 1 ? 'dust' : 'dock') : '';
    if (hudRoot.dataset.lesson !== stage) hudRoot.dataset.lesson = stage;

    const target = snapshot.activePrimaryTarget;
    const speed = snapshot.ship?.speed ?? 0;
    const brake = isCoarsePointer ? '按住下箭头' : '按住 S';
    const thrust = isCoarsePointer ? '轻按上箭头' : '轻按 W';
    let instruction = '';
    if (stage === 'scan' && target) {
      if (snapshot.scanHintVisible) {
        instruction = `${snapshot.scanTargetLabel} · 已进入扫描范围`;
      } else if (snapshot.phaseProgress01 > 0) {
        instruction = speed > 5 ? `${brake} 缩短滑行虚线` : '转动船头，对准下一座信标';
      } else {
        instruction = speed < 4 ? `${thrust}，让飞船开始前进`
          : snapshot.ship.thrustLevel > 0.25 ? '松开推进，观察飞船继续滑行'
          : '青色实线是船头，金色虚线是滑行轨迹';
      }
    } else if (stage === 'dust') {
      instruction = '沿星尘前进，转弯前轻按制动';
    } else if (stage === 'dock') {
      instruction = snapshot.dockingTarget?.inRange && snapshot.ship?.braking
        ? '圆环标记表示保持制动后的预计位置'
        : '飞向绿色捕获环，接近时提前制动';
    } else if (snapshot.ringMastery) {
      const { requiredStardust, damageTaken } = snapshot.ringMastery;
      const dust = Math.min(snapshot.stardustCollected, requiredStardust);
      const status = damageTaken > 0 ? '已受击' : '保持无伤';
      instruction = `精通 · 星尘 ${dust}/${requiredStardust} · ${status}`;
    }

    if (!stage && snapshot.boostApproach) {
      instruction = {
        'too-slow': '精准弹射 · 继续提速再入环',
        'off-angle': '精准弹射 · 让滑行虚线对准出口',
        precise: '速度和切入方向已对准',
      }[snapshot.boostApproach];
    } else if (snapshot.thermalMastery) {
      const { shadowTimeSec, maxHeatReached } = snapshot.thermalMastery;
      instruction = `精通 · 影廊 ${shadowTimeSec.toFixed(1)} 秒 · 最高热量 ${Math.ceil(maxHeatReached)}%`;
    }

    if (snapshot.gateChain) {
      const { limitSec, elapsedSec, active } = snapshot.gateChain;
      if (elapsedSec === null) instruction = `精通 · 第一门起计，${limitSec} 秒内穿过末门`;
      else if (active && elapsedSec <= limitSec) instruction = `连续过门 · 剩余 ${(Math.ceil((limitSec - elapsedSec) * 10) / 10).toFixed(1)} 秒`;
      else if (elapsedSec > limitSec) instruction = '连续过门已超时 · 可继续完成任务';
      else instruction = `连续过门达成 · ${elapsedSec.toFixed(1)} 秒`;
    } else if (snapshot.minFinalEnergy) {
      const energy = Math.floor(snapshot.ship.energy);
      instruction = `精通 · 当前能量 ${energy}% · 完赛至少 ${snapshot.minFinalEnergy}%`;
    }

    const routes = snapshot.routeOptions.map(({ label, cue }) => `${label} · ${cue}`).join('\n');
    if (routeOptionsEl.textContent !== routes) {
      routeOptionsEl.textContent = routes;
      routeOptionsEl.hidden = !routes;
    }

    const distance = stage && target ? `距离 ${Math.round(target.dist)}` : '';
    const showGuide = Boolean(instruction);
    if (flightGuideEl.hidden === showGuide) flightGuideEl.hidden = !showGuide;
    if (flightInstructionEl.textContent !== instruction) flightInstructionEl.textContent = instruction;
    if (targetDistanceEl.textContent !== distance) targetDistanceEl.textContent = distance;
  }

  function update(snapshot, projectToScreen, audioEnabled, cameraMode) {
    if (!visible || !snapshot) return;

    const level = snapshot.level;
    const stageKey = snapshot.isPractice ? -level?.id : level?.id;
    if (level && stageKey !== lastStageId) {
      lastStageId = stageKey;
      if (stageBadgeEl) stageBadgeEl.textContent = level.code || String(level.id).padStart(2, '0');
      if (stageNameEl) stageNameEl.textContent = snapshot.isPractice ? '最终段练习' : level.title || level.name || '';
      if (recTimeEl) {
        recTimeEl.textContent = `/ ${formatShortTime(snapshot.recommendedTimeSec ?? level.recommendedTimeSec)}`;
      }
    }

    const totalPhases = snapshot.totalPhases ?? level?.phases?.length ?? 1;
    const phaseIndex = Math.max(0, Number(snapshot.phaseIndex) || 0);
    renderPhasePills(totalPhases, phaseIndex);
    updateFlightGuide(snapshot, phaseIndex);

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
      const nextProgText = snapshot.level?.flightTutorial && snapshot.remainingStardust !== null
        ? `还需 ${snapshot.remainingStardust} 颗`
        : compactProg || rawProgress;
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

    if (shipMarker) {
      const ship = snapshot.ship;
      const point = cameraMode === 'tactical' && ship.alive ? projectToScreen?.(ship.x, ship.y, ship.z) : null;
      shipMarker.hidden = !point?.visible;
      if (point?.visible) shipMarker.style.transform = `translate3d(${point.x}px, ${point.y}px, 0)`;
    }

    if (scanPromptEl) {
      const dockInfo = snapshot.dockingTarget;
      const showScan = snapshot.scanHintVisible && !dockInfo;
      const relicInRange = snapshot.scanTargetKind === 'probe';
      const isCoarse = isCoarsePointer;
      if (dockReadoutEl) dockReadoutEl.hidden = !dockInfo;

      if (showScan) {
        const label = snapshot.scanTargetLabel || (relicInRange ? snapshot.probePos?.name : '目标') || '目标';
        const cooling = snapshot.scanCooldown > 0;
        const scanKey = `scan:${snapshot.scanTargetKind}:${cooling}:${label}:${isCoarse ? 't' : 'k'}`;
        if (scanKey !== lastScanKey) {
          lastScanKey = scanKey;
          scanPromptEl.hidden = false;
          scanPromptEl.classList.toggle('is-relic', relicInRange);
          scanPromptEl.classList.remove('is-dock');
          if (dockBarEl) dockBarEl.hidden = true;
          if (scanPromptTextEl) {
            const actionCue = cooling ? '扫描充能中' : isCoarse ? '点击「扫描」' : '按空格扫描';
            const pickup = snapshot.scanTargetKind === 'pickup' && !cooling;
            scanPromptTextEl.textContent = relicInRange
              ? `◆ ${label} 已锁定 · ${actionCue}`
              : `${label} 已进入范围 · ${actionCue}${pickup ? '拾取' : ''}`;
          }
        }
      } else if (dockInfo) {
        const pct = Math.max(0, Math.min(100, Math.round((dockInfo.progress || 0) * 100)));
        const dockingState = !dockInfo.inRange ? 'approach' : dockInfo.speedQualified ? 'capture' : 'fast';
        const interrupted = dockingState !== 'capture' && pct > 0;
        const scanKey = `dock:${dockInfo.label || ''}:${dockingState}:${interrupted}:${isCoarse ? 't' : 'k'}`;
        if (dockReadoutEl) {
          const remaining = Math.ceil(dockInfo.remainingSec * 10) / 10;
          const readout = `相对速度 ${dockInfo.relativeSpeed.toFixed(1)} / ≤${dockInfo.maxRelativeSpeed} · 还需 ${remaining.toFixed(1)} 秒`;
          if (dockReadoutEl.textContent !== readout) dockReadoutEl.textContent = readout;
        }
        if (pct !== lastDockPct) {
          lastDockPct = pct;
          if (dockFillEl) dockFillEl.style.transform = `scaleX(${(pct / 100).toFixed(3)})`;
        }
        if (scanKey !== lastScanKey) {
          lastScanKey = scanKey;
          scanPromptEl.hidden = false;
          scanPromptEl.classList.remove('is-relic');
          scanPromptEl.classList.add('is-dock');
          if (dockBarEl) dockBarEl.hidden = dockingState === 'approach' && !interrupted;
          if (scanPromptTextEl) {
            const brakeCue = isCoarse ? '按住下箭头' : '按住 S';
            if (dockingState === 'approach') {
              scanPromptTextEl.textContent = interrupted ? '离开捕获环 · 低速保持中断' : `飞入捕获环 · ${brakeCue}减速`;
            } else if (dockingState === 'capture') {
              scanPromptTextEl.textContent = '已匹配相对速度 · 保持低速';
            } else {
              scanPromptTextEl.textContent = interrupted ? '相对速度过高 · 低速保持中断' : `相对速度过高 · ${brakeCue}减速`;
            }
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

    if (audioEnabled !== lastAudio) {
      lastAudio = audioEnabled;
      soundBtn?.classList.toggle('is-muted', !audioEnabled);
      soundBtn?.setAttribute('aria-pressed', String(Boolean(audioEnabled)));
      if (soundIconEl) soundIconEl.textContent = audioEnabled ? '♪' : '✕';
    }

    setCameraMode(cameraMode);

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
    const nextSpeedText = speed.toFixed(0);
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

    if (!hasFlown && (speed > 4.5 || elapsed > 6.5)) {
      hasFlown = true;
      keyHintEl?.classList.add('is-faded');
    }

    radar.draw(snapshot);
    overlays.updateOffscreenPointers(snapshot, projectToScreen);
  }

  return {
    setVisible,
    setTouchControlsVisible,
    setCameraMode,
    clearTouchControls,
    update,
    spawnCallout: overlays.spawnCallout,
    showPhaseBanner: notifications.showPhaseBanner,
    showToast: notifications.showToast,
    clearToast: notifications.clearToast,
    flashDamage: notifications.flashDamage,
    flashEnergyDenied: notifications.flashEnergyDenied,
  };
}

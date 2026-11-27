import { BODIES, BODIES_BY_ID, CODEX_BY_ID } from './core/codexData.js';
import { computeStardustPoints } from './core/format.js';
import {
  loadSave,
  getLevelRecord,
  writeSave,
  recordLevelResult,
  unlockCodexIds,
  resetSave,
} from './core/save.js';
import { createSoundEngine } from './audio/soundEngine.js';
import { LEVELS, EX_LEVEL, getLevelById } from './game/levels.js';
import { createGameSession } from './game/gameSession.js';
import { createSceneManager, getWallpaperFrame } from './render/sceneManager.js';
import { createMenus } from './ui/menus.js';
import { createHud } from './ui/hud.js';
import { createCodexAndModals } from './ui/codexModal.js';
import { createPlaytestRecorder } from './core/playtest.js';

const FLIGHT_STEP_SEC = 0.016;
const MAX_CATCHUP_SEC = FLIGHT_STEP_SEC * 8;
const HAZARD_WARNINGS = {
  heatwave: '热浪即将扩张 · 留出穿越空间',
  plume: '冰泉即将喷发 · 先绕开预警环',
  solar_flare: '太阳喷发预警 · 离开亮起的扇区',
};

function getModuleModifiers(moduleId) {
  if (moduleId === 'scanner') return { scanRadiusScale: 1.2 };
  if (moduleId === 'magnet') return { magnetRadiusScale: 1.3 };
  if (moduleId === 'warp') return { energyRegenScale: 1.2 };
  return {};
}

function getNextUnfinishedLevel(save) {
  for (const lv of LEVELS) {
    if (!getLevelRecord(save, lv)?.completed) {
      return lv;
    }
  }
  return LEVELS[LEVELS.length - 1];
}

function initApp() {
  const canvas = document.getElementById('stage');
  const webglFallback = document.getElementById('webglFallback');
  const titleScreenEl = document.getElementById('titleScreen');

  let save = loadSave();
  const playtest = createPlaytestRecorder();
  const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
  const reducedMotionEnabled = () => save.settings.reducedMotion || motionPreference.matches;
  document.body.classList.toggle('reduced-motion', reducedMotionEnabled());
  document.body.classList.toggle('performance-mode', save.settings.quality === 'standard');

  const sound = createSoundEngine();
  sound.setEnabled(save.settings.sound);
  sound.setVolume(save.settings.volume);

  const scene = createSceneManager(canvas, {
    quality: save.settings.quality,
    reducedMotion: reducedMotionEnabled(),
  });

  if (!scene.supported) {
    if (titleScreenEl) titleScreenEl.hidden = true;
    if (webglFallback) webglFallback.hidden = false;
    return;
  }

  scene.setShipSkin(save.hangar?.skin || 'solaris');

  let appState = 'title'; // 'title' | 'map' | 'briefing' | 'playing' | 'paused' | 'result' | 'observatory'
  let currentLevel = LEVELS[0];
  let session = null;
  let cameraViewMode = 'chase';
  let pausedByDialog = false;
  let titleSimTime = 0;
  let newlyUnlockedInRun = new Set();
  let lastResultVictory = false;
  let resultEffectsRemaining = 0;
  let lastFlightSnapshot = null;
  let codexFocusedFromTitle = false;

  // Photo / Wallpaper mode state
  let photoMode = false;
  let photoPrevState = 'title';
  let photoPrevFocus = 'earth';
  let photoTimeScale = 0;
  let photoSimOffset = 0;
  let photoCinema = false;
  let photoUiHidden = false;
  let photoDragging = false;
  let photoLastX = 0;
  let photoLastY = 0;

  // Observatory Free Roam state
  let obsBodyId = 'saturn';
  let obsTimeScale = 1;
  let obsFreePilot = false;
  let obsReturnFocus = 'saturn';

  function getGhostPointsForLevel(level) {
    if (save.settings.showGhost === false || !level?.saveId) return null;
    return save.ghosts?.[level.saveId]?.points || null;
  }

  function syncAtmosphereForState() {
    if (appState === 'observatory') {
      sound.setAtmosphere('observatory');
    } else if (appState === 'briefing' || appState === 'playing' || appState === 'paused') {
      const ch = Number(currentLevel?.chapter) || 1;
      sound.setAtmosphere(`chapter${Math.max(1, Math.min(3, ch))}`);
    } else {
      sound.setAtmosphere('title');
    }
  }

  const keysDown = new Set();
  const touchKeys = new Map();
  let scanPressed = false;
  let dashPressed = false;
  let rafId = 0;
  let lastFrameTime = 0;
  let firstRenderPending = true;
  let flightTimePending = 0;
  let lastBounceFeedbackMs = 0;
  let lastDeflectFeedbackMs = 0;

  function syncReducedMotion() {
    const enabled = reducedMotionEnabled();
    document.body.classList.toggle('reduced-motion', enabled);
    scene.setReducedMotion(enabled);
    requestFrame();
  }

  motionPreference.addEventListener('change', syncReducedMotion);

  // First gesture unlocks Web Audio cleanly
  let audioActivated = false;
  function unlockAudioOnGesture() {
    if (audioActivated) return;
    audioActivated = true;
    if (save.settings.sound) {
      sound.activate();
    }
  }
  window.addEventListener('pointerdown', unlockAudioOnGesture, { passive: true });
  window.addEventListener('keydown', unlockAudioOnGesture, { passive: true });

  const modals = createCodexAndModals({
    onTogglePlaytest(enabled) {
      playtest.setEnabled(enabled, session?.elapsedSec ?? 0);
    },
    onExportPlaytest() {
      const report = playtest.report(session?.elapsedSec ?? 0);
      if (!report.attempts.length) return false;
      const file = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'solaris-playtest.json';
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return true;
    },
    onUpdateSetting(key, val) {
      save.settings[key] = val;
      if (key === 'quality') save.settings.qualitySelected = true;
      writeSave(save);
      if (key === 'sound') {
        sound.setEnabled(Boolean(val));
        if (val) sound.activate();
      } else if (key === 'volume') {
        sound.setVolume(val);
      } else if (key === 'quality') {
        document.body.classList.toggle('performance-mode', val === 'standard');
        scene.setQuality(val);
        requestFrame();
      } else if (key === 'reducedMotion') {
        syncReducedMotion();
      } else if (key === 'unlockAll') {
        menus.updateSave(save);
      }
    },
    onResetSave() {
      save = resetSave();
      sound.setEnabled(save.settings.sound);
      sound.setVolume(save.settings.volume);
      document.body.classList.toggle('performance-mode', save.settings.quality === 'standard');
      scene.setQuality(save.settings.quality);
      scene.setShipSkin(save.hangar?.skin || 'solaris');
      syncReducedMotion();
      menus.updateSave(save);
      modals.updateCodex(save.unlockedCodex);
      modals.updateHangar(save);
      modals.closeAll();
      hud.showToast('本地存档已重置');
      if (appState !== 'title' && appState !== 'map') {
        enterTitle();
      }
    },
    onSelectSkin(skinId) {
      save.hangar.skin = skinId;
      save = writeSave(save);
      scene.setShipSkin(save.hangar.skin);
      modals.updateHangar(save);
      hud.showToast('已更换涂装与尾焰配色');
      requestFrame();
    },
    onSelectModule(moduleId) {
      save.hangar.module = moduleId;
      save = writeSave(save);
      modals.updateHangar(save);
      hud.showToast('已装配航行模组（下次起航生效）');
    },
    onFocusBody3D(bodyId) {
      if (!session && bodyId) {
        if (appState === 'title') codexFocusedFromTitle = true;
        obsReturnFocus = bodyId;
        scene.setCameraMode('preview', bodyId);
        requestFrame();
      }
    },
    onClickSfx() {
      sound.playClick();
    },
  });

  function toggleSoundSetting() {
    const next = !save.settings.sound;
    save.settings.sound = next;
    writeSave(save);
    sound.setEnabled(next);
    if (next) {
      sound.activate();
      sound.playClick();
    }
    hud.showToast(next ? '音效已开启' : '音效已静音');
  }

  const hud = createHud({
    onTouchInput(code, pointerId, pressed) {
      if (!pressed) {
        touchKeys.delete(pointerId);
      } else if (appState === 'playing' && !pausedByDialog) {
        touchKeys.set(pointerId, code);
        queueFlightPress(code);
      }
    },
    onPause() {
      if (appState === 'playing') {
        sound.playClick();
        enterPause();
      }
    },
    onToggleView() {
      if (appState === 'playing') {
        sound.playClick();
        toggleCameraView();
      }
    },
    onToggleSound() {
      toggleSoundSetting();
    },
    onOpenCodex() {
      sound.playClick();
      openCodexModal();
    },
    onEnterPhoto() {
      sound.playClick();
      enterPhotoMode();
    },
  });

  const menus = createMenus({
    onStartContinue() {
      const target = getNextUnfinishedLevel(save);
      openLevelBriefing(target.id);
    },
    onOpenMap() {
      enterMap();
    },
    onSelectLevel(levelId) {
      openLevelBriefing(levelId);
    },
    onPreviewLevel(levelId) {
      if (appState !== 'map' || photoMode) return;
      const lv = getLevelById(levelId);
      if (!lv) return;
      obsReturnFocus = lv.focusBodyId;
      if (Number.isFinite(lv.startSimTimeSec)) {
        titleSimTime = lv.startSimTimeSec;
        scene.syncSolarSystem(titleSimTime);
      }
      scene.setCameraMode('preview', lv.focusBodyId);
    },
    onHoverSfx() {
      sound.playHover();
    },
    onLaunchMission() {
      launchCurrentMission();
    },
    onResume() {
      resumeMission();
    },
    onRestart() {
      restartMission();
    },
    onNextLevel() {
      goToNextLevel();
    },
    onReturnTitle() {
      enterTitle();
    },
    onOpenCodex(focusId) {
      openCodexModal(focusId);
    },
    onOpenSettings() {
      openSettingsModal();
    },
    onOpenHelp() {
      openHelpModal();
    },
    onOpenHangar() {
      openHangarModal();
    },
    onOpenObservatory() {
      enterObservatory('saturn');
    },
    onEnterPhoto() {
      enterPhotoMode();
    },
    onClickSfx() {
      sound.playClick();
    },
  });

  // Sync initial save state into UI
  menus.updateSave(save);
  modals.updateCodex(save.unlockedCodex);
  menus.showScreen('title');
  hud.setVisible(false);
  scene.setCameraMode('title');
  syncAtmosphereForState();

  // Auto-resume gameplay if a native dialog paused it, and restore title camera if Codex previewed a body
  for (const id of ['codexDialog', 'settingsDialog', 'helpDialog', 'hangarDialog']) {
    const dlg = document.getElementById(id);
    dlg?.addEventListener('close', () => {
      if (id === 'codexDialog' && codexFocusedFromTitle) {
        codexFocusedFromTitle = false;
        if (appState === 'title' && !photoMode && !session) {
          scene.setCameraMode('title');
          requestFrame();
        }
      }
      if (pausedByDialog && !modals.isOpen() && !menus.isOverlayOpen()) {
        pausedByDialog = false;
        if (session && session.state === 'paused') {
          session.resume();
          appState = 'playing';
          canvas.focus({ preventScroll: true });
          startLoop();
        }
      }
    });
  }

  function spawnWorldCallout(x, z, text, tone = 'cyan') {
    if (typeof hud.spawnCallout !== 'function' || !text) return;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    const proj = scene.projectToScreen(x, 1.8, z);
    if (!proj || proj.inFront === false) return;
    hud.spawnCallout(proj.x, proj.y, text, tone);
  }

  const overlayHideTimers = new WeakMap();
  function setOverlayVisible(el, show) {
    if (!el) return;
    const prevTimer = overlayHideTimers.get(el);
    if (prevTimer) {
      clearTimeout(prevTimer);
      overlayHideTimers.delete(el);
    }
    if (show) {
      el.classList.remove('is-leaving');
      el.removeAttribute('aria-hidden');
      el.hidden = false;
      return;
    }
    if (el.hidden) return;
    if (reducedMotionEnabled()) {
      el.classList.remove('is-leaving');
      el.hidden = true;
      return;
    }
    el.classList.add('is-leaving');
    el.setAttribute('aria-hidden', 'true');
    const timer = setTimeout(() => {
      overlayHideTimers.delete(el);
      el.classList.remove('is-leaving');
      el.removeAttribute('aria-hidden');
      el.hidden = true;
    }, 150);
    overlayHideTimers.set(el, timer);
  }

  function clearSession() {
    playtest.finish('left-mission', session?.elapsedSec ?? 0);
    resultEffectsRemaining = 0;
    lastFlightSnapshot = null;
    sound.setThrust(0);
    clearFlightInput();
    hud.clearToast();
    if (session) {
      session = null;
      scene.disposeSession();
    }
    hud.setVisible(false);
  }

  function enterTitle() {
    if (photoMode) exitPhotoMode(true);
    setOverlayVisible(observatoryScreenEl, false);
    obsFreePilot = false;
    codexFocusedFromTitle = false;
    pausedByDialog = false;
    clearSession();
    appState = 'title';
    menus.updateSave(save);
    menus.showScreen('title');
    scene.setCameraMode('title');
    syncAtmosphereForState();
    startLoop();
  }

  function enterMap() {
    if (photoMode) exitPhotoMode(true);
    setOverlayVisible(observatoryScreenEl, false);
    obsFreePilot = false;
    codexFocusedFromTitle = false;
    pausedByDialog = false;
    clearSession();
    appState = 'map';
    menus.updateSave(save);
    menus.showScreen('map');
    const defaultLevel = getNextUnfinishedLevel(save);
    obsReturnFocus = defaultLevel.focusBodyId;
    if (Number.isFinite(defaultLevel.startSimTimeSec)) {
      titleSimTime = defaultLevel.startSimTimeSec;
      scene.syncSolarSystem(titleSimTime, 0);
    }
    menus.syncShowcase(defaultLevel);
    scene.setCameraMode('preview', defaultLevel.focusBodyId);
    syncAtmosphereForState();
    startLoop();
  }

  function goToNextLevel() {
    const idx = LEVELS.findIndex((l) => l.id === currentLevel?.id);
    if (idx >= 0 && idx + 1 < LEVELS.length) {
      openLevelBriefing(LEVELS[idx + 1].id);
    } else {
      enterMap();
    }
  }

  function handleSessionEvent(type, payload = {}) {
    if (playtest.enabled && type === 'phase_start' && payload.phaseIndex === 0) {
      playtest.start(currentLevel.id, performance.now(), {
        width: canvas.clientWidth,
        height: canvas.clientHeight,
        pixelRatio: window.devicePixelRatio,
        reducedMotion: reducedMotionEnabled(),
      });
    }
    playtest.event(type, payload, session);
    if (!session) return;

    if (type === 'phase_start') {
      const label = `阶段 ${(payload.phaseIndex ?? 0) + 1} / ${payload.totalPhases ?? 1}`;
      hud.showPhaseBanner(payload.title || '', label);
    } else if (type === 'phase_complete') {
      sound.playPhaseComplete();
      scene.emitVfx('phase_complete', payload);
      spawnWorldCallout(payload.x, payload.z, `阶段完成 +${payload.bonus || 500}`, 'emerald');
      hud.showToast(`阶段达成 · +${payload.bonus || 500} 分`);
    } else if (type === 'lock_ready') {
      sound.playLockTick();
      if (payload.isProbe) {
        spawnWorldCallout(payload.x, payload.z, '◆ 信号锁定', 'violet');
      }
    } else if (type === 'dock_tick') {
      sound.playDockTick(payload.progress || 0);
    } else if (type === 'scan') {
      sound.playScan(Boolean(payload.foundEgg));
      scene.emitVfx('scan', payload);
      if ((payload.hits || 0) === 0 && session?.ship) {
        const ship = session.ship;
        const nearObj = (session.objectives || []).some((obj) => {
          if (obj.completed || obj.locked || obj.kind !== 'scan') return false;
          const r = obj.scanRadius || 14.5;
          return Math.hypot(obj.x - ship.x, obj.z - ship.z) <= r * 2.2;
        });
        const nearProbe =
          session.probe?.visible &&
          !session.probe.found &&
          Math.hypot(session.probe.x - ship.x, session.probe.z - ship.z) <= (session.probe.scanRadius || 15) * 2.2;
        if (nearObj || nearProbe) {
          spawnWorldCallout(ship.x, ship.z, '再靠近一些', 'cyan');
        }
      }
    } else if (type === 'pickup') {
      sound.playPickup(payload.combo || 1);
      scene.emitVfx('pickup', payload);
      const pts = payload.kind === 'stardust' ? computeStardustPoints(payload.combo || 1) : 300;
      const tag =
        payload.kind === 'cell'
          ? '⚡ 能量充能'
          : payload.combo > 1
            ? `+${pts} ×${payload.combo}`
            : `+${pts}`;
      spawnWorldCallout(payload.x, payload.z, tag, payload.kind === 'cell' ? 'emerald' : 'gold');
    } else if (type === 'dash') {
      sound.playDash();
      scene.emitVfx('dash', payload);
    } else if (type === 'dash_denied') {
      sound.playDenied();
      hud.flashEnergyDenied();
    } else if (type === 'dash_deflect') {
      const now = performance.now();
      if (now - lastDeflectFeedbackMs >= 220) {
        lastDeflectFeedbackMs = now;
        sound.playDeflect();
        scene.emitVfx('dash_deflect', payload);
        spawnWorldCallout(payload.x, payload.z, '⚡ 冲刺破障', 'gold');
      }
    } else if (type === 'bounce') {
      const now = performance.now();
      if (now - lastBounceFeedbackMs >= 450) {
        lastBounceFeedbackMs = now;
        sound.playBounce();
        scene.emitVfx('bounce', payload);
        spawnWorldCallout(payload.x, payload.z, '大气斥力偏转', 'cyan');
      }
    } else if (type === 'boost') {
      sound.playSlingshot();
      scene.emitVfx('boost', payload);
      spawnWorldCallout(payload.x, payload.z, '⚡ 超级加速!', 'gold');
      hud.showToast(payload.precision ? '精准切入 · 助推路线达成' : '已进入助推航线');
    } else if (type === 'slingshot') {
      sound.playSlingshot();
      scene.emitVfx('slingshot', payload);
      spawnWorldCallout(payload.x, payload.z, '⚡ 引力弹弓!', 'gold');
      hud.showToast(`⚡ 借助${payload.bodyName || '行星'}引力弹弓加速！`);
    } else if (type === 'galilean_boost') {
      sound.playSlingshot();
      scene.emitVfx('slingshot', payload);
      spawnWorldCallout(payload.x, payload.z, '⚡ 卫星引力链加速!', 'gold');
    } else if (type === 'slipstream_tick') {
      sound.playSlipstreamChime(payload.step || 0);
    } else if (type === 'thermal_warn') {
      sound.playThermalWarn();
      hud.showToast('⚠ 向日面过热 · 切入水星背日影廊降温');
    } else if (type === 'thermal_overload') {
      hud.showToast('日照过热 · 护盾受损');
    } else if (type === 'hazard_warning') {
      sound.playWarning();
      hud.showToast(HAZARD_WARNINGS[payload.type]);
    } else if (type === 'damage') {
      sound.playDamage();
      scene.emitVfx('damage', payload);
      hud.flashDamage();
      spawnWorldCallout(payload.x, payload.z, '护盾受损!', 'coral');
    } else if (type === 'shield_regen') {
      sound.playShieldRegen();
      scene.emitVfx('shield_regen', payload);
      spawnWorldCallout(payload.x, payload.z, '✦ 护盾回充', 'cyan');
      hud.showToast('离子护盾已充能恢复');
    } else if (type === 'objective_complete') {
      if (payload.kind === 'gate') sound.playObjectiveComplete();
      scene.emitVfx('pickup', payload);
      if (payload.label) {
        spawnWorldCallout(payload.x, payload.z, `✓ ${payload.label}`, 'cyan');
        hud.showToast(`✓ ${payload.label}`);
      }
    } else if (type === 'probe_found') {
      scene.emitVfx('probe_found', payload);
      spawnWorldCallout(payload.x, payload.z, `◆ ${payload.name || '历史探测器'} +800`, 'violet');
      if (payload.probeId) {
        const added = unlockCodexIds(save, [payload.probeId]);
        for (const id of added) newlyUnlockedInRun.add(id);
        writeSave(save);
        menus.updateSave(save);
        modals.updateCodex(save.unlockedCodex);
      }
      hud.showToast(`◆ 解密彩蛋：${payload.name || '未知信号'}`);
    } else if (type === 'victory') {
      sound.setThrust(0);
      sound.playVictory();
      scene.emitVfx('victory', { x: session.ship.x, z: session.ship.z });
      resultEffectsRemaining = reducedMotionEnabled() ? 0 : 0.72;
      clearFlightInput();
      lastResultVictory = true;

      const campaignWasComplete = LEVELS.every((level) => getLevelRecord(save, level)?.completed);
      const res = recordLevelResult(save, currentLevel.id, {
        stars: payload.stars,
        timeSec: payload.elapsedSec,
        score: payload.score,
        unlockIds: payload.unlockIds || [],
        levelOverride: currentLevel,
        ghostPoints: payload.ghostPoints || null,
      });
      for (const id of res.newlyUnlocked) newlyUnlockedInRun.add(id);
      writeSave(save);
      menus.updateSave(save);
      modals.updateCodex(save.unlockedCodex);

      const unlockedItems = Array.from(newlyUnlockedInRun)
        .map((id) => CODEX_BY_ID.get(id))
        .filter(Boolean);

      appState = 'result';
      hud.setVisible(false);
      const campaignCompletedNow = !campaignWasComplete &&
        LEVELS.every((level) => getLevelRecord(save, level)?.completed);
      menus.showResult({ ...payload, level: currentLevel, campaignCompletedNow }, unlockedItems);
    } else if (type === 'failed') {
      sound.setThrust(0);
      sound.playFail();
      clearFlightInput();
      lastResultVictory = false;

      const unlockedItems = Array.from(newlyUnlockedInRun)
        .map((id) => CODEX_BY_ID.get(id))
        .filter(Boolean);

      appState = 'result';
      hud.setVisible(false);
      menus.showResult({ ...payload, level: currentLevel }, unlockedItems);
    }
  }

  function openLevelBriefing(levelId) {
    if (photoMode) exitPhotoMode(true);
    setOverlayVisible(observatoryScreenEl, false);
    obsFreePilot = false;
    codexFocusedFromTitle = false;
    playtest.finish('left-mission', session?.elapsedSec ?? 0);
    const level = getLevelById(levelId) || LEVELS[0];
    currentLevel = level;
    pausedByDialog = false;
    resultEffectsRemaining = 0;
    lastFlightSnapshot = null;
    newlyUnlockedInRun = new Set();
    clearFlightInput();
    hud.clearToast();
    sound.setThrust(0);

    scene.disposeSession();
    session = createGameSession(level, {
      onEvent: handleSessionEvent,
      modifiers: getModuleModifiers(save.hangar?.module),
    });
    scene.syncSession(session, 0.016, null, getGhostPointsForLevel(level));
    scene.setCameraMode('briefing', level.focusBodyId);

    appState = 'briefing';
    syncAtmosphereForState();
    hud.setVisible(false);
    menus.showBriefing(level);
    startLoop();
  }

  function launchCurrentMission() {
    if (!session || appState !== 'briefing') return;
    unlockAudioOnGesture();
    clearFlightInput();
    lastBounceFeedbackMs = 0;
    lastDeflectFeedbackMs = 0;
    appState = 'playing';
    syncAtmosphereForState();
    menus.showScreen('none');
    hud.setVisible(true);
    session.start();
    const snap = session.getHudSnapshot();
    lastFlightSnapshot = snap;
    scene.syncSession(session, 0.016, snap.activePrimaryTarget, getGhostPointsForLevel(currentLevel));
    scene.setCameraMode(cameraViewMode, currentLevel?.focusBodyId);
    hud.update(snap, scene.projectToScreen, save.settings.sound, cameraViewMode);
    canvas.focus({ preventScroll: true });
    startLoop();
  }

  function enterPause() {
    if (appState !== 'playing' || !session) return;
    pausedByDialog = false;
    clearFlightInput();
    sound.setThrust(0);
    session.pause();
    appState = 'paused';
    menus.showScreen('pause');
  }

  function resumeMission() {
    if (appState !== 'paused' || !session) return;
    pausedByDialog = false;
    clearFlightInput();
    session.resume();
    appState = 'playing';
    menus.showScreen('none');
    canvas.focus({ preventScroll: true });
    startLoop();
  }

  function restartMission() {
    if (!currentLevel) return;
    if (photoMode) exitPhotoMode(true);
    playtest.finish('restart', session?.elapsedSec ?? 0);
    pausedByDialog = false;
    resultEffectsRemaining = 0;
    newlyUnlockedInRun = new Set();
    clearFlightInput();
    hud.clearToast();
    sound.setThrust(0);
    lastBounceFeedbackMs = 0;
    lastDeflectFeedbackMs = 0;

    scene.disposeSession();
    session = createGameSession(currentLevel, {
      onEvent: handleSessionEvent,
      modifiers: getModuleModifiers(save.hangar?.module),
    });
    appState = 'playing';
    syncAtmosphereForState();
    menus.showScreen('none');
    hud.setVisible(true);
    session.start();
    const snap = session.getHudSnapshot();
    lastFlightSnapshot = snap;
    scene.syncSession(session, 0.016, snap.activePrimaryTarget, getGhostPointsForLevel(currentLevel));
    scene.setCameraMode(cameraViewMode, currentLevel.focusBodyId);
    hud.update(snap, scene.projectToScreen, save.settings.sound, cameraViewMode);
    canvas.focus({ preventScroll: true });
    startLoop();
  }

  function toggleCameraView() {
    cameraViewMode = cameraViewMode === 'chase' ? 'tactical' : 'chase';
    scene.setCameraMode(cameraViewMode, currentLevel?.focusBodyId);
    hud.setCameraMode(cameraViewMode);
    hud.showToast(cameraViewMode === 'tactical' ? '视角：高空战术俯瞰' : '视角：近距追踪');
  }

  function pauseIfPlayingForDialog() {
    if (appState === 'playing' && session) {
      pausedByDialog = true;
      clearFlightInput();
      sound.setThrust(0);
      session.pause();
    }
  }

  function openCodexModal(focusId) {
    pauseIfPlayingForDialog();
    modals.updateCodex(save.unlockedCodex);
    modals.openCodex(focusId);
  }

  function openSettingsModal() {
    pauseIfPlayingForDialog();
    modals.openSettings(save.settings, playtest.enabled);
  }

  function openHelpModal() {
    pauseIfPlayingForDialog();
    modals.openHelp();
  }

  function openHangarModal() {
    pauseIfPlayingForDialog();
    modals.openHangar(save);
  }

  // ---------------- Photo / Wallpaper Mode & Observatory Free Roam ----------------
  const photoScreenEl = document.getElementById('photoScreen');
  const photoToolbarEl = document.getElementById('photoToolbar');
  const photoRevealUiBtn = document.getElementById('photoRevealUiBtn');
  const photoFrameEl = document.getElementById('photoFrame');
  const photoFovInput = document.getElementById('photoFovInput');
  const photoCinemaBtn = document.getElementById('photoCinemaBtn');
  const photoHideUiBtn = document.getElementById('photoHideUiBtn');
  const photoResetBtn = document.getElementById('photoResetBtn');
  const photoSaveBtn = document.getElementById('photoSaveBtn');
  const photoExitBtn = document.getElementById('photoExitBtn');
  const photoSpeedButtons = photoScreenEl ? Array.from(photoScreenEl.querySelectorAll('[data-photo-speed]')) : [];

  const observatoryScreenEl = document.getElementById('observatoryScreen');
  const obsBackBtn = document.getElementById('obsBackBtn');
  const obsBodyTitle = document.getElementById('obsBodyTitle');
  const obsBodyMeta = document.getElementById('obsBodyMeta');
  const obsPilotToggleBtn = document.getElementById('obsPilotToggleBtn');
  const obsPhotoBtn = document.getElementById('obsPhotoBtn');
  const obsStripEl = document.getElementById('observatoryBodyStrip');
  const obsSpeedButtons = observatoryScreenEl ? Array.from(observatoryScreenEl.querySelectorAll('[data-obs-speed]')) : [];

  function syncPhotoFrame() {
    photoFrameEl.hidden = !photoCinema;
    if (!photoCinema) return;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const frame = getWallpaperFrame(width, height, true);
    const left = 100 * frame.x / width;
    const top = 100 * frame.y / height;
    const right = 100 * (width - frame.x - frame.width) / width;
    const bottom = 100 * (height - frame.y - frame.height) / height;
    photoFrameEl.style.inset = `${top}% ${right}% ${bottom}% ${left}%`;
  }

  function syncPhotoUi() {
    if (photoToolbarEl) photoToolbarEl.hidden = photoUiHidden;
    if (photoRevealUiBtn) photoRevealUiBtn.hidden = !photoUiHidden;
    syncPhotoFrame();
    photoCinemaBtn?.setAttribute('aria-pressed', String(photoCinema));
    photoCinemaBtn?.classList.toggle('active', photoCinema);
    photoHideUiBtn?.classList.toggle('active', photoUiHidden);
    photoSpeedButtons.forEach((b) => b.classList.toggle('active', Number(b.dataset.photoSpeed) === photoTimeScale));
  }

  function enterPhotoMode() {
    if (photoMode || modals.isOpen()) return;
    photoPrevState = appState;
    if (appState === 'playing' && session) {
      session.pause();
      sound.setThrust(0);
      clearFlightInput();
    }
    photoPrevFocus = appState === 'observatory'
      ? obsBodyId
      : session?.level?.focusBodyId || obsReturnFocus || 'earth';
    photoMode = true;
    photoUiHidden = false;
    photoTimeScale = 0;
    photoSimOffset = 0;
    if (photoFovInput) photoFovInput.value = '45';
    scene.resetPhotoView();
    scene.setCameraMode('photo', photoPrevFocus);

    menus.showScreen('none');
    hud.setVisible(false);
    setOverlayVisible(observatoryScreenEl, false);
    setOverlayVisible(photoScreenEl, true);
    syncPhotoUi();
    startLoop();
  }

  function exitPhotoMode(silent = false) {
    if (!photoMode) return;
    photoMode = false;
    photoDragging = false;
    photoSimOffset = 0;
    setOverlayVisible(photoScreenEl, false);
    if (silent) return;

    if (photoPrevState === 'observatory') {
      setOverlayVisible(observatoryScreenEl, true);
      scene.setCameraMode(obsFreePilot && session ? 'chase' : 'observatory', obsBodyId);
    } else if (photoPrevState === 'playing' && session) {
      session.resume();
      hud.setVisible(true);
      scene.setCameraMode(cameraViewMode, currentLevel?.focusBodyId);
      canvas.focus({ preventScroll: true });
    } else if (photoPrevState === 'paused') {
      menus.showScreen('pause');
      scene.setCameraMode(cameraViewMode, currentLevel?.focusBodyId);
    } else if (photoPrevState === 'briefing') {
      menus.showScreen('briefing');
      scene.setCameraMode('briefing', currentLevel?.focusBodyId);
    } else if (photoPrevState === 'map') {
      menus.showScreen('map');
      scene.setCameraMode('preview', photoPrevFocus);
    } else {
      menus.showScreen('title');
      scene.setCameraMode('title');
    }
    startLoop();
  }

  photoSpeedButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      sound.playClick();
      photoTimeScale = Number(btn.dataset.photoSpeed) || 0;
      syncPhotoUi();
    });
  });

  photoFovInput?.addEventListener('input', () => {
    scene.setPhotoFov(Number(photoFovInput.value) || 45);
    requestFrame();
  });

  photoCinemaBtn?.addEventListener('click', () => {
    sound.playClick();
    photoCinema = !photoCinema;
    syncPhotoUi();
  });

  photoHideUiBtn?.addEventListener('click', () => {
    sound.playClick();
    photoUiHidden = true;
    syncPhotoUi();
  });

  photoRevealUiBtn?.addEventListener('click', () => {
    sound.playClick();
    photoUiHidden = false;
    syncPhotoUi();
  });

  photoResetBtn?.addEventListener('click', () => {
    sound.playClick();
    if (photoFovInput) photoFovInput.value = '45';
    scene.resetPhotoView();
    requestFrame();
  });

  photoSaveBtn?.addEventListener('click', () => {
    sound.playShutter();
    const dataUrl = scene.captureWallpaperDataUrl(photoCinema);
    if (dataUrl) {
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = `solaris-${photoPrevFocus || 'cosmos'}.png`;
      document.body.append(link);
      link.click();
      link.remove();
      hud.showToast('高清壁纸 PNG 已导出');
    }
  });

  photoExitBtn?.addEventListener('click', () => {
    sound.playClick();
    exitPhotoMode();
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (!photoMode) return;
    photoDragging = true;
    photoLastX = e.clientX;
    photoLastY = e.clientY;
    canvas.setPointerCapture?.(e.pointerId);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!photoMode || !photoDragging) return;
    const dx = e.clientX - photoLastX;
    const dy = e.clientY - photoLastY;
    photoLastX = e.clientX;
    photoLastY = e.clientY;
    scene.orbitPhoto(-dx * 0.006, dy * 0.005);
    requestFrame();
  });

  const endPhotoDrag = () => {
    photoDragging = false;
  };
  canvas.addEventListener('pointerup', endPhotoDrag);
  canvas.addEventListener('pointercancel', endPhotoDrag);
  canvas.addEventListener('wheel', (e) => {
    if (!photoMode) return;
    e.preventDefault();
    scene.zoomPhoto(e.deltaY * 0.012);
    requestFrame();
  }, { passive: false });

  function updateObservatoryInfo() {
    const body = BODIES_BY_ID.get(obsBodyId) || BODIES[0];
    if (obsBodyTitle && body) obsBodyTitle.textContent = `${body.name} · ${body.en || ''}`;
    if (obsBodyMeta && body) {
      obsBodyMeta.textContent = [body.dist, body.dia ? `直径 ${body.dia}` : '', body.type]
        .filter(Boolean)
        .join(' · ');
    }
    obsStripEl?.querySelectorAll('.obs-body-chip').forEach((chip) => {
      chip.classList.toggle('active', chip.dataset.bodyId === obsBodyId);
    });
    if (obsPilotToggleBtn) {
      obsPilotToggleBtn.textContent = obsFreePilot ? '切换：行星伴飞视角' : '切换：自由驾驶';
    }
    obsSpeedButtons.forEach((b) => b.classList.toggle('active', Number(b.dataset.obsSpeed) === obsTimeScale));
  }

  if (obsStripEl && !obsStripEl.childElementCount) {
    for (const body of BODIES) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'obs-body-chip';
      chip.dataset.bodyId = body.id;
      chip.textContent = body.name;
      chip.addEventListener('click', () => {
        sound.playClick();
        obsBodyId = body.id;
        if (obsFreePilot && session) {
          session.snapToBody(body.id);
          scene.setCameraMode('chase', body.id);
        } else {
          scene.setCameraMode('observatory', body.id);
        }
        updateObservatoryInfo();
        requestFrame();
      });
      obsStripEl.appendChild(chip);
    }
  }

  function enterObservatory(bodyId = 'saturn') {
    if (photoMode) exitPhotoMode(true);
    clearSession();
    pausedByDialog = false;
    obsBodyId = BODIES_BY_ID.has(bodyId) ? bodyId : 'saturn';
    obsTimeScale = reducedMotionEnabled() ? 0 : 1;
    obsFreePilot = false;
    appState = 'observatory';
    syncAtmosphereForState();
    menus.showScreen('none');
    hud.setVisible(false);
    setOverlayVisible(observatoryScreenEl, true);
    scene.syncSolarSystem(titleSimTime, 0);
    scene.setCameraMode('observatory', obsBodyId);
    updateObservatoryInfo();
    startLoop();
  }

  obsSpeedButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      sound.playClick();
      obsTimeScale = Number(btn.dataset.obsSpeed);
      updateObservatoryInfo();
    });
  });

  obsPilotToggleBtn?.addEventListener('click', () => {
    sound.playClick();
    obsFreePilot = !obsFreePilot;
    clearFlightInput();
    sound.setThrust(0);
    scene.disposeSession();
    if (obsFreePilot) {
      const roamTemplate = {
        ...EX_LEVEL,
        id: 0,
        saveId: 'observatory-roam',
        focusBodyId: obsBodyId,
        startSimTimeSec: titleSimTime,
        noDamage: true,
        stardust: [],
        hazards: [],
        hiddenProbe: null,
        phases: [{ id: 'roam', title: '自由巡航', subtitle: '', objectives: [] }],
      };
      session = createGameSession(roamTemplate, {
        freeRoam: true,
        modifiers: getModuleModifiers(save.hangar?.module),
      });
      session.start();
      session.snapToBody(obsBodyId);
      scene.syncSession(session, 0.016);
      scene.setCameraMode('chase', obsBodyId);
      canvas.focus({ preventScroll: true });
    } else {
      session = null;
      scene.setCameraMode('observatory', obsBodyId);
    }
    updateObservatoryInfo();
    requestFrame();
  });

  obsPhotoBtn?.addEventListener('click', () => {
    sound.playClick();
    enterPhotoMode();
  });

  obsBackBtn?.addEventListener('click', () => {
    sound.playClick();
    enterTitle();
  });

  // ---------------- Keyboard Input ----------------
  const PREVENT_SCROLL_CODES = new Set([
    'Space',
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
  ]);

  function isEditableTarget(target) {
    if (!target) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
  }

  const FLIGHT_CODES = new Set([
    'KeyW', 'KeyS', 'KeyA', 'KeyD', 'ShiftLeft', 'ShiftRight', ...PREVENT_SCROLL_CODES,
  ]);

  function queueFlightPress(code) {
    if (code === 'Space') scanPressed = true;
    if (code === 'ShiftLeft' || code === 'ShiftRight') dashPressed = true;
  }

  function clearFlightInput() {
    keysDown.clear();
    touchKeys.clear();
    scanPressed = false;
    dashPressed = false;
    flightTimePending = 0;
    hud.clearTouchControls();
  }

  window.addEventListener('keydown', (e) => {
    const code = e.code;
    const activatesButton =
      (code === 'Space' || code === 'Enter') && e.target?.closest?.('button, a[href], [role="button"]');

    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    if (isEditableTarget(e.target) && !(photoMode && (code === 'KeyH' || code === 'Escape'))) return;

    // When native <dialog> is open, let native Escape close it; allow C to toggle Codex
    if (modals.isOpen()) {
      if (code === 'KeyC' && !e.repeat) {
        const codexDlg = document.getElementById('codexDialog');
        if (codexDlg?.open) {
          e.preventDefault();
          modals.closeAll();
        }
      }
      return;
    }

    if (photoMode) {
      if ((code === 'KeyH' || code === 'Escape') && !e.repeat) {
        e.preventDefault();
        sound.playClick();
        exitPhotoMode();
      }
      return;
    }

    if (code === 'KeyH' && !e.repeat && appState !== 'result') {
      e.preventDefault();
      sound.playClick();
      enterPhotoMode();
      return;
    }

    if (appState === 'observatory') {
      if (code === 'Escape' && !e.repeat) {
        e.preventDefault();
        sound.playClick();
        enterTitle();
        return;
      }
      if (obsFreePilot && !activatesButton && FLIGHT_CODES.has(code)) {
        if (PREVENT_SCROLL_CODES.has(code)) e.preventDefault();
        if (!e.repeat) queueFlightPress(code);
        keysDown.add(code);
      }
      return;
    }

    if (appState === 'briefing') {
      if (activatesButton) return;
      if ((code === 'Space' || code === 'Enter') && !e.repeat) {
        e.preventDefault();
        sound.playClick();
        launchCurrentMission();
      } else if (code === 'Escape' && !e.repeat) {
        e.preventDefault();
        sound.playClick();
        enterMap();
      }
      return;
    }

    if (appState === 'result') {
      if (code === 'KeyR' && !e.repeat) {
        e.preventDefault();
        sound.playClick();
        restartMission();
      } else if ((code === 'Space' || code === 'Enter') && !e.repeat) {
        if (activatesButton) return;
        e.preventDefault();
        sound.playClick();
        if (lastResultVictory) {
          goToNextLevel();
        } else {
          restartMission();
        }
      } else if (code === 'Escape' && !e.repeat) {
        e.preventDefault();
        sound.playClick();
        enterMap();
      }
      return;
    }

    if (appState === 'map') {
      if (code === 'Escape' && !e.repeat) {
        e.preventDefault();
        sound.playClick();
        enterTitle();
      }
      return;
    }

    if (appState === 'paused') {
      if ((code === 'Escape' || code === 'KeyP') && !e.repeat) {
        e.preventDefault();
        sound.playClick();
        resumeMission();
      } else if (code === 'KeyR' && !e.repeat) {
        e.preventDefault();
        sound.playClick();
        restartMission();
      } else if (code === 'KeyC' && !e.repeat) {
        e.preventDefault();
        sound.playClick();
        openCodexModal();
      } else if (code === 'KeyM' && !e.repeat) {
        e.preventDefault();
        toggleSoundSetting();
      }
      return;
    }

    if (appState === 'playing') {
      if (activatesButton) return;
      if (PREVENT_SCROLL_CODES.has(code)) {
        e.preventDefault();
      }

      if (code === 'KeyV' && !e.repeat) {
        sound.playClick();
        toggleCameraView();
        return;
      }
      if (code === 'KeyM' && !e.repeat) {
        toggleSoundSetting();
        return;
      }
      if (code === 'KeyC' && !e.repeat) {
        sound.playClick();
        openCodexModal();
        return;
      }
      if (code === 'KeyR' && !e.repeat) {
        sound.playClick();
        restartMission();
        hud.showToast('快速重开本关');
        return;
      }
      if ((code === 'KeyP' || code === 'Escape') && !e.repeat) {
        sound.playClick();
        enterPause();
        return;
      }

      if (FLIGHT_CODES.has(code)) {
        if (!e.repeat) queueFlightPress(code);
        keysDown.add(code);
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    keysDown.delete(e.code);
  });

  window.addEventListener('blur', () => {
    clearFlightInput();
    sound.setThrust(0);
  });

  // ---------------- Resize & M4 Thermal Visibility Pause ----------------
  window.addEventListener('resize', () => {
    scene.resize();
    if (photoMode) syncPhotoFrame();
    requestFrame();
  });

  function isFlightKeyHeld(code) {
    if (keysDown.has(code)) return true;
    for (const touchCode of touchKeys.values()) {
      if (touchCode === code) return true;
    }
    return false;
  }

  function readFlightInput() {
    const input = {
      thrust: isFlightKeyHeld('KeyW') || isFlightKeyHeld('ArrowUp'),
      brake: isFlightKeyHeld('KeyS') || isFlightKeyHeld('ArrowDown'),
      left: isFlightKeyHeld('KeyA') || isFlightKeyHeld('ArrowLeft'),
      right: isFlightKeyHeld('KeyD') || isFlightKeyHeld('ArrowRight'),
      dash: dashPressed,
      scanPressed,
    };
    scanPressed = false;
    dashPressed = false;
    return input;
  }

  function isSceneFrozen() {
    if (photoMode) return false;
    return appState === 'paused' || (appState === 'result' && resultEffectsRemaining <= 0) || pausedByDialog;
  }

  function tick(now) {
    rafId = 0;
    if (document.hidden) return;

    const elapsed = lastFrameTime ? Math.max(0, (now - lastFrameTime) / 1000) : FLIGHT_STEP_SEC;
    const dt = Math.min(0.05, elapsed);
    if (lastFrameTime && !photoMode && !modals.isOpen() && !isSceneFrozen()) {
      scene.adaptResolution(elapsed);
    }
    lastFrameTime = now;

    let hudTickSnapshot = null;
    if (photoMode) {
      const pDt = dt * photoTimeScale;
      if (session) {
        if (photoTimeScale > 0) photoSimOffset += pDt * 0.65;
        scene.syncSession(session, pDt, null, getGhostPointsForLevel(currentLevel), 1, photoSimOffset);
      } else {
        titleSimTime += pDt * 0.65;
        scene.syncSolarSystem(titleSimTime, pDt);
      }
    } else if (appState === 'observatory') {
      if (obsFreePilot && session) {
        flightTimePending = Math.min(MAX_CATCHUP_SEC, flightTimePending + elapsed);
        while (flightTimePending + 1e-9 >= FLIGHT_STEP_SEC) {
          flightTimePending -= FLIGHT_STEP_SEC;
          session.step(FLIGHT_STEP_SEC, readFlightInput(), obsTimeScale, { skipSnapshot: true });
        }
        sound.setThrust(session.ship.thrustLevel);
        const alpha = reducedMotionEnabled() ? 1 : Math.min(1, Math.max(0, flightTimePending / FLIGHT_STEP_SEC));
        const rState = session.getRenderState ? session.getRenderState(alpha) : session;
        titleSimTime = rState.simTimeSec;
        scene.syncSession(session, dt, null, null, alpha);
      } else {
        titleSimTime += dt * obsTimeScale;
        scene.syncSolarSystem(titleSimTime, dt);
      }
    } else if (session) {
      if (appState === 'playing' && !pausedByDialog) {
        flightTimePending = Math.min(MAX_CATCHUP_SEC, flightTimePending + elapsed);
        let stepped = 0;
        while (flightTimePending + 1e-9 >= FLIGHT_STEP_SEC && appState === 'playing') {
          flightTimePending -= FLIGHT_STEP_SEC;
          session.step(FLIGHT_STEP_SEC, readFlightInput(), 1, { skipSnapshot: true });
          stepped += 1;
        }
        if (appState === 'playing') {
          if (stepped > 0 || !lastFlightSnapshot) {
            session.updateTrajectory?.();
            lastFlightSnapshot = session.getHudSnapshot();
          }
          hudTickSnapshot = lastFlightSnapshot;
          sound.setThrust(session.ship.thrustLevel);
          const alpha = reducedMotionEnabled() ? 1 : Math.min(1, Math.max(0, flightTimePending / FLIGHT_STEP_SEC));
          scene.syncSession(
            session,
            dt,
            lastFlightSnapshot?.activePrimaryTarget ?? null,
            getGhostPointsForLevel(currentLevel),
            alpha
          );
        } else {
          sound.setThrust(0);
        }
      } else if (appState === 'briefing') {
        scene.syncSession(session, dt, null, getGhostPointsForLevel(currentLevel));
      }
    } else {
      if (!reducedMotionEnabled()) titleSimTime += dt * 0.65;
      scene.syncSolarSystem(titleSimTime, dt);
    }

    const frozen = isSceneFrozen();
    const viewDt = frozen ? 0 : dt;
    scene.render(photoMode ? viewDt * photoTimeScale : viewDt, viewDt);
    if (hudTickSnapshot && appState === 'playing' && !photoMode) {
      hud.update(hudTickSnapshot, scene.projectToScreen, save.settings.sound, cameraViewMode);
    }
    if (playtest.enabled || firstRenderPending) {
      playtest.sampleFrame(now, performance.now(), appState === 'playing' && !pausedByDialog, save.settings.quality);
      firstRenderPending = false;
    }
    if (appState === 'result') resultEffectsRemaining = Math.max(0, resultEffectsRemaining - dt);
    if (!isSceneFrozen()) requestFrame();
  }

  function requestFrame() {
    if (!rafId && !document.hidden) rafId = requestAnimationFrame(tick);
  }

  function startLoop() {
    lastFrameTime = 0;
    scene.resetFrameBudget();
    playtest.resetFrameClock();
    requestFrame();
  }

  function stopLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    lastFrameTime = 0;
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clearFlightInput();
      sound.setThrust(0);
      sound.suspend();
      stopLoop();
    } else {
      sound.resume();
      startLoop();
    }
  });

  window.addEventListener('beforeunload', () => {
    stopLoop();
    sound.suspend();
    scene.dispose();
  });

  scene.resize();
  startLoop();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp, { once: true });
} else {
  initApp();
}

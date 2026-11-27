import { CODEX_BY_ID } from './core/codexData.js';
import {
  loadSave,
  getLevelRecord,
  writeSave,
  recordLevelResult,
  unlockCodexIds,
  resetSave,
} from './core/save.js';
import { createSoundEngine } from './audio/soundEngine.js';
import { LEVELS, getLevelById } from './game/levels.js';
import { createGameSession } from './game/gameSession.js';
import { createSceneManager } from './render/sceneManager.js';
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

  let appState = 'title'; // 'title' | 'map' | 'briefing' | 'playing' | 'paused' | 'result'
  let currentLevel = LEVELS[0];
  let session = null;
  let cameraViewMode = 'chase';
  let pausedByDialog = false;
  let titleSimTime = 0;
  let newlyUnlockedInRun = new Set();
  let lastResultVictory = false;
  let resultEffectsRemaining = 0;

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
      writeSave(save);
      if (key === 'sound') {
        sound.setEnabled(Boolean(val));
        if (val) sound.activate();
      } else if (key === 'volume') {
        sound.setVolume(val);
      } else if (key === 'quality') {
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
      scene.setQuality(save.settings.quality);
      syncReducedMotion();
      menus.updateSave(save);
      modals.updateCodex(save.unlockedCodex);
      modals.closeAll();
      hud.showToast('本地存档已重置');
      if (appState !== 'title' && appState !== 'map') {
        enterTitle();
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
      if (appState !== 'map') return;
      const lv = getLevelById(levelId);
      if (!lv) return;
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

  // Auto-resume gameplay if a native dialog paused it
  for (const id of ['codexDialog', 'settingsDialog', 'helpDialog']) {
    const dlg = document.getElementById(id);
    dlg?.addEventListener('close', () => {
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

  function clearSession() {
    playtest.finish('left-mission', session?.elapsedSec ?? 0);
    resultEffectsRemaining = 0;
    sound.setThrust(0);
    clearFlightInput();
    if (session) {
      session = null;
      scene.disposeSession();
    }
    hud.setVisible(false);
  }

  function enterTitle() {
    pausedByDialog = false;
    clearSession();
    appState = 'title';
    menus.updateSave(save);
    menus.showScreen('title');
    scene.setCameraMode('title');
    startLoop();
  }

  function enterMap() {
    pausedByDialog = false;
    clearSession();
    appState = 'map';
    menus.updateSave(save);
    menus.showScreen('map');
    scene.setCameraMode('title');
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
      const pts = payload.kind === 'stardust' ? 100 + Math.min(payload.combo || 1, 12) * 25 : 300;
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
    playtest.finish('left-mission', session?.elapsedSec ?? 0);
    const level = getLevelById(levelId) || LEVELS[0];
    currentLevel = level;
    pausedByDialog = false;
    resultEffectsRemaining = 0;
    newlyUnlockedInRun = new Set();
    clearFlightInput();
    sound.setThrust(0);

    scene.disposeSession();
    session = createGameSession(level, { onEvent: handleSessionEvent });
    scene.syncSession(session, 0.016);
    scene.setCameraMode('briefing', level.focusBodyId);

    appState = 'briefing';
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
    menus.showScreen('none');
    hud.setVisible(true);
    session.start();
    scene.syncSession(session, 0.016);
    scene.setCameraMode(cameraViewMode, currentLevel?.focusBodyId);
    hud.update(session.getHudSnapshot(), scene.projectToScreen, save.settings.sound, cameraViewMode);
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
    playtest.finish('restart', session?.elapsedSec ?? 0);
    pausedByDialog = false;
    resultEffectsRemaining = 0;
    newlyUnlockedInRun = new Set();
    clearFlightInput();
    sound.setThrust(0);
    lastBounceFeedbackMs = 0;
    lastDeflectFeedbackMs = 0;

    scene.disposeSession();
    session = createGameSession(currentLevel, { onEvent: handleSessionEvent });
    appState = 'playing';
    menus.showScreen('none');
    hud.setVisible(true);
    session.start();
    scene.syncSession(session, 0.016);
    scene.setCameraMode(cameraViewMode, currentLevel.focusBodyId);
    hud.update(session.getHudSnapshot(), scene.projectToScreen, save.settings.sound, cameraViewMode);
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

    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || isEditableTarget(e.target)) return;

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
    return appState === 'paused' || (appState === 'result' && resultEffectsRemaining <= 0) || pausedByDialog;
  }

  function tick(now) {
    rafId = 0;
    if (document.hidden) return;

    const elapsed = lastFrameTime ? Math.max(0, (now - lastFrameTime) / 1000) : FLIGHT_STEP_SEC;
    const dt = Math.min(0.05, elapsed);
    lastFrameTime = now;

    let flightSnapshot = null;
    if (session) {
      if (appState === 'playing' && !pausedByDialog) {
        flightTimePending = Math.min(MAX_CATCHUP_SEC, flightTimePending + elapsed);
        while (flightTimePending + 1e-9 >= FLIGHT_STEP_SEC && appState === 'playing') {
          flightTimePending -= FLIGHT_STEP_SEC;
          flightSnapshot = session.step(FLIGHT_STEP_SEC, readFlightInput());
        }
        sound.setThrust(appState === 'playing' ? session.ship.thrustLevel : 0);
        if (flightSnapshot) scene.syncSession(session, dt, flightSnapshot.activePrimaryTarget);
      } else if (appState === 'briefing') {
        scene.syncSession(session, dt);
      }
    } else {
      if (!reducedMotionEnabled()) titleSimTime += dt * 0.65;
      scene.syncSolarSystem(titleSimTime, dt);
    }

    const frozen = isSceneFrozen();
    scene.render(frozen ? 0 : dt);
    if (flightSnapshot && appState === 'playing') {
      hud.update(flightSnapshot, scene.projectToScreen, save.settings.sound, cameraViewMode);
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

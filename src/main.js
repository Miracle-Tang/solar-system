import { getModuleModifiers } from './core/hangarData.js';
import {
  loadSave,
  getLevelRecord,
  getFlightRuleset,
  writeSave,
  resetSave,
  serializeSaveForExport,
  parseImportedSave,
} from './core/save.js';
import { createPlaytestRecorder } from './core/playtest.js';
import { createSoundEngine } from './audio/soundEngine.js';
import { CHAPTERS_BY_ID, LEVELS, getLevelById } from './game/levels.js';
import { createGameSession } from './game/gameSession.js';
import { createHangarPreview } from './render/hangarPreview.js';
import { createSceneManager } from './render/sceneManager.js';
import { createMenus } from './ui/menus.js';
import { createHud } from './ui/hud.js';
import { createCodexAndModals } from './ui/codexModal.js';
import { setOverlayVisible as applyOverlayVisible } from './ui/overlayTransition.js';
import { downloadJsonFile } from './app/download.js';
import { createSessionFeedback } from './app/sessionFeedback.js';
import { createInputController } from './app/inputController.js';
import { createModesController } from './app/modesController.js';

const FLIGHT_STEP_SEC = 0.016;
const MAX_CATCHUP_SEC = FLIGHT_STEP_SEC * 8;

function getNextUnfinishedLevel(save) {
  for (const lv of LEVELS) {
    if (!getLevelRecord(save, lv)?.completed) return lv;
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
    motionEffects: save.settings,
  });

  if (!scene.supported) {
    if (titleScreenEl) titleScreenEl.hidden = true;
    if (webglFallback) webglFallback.hidden = false;
    return;
  }

  scene.setShipSkin(save.hangar?.skin || 'solaris');

  let appState = 'title'; // 'title' | 'map' | 'briefing' | 'playing' | 'paused' | 'result' | 'observatory'
  let currentLevel = LEVELS[0];
  let practicePhase = null;
  let session = null;
  let cameraViewMode = 'chase';
  let pausedByDialog = false;
  let titleSimTime = 0;
  let newlyUnlockedInRun = new Set();
  let lastResultVictory = false;
  let resultEffectsRemaining = 0;
  let lastFlightSnapshot = null;
  let codexFocusedFromTitle = false;

  let rafId = 0;
  let lastFrameTime = 0;
  let firstRenderPending = true;
  let flightTimePending = 0;

  const setOverlayVisible = (el, show) => applyOverlayVisible(el, show, reducedMotionEnabled);

  function getGhostPointsForLevel(level) {
    if (practicePhase !== null || save.settings.showGhost === false || !level?.saveId) return null;
    if (level.flightRuleset && getLevelRecord(save, level)?.ruleset !== getFlightRuleset(level)) return null;
    return save.ghosts?.[level.saveId]?.points || null;
  }

  function syncAtmosphereForState() {
    if (appState === 'observatory') {
      sound.setAtmosphere('observatory');
    } else if (appState === 'briefing' || appState === 'playing' || appState === 'paused') {
      const ch = Number(currentLevel?.chapter) || 1;
      const chapterDef = CHAPTERS_BY_ID.get(ch);
      sound.setAtmosphere(chapterDef?.atmosphere || `chapter${((ch - 1) % 3) + 1}`);
    } else {
      sound.setAtmosphere('title');
    }
  }

  function syncReducedMotion() {
    const enabled = reducedMotionEnabled();
    document.body.classList.toggle('reduced-motion', enabled);
    scene.setReducedMotion(enabled);
    scene.setMotionEffects(save.settings);
    requestFrame();
  }

  motionPreference.addEventListener('change', syncReducedMotion);

  let audioActivated = false;
  function unlockAudioOnGesture() {
    if (audioActivated || !save.settings.sound) return;
    if (sound.activate()) {
      audioActivated = true;
      window.removeEventListener('pointerdown', unlockAudioOnGesture);
      window.removeEventListener('keydown', unlockAudioOnGesture);
    }
  }
  window.addEventListener('pointerdown', unlockAudioOnGesture, { passive: true });
  window.addEventListener('keydown', unlockAudioOnGesture, { passive: true });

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

  let hangarPreview;
  const modals = createCodexAndModals({
    onHangarPreview(skinId, resetPose) {
      hangarPreview ??= createHangarPreview(document.getElementById('hangarPreviewCanvas'));
      return hangarPreview.show(skinId, resetPose);
    },
    onRotateHangarPreview: (yaw, pitch) => hangarPreview?.rotate(yaw, pitch),
    onResetHangarPreview: () => hangarPreview?.reset(),
    onHideHangarPreview: () => hangarPreview?.hide(),
    onTogglePlaytest(enabled) {
      playtest.setEnabled(enabled, session?.elapsedSec ?? 0);
    },
    onExportPlaytest() {
      const report = playtest.report(session?.elapsedSec ?? 0);
      if (!report.attempts.length) return false;
      downloadJsonFile('solaris-playtest.json', report);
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
      } else if (key === 'reducedMotion' || key === 'cameraShake' || key === 'speedLines') {
        syncReducedMotion();
      } else if (key === 'unlockAll') {
        menus.updateSave(save);
      }
    },
    onExportSave() {
      downloadJsonFile('solaris-save-backup.json', serializeSaveForExport(save));
      hud.showToast('航行存档已导出为 JSON');
      return true;
    },
    onImportSave(jsonText) {
      const imported = parseImportedSave(jsonText);
      if (!imported) {
        hud.showToast('存档格式无效，未更改当前进度');
        return false;
      }
      save = writeSave(imported);
      sound.setEnabled(save.settings.sound);
      sound.setVolume(save.settings.volume);
      document.body.classList.toggle('performance-mode', save.settings.quality === 'standard');
      scene.setQuality(save.settings.quality);
      scene.setShipSkin(save.hangar?.skin || 'solaris');
      syncReducedMotion();
      menus.updateSave(save);
      modals.updateCodex(save.unlockedCodex);
      modals.updateHangar(save);
      modals.refreshSettings?.(save.settings, playtest.enabled);
      hud.showToast('航行存档已成功导入');
      return true;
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
        modes.setReturnFocus(bodyId);
        scene.setCameraMode('preview', bodyId);
        requestFrame();
      }
    },
    onClickSfx() {
      sound.playClick();
    },
  });

  const hud = createHud({
    onTouchInput: (code, pointerId, pressed) => inputCtrl.handleTouchInput(code, pointerId, pressed),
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
        canvas.focus({ preventScroll: true });
      }
    },
    onToggleSound() {
      toggleSoundSetting();
      if (appState === 'playing') canvas.focus({ preventScroll: true });
    },
    onOpenCodex() {
      sound.playClick();
      openCodexModal();
    },
    onEnterPhoto() {
      sound.playClick();
      modes.enterPhotoMode();
    },
  });

  const menus = createMenus({
    onStartContinue() {
      openLevelBriefing(getNextUnfinishedLevel(save).id);
    },
    onOpenMap: () => enterMap(),
    onSelectLevel: (levelId) => openLevelBriefing(levelId),
    onPreviewLevel(levelId) {
      if (appState !== 'map' || modes.photoMode) return;
      const lv = getLevelById(levelId);
      if (!lv) return;
      modes.setReturnFocus(lv.focusBodyId);
      if (Number.isFinite(lv.startSimTimeSec)) {
        titleSimTime = lv.startSimTimeSec;
        scene.syncSolarSystem(titleSimTime);
      }
      scene.setCameraMode('preview', lv.focusBodyId);
    },
    onHoverSfx: () => sound.playHover(),
    onLaunchMission: () => launchCurrentMission(),
    onPracticeMission: () => launchCurrentMission(true),
    onResume: () => resumeMission(),
    onRestart: () => restartMission(),
    onNextLevel: () => goToNextLevel(),
    onReturnTitle: () => enterTitle(),
    onOpenCodex: (focusId) => openCodexModal(focusId),
    onOpenSettings: () => openSettingsModal(),
    onOpenHelp: () => openHelpModal(),
    onOpenHangar: () => openHangarModal(),
    onOpenObservatory: () => modes.enterObservatory('saturn'),
    onEnterPhoto: () => modes.enterPhotoMode(),
    onClickSfx: () => sound.playClick(),
  });

  const inputCtrl = createInputController({
    sound,
    hud,
    modals,
    getState: () => {
      const idx = LEVELS.findIndex((l) => l.id === currentLevel?.id);
      const canAdvanceNext =
        lastResultVictory && !session?.practice && idx >= 0 && idx < LEVELS.length - 1;
      return {
        appState,
        pausedByDialog,
        photoMode: modes.photoMode,
        obsFreePilot: modes.obsFreePilot,
        canAdvanceNext,
      };
    },
    onClearPendingTime: () => { flightTimePending = 0; },
    actions: {
      enterPhotoMode: () => modes.enterPhotoMode(),
      exitPhotoMode: () => modes.exitPhotoMode(),
      enterTitle: () => enterTitle(),
      enterMap: () => enterMap(),
      launchCurrentMission: () => launchCurrentMission(),
      restartMission: () => restartMission(),
      goToNextLevel: () => goToNextLevel(),
      resumeMission: () => resumeMission(),
      enterPause: () => enterPause(),
      openCodexModal: () => openCodexModal(),
      toggleSoundSetting: () => toggleSoundSetting(),
      toggleCameraView: () => toggleCameraView(),
    },
  });

  const feedback = createSessionFeedback({
    canvas,
    sound,
    scene,
    hud,
    menus,
    modals,
    playtest,
    reducedMotionEnabled,
    clearFlightInput: () => inputCtrl.clearFlightInput(),
    syncAtmosphereForState,
    getContext: () => ({ session, currentLevel, save, newlyUnlockedInRun }),
    onVictoryResult(effectDur) {
      resultEffectsRemaining = effectDur;
      lastResultVictory = true;
      appState = 'result';
    },
    onFailedResult() {
      lastResultVictory = false;
      appState = 'result';
    },
  });

  const modes = createModesController({
    canvas,
    sound,
    scene,
    hud,
    menus,
    modals,
    setOverlayVisible,
    reducedMotionEnabled,
    clearFlightInput: () => inputCtrl.clearFlightInput(),
    clearSession: () => clearSession(),
    syncAtmosphereForState,
    handleSessionEvent: feedback.handleSessionEvent,
    requestFrame,
    startLoop,
    enterTitle: () => enterTitle(),
    getAppContext: () => ({ appState, session, cameraViewMode, currentLevel, titleSimTime, save }),
    setAppContext(patch) {
      if ('pausedByDialog' in patch) pausedByDialog = patch.pausedByDialog;
      if ('appState' in patch) appState = patch.appState;
      if ('session' in patch) session = patch.session;
    },
  });

  menus.updateSave(save);
  modals.updateCodex(save.unlockedCodex);
  menus.showScreen('title');
  hud.setVisible(false);
  scene.setCameraMode('title');
  syncAtmosphereForState();

  for (const id of ['codexDialog', 'settingsDialog', 'helpDialog', 'hangarDialog']) {
    const dlg = document.getElementById(id);
    dlg?.addEventListener('close', () => {
      if (id === 'codexDialog' && codexFocusedFromTitle) {
        codexFocusedFromTitle = false;
        if (appState === 'title' && !modes.photoMode && !session) {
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

  function clearSession() {
    playtest.finish('left-mission', session?.elapsedSec ?? 0);
    resultEffectsRemaining = 0;
    lastFlightSnapshot = null;
    sound.setThrust(0);
    inputCtrl.clearFlightInput();
    hud.clearToast();
    if (session) {
      session = null;
      scene.disposeSession();
    }
    hud.setVisible(false);
  }

  function enterTitle() {
    modes.leaveSpecialModes();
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
    const preferredLevel = (appState === 'briefing' || appState === 'paused')
      ? currentLevel
      : getNextUnfinishedLevel(save);
    modes.leaveSpecialModes();
    codexFocusedFromTitle = false;
    pausedByDialog = false;
    clearSession();
    appState = 'map';
    menus.updateSave(save);
    menus.enterMap(preferredLevel || getNextUnfinishedLevel(save));
    syncAtmosphereForState();
    startLoop();
  }

  function goToNextLevel() {
    const idx = LEVELS.findIndex((l) => l.id === currentLevel?.id);
    if (idx >= 0 && idx + 1 < LEVELS.length) openLevelBriefing(LEVELS[idx + 1].id);
    else enterMap();
  }

  function openLevelBriefing(levelId) {
    modes.leaveSpecialModes();
    codexFocusedFromTitle = false;
    playtest.finish('left-mission', session?.elapsedSec ?? 0);
    const level = getLevelById(levelId) || LEVELS[0];
    currentLevel = level;
    practicePhase = null;
    pausedByDialog = false;
    resultEffectsRemaining = 0;
    lastFlightSnapshot = null;
    newlyUnlockedInRun = new Set();
    inputCtrl.clearFlightInput();
    hud.clearToast();
    sound.setThrust(0);

    scene.disposeSession();
    session = createGameSession(level, {
      onEvent: feedback.handleSessionEvent,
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

  function launchCurrentMission(practice = false) {
    if (!session || appState !== 'briefing') return;
    if (practice) {
      const phase = currentLevel.phases.findIndex((item) => item.practiceSpawn);
      if (phase === -1) return;
      practicePhase = phase;
      scene.disposeSession();
      session = createGameSession(currentLevel, {
        onEvent: feedback.handleSessionEvent,
        modifiers: getModuleModifiers(save.hangar?.module),
        practicePhase,
      });
    }
    unlockAudioOnGesture();
    inputCtrl.clearFlightInput();
    feedback.resetThrottle();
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
    inputCtrl.clearFlightInput();
    sound.setThrust(0);
    session.pause();
    appState = 'paused';
    hud.setVisible(false);
    menus.showScreen('pause');
  }

  function resumeMission() {
    if (appState !== 'paused' || !session) return;
    pausedByDialog = false;
    inputCtrl.clearFlightInput();
    session.resume();
    appState = 'playing';
    menus.showScreen('none');
    hud.setVisible(true);
    canvas.focus({ preventScroll: true });
    startLoop();
  }

  function restartMission() {
    if (!currentLevel) return;
    if (modes.photoMode) modes.exitPhotoMode(true);
    playtest.finish('restart', session?.elapsedSec ?? 0);
    pausedByDialog = false;
    resultEffectsRemaining = 0;
    newlyUnlockedInRun = new Set();
    inputCtrl.clearFlightInput();
    hud.clearToast();
    sound.setThrust(0);
    feedback.resetThrottle();

    scene.disposeSession();
    session = createGameSession(currentLevel, {
      onEvent: feedback.handleSessionEvent,
      modifiers: getModuleModifiers(save.hangar?.module),
      practicePhase,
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
      inputCtrl.clearFlightInput();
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

  let resizeRafId = 0;
  window.addEventListener('resize', () => {
    if (resizeRafId) return;
    resizeRafId = requestAnimationFrame(() => {
      resizeRafId = 0;
      scene.resize();
      if (modes.photoMode) modes.syncPhotoFrame();
      requestFrame();
    });
  });

  function isSceneFrozen() {
    if (modes.photoMode) return false;
    return appState === 'paused' || (appState === 'result' && resultEffectsRemaining <= 0) || pausedByDialog;
  }

  function tick(now) {
    rafId = 0;
    if (document.hidden) return;

    const elapsed = lastFrameTime ? Math.max(0, (now - lastFrameTime) / 1000) : FLIGHT_STEP_SEC;
    const dt = Math.min(0.05, elapsed);
    if (lastFrameTime && !modes.photoMode && !modals.isOpen() && !isSceneFrozen()) {
      scene.adaptResolution(elapsed);
    }
    lastFrameTime = now;

    let hudTickSnapshot = null;
    if (modes.photoMode) {
      const pDt = dt * modes.photoTimeScale;
      if (session) {
        if (modes.photoTimeScale > 0) modes.photoSimOffset += pDt * 0.65;
        const photoGhost = session.isFreeRoam ? null : getGhostPointsForLevel(currentLevel);
        scene.syncSession(session, pDt, null, photoGhost, 1, modes.photoSimOffset);
      } else {
        titleSimTime += pDt * 0.65;
        scene.syncSolarSystem(titleSimTime, pDt);
      }
    } else if (appState === 'observatory') {
      if (modes.obsFreePilot && session) {
        flightTimePending = Math.min(MAX_CATCHUP_SEC, flightTimePending + elapsed);
        while (flightTimePending + 1e-9 >= FLIGHT_STEP_SEC) {
          flightTimePending -= FLIGHT_STEP_SEC;
          session.step(FLIGHT_STEP_SEC, inputCtrl.readFlightInput(), modes.obsTimeScale, { skipSnapshot: true });
        }
        sound.setThrust(session.ship.thrustLevel);
        const alpha = reducedMotionEnabled() ? 1 : Math.min(1, Math.max(0, flightTimePending / FLIGHT_STEP_SEC));
        const rState = session.getRenderState ? session.getRenderState(alpha) : session;
        titleSimTime = rState.simTimeSec;
        scene.syncSession(session, dt, null, null, alpha);
      } else {
        titleSimTime += dt * modes.obsTimeScale;
        scene.syncSolarSystem(titleSimTime, dt);
      }
    } else if (session) {
      if (appState === 'playing' && !pausedByDialog) {
        flightTimePending = Math.min(MAX_CATCHUP_SEC, flightTimePending + elapsed);
        let stepped = 0;
        while (flightTimePending + 1e-9 >= FLIGHT_STEP_SEC && appState === 'playing') {
          flightTimePending -= FLIGHT_STEP_SEC;
          session.step(FLIGHT_STEP_SEC, inputCtrl.readFlightInput(), 1, { skipSnapshot: true });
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
    scene.render(modes.photoMode ? viewDt * modes.photoTimeScale : viewDt, viewDt);
    if (hudTickSnapshot && appState === 'playing' && !modes.photoMode) {
      hud.update(hudTickSnapshot, scene.projectToScreen, save.settings.sound, cameraViewMode);
    }
    if (playtest.enabled || firstRenderPending) {
      playtest.sampleFrame(now, performance.now(), appState === 'playing' && !pausedByDialog && !modes.photoMode, save.settings.quality);
      firstRenderPending = false;
    }
    if (appState === 'result') resultEffectsRemaining = Math.max(0, resultEffectsRemaining - dt);
    // A still photo only needs a new frame for input, resize or pending texture uploads.
    const still = modes.photoMode && modes.photoTimeScale === 0 && !scene.hasPendingPortrait?.();
    if (!still && !isSceneFrozen()) {
      requestFrame();
    } else {
      lastFrameTime = 0;
    }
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
      inputCtrl.clearFlightInput();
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
    sound.dispose();
    hangarPreview?.dispose();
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

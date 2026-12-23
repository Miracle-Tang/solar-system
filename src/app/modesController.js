import { BODIES_BY_ID } from '../core/codexData.js';
import { getModuleModifiers } from '../core/hangarData.js';
import { EX_LEVEL } from '../game/levels.js';
import { createGameSession } from '../game/gameSession.js';
import { getWallpaperFrame } from '../render/sceneManager.js';
import { createPhotoOverlay } from '../ui/photoOverlay.js';
import { createObservatoryOverlay } from '../ui/observatoryOverlay.js';
import { downloadDataUrl } from './download.js';

/**
 * Manages Wallpaper Photo Mode and Observatory Free-Roam mode state & overlays.
 */
export function createModesController({
  canvas,
  sound,
  scene,
  hud,
  menus,
  modals,
  setOverlayVisible,
  reducedMotionEnabled,
  clearFlightInput,
  clearSession,
  syncAtmosphereForState,
  handleSessionEvent,
  requestFrame,
  startLoop,
  enterTitle,
  getAppContext,
  setAppContext,
}) {
  let photoMode = false;
  let photoPrevState = 'title';
  let photoPrevFocus = 'earth';
  let photoTimeScale = 0;
  let photoSimOffset = 0;

  let obsBodyId = 'saturn';
  let obsTimeScale = 1;
  let obsFreePilot = false;
  let obsReturnFocus = 'saturn';

  const photoOverlay = createPhotoOverlay({
    canvas,
    getWallpaperFrame,
    getExportFrame: scene.getPhotoExportFrame,
    setOverlayVisible,
    isReducedMotion: reducedMotionEnabled,
    onClickSound: () => sound.playClick(),
    onOrbit: (dAz, dEl) => {
      scene.orbitPhoto(dAz, dEl);
      requestFrame();
    },
    onZoom: (delta) => {
      scene.zoomPhoto(delta);
      requestFrame();
    },
    onSetFov: (fov) => {
      scene.setPhotoFov(fov);
      requestFrame();
    },
    onResetView: () => {
      scene.resetPhotoView();
      requestFrame();
    },
    onFramingChange: (aspect, placement, solo) => {
      scene.setPhotoFraming(aspect, placement, solo);
      requestFrame();
    },
    onSpeedChange: (speed) => {
      photoTimeScale = speed;
      startLoop();
    },
    onCapture: (aspect) => {
      sound.playShutter();
      const dataUrl = scene.captureWallpaperDataUrl(aspect);
      if (dataUrl) {
        downloadDataUrl(`solaris-${photoPrevFocus || 'cosmos'}.png`, dataUrl);
        hud.showToast('高清壁纸 PNG 已导出');
      } else {
        hud.showToast('未能导出壁纸，请稍后重试');
      }
    },
    onExit: () => exitPhotoMode(),
    isActive: () => photoMode,
  });

  const observatoryOverlay = createObservatoryOverlay({
    setOverlayVisible,
    isReducedMotion: reducedMotionEnabled,
    onClickSound: () => sound.playClick(),
    onSelectBody: (bodyId) => {
      obsBodyId = bodyId;
      const { session } = getAppContext();
      if (obsFreePilot && session) {
        session.snapToBody(bodyId);
        scene.resetShipEffects?.();
        scene.setCameraMode('chase', bodyId);
        canvas.focus({ preventScroll: true });
      } else {
        scene.setCameraMode('observatory', bodyId);
      }
      updateObservatoryInfo();
      requestFrame();
    },
    onSelectSpeed: (speed) => {
      obsTimeScale = speed;
      updateObservatoryInfo();
      if (obsFreePilot) canvas.focus({ preventScroll: true });
    },
    onToggleFreePilot: () => toggleObservatoryFreePilot(),
    onOpenPhoto: () => enterPhotoMode(),
    onBack: () => enterTitle(),
  });

  function syncPhotoFrame() {
    photoOverlay.syncFrame();
  }

  function updateObservatoryInfo() {
    observatoryOverlay.updateInfo({
      bodyId: obsBodyId,
      timeScale: obsTimeScale,
      freePilot: obsFreePilot,
    });
  }

  function enterPhotoMode() {
    if (photoMode || modals.isOpen()) return;
    const { appState, session } = getAppContext();
    photoPrevState = appState;
    if ((appState === 'playing' || (appState === 'observatory' && obsFreePilot)) && session) {
      session.pause();
      sound.setThrust(0);
      clearFlightInput();
    }
    photoPrevFocus = appState === 'observatory'
      ? obsBodyId
      : session?.level?.focusBodyId || obsReturnFocus || 'earth';
    photoMode = true;
    photoTimeScale = 0;
    photoSimOffset = 0;
    scene.setCameraMode('photo', photoPrevFocus);

    menus.showScreen('none');
    hud.setVisible(false);
    observatoryOverlay.hide();
    photoOverlay.show();
    startLoop();
  }

  function exitPhotoMode(silent = false) {
    if (!photoMode) return;
    photoMode = false;
    photoSimOffset = 0;
    photoOverlay.hide();
    if (silent) return;

    const { session, cameraViewMode, currentLevel } = getAppContext();
    if (photoPrevState === 'observatory') {
      if (obsFreePilot && session) {
        session.resume();
        hud.setTouchControlsVisible?.(true);
        canvas.focus({ preventScroll: true });
      }
      observatoryOverlay.show();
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

  function enterObservatory(bodyId = 'saturn') {
    if (photoMode) exitPhotoMode(true);
    clearSession();
    obsBodyId = BODIES_BY_ID.has(bodyId) ? bodyId : 'saturn';
    obsTimeScale = reducedMotionEnabled() ? 0 : 1;
    obsFreePilot = false;
    setAppContext({ pausedByDialog: false, appState: 'observatory' });
    syncAtmosphereForState();
    menus.showScreen('none');
    hud.setVisible(false);
    observatoryOverlay.show();
    const { titleSimTime } = getAppContext();
    scene.syncSolarSystem(titleSimTime, 0);
    scene.setCameraMode('observatory', obsBodyId);
    updateObservatoryInfo();
    startLoop();
  }

  function toggleObservatoryFreePilot() {
    obsFreePilot = !obsFreePilot;
    clearFlightInput();
    sound.setThrust(0);
    scene.disposeSession();
    const { titleSimTime, save } = getAppContext();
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
      const nextSession = createGameSession(roamTemplate, {
        freeRoam: true,
        onEvent: handleSessionEvent,
        modifiers: getModuleModifiers(save.hangar?.module),
      });
      setAppContext({ session: nextSession });
      nextSession.start();
      nextSession.snapToBody(obsBodyId);
      scene.syncSession(nextSession, 0.016);
      scene.setCameraMode('chase', obsBodyId);
      hud.setTouchControlsVisible?.(true);
      canvas.focus({ preventScroll: true });
    } else {
      setAppContext({ session: null });
      hud.setTouchControlsVisible?.(false);
      scene.setCameraMode('observatory', obsBodyId);
    }
    updateObservatoryInfo();
    requestFrame();
  }

  function leaveSpecialModes() {
    if (photoMode) exitPhotoMode(true);
    observatoryOverlay.hide();
    hud.setTouchControlsVisible?.(false);
    obsFreePilot = false;
  }

  return {
    get photoMode() { return photoMode; },
    get photoTimeScale() { return photoTimeScale; },
    get photoSimOffset() { return photoSimOffset; },
    set photoSimOffset(v) { photoSimOffset = v; },
    get obsTimeScale() { return obsTimeScale; },
    get obsFreePilot() { return obsFreePilot; },
    setReturnFocus(bodyId) { obsReturnFocus = bodyId; },
    syncPhotoFrame,
    enterPhotoMode,
    exitPhotoMode,
    enterObservatory,
    leaveSpecialModes,
  };
}

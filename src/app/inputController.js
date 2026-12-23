const PREVENT_SCROLL_CODES = new Set([
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);

const FLIGHT_CODES = new Set([
  'KeyW', 'KeyS', 'KeyA', 'KeyD', 'ShiftLeft', 'ShiftRight', ...PREVENT_SCROLL_CODES,
]);

function isEditableTarget(target) {
  if (!target) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

/**
 * Unified keyboard & touch flight controller + global shortcut dispatcher per app state.
 */
export function createInputController({
  sound,
  hud,
  modals,
  getState,
  onClearPendingTime,
  actions,
}) {
  const keysDown = new Set();
  const touchKeys = new Map();
  let scanPressed = false;
  let dashPressed = false;

  function queueFlightPress(code) {
    if (code === 'Space') scanPressed = true;
    if (code === 'ShiftLeft' || code === 'ShiftRight') dashPressed = true;
  }

  function clearFlightInput() {
    keysDown.clear();
    touchKeys.clear();
    scanPressed = false;
    dashPressed = false;
    onClearPendingTime?.();
    hud.clearTouchControls();
  }

  function handleTouchInput(code, pointerId, pressed) {
    const { appState, pausedByDialog, obsFreePilot } = getState();
    if (!pressed) {
      touchKeys.delete(pointerId);
    } else if ((appState === 'playing' || (appState === 'observatory' && obsFreePilot)) && !pausedByDialog) {
      touchKeys.set(pointerId, code);
      queueFlightPress(code);
    }
  }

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

  window.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    const code = e.code;
    const { appState, photoMode, obsFreePilot, canAdvanceNext } = getState();
    const activatesButton =
      (code === 'Space' || code === 'Enter') && e.target?.closest?.('button, a[href], [role="button"]');

    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    const isSelectEscape = e.target?.tagName === 'SELECT' && code === 'Escape';
    if (isSelectEscape) return;
    if (isEditableTarget(e.target) && !(photoMode && (code === 'KeyH' || code === 'Escape'))) return;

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

    if (code === 'KeyM' && !e.repeat) {
      e.preventDefault();
      actions.toggleSoundSetting();
      return;
    }

    if (photoMode) {
      if ((code === 'KeyH' || code === 'Escape') && !e.repeat) {
        e.preventDefault();
        sound.playClick();
        actions.exitPhotoMode();
      }
      return;
    }

    if (code === 'KeyH' && !e.repeat && appState !== 'result') {
      e.preventDefault();
      sound.playClick();
      actions.enterPhotoMode();
      return;
    }

    if (appState === 'observatory') {
      if (code === 'Escape' && !e.repeat) {
        e.preventDefault();
        sound.playClick();
        actions.enterTitle();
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
        actions.launchCurrentMission();
      } else if (code === 'Escape' && !e.repeat) {
        e.preventDefault();
        sound.playClick();
        actions.enterMap();
      }
      return;
    }

    if (appState === 'result') {
      if (code === 'KeyR' && !e.repeat) {
        e.preventDefault();
        sound.playClick();
        actions.restartMission();
      } else if ((code === 'Space' || code === 'Enter') && !e.repeat) {
        if (activatesButton) return;
        e.preventDefault();
        sound.playClick();
        if (canAdvanceNext) actions.goToNextLevel();
        else actions.restartMission();
      } else if (code === 'Escape' && !e.repeat) {
        e.preventDefault();
        sound.playClick();
        actions.enterMap();
      }
      return;
    }

    if (appState === 'map') {
      if (code === 'Escape' && !e.repeat) {
        e.preventDefault();
        sound.playClick();
        actions.enterTitle();
      }
      return;
    }

    if (appState === 'paused') {
      if ((code === 'Escape' || code === 'KeyP') && !e.repeat) {
        e.preventDefault();
        sound.playClick();
        actions.resumeMission();
      } else if (code === 'KeyR' && !e.repeat) {
        e.preventDefault();
        sound.playClick();
        actions.restartMission();
      } else if (code === 'KeyC' && !e.repeat) {
        e.preventDefault();
        sound.playClick();
        actions.openCodexModal();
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
        actions.toggleCameraView();
        return;
      }
      if (code === 'KeyC' && !e.repeat) {
        sound.playClick();
        actions.openCodexModal();
        return;
      }
      if (code === 'KeyR' && !e.repeat) {
        sound.playClick();
        actions.restartMission();
        hud.showToast('快速重开本关');
        return;
      }
      if ((code === 'KeyP' || code === 'Escape') && !e.repeat) {
        sound.playClick();
        actions.enterPause();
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

  return {
    handleTouchInput,
    clearFlightInput,
    readFlightInput,
  };
}

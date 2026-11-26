import { CODEX_BY_ID } from './core/codexData.js';
import {
  loadSave,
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

function getNextUnfinishedLevel(save) {
  for (const lv of LEVELS) {
    if (!save?.levels?.[String(lv.id)]?.completed) {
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
  document.body.classList.toggle('reduced-motion', Boolean(save.settings.reducedMotion));

  const sound = createSoundEngine();
  sound.setEnabled(save.settings.sound);
  sound.setVolume(save.settings.volume);

  const scene = createSceneManager(canvas, {
    quality: save.settings.quality,
    reducedMotion: save.settings.reducedMotion,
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

  const keysDown = new Set();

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
      } else if (key === 'reducedMotion') {
        document.body.classList.toggle('reduced-motion', Boolean(val));
        scene.setReducedMotion(Boolean(val));
      } else if (key === 'unlockAll') {
        menus.updateSave(save);
      }
    },
    onResetSave() {
      save = resetSave();
      document.body.classList.toggle('reduced-motion', Boolean(save.settings.reducedMotion));
      sound.setEnabled(save.settings.sound);
      sound.setVolume(save.settings.volume);
      scene.setQuality(save.settings.quality);
      scene.setReducedMotion(save.settings.reducedMotion);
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

  const hud = createHud({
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
      const next = !save.settings.sound;
      save.settings.sound = next;
      writeSave(save);
      sound.setEnabled(next);
      if (next) {
        sound.activate();
        sound.playClick();
      }
      hud.showToast(next ? '音效已开启' : '音效已静音');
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
    sound.setThrust(0);
    keysDown.clear();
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
  }

  function enterMap() {
    pausedByDialog = false;
    clearSession();
    appState = 'map';
    menus.updateSave(save);
    menus.showScreen('map');
    scene.setCameraMode('title');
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
    if (!session) return;

    if (type === 'phase_start') {
      const label = `PHASE ${(payload.phaseIndex ?? 0) + 1} / ${payload.totalPhases ?? 1}`;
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
    } else if (type === 'boost') {
      sound.playDash();
      scene.emitVfx('boost', payload);
      spawnWorldCallout(payload.x, payload.z, '⚡ 超级加速!', 'gold');
      hud.showToast('✦ 引力弹弓超级加速！');
    } else if (type === 'slingshot') {
      sound.playDash();
      scene.emitVfx('slingshot', payload);
      spawnWorldCallout(payload.x, payload.z, '⚡ 引力弹弓!', 'gold');
      hud.showToast(`⚡ 借助${payload.bodyName || '行星'}引力弹弓加速！`);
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
      hud.showToast(`◆ 解密历史探测器彩蛋：${payload.name || '未知信号'}！`);
    } else if (type === 'victory') {
      sound.setThrust(0);
      sound.playVictory();
      scene.emitVfx('victory', { x: session.ship.x, z: session.ship.z });
      keysDown.clear();
      lastResultVictory = true;

      const res = recordLevelResult(save, currentLevel.id, {
        stars: payload.stars,
        timeSec: payload.elapsedSec,
        score: payload.score,
        probeFound: payload.probeFound,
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
      menus.showResult({ ...payload, level: currentLevel }, unlockedItems);
    } else if (type === 'failed') {
      sound.setThrust(0);
      sound.playFail();
      keysDown.clear();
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
    const level = getLevelById(levelId) || LEVELS[0];
    currentLevel = level;
    pausedByDialog = false;
    newlyUnlockedInRun = new Set();
    keysDown.clear();
    sound.setThrust(0);

    scene.disposeSession();
    session = createGameSession(level, { onEvent: handleSessionEvent });
    scene.syncSession(session, 0.016);
    scene.setCameraMode('briefing', level.focusBodyId);

    appState = 'briefing';
    hud.setVisible(false);
    menus.showBriefing(level, save.levels[String(level.id)] || null);
  }

  function launchCurrentMission() {
    if (!session || appState !== 'briefing') return;
    unlockAudioOnGesture();
    keysDown.clear();
    appState = 'playing';
    menus.showScreen('none');
    hud.setVisible(true);
    session.start();
    scene.syncSession(session, 0.016);
    scene.setCameraMode(cameraViewMode, currentLevel?.focusBodyId);
    hud.update(session.getHudSnapshot(), scene.projectToScreen, save.settings.sound, cameraViewMode);
  }

  function enterPause() {
    if (appState !== 'playing' || !session) return;
    pausedByDialog = false;
    keysDown.clear();
    sound.setThrust(0);
    session.pause();
    appState = 'paused';
    menus.showScreen('pause');
  }

  function resumeMission() {
    if (appState !== 'paused' || !session) return;
    pausedByDialog = false;
    keysDown.clear();
    session.resume();
    appState = 'playing';
    menus.showScreen('none');
  }

  function restartMission() {
    if (!currentLevel) return;
    pausedByDialog = false;
    newlyUnlockedInRun = new Set();
    keysDown.clear();
    sound.setThrust(0);

    scene.disposeSession();
    session = createGameSession(currentLevel, { onEvent: handleSessionEvent });
    appState = 'playing';
    menus.showScreen('none');
    hud.setVisible(true);
    session.start();
    scene.syncSession(session, 0.016);
    scene.setCameraMode(cameraViewMode, currentLevel.focusBodyId);
    hud.update(session.getHudSnapshot(), scene.projectToScreen, save.settings.sound, cameraViewMode);
  }

  function toggleCameraView() {
    cameraViewMode = cameraViewMode === 'chase' ? 'tactical' : 'chase';
    scene.setCameraMode(cameraViewMode, currentLevel?.focusBodyId);
    hud.showToast(cameraViewMode === 'tactical' ? '视角：高空战术俯瞰' : '视角：近距追踪');
  }

  function pauseIfPlayingForDialog() {
    if (appState === 'playing' && session) {
      pausedByDialog = true;
      keysDown.clear();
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
    modals.openSettings(save.settings);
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
    'Tab',
  ]);

  function isEditableTarget(target) {
    if (!target) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
  }

  window.addEventListener('keydown', (e) => {
    const code = e.code;

    if (isEditableTarget(e.target)) return;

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
        // Don't hijack Space/Enter if user specifically focused an unlock chip or another button
        const active = document.activeElement;
        if (active && active.classList?.contains('unlock-chip')) return;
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
      }
      return;
    }

    if (appState === 'playing') {
      if (PREVENT_SCROLL_CODES.has(code)) {
        e.preventDefault();
      }

      if (code === 'Tab' && !e.repeat) {
        sound.playClick();
        toggleCameraView();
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

      keysDown.add(code);
    }
  });

  window.addEventListener('keyup', (e) => {
    keysDown.delete(e.code);
  });

  window.addEventListener('blur', () => {
    keysDown.clear();
    sound.setThrust(0);
  });

  // ---------------- Resize & M4 Thermal Visibility Pause ----------------
  window.addEventListener('resize', () => {
    scene.resize();
  });

  let rafId = 0;
  let lastFrameTime = 0;

  function readFlightInput() {
    return {
      thrust: keysDown.has('KeyW') || keysDown.has('ArrowUp'),
      brake: keysDown.has('KeyS') || keysDown.has('ArrowDown'),
      left: keysDown.has('KeyA') || keysDown.has('ArrowLeft'),
      right: keysDown.has('KeyD') || keysDown.has('ArrowRight'),
      dash: keysDown.has('ShiftLeft') || keysDown.has('ShiftRight'),
      scan: keysDown.has('Space'),
    };
  }

  function tick(now) {
    rafId = 0;
    if (document.hidden) return;

    const dt = lastFrameTime ? Math.min(0.05, Math.max(0, (now - lastFrameTime) / 1000)) : 0.016;
    lastFrameTime = now;

    if (session) {
      if (appState === 'playing' && !pausedByDialog) {
        const snapshot = session.step(dt, readFlightInput());
        sound.setThrust(session.ship?.thrustLevel || 0);
        scene.syncSession(session, dt);
        hud.update(snapshot, scene.projectToScreen, save.settings.sound, cameraViewMode);
      } else if (appState === 'briefing') {
        session.step(dt, {});
        scene.syncSession(session, dt);
      }
    } else {
      titleSimTime += dt * 0.65;
      scene.syncSolarSystem(titleSimTime);
    }

    const renderDt = appState === 'paused' || pausedByDialog ? 0 : dt;
    scene.render(renderDt);

    rafId = requestAnimationFrame(tick);
  }

  function startLoop() {
    if (rafId || document.hidden) return;
    lastFrameTime = 0;
    rafId = requestAnimationFrame(tick);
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
      keysDown.clear();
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

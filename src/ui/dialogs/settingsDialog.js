import { safeOpenDialog } from './dialogBase.js';

export function createSettingsDialog(settingsDialog, callbacks = {}) {
  const setSound = document.getElementById('setSound');
  const setVolume = document.getElementById('setVolume');
  const setVolumeVal = document.getElementById('setVolumeVal');
  const qualityButtons = settingsDialog ? Array.from(settingsDialog.querySelectorAll('[data-quality]')) : [];
  const setReducedMotion = document.getElementById('setReducedMotion');
  const setCameraShake = document.getElementById('setCameraShake');
  const setSpeedLines = document.getElementById('setSpeedLines');
  const setUnlockAll = document.getElementById('setUnlockAll');
  const setShowGhost = document.getElementById('setShowGhost');
  const setPlaytest = document.getElementById('setPlaytest');
  const exportPlaytest = document.getElementById('exportPlaytest');
  const playtestExportStatus = document.getElementById('playtestExportStatus');
  const exportSaveBtn = document.getElementById('exportSaveBtn');
  const importSaveBtn = document.getElementById('importSaveBtn');
  const importSaveInput = document.getElementById('importSaveInput');
  const setResetBtn = document.getElementById('setResetBtn');

  let resetConfirming = false;
  let resetTimer = null;

  const clickSfx = () => callbacks.onClickSfx?.();

  function clearResetConfirm() {
    resetConfirming = false;
    if (resetTimer) {
      clearTimeout(resetTimer);
      resetTimer = null;
    }
    if (setResetBtn) {
      setResetBtn.classList.remove('is-confirming');
      setResetBtn.textContent = '重置存档';
    }
  }

  setSound?.addEventListener('change', () => {
    const enabled = Boolean(setSound.checked);
    if (setVolume) setVolume.disabled = !enabled;
    callbacks.onUpdateSetting?.('sound', enabled);
    clickSfx();
  });

  setVolume?.addEventListener('input', () => {
    const pct = Math.max(0, Math.min(100, Number(setVolume.value) || 0));
    if (setVolumeVal) setVolumeVal.textContent = `${pct}%`;
    callbacks.onUpdateSetting?.('volume', pct / 100);
  });

  qualityButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      clickSfx();
      const q = btn.dataset.quality === 'standard' ? 'standard' : 'high';
      qualityButtons.forEach((b) => {
        const active = b === btn;
        b.classList.toggle('active', active);
        b.setAttribute('aria-checked', String(active));
      });
      callbacks.onUpdateSetting?.('quality', q);
    });
  });

  setReducedMotion?.addEventListener('change', () => {
    clickSfx();
    callbacks.onUpdateSetting?.('reducedMotion', Boolean(setReducedMotion.checked));
  });

  setCameraShake?.addEventListener('change', () => {
    clickSfx();
    callbacks.onUpdateSetting?.('cameraShake', setCameraShake.checked);
  });

  setSpeedLines?.addEventListener('change', () => {
    clickSfx();
    callbacks.onUpdateSetting?.('speedLines', setSpeedLines.checked);
  });

  setUnlockAll?.addEventListener('change', () => {
    clickSfx();
    callbacks.onUpdateSetting?.('unlockAll', Boolean(setUnlockAll.checked));
  });

  setShowGhost?.addEventListener('change', () => {
    clickSfx();
    callbacks.onUpdateSetting?.('showGhost', Boolean(setShowGhost.checked));
  });

  setPlaytest?.addEventListener('change', () => callbacks.onTogglePlaytest?.(setPlaytest.checked));

  exportPlaytest?.addEventListener('click', () => {
    const exported = callbacks.onExportPlaytest?.();
    if (playtestExportStatus) {
      playtestExportStatus.textContent = exported ? '已请求下载。' : '暂无记录，请先开启试玩记录并起飞。';
    }
  });

  exportSaveBtn?.addEventListener('click', () => {
    clickSfx();
    callbacks.onExportSave?.();
  });

  importSaveBtn?.addEventListener('click', () => {
    clickSfx();
    importSaveInput?.click();
  });

  importSaveInput?.addEventListener('change', async () => {
    const file = importSaveInput.files?.[0];
    importSaveInput.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      callbacks.onImportSave?.(text);
    } catch {
      callbacks.onImportSave?.('');
    }
  });

  setResetBtn?.addEventListener('click', () => {
    clickSfx();
    if (!resetConfirming) {
      resetConfirming = true;
      setResetBtn.classList.add('is-confirming');
      setResetBtn.textContent = '再次点击确认重置';
      resetTimer = setTimeout(clearResetConfirm, 4000);
      return;
    }
    clearResetConfirm();
    callbacks.onResetSave?.();
  });

  function sync(settings = {}, playtestEnabled = false) {
    const soundOn = settings.sound !== false;
    if (setSound) setSound.checked = soundOn;
    const volPct = Math.round((Number.isFinite(settings.volume) ? settings.volume : 0.7) * 100);
    if (setVolume) {
      setVolume.value = String(volPct);
      setVolume.disabled = !soundOn;
    }
    if (setVolumeVal) setVolumeVal.textContent = `${volPct}%`;

    const q = settings.quality === 'standard' ? 'standard' : 'high';
    qualityButtons.forEach((b) => {
      const active = b.dataset.quality === q;
      b.classList.toggle('active', active);
      b.setAttribute('aria-checked', String(active));
    });

    if (setReducedMotion) setReducedMotion.checked = Boolean(settings.reducedMotion);
    if (setCameraShake) setCameraShake.checked = settings.cameraShake !== false;
    if (setSpeedLines) setSpeedLines.checked = settings.speedLines !== false;
    if (setUnlockAll) setUnlockAll.checked = Boolean(settings.unlockAll);
    if (setShowGhost) setShowGhost.checked = settings.showGhost !== false;
    if (setPlaytest) setPlaytest.checked = playtestEnabled;
    if (playtestExportStatus) playtestExportStatus.textContent = '数据保存在当前页面内。';
  }

  function open(settings = {}, playtestEnabled = false) {
    clearResetConfirm();
    sync(settings, playtestEnabled);
    safeOpenDialog(settingsDialog);
  }

  return { open, sync, clearResetConfirm };
}

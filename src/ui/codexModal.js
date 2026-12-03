import { safeOpenDialog, safeCloseDialog, wireDialogChrome } from './dialogs/dialogBase.js';
import { createCodexDialog } from './dialogs/codexDialog.js';
import { createSettingsDialog } from './dialogs/settingsDialog.js';
import { createHangarDialog } from './dialogs/hangarDialog.js';

export function createCodexAndModals(callbacks = {}) {
  const codexDialog = document.getElementById('codexDialog');
  const settingsDialog = document.getElementById('settingsDialog');
  const helpDialog = document.getElementById('helpDialog');
  const hangarDialog = document.getElementById('hangarDialog');
  const allDialogs = [codexDialog, settingsDialog, helpDialog, hangarDialog].filter(Boolean);

  const codex = createCodexDialog(codexDialog, callbacks);
  const settings = createSettingsDialog(settingsDialog, callbacks);
  const hangar = createHangarDialog(hangarDialog, callbacks);

  wireDialogChrome(allDialogs, {
    onClickSfx: () => callbacks.onClickSfx?.(),
    onClose: (dialog) => {
      if (dialog === settingsDialog) settings.clearResetConfirm();
      if (dialog === hangarDialog) hangar.close();
    },
  });

  function closeAll() {
    allDialogs.forEach(safeCloseDialog);
  }

  return {
    openCodex(focusId) {
      closeAll();
      codex.open(focusId);
    },
    openSettings(curSettings = {}, playtestEnabled = false) {
      closeAll();
      settings.open(curSettings, playtestEnabled);
    },
    openHelp() {
      closeAll();
      safeOpenDialog(helpDialog);
    },
    openHangar(save) {
      closeAll();
      hangar.open(save);
    },
    updateHangar: hangar.render,
    refreshSettings: settings.sync,
    closeAll,
    updateCodex: codex.update,
    isOpen() {
      return allDialogs.some((d) => d.open);
    },
  };
}

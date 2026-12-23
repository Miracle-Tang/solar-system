import { ALL_CODEX, PROBES } from '../core/codexData.js';
import { LEVELS } from '../game/levels.js';
import { getLevelRecord } from '../core/save.js';
import { setOverlayVisible } from './overlayTransition.js';
import { getStageNumStr, getContinueLevel } from './menus/helpers.js';
import { createStarMapView } from './menus/starMap.js';
import { createMissionScreens } from './menus/missionScreens.js';

export function createMenus(callbacks = {}) {
  const screens = {
    title: document.getElementById('titleScreen'),
    map: document.getElementById('mapScreen'),
    briefing: document.getElementById('briefingScreen'),
    pause: document.getElementById('pauseScreen'),
    result: document.getElementById('resultScreen'),
  };

  // Title elements
  const titleStartBtn = document.getElementById('titleStartBtn');
  const titleStartLabel = document.getElementById('titleStartLabel');
  const titleStartSub = document.getElementById('titleStartSub');
  const titleMapBtn = document.getElementById('titleMapBtn');
  const titleCodexBtn = document.getElementById('titleCodexBtn');
  const titleCodexBadge = document.getElementById('titleCodexBadge');
  const titleHelpBtn = document.getElementById('titleHelpBtn');
  const titleSettingsBtn = document.getElementById('titleSettingsBtn');
  const titleObservatoryBtn = document.getElementById('titleObservatoryBtn');
  const titleHangarBtn = document.getElementById('titleHangarBtn');
  const titleStarCount = document.getElementById('titleStarCount');
  const titleProbeCount = document.getElementById('titleProbeCount');

  // Map chrome buttons
  const mapBackBtn = document.getElementById('mapBackBtn');
  const mapCodexBtn = document.getElementById('mapCodexBtn');
  const mapCodexBadge = document.getElementById('mapCodexBadge');
  const mapHangarBtn = document.getElementById('mapHangarBtn');
  const mapSettingsBtn = document.getElementById('mapSettingsBtn');
  const mapPhotoBtn = document.getElementById('mapPhotoBtn');

  // Briefing / Pause / Result action buttons
  const briefingBackBtn = document.getElementById('briefingBackBtn');
  const briefingPracticeBtn = document.getElementById('briefingPracticeBtn');
  const briefingLaunchBtn = document.getElementById('briefingLaunchBtn');
  const pauseResumeBtn = document.getElementById('pauseResumeBtn');
  const pauseRestartBtn = document.getElementById('pauseRestartBtn');
  const pauseCodexBtn = document.getElementById('pauseCodexBtn');
  const pauseSettingsBtn = document.getElementById('pauseSettingsBtn');
  const pausePhotoBtn = document.getElementById('pausePhotoBtn');
  const pauseHangarBtn = document.getElementById('pauseHangarBtn');
  const pauseMapBtn = document.getElementById('pauseMapBtn');
  const pauseTitleBtn = document.getElementById('pauseTitleBtn');
  const resultMapBtn = document.getElementById('resultMapBtn');
  const resultRestartBtn = document.getElementById('resultRestartBtn');
  const resultNextBtn = document.getElementById('resultNextBtn');

  const starMap = createStarMapView(callbacks);
  const missionScreens = createMissionScreens(callbacks);

  let currentScreen = 'title';
  let currentSave = {
    levels: {},
    unlockedCodex: [],
    settings: { unlockAll: false },
  };

  function bindClick(el, fn) {
    if (!el || typeof fn !== 'function') return;
    el.addEventListener('click', () => {
      callbacks.onClickSfx?.();
      fn();
    });
  }

  bindClick(titleStartBtn, () => callbacks.onStartContinue?.());
  bindClick(titleMapBtn, () => callbacks.onOpenMap?.());
  bindClick(titleCodexBtn, () => callbacks.onOpenCodex?.());
  bindClick(titleHelpBtn, () => callbacks.onOpenHelp?.());
  bindClick(titleSettingsBtn, () => callbacks.onOpenSettings?.());
  bindClick(titleObservatoryBtn, () => callbacks.onOpenObservatory?.());
  bindClick(titleHangarBtn, () => callbacks.onOpenHangar?.());

  bindClick(mapBackBtn, () => callbacks.onReturnTitle?.());
  bindClick(mapCodexBtn, () => callbacks.onOpenCodex?.());
  bindClick(mapHangarBtn, () => callbacks.onOpenHangar?.());
  bindClick(mapSettingsBtn, () => callbacks.onOpenSettings?.());
  bindClick(mapPhotoBtn, () => callbacks.onEnterPhoto?.());

  bindClick(briefingBackBtn, () => callbacks.onOpenMap?.());
  bindClick(briefingLaunchBtn, () => callbacks.onLaunchMission?.());
  bindClick(briefingPracticeBtn, () => callbacks.onPracticeMission?.());

  bindClick(pauseResumeBtn, () => callbacks.onResume?.());
  bindClick(pauseRestartBtn, () => callbacks.onRestart?.());
  bindClick(pauseCodexBtn, () => callbacks.onOpenCodex?.());
  bindClick(pauseSettingsBtn, () => callbacks.onOpenSettings?.());
  bindClick(pausePhotoBtn, () => callbacks.onEnterPhoto?.());
  bindClick(pauseHangarBtn, () => callbacks.onOpenHangar?.());
  bindClick(pauseMapBtn, () => callbacks.onOpenMap?.());
  bindClick(pauseTitleBtn, () => callbacks.onReturnTitle?.());

  bindClick(resultMapBtn, () => callbacks.onOpenMap?.());
  bindClick(resultRestartBtn, () => callbacks.onRestart?.());
  bindClick(resultNextBtn, () => callbacks.onNextLevel?.());

  function attachModalFocusTrap(container) {
    container?.addEventListener('keydown', (event) => {
      if (event.key !== 'Tab') return;
      const buttons = container.querySelectorAll('button:not(:disabled):not([hidden]), a[href]:not([hidden])');
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      if (!first || !last) return;
      if (event.shiftKey ? event.target !== first : event.target !== last) return;
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    });
  }

  attachModalFocusTrap(screens.pause);
  attachModalFocusTrap(screens.result);

  let previousModalFocus = null;

  function showScreen(name) {
    const normalized =
      name === 'paused'
        ? 'pause'
        : name === 'playing' || name === 'hud' || name === 'none' || !name
          ? 'none'
          : name;

    const wasModal = currentScreen === 'pause' || currentScreen === 'result';
    const isModal = normalized === 'pause' || normalized === 'result';
    if (!wasModal && isModal) {
      previousModalFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }

    currentScreen = normalized;
    const reduced =
      document.body.classList.contains('reduced-motion') ||
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);

    for (const [key, el] of Object.entries(screens)) {
      setOverlayVisible(el, key === normalized, () => reduced || normalized === 'none');
    }

    starMap.onScreenChange(normalized);

    if (normalized === 'briefing' && briefingLaunchBtn) {
      briefingLaunchBtn.focus({ preventScroll: true });
    } else if (normalized === 'pause' && pauseResumeBtn) {
      pauseResumeBtn.focus({ preventScroll: true });
    } else if (normalized === 'result') {
      const targetBtn = !resultNextBtn?.hidden ? resultNextBtn : resultRestartBtn;
      targetBtn?.focus({ preventScroll: true });
    } else if (wasModal && !isModal && previousModalFocus) {
      if (previousModalFocus.isConnected && !previousModalFocus.closest('[hidden]')) {
        previousModalFocus.focus({ preventScroll: true });
      }
      previousModalFocus = null;
    }
  }

  function updateSave(save) {
    currentSave = save || currentSave;
    const unlockedIds = new Set(currentSave.unlockedCodex || []);

    let totalStars = 0;
    let totalProbes = 0;
    let completedCount = 0;

    for (const lv of LEVELS) {
      const rec = getLevelRecord(currentSave, lv);
      if (rec?.completed) completedCount += 1;
      totalStars += Math.max(0, Math.min(3, Number(rec?.stars) || 0));
      if (unlockedIds.has(lv.hiddenProbeId)) totalProbes += 1;
    }

    const maxStars = LEVELS.length * 3;
    const totalCodex = ALL_CODEX.length;
    const unlockedCodexCount = ALL_CODEX.filter((item) => unlockedIds.has(item.id)).length;
    const totalProbesMax = PROBES.length || LEVELS.length;

    const codexRatio = `${unlockedCodexCount}/${totalCodex}`;
    if (titleCodexBadge) titleCodexBadge.textContent = codexRatio;
    if (mapCodexBadge) mapCodexBadge.textContent = codexRatio;
    if (titleStarCount) titleStarCount.textContent = `★ ${totalStars} / ${maxStars}`;
    if (titleProbeCount) titleProbeCount.textContent = `◆ ${totalProbes} / ${totalProbesMax}`;

    const nextInfo = getContinueLevel(currentSave);
    if (titleStartLabel && titleStartSub && nextInfo.level) {
      const numStr = getStageNumStr(nextInfo.level, nextInfo.index);
      const name = nextInfo.level.title || nextInfo.level.name || '';
      if (completedCount === 0) {
        titleStartLabel.textContent = '开始航行';
      } else if (nextInfo.allCleared) {
        titleStartLabel.textContent = '重返终局星域';
      } else {
        titleStartLabel.textContent = '继续航行';
      }
      titleStartSub.textContent = `${numStr} · ${name}`;
    }

    starMap.updateSave(currentSave, { totalStars, maxStars });
  }

  function showBriefing(level) {
    if (!level) return;
    missionScreens.renderBriefing(level, currentSave);
    showScreen('briefing');
  }

  function showResult(result = {}, newlyUnlockedItems = []) {
    missionScreens.renderResult(result, newlyUnlockedItems, currentSave);
    showScreen('result');
  }

  return {
    showScreen,
    updateSave,
    enterMap(preferred) {
      showScreen('map');
      starMap.enter(preferred);
    },
    showBriefing,
    showResult,
    isOverlayOpen() {
      return currentScreen !== 'none';
    },
  };
}

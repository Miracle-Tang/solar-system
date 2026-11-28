import { ALL_CODEX, CODEX_BY_ID, BODIES, PROBES } from '../core/codexData.js';
import { LEVELS, EX_LEVEL, getLevelById } from '../game/levels.js';
import { FLIGHT_RULESET_VERSION, getLevelRecord } from '../core/save.js';
import { formatTime, formatScore, getOrbModifierClass } from '../core/format.js';

const BODY_MAP = new Map(BODIES.map((b) => [b.id, b]));
const CHAPTER_ROMAN = { 1: 'I', 2: 'II', 3: 'III' };
const FLIGHT_FAILURES = {
  heatwave: ['热浪', '等热浪通过，再沿亮边后方穿过。'],
  plume: ['冰泉喷流', '看到预警环时先绕开，等喷流消退后接近。'],
  solar_flare: ['太阳喷发', '看到扇形预警后，先向扇区外侧撤离。'],
  rock: ['漂移碎石', '减速看清碎石方向，从其移动路线后方通过。'],
  asteroid: ['小行星', '提前绕开小行星，留出滑行和制动距离。'],
  ice_shard: ['漂移冰岩', '在进入冰岩密集区前减速，绕开有轮廓的冰岩。'],
  thermal_overload: ['日照过热', '注意水星背日影廊，及时切入阴影降温。'],
  atmosphere: ['天体碰撞', '提前制动，沿天体外缘绕飞。'],
};

function getBodyColors(bodyId, fallbackAccent = '#67e8f9') {
  const body = BODY_MAP.get(bodyId);
  return {
    color: body?.color || fallbackAccent,
    darkColor: body?.darkColor || '#132042',
  };
}

function renderDifficultyStars(difficulty = 1) {
  const count = Math.max(1, Math.min(5, Math.round(Number(difficulty) || 1)));
  return '★'.repeat(count) + '☆'.repeat(5 - count);
}

function getStageNumStr(level, index) {
  if (level?.code) return String(level.code);
  const num = Number(level?.id) || index + 1;
  return String(num).padStart(2, '0');
}

function getLevelChapter(level, index) {
  const ch = Number(level?.chapter);
  if (ch >= 1 && ch <= 3) return ch;
  return Math.min(3, Math.floor(index / 4) + 1);
}

function getLevelRegion(level) {
  return level?.region || level?.stageRegion || level?.subtitle || level?.en || '太阳系星域';
}

function getFocusBodyId(level) {
  return level?.focusBodyId || level?.focusBody || level?.focus || 'earth';
}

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

  // Map elements
  const mapBackBtn = document.getElementById('mapBackBtn');
  const mapCodexBtn = document.getElementById('mapCodexBtn');
  const mapCodexBadge = document.getElementById('mapCodexBadge');
  const mapHangarBtn = document.getElementById('mapHangarBtn');
  const mapSettingsBtn = document.getElementById('mapSettingsBtn');
  const mapStarTotal = document.getElementById('mapStarTotal');
  const mapStarBar = document.getElementById('mapStarBar');
  const mapChapterTabs = document.getElementById('mapChapterTabs');
  const mapPreviewNote = document.getElementById('mapPreviewNote');
  const mapLevelGrid = document.getElementById('mapLevelGrid');
  const mapExCard = document.getElementById('mapExCard');
  const mapExMeta = document.getElementById('mapExMeta');
  const mapShowcaseEyebrow = document.getElementById('mapShowcaseEyebrow');
  const mapShowcaseName = document.getElementById('mapShowcaseName');
  const mapShowcaseDesc = document.getElementById('mapShowcaseDesc');
  const mapPhotoBtn = document.getElementById('mapPhotoBtn');

  // Briefing elements
  const briefingStageNum = document.getElementById('briefingStageNum');
  const briefingRegion = document.getElementById('briefingRegion');
  const briefingDifficulty = document.getElementById('briefingDifficulty');
  const briefingOrb = document.getElementById('briefingOrb');
  const briefingTitle = document.getElementById('briefingTitle');
  const briefingEn = document.getElementById('briefingEn');
  const briefingDesc = document.getElementById('briefingDesc');
  const briefingPhases = document.getElementById('briefingPhases');
  const briefingTipBox = document.getElementById('briefingTipBox');
  const briefingTip = document.getElementById('briefingTip');
  const briefingRecTime = document.getElementById('briefingRecTime');
  const briefingBestRecord = document.getElementById('briefingBestRecord');
  const briefingRelicStatus = document.getElementById('briefingRelicStatus');
  const briefingBackBtn = document.getElementById('briefingBackBtn');
  const briefingLaunchBtn = document.getElementById('briefingLaunchBtn');

  // Pause elements
  const pauseSubtitle = document.getElementById('pauseSubtitle');
  const pauseResumeBtn = document.getElementById('pauseResumeBtn');
  const pauseRestartBtn = document.getElementById('pauseRestartBtn');
  const pauseCodexBtn = document.getElementById('pauseCodexBtn');
  const pauseSettingsBtn = document.getElementById('pauseSettingsBtn');
  const pausePhotoBtn = document.getElementById('pausePhotoBtn');
  const pauseHangarBtn = document.getElementById('pauseHangarBtn');
  const pauseMapBtn = document.getElementById('pauseMapBtn');
  const pauseTitleBtn = document.getElementById('pauseTitleBtn');

  // Result elements
  const resultCard = document.getElementById('resultCard');
  const resultEyebrow = document.getElementById('resultEyebrow');
  const resultTitle = document.getElementById('resultTitle');
  const resultStageSub = document.getElementById('resultStageSub');
  const resultStarsWrap = document.getElementById('resultStars');
  const resultStarHint = document.getElementById('resultStarHint');
  const resultTime = document.getElementById('resultTime');
  const resultRecTime = document.getElementById('resultRecTime');
  const resultScore = document.getElementById('resultScore');
  const resultShieldStatus = document.getElementById('resultShieldStatus');
  const resultStardust = document.getElementById('resultStardust');
  const resultRelicStatus = document.getElementById('resultRelicStatus');
  const resultUnlockStrip = document.getElementById('resultUnlockStrip');
  const resultUnlockChips = document.getElementById('resultUnlockChips');
  const resultMilestone = document.getElementById('resultMilestone');
  const resultMapBtn = document.getElementById('resultMapBtn');
  const resultRestartBtn = document.getElementById('resultRestartBtn');
  const resultNextBtn = document.getElementById('resultNextBtn');
  const resultNextLabel = document.getElementById('resultNextLabel');

  let currentScreen = 'title';
  let activeChapter = 'all';
  let previewedLevelId = null;
  let previewTimer = null;
  let lastHoverSfxLevelId = null;
  const leaveTimers = new Map();
  let currentSave = {
    levels: {},
    unlockedCodex: [],
    settings: { unlockAll: false },
  };

  function clickSfx() {
    callbacks.onClickSfx?.();
  }

  function bindClick(el, fn) {
    if (!el || typeof fn !== 'function') return;
    el.addEventListener('click', () => {
      clickSfx();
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
  bindClick(mapExCard, () => callbacks.onSelectLevel?.(EX_LEVEL.id));
  mapExCard?.addEventListener('pointerenter', () => triggerPreview(EX_LEVEL, mapExCard, true));
  mapExCard?.addEventListener('focus', () => triggerPreview(EX_LEVEL, mapExCard, true));

  bindClick(briefingBackBtn, () => callbacks.onOpenMap?.());
  bindClick(briefingLaunchBtn, () => callbacks.onLaunchMission?.());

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

  // Chapter filter tab clicks
  const chapterTabButtons = mapChapterTabs
    ? Array.from(mapChapterTabs.querySelectorAll('[data-chapter]'))
    : [];

  chapterTabButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      clickSfx();
      activeChapter = btn.dataset.chapter || 'all';
      chapterTabButtons.forEach((b) => {
        const isActive = b === btn;
        b.classList.toggle('active', isActive);
        b.setAttribute('aria-selected', String(isActive));
      });
      renderMapCards(currentSave);
    });
  });

  function syncShowcase(level) {
    if (!level) return;
    if (mapPreviewNote) {
      const numStr = getStageNumStr(level, Math.max(0, LEVELS.indexOf(level)));
      mapPreviewNote.textContent = `3D 预览 · ${numStr} ${level.title || level.name || ''}`;
    }
    const focusBody = BODY_MAP.get(getFocusBodyId(level));
    if (focusBody) {
      if (mapShowcaseEyebrow) mapShowcaseEyebrow.textContent = `${focusBody.en || 'ORBIT'} · LIVE 3D`;
      if (mapShowcaseName) mapShowcaseName.textContent = focusBody.name;
      if (mapShowcaseDesc) {
        mapShowcaseDesc.textContent = [focusBody.dist, focusBody.dia ? `直径 ${focusBody.dia}` : ''].filter(Boolean).join(' · ');
      }
    }
  }

  // Debounced / deduped live 3D planet preview when hovering or focusing stage cards
  function triggerPreview(level, cardEl, playSfx = true) {
    if (!level) return;
    if (playSfx && lastHoverSfxLevelId !== level.id) {
      lastHoverSfxLevelId = level.id;
      callbacks.onHoverSfx?.();
    }

    if (mapLevelGrid && cardEl) {
      mapLevelGrid.querySelectorAll('.stage-card.is-previewing').forEach((el) => {
        if (el !== cardEl) el.classList.remove('is-previewing');
      });
      cardEl.classList.add('is-previewing');
    }

    syncShowcase(level);

    if (previewedLevelId === level.id) return;
    if (previewTimer) clearTimeout(previewTimer);
    previewTimer = setTimeout(() => {
      previewTimer = null;
      previewedLevelId = level.id;
      callbacks.onPreviewLevel?.(level.id);
    }, 65);
  }

  // Keyboard arrow navigation across unlocked Star Map stage cards
  mapLevelGrid?.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    const unlockedCards = Array.from(mapLevelGrid.querySelectorAll('.stage-card:not(:disabled)'));
    if (unlockedCards.length === 0) return;

    const currentIdx = unlockedCards.indexOf(document.activeElement);
    if (currentIdx === -1) return;

    e.preventDefault();

    // Compute live column count from computed grid template
    let cols = 1;
    try {
      const tpl = getComputedStyle(mapLevelGrid).gridTemplateColumns;
      if (tpl) {
        const parts = tpl.trim().split(/\s+/).filter(Boolean);
        if (parts.length >= 1) cols = parts.length;
      }
    } catch {
      cols = window.innerWidth > 1024 ? 4 : window.innerWidth > 740 ? 2 : 1;
    }

    let nextIdx = currentIdx;
    if (e.key === 'ArrowRight') nextIdx = Math.min(unlockedCards.length - 1, currentIdx + 1);
    else if (e.key === 'ArrowLeft') nextIdx = Math.max(0, currentIdx - 1);
    else if (e.key === 'ArrowDown') nextIdx = Math.min(unlockedCards.length - 1, currentIdx + cols);
    else if (e.key === 'ArrowUp') nextIdx = Math.max(0, currentIdx - cols);

    if (nextIdx !== currentIdx) {
      unlockedCards[nextIdx]?.focus();
    }
  });

  function showScreen(name) {
    const normalized =
      name === 'paused'
        ? 'pause'
        : name === 'playing' || name === 'hud' || name === 'none' || !name
          ? 'none'
          : name;

    currentScreen = normalized;
    const reduced =
      document.body.classList.contains('reduced-motion') ||
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);

    for (const [key, el] of Object.entries(screens)) {
      if (!el) continue;
      const shouldShow = key === normalized;
      const pendingLeave = leaveTimers.get(el);
      if (pendingLeave) {
        clearTimeout(pendingLeave);
        leaveTimers.delete(el);
      }

      if (shouldShow) {
        el.classList.remove('is-leaving');
        el.removeAttribute('aria-hidden');
        el.hidden = false;
      } else if (!el.hidden) {
        if (reduced || normalized === 'none') {
          el.classList.remove('is-leaving');
          el.removeAttribute('aria-hidden');
          el.hidden = true;
        } else {
          el.classList.add('is-leaving');
          el.setAttribute('aria-hidden', 'true');
          const timer = setTimeout(() => {
            leaveTimers.delete(el);
            el.classList.remove('is-leaving');
            el.removeAttribute('aria-hidden');
            el.hidden = true;
          }, 150);
          leaveTimers.set(el, timer);
        }
      }
    }

    if (normalized !== 'map') {
      if (previewTimer) {
        clearTimeout(previewTimer);
        previewTimer = null;
      }
      previewedLevelId = null;
      lastHoverSfxLevelId = null;
    } else if (mapPreviewNote && !mapPreviewNote.textContent?.startsWith('3D 预览')) {
      mapPreviewNote.textContent = '悬停或方向键切换 · 实时 3D 星球预览';
    }

    if (normalized === 'briefing' && briefingLaunchBtn) {
      briefingLaunchBtn.focus({ preventScroll: true });
    } else if (normalized === 'pause' && pauseResumeBtn) {
      pauseResumeBtn.focus({ preventScroll: true });
    } else if (normalized === 'result') {
      const targetBtn = !resultNextBtn?.hidden ? resultNextBtn : resultRestartBtn;
      targetBtn?.focus({ preventScroll: true });
    }
  }

  function isLevelUnlocked(level, index, save) {
    if (index === 0 || save?.settings?.unlockAll) return true;
    const rec = getLevelRecord(save, level);
    if (rec?.completed) return true;
    const prevLevel = LEVELS[index - 1];
    if (!prevLevel) return true;
    return Boolean(getLevelRecord(save, prevLevel)?.completed);
  }

  function getContinueLevel(save) {
    for (let i = 0; i < LEVELS.length; i++) {
      const lv = LEVELS[i];
      if (!getLevelRecord(save, lv)?.completed) {
        return { level: lv, index: i, hasProgress: i > 0 };
      }
    }
    const last = LEVELS[LEVELS.length - 1];
    return { level: last, index: LEVELS.length - 1, hasProgress: true, allCleared: true };
  }

  function renderMapCards(save) {
    if (!mapLevelGrid) return;
    mapLevelGrid.innerHTML = '';

    const nextInfo = getContinueLevel(save);
    const unlockedIds = new Set(save.unlockedCodex);

    LEVELS.forEach((level, index) => {
      const chapter = getLevelChapter(level, index);
      if (activeChapter !== 'all' && String(chapter) !== String(activeChapter)) {
        return;
      }

      const rec = getLevelRecord(save, level) || null;
      const unlocked = isLevelUnlocked(level, index, save);
      const isNext = !nextInfo.allCleared && nextInfo.level?.id === level.id;
      const focusId = getFocusBodyId(level);
      const { color, darkColor } = getBodyColors(focusId, level.accentColor || '#67e8f9');
      const orbModCls = getOrbModifierClass(focusId);
      const numStr = getStageNumStr(level, index);

      const card = document.createElement('button');
      card.type = 'button';
      card.className = `stage-card${unlocked ? '' : ' is-locked'}${isNext ? ' is-next' : ''}`;
      card.dataset.levelId = String(level.id);
      card.dataset.chapter = String(chapter);
      card.disabled = !unlocked;
      card.style.setProperty('--stage-accent', level.accentColor || color);
      card.style.setProperty('--stage-accent-soft', `${level.accentColor || color}33`);

      // Card header: stage number + chapter numeral + planet orb
      const head = document.createElement('div');
      head.className = 'stage-card-head';

      const headTags = document.createElement('div');
      headTags.className = 'stage-head-tags';

      const numPill = document.createElement('span');
      numPill.className = 'stage-num-pill num';
      numPill.textContent = `STAGE ${numStr}`;

      const chapPill = document.createElement('span');
      chapPill.className = 'stage-chapter-pill';
      chapPill.textContent = CHAPTER_ROMAN[chapter] || `C${chapter}`;
      chapPill.title = level.chapterName || `第 ${chapter} 章`;

      headTags.append(numPill, chapPill);

      const orb = document.createElement('span');
      orb.className = `stage-orb ${orbModCls}`.trim();
      orb.style.setProperty('--orb-color', color);
      orb.style.setProperty('--orb-dark', darkColor);
      orb.setAttribute('aria-hidden', 'true');

      head.append(headTags, orb);

      // Card body: title + region
      const body = document.createElement('div');
      body.className = 'stage-card-body';

      const h3 = document.createElement('h3');
      h3.textContent = level.title || level.name || `星域 ${numStr}`;

      const region = document.createElement('p');
      region.className = 'stage-card-region';
      region.textContent = getLevelRegion(level);

      body.append(h3, region);

      // Card footer: stars + best time + relic badge or lock
      const footer = document.createElement('div');
      footer.className = 'stage-card-footer';

      if (unlocked) {
        const starsWrap = document.createElement('span');
        starsWrap.className = 'stage-stars';
        const earned = rec?.stars || 0;
        starsWrap.setAttribute('aria-label', `${earned} / 3 星`);
        for (let s = 1; s <= 3; s++) {
          const st = document.createElement('span');
          st.className = s <= earned ? 'star-on' : 'star-off';
          st.textContent = '★';
          starsWrap.appendChild(st);
        }

        const metaRight = document.createElement('span');
        metaRight.className = 'stage-meta-right';

        const timeSpan = document.createElement('span');
        timeSpan.className = 'num';
        timeSpan.textContent =
          rec?.bestTimeSec != null ? formatTime(rec.bestTimeSec) : formatTime(level.recommendedTimeSec);
        timeSpan.title = rec?.bestTimeSec == null ? '航行目标' :
          rec.ruleset === FLIGHT_RULESET_VERSION ? '本版最佳用时' : '旧版最佳用时';

        const foundProbe = unlockedIds.has(level.hiddenProbeId);
        const relic = document.createElement('span');
        relic.className = `relic-badge${foundProbe ? ' is-found' : ''}`;
        relic.textContent = '◆';
        relic.title = foundProbe ? '已扫描隐藏历史探测器彩蛋' : '隐藏历史探测器尚未发现';

        metaRight.append(timeSpan, relic);
        footer.append(starsWrap, metaRight);

        card.addEventListener('click', () => {
          clickSfx();
          callbacks.onSelectLevel?.(level.id);
        });
        card.addEventListener('pointerenter', () => triggerPreview(level, card, true));
        card.addEventListener('focus', () => triggerPreview(level, card, true));
      } else {
        const lockPill = document.createElement('span');
        lockPill.className = 'stage-lock-pill';
        lockPill.textContent = `🔒 通关第 ${String(index).padStart(2, '0')} 关解锁`;
        footer.appendChild(lockPill);
      }

      card.append(head, body, footer);
      const item = document.createElement('div');
      item.setAttribute('role', 'listitem');
      item.appendChild(card);
      mapLevelGrid.appendChild(item);
    });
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

    if (mapStarTotal) mapStarTotal.textContent = `★ ${totalStars} / ${maxStars}`;
    if (mapStarBar) {
      const pct = maxStars > 0 ? Math.round((totalStars / maxStars) * 100) : 0;
      mapStarBar.style.width = `${pct}%`;
    }

    // Update chapter tabs with dynamic completion progress
    const chapterLabels = {
      1: 'I · 内太阳系',
      2: 'II · 气态巨星',
      3: 'III · 深空终章',
    };
    const chapterStats = { 1: [0, 0], 2: [0, 0], 3: [0, 0] };
    LEVELS.forEach((lv, idx) => {
      const ch = getLevelChapter(lv, idx);
      if (chapterStats[ch]) {
        chapterStats[ch][1] += 1;
        if (getLevelRecord(currentSave, lv)?.completed) chapterStats[ch][0] += 1;
      }
    });
    for (const btn of chapterTabButtons) {
      const ch = btn.dataset.chapter;
      if (ch === 'all') {
        btn.textContent = `全部 ${LEVELS.length} 关`;
      } else if (chapterStats[ch]) {
        const [done, total] = chapterStats[ch];
        btn.textContent = `${chapterLabels[ch]} (${done}/${total})`;
      }
    }

    // Update Title primary CTA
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

    if (mapExCard) {
      const exUnlocked = completedCount >= LEVELS.length || Boolean(currentSave?.settings?.unlockAll);
      mapExCard.hidden = !exUnlocked;
      if (exUnlocked && mapExMeta) {
        const exRec = getLevelRecord(currentSave, EX_LEVEL);
        if (exRec?.completed) {
          const st = '★'.repeat(exRec.stars || 0) + '☆'.repeat(3 - (exRec.stars || 0));
          mapExMeta.textContent = `${st} ${formatTime(exRec.bestTimeSec)}`;
        } else {
          mapExMeta.textContent = '★ 已解锁 · 待挑战';
        }
      }
    }

    renderMapCards(currentSave);
  }

  function showBriefing(level) {
    if (!level) return;
    const rec = getLevelRecord(currentSave, level);
    const idx = Math.max(0, LEVELS.findIndex((l) => l.id === level.id));
    const numStr = getStageNumStr(level, idx);
    const focusId = getFocusBodyId(level);
    const { color, darkColor } = getBodyColors(focusId, level.accentColor || '#67e8f9');

    if (briefingStageNum) briefingStageNum.textContent = `STAGE ${numStr}`;
    if (briefingRegion) briefingRegion.textContent = getLevelRegion(level);
    if (briefingDifficulty) {
      briefingDifficulty.textContent = renderDifficultyStars(
        level.difficulty || Math.min(5, Math.ceil((idx + 1) / 2.4))
      );
    }

    if (briefingOrb) {
      briefingOrb.className = `briefing-orb ${getOrbModifierClass(focusId)}`.trim();
      briefingOrb.style.setProperty('--orb-color', color);
      briefingOrb.style.setProperty('--orb-dark', darkColor);
    }

    if (briefingTitle) briefingTitle.textContent = level.title || level.name || `星域 ${numStr}`;
    if (briefingEn) briefingEn.textContent = level.en || level.subtitle || '';
    if (briefingDesc) briefingDesc.textContent = level.briefing || level.description || '';

    if (briefingPhases) {
      briefingPhases.innerHTML = '';
      const phases = Array.isArray(level.phases) ? level.phases : [];
      phases.forEach((ph, i) => {
        const li = document.createElement('li');
        const dot = document.createElement('span');
        dot.className = 'phase-index-dot';
        dot.textContent = `P${i + 1}`;

        const textWrap = document.createElement('div');
        const titleEl = document.createElement('strong');
        titleEl.textContent = ph.title || ph.name || `阶段 ${i + 1}`;
        textWrap.appendChild(titleEl);

        const descText = ph.subtitle || ph.description || ph.summary || ph.hint || '';
        if (descText) {
          const span = document.createElement('span');
          span.textContent = descText;
          textWrap.appendChild(span);
        }

        li.append(dot, textWrap);
        briefingPhases.appendChild(li);
      });
    }

    if (briefingTipBox && briefingTip) {
      if (level.tip) {
        briefingTipBox.hidden = false;
        briefingTip.textContent = level.tip;
      } else {
        briefingTipBox.hidden = true;
      }
    }

    if (briefingRecTime) briefingRecTime.textContent = formatTime(level.recommendedTimeSec);

    if (briefingBestRecord) {
      if (rec?.completed) {
        const st = '★'.repeat(rec.stars || 0) + '☆'.repeat(3 - (rec.stars || 0));
        const versionNote = rec.ruleset !== FLIGHT_RULESET_VERSION ? ' · 旧航迹' : '';
        briefingBestRecord.textContent = `${st} ${formatTime(rec.bestTimeSec)}${versionNote}`;
      } else {
        briefingBestRecord.textContent = '尚未通关';
      }
    }

    if (briefingRelicStatus) {
      if (!level.hiddenProbeId) {
        briefingRelicStatus.textContent = '无隐藏信号';
        briefingRelicStatus.style.color = '';
      } else if (currentSave.unlockedCodex.includes(level.hiddenProbeId)) {
        briefingRelicStatus.textContent = '◆ 已解锁';
        briefingRelicStatus.style.color = 'var(--violet)';
      } else {
        briefingRelicStatus.textContent = '未发现';
        briefingRelicStatus.style.color = '';
      }
    }

    if (pauseSubtitle) {
      pauseSubtitle.textContent = `${numStr} · ${level.title || level.name || ''}`;
    }

    showScreen('briefing');
  }

  function showResult(result = {}, newlyUnlockedItems = []) {
    const victory =
      typeof result.victory === 'boolean'
        ? result.victory
        : result.state
          ? result.state === 'victory'
          : (result.stars || 0) > 0;

    const level =
      result.level ||
      (result.levelId != null ? getLevelById(result.levelId) : null) ||
      LEVELS[0];

    const rawIdx = LEVELS.findIndex((l) => l.id === level?.id);
    const idx = Math.max(0, rawIdx);
    const numStr = getStageNumStr(level, idx);
    const stars = victory ? Math.max(1, Math.min(3, Number(result.stars) || 1)) : 0;
    const failure = FLIGHT_FAILURES[result.failureSource?.split(':')[0]];

    if (resultCard) resultCard.classList.toggle('is-failed', !victory);
    if (resultEyebrow) resultEyebrow.textContent = victory ? 'MISSION COMPLETE' : 'HULL SHIELD DEPLETED';
    if (resultTitle) resultTitle.textContent = victory ? '星域测绘完成' : '护盾耗尽 · 紧急返航';
    if (resultStageSub) {
      const phase = !victory && result.failurePhase ? ` · ${result.failurePhase}` : '';
      resultStageSub.textContent = `${numStr} · ${level?.title || level?.name || ''}${phase}`;
    }

    // Animated 3-star reveal cascade
    if (resultStarsWrap) {
      const starEls = resultStarsWrap.querySelectorAll('.result-star');
      starEls.forEach((el, i) => {
        el.classList.remove('is-earned');
        el.style.setProperty('--star-delay', `${120 + i * 170}ms`);
        void el.offsetWidth;
        if (victory && i < stars) {
          el.classList.add('is-earned');
        }
      });
    }

    if (resultStarHint) {
      if (!victory) {
        resultStarHint.textContent = failure
          ? `${failure[0]}击穿了护盾。${failure[1]}`
          : '重飞时留意危险边界，接近障碍前先制动。';
      } else if (stars >= 3) {
        resultStarHint.textContent = `三星 · 完成任务、达到航行目标、${result.mastery?.label || '达成精通'}`;
      } else {
        const goals = [];
        if (!result.efficiency) goals.push(`在 ${formatTime(level?.recommendedTimeSec)} 内完赛`);
        if (result.mastery && !result.mastery.earned) goals.push(result.mastery.label);
        resultStarHint.textContent = goals.length ? `下一颗星 · ${goals.join('／')}` : '继续挑战航行表现';
      }
    }

    const elapsed = result.elapsedSec ?? result.timeSec ?? 0;
    const recTime = result.recommendedTimeSec ?? level?.recommendedTimeSec;
    if (resultTime) resultTime.textContent = formatTime(elapsed, true);
    if (resultRecTime) resultRecTime.textContent = `推荐 ${formatTime(recTime)}`;
    if (resultScore) resultScore.textContent = formatScore(result.score);

    if (resultShieldStatus) {
      const damageTaken = Number(result.damageTaken ?? 0);
      if (!victory) {
        resultShieldStatus.textContent = '护盾归零';
      } else if (damageTaken === 0) {
        resultShieldStatus.textContent = '✦ 护盾无伤完好';
      } else {
        resultShieldStatus.textContent = `受击 ${damageTaken} 次`;
      }
    }

    const dustCol = result.stardustCollected ?? 0;
    const dustTot = result.stardustTotal ?? 0;
    if (resultStardust) resultStardust.textContent = `${dustCol} / ${dustTot}`;
    if (resultRelicStatus) {
      if (!level?.hiddenProbeId) {
        resultRelicStatus.textContent = '无隐藏探测器';
        resultRelicStatus.style.color = '';
      } else {
        resultRelicStatus.textContent = result.probeFound ? '◆ 已发现隐藏探测器' : '隐藏信号未扫描';
        resultRelicStatus.style.color = result.probeFound ? 'var(--violet)' : '';
      }
    }

    // Newly Unlocked Deep-Space Codex chips
    const resolvedItems = (Array.isArray(newlyUnlockedItems) ? newlyUnlockedItems : [])
      .map((entry) => (typeof entry === 'string' ? CODEX_BY_ID.get(entry) : entry))
      .filter(Boolean);

    if (resultUnlockStrip && resultUnlockChips) {
      resultUnlockChips.innerHTML = '';
      if (resolvedItems.length > 0) {
        resultUnlockStrip.hidden = false;
        resolvedItems.forEach((item) => {
          const isProbe = item.category === 'probe';
          const chip = document.createElement('button');
          chip.type = 'button';
          chip.className = `unlock-chip${isProbe ? ' is-probe' : ''}`;

          const dot = document.createElement('span');
          dot.className = 'unlock-chip-dot';
          dot.style.background = item.color || (isProbe ? '#c4b5fd' : '#ffd48a');

          const label = document.createElement('span');
          label.textContent = isProbe ? `彩蛋 · ${item.name}` : item.name;

          const arrow = document.createElement('span');
          arrow.textContent = '↗';
          arrow.style.opacity = '0.7';

          chip.append(dot, label, arrow);
          chip.addEventListener('click', () => {
            clickSfx();
            callbacks.onOpenCodex?.(item.id);
          });
          resultUnlockChips.appendChild(chip);
        });
      } else {
        resultUnlockStrip.hidden = true;
      }
    }

    // Campaign / Codex 100% Milestone celebration
    if (resultMilestone) {
      const unlockedSet = new Set(currentSave?.unlockedCodex || []);
      const totalStars = LEVELS.reduce(
        (acc, lv) => acc + Math.max(lv.id === level?.id ? stars : 0, Number(getLevelRecord(currentSave, lv)?.stars) || 0),
        0
      );
      const allStars = victory && totalStars >= LEVELS.length * 3;
      const allCodex = victory && ALL_CODEX.length > 0 && ALL_CODEX.every((it) => unlockedSet.has(it.id));

      if (allStars && allCodex) {
        resultMilestone.hidden = false;
        resultMilestone.textContent = `★ 传奇领航员达成！全 ${LEVELS.length} 关 ${LEVELS.length * 3} 星 + ${ALL_CODEX.length}/${ALL_CODEX.length} 深空档案 100% 完满收集！`;
      } else if (allCodex) {
        resultMilestone.hidden = false;
        resultMilestone.textContent = `✦ 恭喜！全部 ${ALL_CODEX.length} 项太阳系天体与历史探测器深空档案已 100% 解锁！`;
      } else if (allStars) {
        resultMilestone.hidden = false;
        resultMilestone.textContent = `★ 辉煌成就！全 ${LEVELS.length} 大星域 ${LEVELS.length * 3} 星满星通关！`;
      } else if (victory && result.campaignCompletedNow) {
        resultMilestone.hidden = false;
        resultMilestone.textContent = `✦ 全太阳系 ${LEVELS.length} 大星域征程达成！继续收集隐藏探测器解锁完整图鉴吧`;
      } else {
        resultMilestone.hidden = true;
      }
    }

    // Next level CTA
    if (resultNextBtn) {
      const hasNext = victory && rawIdx >= 0 && rawIdx < LEVELS.length - 1;
      resultNextBtn.hidden = !hasNext;
      if (hasNext) {
        const nextLv = LEVELS[rawIdx + 1];
        const nextText = `下一星域 · ${nextLv.title || nextLv.name} →`;
        if (resultNextLabel) {
          resultNextLabel.textContent = nextText;
        } else {
          resultNextBtn.textContent = nextText;
        }
      }
    }

    showScreen('result');
  }

  function isOverlayOpen() {
    return currentScreen !== 'none';
  }

  return {
    showScreen,
    updateSave,
    syncShowcase,
    showBriefing,
    showResult,
    isOverlayOpen,
  };
}

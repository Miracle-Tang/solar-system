import { ALL_CODEX, CODEX_BY_ID, BODIES, PROBES } from '../core/codexData.js';
import { LEVELS, getLevelById } from '../game/levels.js';

const BODY_MAP = new Map(BODIES.map((b) => [b.id, b]));

function formatTime(sec, withTenths = false) {
  if (!Number.isFinite(sec) || sec < 0) return '--:--';
  const mins = Math.floor(sec / 60);
  const rem = sec - mins * 60;
  const whole = Math.floor(rem);
  const mm = String(mins).padStart(2, '0');
  const ss = String(whole).padStart(2, '0');
  if (!withTenths) return `${mm}:${ss}`;
  const tenths = Math.floor((rem - whole) * 10);
  return `${mm}:${ss}.${tenths}`;
}

function formatScore(score) {
  const n = Math.max(0, Math.round(Number(score) || 0));
  return n.toLocaleString('en-US');
}

function getBodyColors(bodyId, fallbackAccent = '#67e8f9') {
  const body = BODY_MAP.get(bodyId);
  return {
    color: body?.color || fallbackAccent,
    darkColor: body?.darkColor || '#132042',
  };
}

function getRingClass(bodyId) {
  if (bodyId === 'saturn') return 'has-ring';
  if (bodyId === 'uranus') return 'has-tilt-ring';
  return '';
}

function renderDifficultyStars(difficulty = 1) {
  const count = Math.max(1, Math.min(5, Math.round(Number(difficulty) || 1)));
  return '★'.repeat(count) + '☆'.repeat(5 - count);
}

function getStageNumStr(level, index) {
  const num = Number(level?.id) || index + 1;
  return String(num).padStart(2, '0');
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
  const titleStarCount = document.getElementById('titleStarCount');
  const titleProbeCount = document.getElementById('titleProbeCount');

  // Map elements
  const mapBackBtn = document.getElementById('mapBackBtn');
  const mapCodexBtn = document.getElementById('mapCodexBtn');
  const mapCodexBadge = document.getElementById('mapCodexBadge');
  const mapSettingsBtn = document.getElementById('mapSettingsBtn');
  const mapStarTotal = document.getElementById('mapStarTotal');
  const mapStarBar = document.getElementById('mapStarBar');
  const mapLevelGrid = document.getElementById('mapLevelGrid');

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
  const resultMapBtn = document.getElementById('resultMapBtn');
  const resultRestartBtn = document.getElementById('resultRestartBtn');
  const resultNextBtn = document.getElementById('resultNextBtn');

  let currentScreen = 'title';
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

  bindClick(mapBackBtn, () => callbacks.onReturnTitle?.());
  bindClick(mapCodexBtn, () => callbacks.onOpenCodex?.());
  bindClick(mapSettingsBtn, () => callbacks.onOpenSettings?.());

  bindClick(briefingBackBtn, () => callbacks.onOpenMap?.());
  bindClick(briefingLaunchBtn, () => callbacks.onLaunchMission?.());

  bindClick(pauseResumeBtn, () => callbacks.onResume?.());
  bindClick(pauseRestartBtn, () => callbacks.onRestart?.());
  bindClick(pauseCodexBtn, () => callbacks.onOpenCodex?.());
  bindClick(pauseSettingsBtn, () => callbacks.onOpenSettings?.());
  bindClick(pauseMapBtn, () => callbacks.onOpenMap?.());
  bindClick(pauseTitleBtn, () => callbacks.onReturnTitle?.());

  bindClick(resultMapBtn, () => callbacks.onOpenMap?.());
  bindClick(resultRestartBtn, () => callbacks.onRestart?.());
  bindClick(resultNextBtn, () => callbacks.onNextLevel?.());

  function showScreen(name) {
    const normalized =
      name === 'paused'
        ? 'pause'
        : name === 'playing' || name === 'hud' || name === 'none' || !name
          ? 'none'
          : name;

    currentScreen = normalized;
    for (const [key, el] of Object.entries(screens)) {
      if (!el) continue;
      const shouldShow = key === normalized;
      el.hidden = !shouldShow;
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
    const rec = save?.levels?.[String(level.id)];
    if (rec?.completed) return true;
    const prevLevel = LEVELS[index - 1];
    if (!prevLevel) return true;
    return Boolean(save?.levels?.[String(prevLevel.id)]?.completed);
  }

  function getContinueLevel(save) {
    for (let i = 0; i < LEVELS.length; i++) {
      const lv = LEVELS[i];
      if (!save?.levels?.[String(lv.id)]?.completed) {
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

    LEVELS.forEach((level, index) => {
      const rec = save?.levels?.[String(level.id)] || null;
      const unlocked = isLevelUnlocked(level, index, save);
      const isNext = !nextInfo.allCleared && nextInfo.level?.id === level.id;
      const focusId = getFocusBodyId(level);
      const { color, darkColor } = getBodyColors(focusId, level.accentColor || '#67e8f9');
      const ringCls = getRingClass(focusId);
      const numStr = getStageNumStr(level, index);

      const card = document.createElement('button');
      card.type = 'button';
      card.className = `stage-card${unlocked ? '' : ' is-locked'}${isNext ? ' is-next' : ''}`;
      card.setAttribute('role', 'listitem');
      card.dataset.levelId = String(level.id);
      card.disabled = !unlocked;
      card.style.setProperty('--stage-accent', level.accentColor || color);
      card.style.setProperty('--stage-accent-soft', `${level.accentColor || color}33`);

      // Card header: stage number + planet orb
      const head = document.createElement('div');
      head.className = 'stage-card-head';

      const numPill = document.createElement('span');
      numPill.className = 'stage-num-pill num';
      numPill.textContent = `STAGE ${numStr}`;

      const orb = document.createElement('span');
      orb.className = `stage-orb ${ringCls}`.trim();
      orb.style.setProperty('--orb-color', color);
      orb.style.setProperty('--orb-dark', darkColor);
      orb.setAttribute('aria-hidden', 'true');

      head.append(numPill, orb);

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
        timeSpan.title = rec?.bestTimeSec != null ? '最佳用时' : '推荐时限';

        const relic = document.createElement('span');
        relic.className = `relic-badge${rec?.probeFound ? ' is-found' : ''}`;
        relic.textContent = '◆';
        relic.title = rec?.probeFound ? '已扫描隐藏历史探测器彩蛋' : '隐藏历史探测器尚未发现';

        metaRight.append(timeSpan, relic);
        footer.append(starsWrap, metaRight);

        card.addEventListener('click', () => {
          clickSfx();
          callbacks.onSelectLevel?.(level.id);
        });
      } else {
        const lockPill = document.createElement('span');
        lockPill.className = 'stage-lock-pill';
        lockPill.textContent = `🔒 通关第 ${String(index).padStart(2, '0')} 关解锁`;
        footer.appendChild(lockPill);
      }

      card.append(head, body, footer);
      mapLevelGrid.appendChild(card);
    });
  }

  function updateSave(save) {
    currentSave = save || currentSave;
    const levelsRec = currentSave.levels || {};
    const unlockedIds = new Set(currentSave.unlockedCodex || []);

    let totalStars = 0;
    let totalProbes = 0;
    let completedCount = 0;

    for (const lv of LEVELS) {
      const rec = levelsRec[String(lv.id)];
      if (rec?.completed) completedCount += 1;
      totalStars += Math.max(0, Math.min(3, Number(rec?.stars) || 0));
      if (rec?.probeFound) totalProbes += 1;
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

    renderMapCards(currentSave);
  }

  function showBriefing(level, levelRecord) {
    if (!level) return;
    const rec = levelRecord || currentSave?.levels?.[String(level.id)] || null;
    const idx = Math.max(0, LEVELS.findIndex((l) => l.id === level.id));
    const numStr = getStageNumStr(level, idx);
    const focusId = getFocusBodyId(level);
    const { color, darkColor } = getBodyColors(focusId, level.accentColor || '#67e8f9');

    if (briefingStageNum) briefingStageNum.textContent = `STAGE ${numStr}`;
    if (briefingRegion) briefingRegion.textContent = getLevelRegion(level);
    if (briefingDifficulty) briefingDifficulty.textContent = renderDifficultyStars(level.difficulty || Math.min(5, Math.ceil((idx + 1) / 1.7)));

    if (briefingOrb) {
      briefingOrb.className = `briefing-orb ${getRingClass(focusId)}`.trim();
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
        briefingBestRecord.textContent = `${st} ${formatTime(rec.bestTimeSec)}`;
      } else {
        briefingBestRecord.textContent = '尚未通关';
      }
    }

    if (briefingRelicStatus) {
      if (rec?.probeFound) {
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

    const idx = Math.max(0, LEVELS.findIndex((l) => l.id === level?.id));
    const numStr = getStageNumStr(level, idx);
    const stars = victory ? Math.max(1, Math.min(3, Number(result.stars) || 1)) : 0;

    if (resultCard) resultCard.classList.toggle('is-failed', !victory);
    if (resultEyebrow) resultEyebrow.textContent = victory ? 'MISSION COMPLETE' : 'HULL SHIELD DEPLETED';
    if (resultTitle) resultTitle.textContent = victory ? '星域测绘完成' : '护盾耗尽 · 紧急返航';
    if (resultStageSub) {
      resultStageSub.textContent = `${numStr} · ${level?.title || level?.name || ''}`;
    }

    // Animated 3-star reveal cascade
    if (resultStarsWrap) {
      const starEls = resultStarsWrap.querySelectorAll('.result-star');
      starEls.forEach((el, i) => {
        el.classList.remove('is-earned');
        el.style.setProperty('--star-delay', `${120 + i * 170}ms`);
        // Force reflow so cascade animation reliably replays on consecutive runs
        void el.offsetWidth;
        if (victory && i < stars) {
          el.classList.add('is-earned');
        }
      });
    }

    if (resultStarHint) {
      if (!victory) {
        resultStarHint.textContent = '小贴士：善用 S 键惯性制动与 Shift 曲速冲刺穿越危险区';
      } else if (stars >= 3) {
        resultStarHint.textContent = '完美领航 · 达成三星卓越评价！';
      } else if (stars === 2) {
        resultStarHint.textContent = '无伤通关，或收集 ≥80% 星尘并扫描隐藏探测器可获三星';
      } else {
        resultStarHint.textContent = `在推荐时限 ${formatTime(level?.recommendedTimeSec)} 内完赛可晋升二星`;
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
      resultRelicStatus.textContent = result.probeFound ? '◆ 已发现隐藏探测器' : '隐藏信号未扫描';
      resultRelicStatus.style.color = result.probeFound ? 'var(--violet)' : '';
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

    // Next level CTA
    if (resultNextBtn) {
      const hasNext = victory && idx >= 0 && idx < LEVELS.length - 1;
      resultNextBtn.hidden = !hasNext;
      if (hasNext) {
        const nextLv = LEVELS[idx + 1];
        resultNextBtn.textContent = `下一星域 · ${nextLv.title || nextLv.name} →`;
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
    showBriefing,
    showResult,
    isOverlayOpen,
  };
}

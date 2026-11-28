import { BODIES_BY_ID } from '../../core/codexData.js';
import { CHAPTERS, CHAPTERS_BY_ID, LEVELS, EX_LEVELS } from '../../game/levels.js';
import { getFlightRuleset, getLevelRecord } from '../../core/save.js';
import { formatTime, getOrbModifierClass } from '../../core/format.js';
import {
  getBodyColors,
  getStageNumStr,
  getLevelChapter,
  getLevelRegion,
  getFocusBodyId,
  getLevelPrerequisites,
  getContinueLevel,
} from './helpers.js';

export function createStarMapView(callbacks = {}) {
  const mapStarTotal = document.getElementById('mapStarTotal');
  const mapStarBar = document.getElementById('mapStarBar');
  const mapChapterTabs = document.getElementById('mapChapterTabs');
  const mapPreviewNote = document.getElementById('mapPreviewNote');
  const mapLevelGrid = document.getElementById('mapLevelGrid');
  const mapShowcaseEyebrow = document.getElementById('mapShowcaseEyebrow');
  const mapShowcaseName = document.getElementById('mapShowcaseName');
  const mapShowcaseDesc = document.getElementById('mapShowcaseDesc');

  let activeChapter = 'all';
  let previewedLevelId = null;
  let previewTimer = null;
  let lastHoverSfxLevelId = null;
  let chapterTabButtons = [];
  let latestSave = { levels: {}, unlockedCodex: [], settings: { unlockAll: false } };

  const clickSfx = () => callbacks.onClickSfx?.();

  function syncShowcase(level) {
    if (!level) return;
    if (mapPreviewNote) {
      const numStr = getStageNumStr(level, Math.max(0, LEVELS.indexOf(level)));
      mapPreviewNote.textContent = `3D 预览 · ${numStr} ${level.title || level.name || ''}`;
    }
    const focusBody = BODIES_BY_ID.get(getFocusBodyId(level));
    if (focusBody) {
      if (mapShowcaseEyebrow) mapShowcaseEyebrow.textContent = `${focusBody.en || 'ORBIT'} · LIVE 3D`;
      if (mapShowcaseName) mapShowcaseName.textContent = focusBody.name;
      if (mapShowcaseDesc) {
        mapShowcaseDesc.textContent = [focusBody.dist, focusBody.dia ? `直径 ${focusBody.dia}` : '']
          .filter(Boolean)
          .join(' · ');
      }
    }
  }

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

  function syncChapterTabs() {
    if (!mapChapterTabs) return;
    const expectedChapters = ['all', ...CHAPTERS.map((c) => String(c.id)), 'ex'];
    const existing = Array.from(mapChapterTabs.querySelectorAll('[data-chapter]'));
    const matches =
      existing.length === expectedChapters.length &&
      existing.every((btn, i) => btn.dataset.chapter === expectedChapters[i]);
    if (!matches) {
      mapChapterTabs.innerHTML = '';
      for (const key of expectedChapters) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `chapter-tab${key === activeChapter ? ' active' : ''}`;
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-selected', String(key === activeChapter));
        btn.dataset.chapter = key;
        mapChapterTabs.appendChild(btn);
      }
    }
    chapterTabButtons = Array.from(mapChapterTabs.querySelectorAll('[data-chapter]'));
    for (const btn of chapterTabButtons) {
      if (btn.dataset.boundTab === '1') continue;
      btn.dataset.boundTab = '1';
      btn.addEventListener('click', () => {
        clickSfx();
        activeChapter = btn.dataset.chapter || 'all';
        chapterTabButtons.forEach((b) => {
          const isActive = b === btn;
          b.classList.toggle('active', isActive);
          b.setAttribute('aria-selected', String(isActive));
        });
        renderCards(latestSave);
        if (activeChapter === 'ex') {
          const card = mapLevelGrid?.querySelector('.stage-card:not(:disabled)');
          if (card) triggerPreview(EX_LEVELS.find((level) => level.id === Number(card.dataset.levelId)), card, false);
          else if (mapPreviewNote) mapPreviewNote.textContent = '完成主线任务后解锁支线';
        }
      });
    }
  }
  syncChapterTabs();

  mapLevelGrid?.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    const unlockedCards = Array.from(mapLevelGrid.querySelectorAll('.stage-card:not(:disabled)'));
    if (unlockedCards.length === 0) return;

    const currentIdx = unlockedCards.indexOf(document.activeElement);
    if (currentIdx === -1) return;

    e.preventDefault();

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

  function renderCards(save) {
    if (!mapLevelGrid) return;
    mapLevelGrid.innerHTML = '';

    const nextInfo = getContinueLevel(save);
    const unlockedIds = new Set(save.unlockedCodex);

    const isExtra = activeChapter === 'ex';
    const visibleLevels = isExtra ? EX_LEVELS : LEVELS;
    visibleLevels.forEach((level, index) => {
      const chapter = getLevelChapter(level, index);
      if (!isExtra && activeChapter !== 'all' && String(chapter) !== activeChapter) {
        return;
      }

      const rec = getLevelRecord(save, level) || null;
      const prerequisites = getLevelPrerequisites(level);
      const unlocked = save.settings.unlockAll || rec?.completed ||
        prerequisites.every((required) => getLevelRecord(save, required)?.completed);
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

      const head = document.createElement('div');
      head.className = 'stage-card-head';

      const headTags = document.createElement('div');
      headTags.className = 'stage-head-tags';

      const numPill = document.createElement('span');
      numPill.className = 'stage-num-pill num';
      numPill.textContent = `STAGE ${isExtra ? level.id : numStr}`;

      const chapPill = document.createElement('span');
      chapPill.className = 'stage-chapter-pill';
      const chapterDef = CHAPTERS_BY_ID.get(chapter);
      chapPill.textContent = isExtra ? 'EX' : chapterDef?.roman || `C${chapter}`;
      chapPill.title = level.chapterName || chapterDef?.name || `第 ${chapter} 章`;

      headTags.append(numPill, chapPill);

      const orb = document.createElement('span');
      orb.className = `stage-orb ${orbModCls}`.trim();
      orb.style.setProperty('--orb-color', color);
      orb.style.setProperty('--orb-dark', darkColor);
      orb.setAttribute('aria-hidden', 'true');

      head.append(headTags, orb);

      const body = document.createElement('div');
      body.className = 'stage-card-body';

      const h3 = document.createElement('h3');
      h3.textContent = level.title || level.name || `星域 ${numStr}`;

      const region = document.createElement('p');
      region.className = 'stage-card-region';
      region.textContent = getLevelRegion(level);

      body.append(h3, region);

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
        timeSpan.title =
          rec?.bestTimeSec == null
            ? '航行目标'
            : rec.ruleset === getFlightRuleset(level)
              ? '本版最佳用时'
              : '旧版最佳用时';

        metaRight.appendChild(timeSpan);
        if (level.hiddenProbeId) {
          const foundProbe = unlockedIds.has(level.hiddenProbeId);
          const relic = document.createElement('span');
          relic.className = `relic-badge${foundProbe ? ' is-found' : ''}`;
          relic.textContent = '◆';
          relic.title = foundProbe ? '已扫描隐藏历史探测器彩蛋' : '隐藏历史探测器尚未发现';
          metaRight.appendChild(relic);
        }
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
        lockPill.textContent = prerequisites.length > 1
          ? '通关主线后解锁'
          : `通关第 ${prerequisites[0].code} 关解锁`;
        footer.appendChild(lockPill);
      }

      card.append(head, body, footer);
      const item = document.createElement('div');
      item.setAttribute('role', 'listitem');
      item.appendChild(card);
      mapLevelGrid.appendChild(item);
    });
  }

  function updateSave(save, { totalStars, maxStars }) {
    latestSave = save;

    if (mapStarTotal) mapStarTotal.textContent = `★ ${totalStars} / ${maxStars}`;
    if (mapStarBar) {
      const pct = maxStars > 0 ? Math.round((totalStars / maxStars) * 100) : 0;
      mapStarBar.style.width = `${pct}%`;
    }

    syncChapterTabs();
    const chapterStats = new Map(CHAPTERS.map((c) => [String(c.id), [0, 0]]));
    LEVELS.forEach((lv, idx) => {
      const key = String(getLevelChapter(lv, idx));
      const stat = chapterStats.get(key);
      if (stat) {
        stat[1] += 1;
        if (getLevelRecord(save, lv)?.completed) stat[0] += 1;
      }
    });
    for (const btn of chapterTabButtons) {
      const ch = btn.dataset.chapter;
      if (ch === 'all') {
        btn.textContent = `主线 ${LEVELS.length} 关`;
      } else if (ch === 'ex') {
        const completed = EX_LEVELS.filter((level) => getLevelRecord(save, level)?.completed).length;
        btn.textContent = `EX · 支线 (${completed}/${EX_LEVELS.length})`;
      } else if (chapterStats.has(ch)) {
        const [done, total] = chapterStats.get(ch);
        const def = CHAPTERS_BY_ID.get(Number(ch));
        const label = def ? `${def.roman} · ${def.shortName || def.name}` : `第 ${ch} 章`;
        btn.textContent = `${label} (${done}/${total})`;
      }
    }

    renderCards(save);
  }

  function onScreenChange(normalized) {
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
  }

  return { syncShowcase, updateSave, onScreenChange };
}

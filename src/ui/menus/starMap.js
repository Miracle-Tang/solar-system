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
  const mapShowcaseName = document.getElementById('mapShowcaseName');
  const mapShowcaseDesc = document.getElementById('mapShowcaseDesc');

  let activeChapter = String(CHAPTERS[0].id);
  let enteredFromTitle = false;
  let previewedLevelId = null;
  let previewTimer = null;
  let latestSave = { levels: {}, unlockedCodex: [], settings: { unlockAll: false } };
  const chapterTabButtons = Array.from(mapChapterTabs?.querySelectorAll('[data-chapter]') || []);

  const clickSfx = () => callbacks.onClickSfx?.();

  function syncShowcase(level) {
    if (!level) return;
    if (mapPreviewNote) {
      const numStr = getStageNumStr(level, Math.max(0, LEVELS.indexOf(level)));
      mapPreviewNote.textContent = `3D 预览 · ${numStr} ${level.title || level.name || ''}`;
    }
    const focusBody = BODIES_BY_ID.get(getFocusBodyId(level));
    if (focusBody) {
      if (mapShowcaseName) mapShowcaseName.textContent = focusBody.name;
      if (mapShowcaseDesc) {
        mapShowcaseDesc.textContent = [focusBody.dist, focusBody.dia ? `直径 ${focusBody.dia}` : '']
          .filter(Boolean)
          .join(' · ');
      }
    }
  }

  function showPreview(level, playSfx = false) {
    clearTimeout(previewTimer);
    previewTimer = null;
    if (!level) return;
    const changed = previewedLevelId !== level.id;
    previewedLevelId = level.id;
    mapLevelGrid?.querySelectorAll('.stage-card.is-previewing').forEach((el) => el.classList.remove('is-previewing'));
    mapLevelGrid?.querySelector(`[data-level-id="${level.id}"]`)?.classList.add('is-previewing');
    syncShowcase(level);
    if (!changed) return;
    if (playSfx) callbacks.onHoverSfx?.();
    callbacks.onPreviewLevel?.(level.id);
  }

  function queuePreview(level) {
    clearTimeout(previewTimer);
    previewTimer = level.id === previewedLevelId ? null : setTimeout(() => showPreview(level, true), 65);
  }

  function getVisibleLevels() {
    if (activeChapter === 'ex') return EX_LEVELS;
    if (activeChapter === 'all') return LEVELS;
    return LEVELS.filter((level) => String(getLevelChapter(level, LEVELS.indexOf(level))) === activeChapter);
  }

  function getInitialPreview(preferred) {
    const visible = getVisibleLevels();
    if (visible.includes(preferred)) return preferred;
    const available = mapLevelGrid?.querySelector('.stage-card:not(:disabled)');
    return visible.find((level) => level.id === Number(available?.dataset.levelId)) || visible[0];
  }

  function syncChapterTabs() {
    for (const button of chapterTabButtons) {
      const selected = button.dataset.chapter === activeChapter;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
    }
  }

  for (const button of chapterTabButtons) {
    button.addEventListener('click', () => {
      clickSfx();
      activeChapter = button.dataset.chapter;
      syncChapterTabs();
      renderCards(latestSave);
      showPreview(getInitialPreview(getContinueLevel(latestSave).level));
    });
  }
  syncChapterTabs();

  mapChapterTabs?.addEventListener('keydown', (e) => {
    const index = chapterTabButtons.indexOf(e.target);
    if (index < 0) return;
    const count = chapterTabButtons.length;
    const next = { ArrowLeft: (index + count - 1) % count, ArrowRight: (index + 1) % count, Home: 0, End: count - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    chapterTabButtons[next].focus();
    chapterTabButtons[next].click();
  });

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
    getVisibleLevels().forEach((level, visibleIndex) => {
      const index = isExtra ? visibleIndex : LEVELS.indexOf(level);
      const chapter = getLevelChapter(level, index);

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
      if (isNext) {
        const nextLabel = document.createElement('span');
        nextLabel.className = 'stage-next-label';
        nextLabel.textContent = '下一关';
        h3.appendChild(nextLabel);
      }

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
        card.addEventListener('pointerenter', (event) => {
          if (event.pointerType === 'mouse' && event.buttons === 0) queuePreview(level);
        });
        card.addEventListener('focus', () => showPreview(level, true));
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

    const focusedId = document.activeElement?.closest('.stage-card')?.dataset.levelId;
    renderCards(save);
    if (previewedLevelId !== null) {
      mapLevelGrid?.querySelector(`[data-level-id="${previewedLevelId}"]`)?.classList.add('is-previewing');
    }
    if (focusedId) mapLevelGrid?.querySelector(`[data-level-id="${focusedId}"]`)?.focus({ preventScroll: true });
  }

  function enter(preferred) {
    if (!enteredFromTitle) {
      activeChapter = EX_LEVELS.includes(preferred) ? 'ex' : String(getLevelChapter(preferred, LEVELS.indexOf(preferred)));
      enteredFromTitle = true;
      syncChapterTabs();
      renderCards(latestSave);
    }
    const level = getInitialPreview(preferred);
    showPreview(level);
    const card = mapLevelGrid?.querySelector(`[data-level-id="${level?.id}"]:not(:disabled)`);
    if (card) card.focus({ preventScroll: true });
    else chapterTabButtons.find((button) => button.dataset.chapter === activeChapter)?.focus({ preventScroll: true });
  }

  function onScreenChange(normalized) {
    if (normalized === 'map') return;
    if (normalized === 'title') enteredFromTitle = false;
    clearTimeout(previewTimer);
    previewTimer = null;
    previewedLevelId = null;
  }

  return { enter, updateSave, onScreenChange };
}

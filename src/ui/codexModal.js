import { ALL_CODEX, CODEX_BY_ID, BODIES, PROBES } from '../core/codexData.js';
import { getOrbModifierClass } from '../core/format.js';
import { HANGAR_SKINS, HANGAR_MODULES } from '../core/hangarData.js';
import { LEVELS } from '../game/levels.js';
import { getLevelRecord } from '../core/save.js';

const CATEGORY_LABELS = {
  star: '恒星',
  planet: '行星',
  dwarf: '矮行星',
  comet: '彗星',
  moon: '卫星',
  probe: '历史探测器彩蛋',
};

const PROBE_SVG = `<svg viewBox="0 0 64 64" width="42" height="42" fill="none" aria-hidden="true">
  <rect x="6" y="25" width="16" height="14" rx="2" stroke="#c4b5fd" stroke-width="1.6" fill="rgba(196,181,253,0.14)"/>
  <rect x="42" y="25" width="16" height="14" rx="2" stroke="#c4b5fd" stroke-width="1.6" fill="rgba(196,181,253,0.14)"/>
  <line x1="22" y1="32" x2="26" y2="32" stroke="#ffd48a" stroke-width="1.8"/>
  <line x1="38" y1="32" x2="42" y2="32" stroke="#ffd48a" stroke-width="1.8"/>
  <polygon points="32,20 39,27 39,37 32,44 25,37 25,27" stroke="#ffd48a" stroke-width="1.6" fill="rgba(255,212,138,0.16)"/>
  <path d="M24 14 Q32 8 40 14" stroke="#67e8f9" stroke-width="1.5" stroke-linecap="round"/>
  <line x1="32" y1="20" x2="32" y2="12" stroke="#67e8f9" stroke-width="1.5"/>
  <circle cx="32" cy="32" r="2.8" fill="#67e8f9"/>
</svg>`;

let supportsDisplayTransition;
function canTransitionDisplay() {
  if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
  if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = 'none';
  supportsDisplayTransition = getComputedStyle(probe).display === 'block';
  probe.remove();
  return supportsDisplayTransition;
}

function supportsTopLayerExit() {
  return Boolean(window.CSS?.supports?.('overlay', 'auto') && canTransitionDisplay());
}

function safeOpenDialog(dialog) {
  if (!dialog) return;
  dialog.removeAttribute('data-closing');
  if (dialog.open) return;
  if (typeof dialog.showModal === 'function') {
    dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
  }
}

function safeCloseDialog(dialog) {
  if (!dialog) return;
  dialog.removeAttribute('data-closing');
  if (!dialog.open) return;
  if (typeof dialog.close === 'function') {
    dialog.close();
  } else {
    dialog.removeAttribute('open');
  }
}

async function closeTopLayer(dialog) {
  if (!dialog || !dialog.open) return;
  if (dialog.hasAttribute('data-closing')) return;
  if (!supportsTopLayerExit() && typeof dialog.getAnimations === 'function') {
    dialog.setAttribute('data-closing', '');
    const animations = dialog.getAnimations({ subtree: false });
    if (animations.length > 0) {
      await Promise.race([
        Promise.allSettled(animations.map((a) => a.finished)),
        new Promise((r) => setTimeout(r, 320)),
      ]);
    }
    if (!dialog.hasAttribute('data-closing')) return;
    dialog.removeAttribute('data-closing');
  }
  safeCloseDialog(dialog);
}

function formatStageCode(num) {
  return String(Math.max(1, Number(num) || 1)).padStart(2, '0');
}

export function createCodexAndModals(callbacks = {}) {
  const codexDialog = document.getElementById('codexDialog');
  const settingsDialog = document.getElementById('settingsDialog');
  const helpDialog = document.getElementById('helpDialog');
  const hangarDialog = document.getElementById('hangarDialog');
  const allDialogs = [codexDialog, settingsDialog, helpDialog, hangarDialog].filter(Boolean);

  // Codex elements
  const codexCompleteBadge = document.getElementById('codexCompleteBadge');
  const codexCountText = document.getElementById('codexCountText');
  const codexProgressBar = document.getElementById('codexProgressBar');
  const codexCountAll = document.getElementById('codexCountAll');
  const codexCountBodies = document.getElementById('codexCountBodies');
  const codexCountProbes = document.getElementById('codexCountProbes');
  const codexTabButtons = codexDialog ? Array.from(codexDialog.querySelectorAll('[data-codex-tab]')) : [];
  const codexGrid = document.getElementById('codexGrid');
  const codexDetail = document.getElementById('codexDetail');

  // Settings elements
  const setSound = document.getElementById('setSound');
  const setVolume = document.getElementById('setVolume');
  const setVolumeVal = document.getElementById('setVolumeVal');
  const qualityButtons = settingsDialog ? Array.from(settingsDialog.querySelectorAll('[data-quality]')) : [];
  const setReducedMotion = document.getElementById('setReducedMotion');
  const setUnlockAll = document.getElementById('setUnlockAll');
  const setShowGhost = document.getElementById('setShowGhost');
  const setPlaytest = document.getElementById('setPlaytest');
  const exportPlaytest = document.getElementById('exportPlaytest');
  const playtestExportStatus = document.getElementById('playtestExportStatus');
  const exportSaveBtn = document.getElementById('exportSaveBtn');
  const importSaveBtn = document.getElementById('importSaveBtn');
  const importSaveInput = document.getElementById('importSaveInput');
  const setResetBtn = document.getElementById('setResetBtn');
  const hangarStatsBadge = document.getElementById('hangarStatsBadge');
  const hangarSkinGrid = document.getElementById('hangarSkinGrid');
  const hangarModuleGrid = document.getElementById('hangarModuleGrid');

  let unlockedSet = new Set();
  let activeTab = 'all';
  let selectedId = null;
  let latestUnlockedId = null;
  let resetConfirming = false;
  let resetTimer = null;

  function clickSfx() {
    callbacks.onClickSfx?.();
  }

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

  // Wire close buttons and backdrop click-outside-to-close on all dialogs
  allDialogs.forEach((dialog) => {
    dialog.querySelectorAll('[data-close-dialog]').forEach((btn) => {
      btn.addEventListener('click', () => {
        clickSfx();
        closeTopLayer(dialog);
      });
    });

    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) {
        clickSfx();
        closeTopLayer(dialog);
      }
    });

    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      closeTopLayer(dialog);
    });

    dialog.addEventListener('close', () => {
      dialog.removeAttribute('data-closing');
      if (dialog === settingsDialog) clearResetConfirm();
    });
  });

  // Keyboard arrow navigation across Codex grid items
  codexGrid?.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    const cards = Array.from(codexGrid.querySelectorAll('.codex-card'));
    if (cards.length === 0) return;

    const currentIdx = cards.indexOf(document.activeElement);
    if (currentIdx === -1) return;

    e.preventDefault();

    let cols = 2;
    try {
      const tpl = getComputedStyle(codexGrid).gridTemplateColumns;
      if (tpl) {
        const parts = tpl.trim().split(/\s+/).filter(Boolean);
        if (parts.length >= 1) cols = parts.length;
      }
    } catch {
      cols = window.innerWidth <= 740 ? 1 : 2;
    }

    let nextIdx = currentIdx;
    if (e.key === 'ArrowRight') nextIdx = Math.min(cards.length - 1, currentIdx + 1);
    else if (e.key === 'ArrowLeft') nextIdx = Math.max(0, currentIdx - 1);
    else if (e.key === 'ArrowDown') nextIdx = Math.min(cards.length - 1, currentIdx + cols);
    else if (e.key === 'ArrowUp') nextIdx = Math.max(0, currentIdx - cols);

    if (nextIdx !== currentIdx) {
      const nextCard = cards[nextIdx];
      nextCard?.focus();
      nextCard?.click();
      nextCard?.scrollIntoView({ block: 'nearest' });
    }
  });

  // Dynamic tab counts (30 total = 18 bodies + 12 probes)
  if (codexCountAll) codexCountAll.textContent = String(ALL_CODEX.length);
  if (codexCountBodies) codexCountBodies.textContent = String(BODIES.length);
  if (codexCountProbes) codexCountProbes.textContent = String(PROBES.length);

  codexTabButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      clickSfx();
      activeTab = btn.dataset.codexTab || 'all';
      codexTabButtons.forEach((b) => {
        const isActive = b === btn;
        b.classList.toggle('active', isActive);
        b.setAttribute('aria-selected', String(isActive));
      });
      renderCodexGrid();
      const filtered = getFilteredItems();
      if (!filtered.some((item) => item.id === selectedId)) {
        selectedId = filtered[0]?.id || null;
      }
      renderCodexDetail();
    });
  });

  function getFilteredItems() {
    if (activeTab === 'body') return BODIES;
    if (activeTab === 'probe') return PROBES;
    return ALL_CODEX;
  }

  function renderCodexProgress() {
    const total = ALL_CODEX.length;
    const unlockedCount = ALL_CODEX.filter((item) => unlockedSet.has(item.id)).length;
    if (codexCountText) codexCountText.textContent = `已解锁 ${unlockedCount} / ${total}`;
    if (codexProgressBar) {
      const pct = total > 0 ? Math.round((unlockedCount / total) * 100) : 0;
      codexProgressBar.style.width = `${pct}%`;
    }
    if (codexCompleteBadge) {
      codexCompleteBadge.hidden = !(total > 0 && unlockedCount >= total);
    }
  }

  function renderCodexGrid() {
    if (!codexGrid) return;
    codexGrid.innerHTML = '';

    const items = getFilteredItems();
    items.forEach((item) => {
      const unlocked = unlockedSet.has(item.id);
      const isProbe = item.category === 'probe';
      const unlockStage = item.unlockLevel ?? item.levelId ?? 1;

      const card = document.createElement('button');
      card.type = 'button';
      card.className = `codex-card${unlocked ? '' : ' is-locked'}${item.id === selectedId ? ' is-selected' : ''}`;
      card.setAttribute('aria-current', String(item.id === selectedId));
      card.dataset.codexId = item.id;

      const top = document.createElement('div');
      top.className = 'codex-card-top';

      const orb = document.createElement('span');
      if (!unlocked) {
        orb.className = 'codex-orb is-silhouette';
        orb.textContent = isProbe ? '◆' : '✦';
      } else if (isProbe) {
        orb.className = 'codex-orb is-probe-badge';
        orb.textContent = '◆';
      } else {
        orb.className = `codex-orb ${getOrbModifierClass(item.id)}`.trim();
        orb.style.setProperty('--orb-color', item.color || '#67e8f9');
        orb.style.setProperty('--orb-dark', item.darkColor || '#111d3a');
      }

      const tag = document.createElement('span');
      tag.className = `codex-tag${!unlocked ? ' is-lock' : isProbe ? ' is-probe' : ''}`;
      tag.textContent = unlocked
        ? CATEGORY_LABELS[item.category] || '档案'
        : `第 ${unlockStage} 关`;

      top.append(orb, tag);

      const title = document.createElement('div');
      title.className = 'codex-card-title';
      title.textContent = unlocked ? item.name : isProbe ? '未知探测器信号' : '未测绘天体';

      const sub = document.createElement('div');
      sub.className = 'codex-card-sub';
      sub.textContent = unlocked ? item.en || '' : `在第 ${unlockStage} 关探索解锁`;

      card.append(top, title, sub);
      card.addEventListener('click', () => {
        clickSfx();
        selectedId = item.id;
        codexGrid.querySelectorAll('.codex-card').forEach((el) => {
          const selected = el.dataset.codexId === selectedId;
          el.classList.toggle('is-selected', selected);
          el.setAttribute('aria-current', String(selected));
        });
        renderCodexDetail();
        if (unlocked && !isProbe) {
          callbacks.onFocusBody3D?.(item.id);
        }
      });

      const listItem = document.createElement('div');
      listItem.setAttribute('role', 'listitem');
      listItem.appendChild(card);
      codexGrid.appendChild(listItem);
    });
  }

  function appendStat(dl, label, value) {
    if (!value || value === '—') return;
    const cell = document.createElement('div');
    cell.className = 'dossier-stat';
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    dd.textContent = String(value);
    cell.append(dt, dd);
    dl.appendChild(cell);
  }

  function renderCodexDetail() {
    if (!codexDetail) return;
    codexDetail.innerHTML = '';

    const item = CODEX_BY_ID.get(selectedId) || getFilteredItems()[0];
    if (!item) return;

    const unlocked = unlockedSet.has(item.id);
    const isProbe = item.category === 'probe';
    const unlockStage = item.unlockLevel ?? item.levelId ?? 1;
    const stageCode = formatStageCode(unlockStage);

    if (!unlocked) {
      const panel = document.createElement('div');
      panel.className = 'dossier-locked-panel';

      const icon = document.createElement('div');
      icon.className = 'dossier-locked-icon';
      icon.textContent = isProbe ? '◆' : '✦';

      const kicker = document.createElement('div');
      kicker.className = 'eyebrow';
      kicker.textContent = isProbe ? 'CLASSIFIED RELIC SIGNAL' : 'UNMAPPED CELESTIAL BODY';

      const h3 = document.createElement('h3');
      h3.textContent = isProbe ? '加密历史探测器残影' : '未测绘深空天体档案';

      const p = document.createElement('p');
      p.textContent = isProbe
        ? `在第 ${stageCode} 关的偏航星域中搜寻紫金色脉冲信号，飞近后按 Space 深空扫描即可解密这枚真实航天史彩蛋。`
        : `完成第 ${stageCode} 关星域测绘任务即可解锁该天体的 NASA JPL 完整物理参数、深空趣闻与探测史。`;

      panel.append(icon, kicker, h3, p);
      codexDetail.appendChild(panel);
      return;
    }

    // Unlocked Dossier Hero
    const hero = document.createElement('div');
    hero.className = 'dossier-hero';

    const visual = document.createElement('div');
    if (isProbe) {
      visual.className = 'dossier-visual is-probe';
      visual.innerHTML = PROBE_SVG;
    } else {
      visual.className = `dossier-visual ${getOrbModifierClass(item.id)}`.trim();
      visual.style.setProperty('--orb-color', item.color || '#67e8f9');
      visual.style.setProperty('--orb-dark', item.darkColor || '#0f1b38');
      visual.style.setProperty('--orb-glow', `${item.color || '#67e8f9'}66`);
    }

    const headInfo = document.createElement('div');
    const kicker = document.createElement('div');
    kicker.className = 'eyebrow';
    kicker.textContent = isProbe
      ? `HISTORICAL PROBE · STAGE ${stageCode} RELIC`
      : `NASA JPL ARCHIVE · STAGE ${stageCode}`;

    const h3 = document.createElement('h3');
    h3.textContent = item.name;

    const en = document.createElement('p');
    en.className = 'en-sub';
    en.textContent = item.en || '';

    const badges = document.createElement('div');
    badges.className = 'dossier-badges';
    const addBadge = (text) => {
      if (!text) return;
      const b = document.createElement('span');
      b.className = 'dossier-badge';
      b.textContent = text;
      badges.appendChild(b);
    };
    addBadge(CATEGORY_LABELS[item.category] || item.type);
    if (isProbe) {
      addBadge(item.agency);
      addBadge(item.year);
    } else {
      addBadge(item.type);
    }

    headInfo.append(kicker, h3, en, badges);
    hero.append(visual, headInfo);
    codexDetail.appendChild(hero);

    // Physical Stats / Probe Specs Table
    const dl = document.createElement('dl');
    dl.className = 'dossier-stats';
    if (isProbe) {
      appendStat(dl, '任务年代', item.year);
      appendStat(dl, '主导航天机构', item.agency);
      appendStat(dl, '彩蛋发现星域', `第 ${stageCode} 关`);
      appendStat(dl, '档案类型', '真实历史探测器');
    } else {
      appendStat(dl, '直径', item.dia);
      appendStat(dl, '公转周期', item.per);
      appendStat(dl, '距日距离 / 轨道', item.dist);
      appendStat(dl, '自转周期', item.spin);
      appendStat(dl, '天体类型', item.type);
      appendStat(dl, '已知卫星', item.mcnt);
    }
    if (dl.children.length > 0) {
      codexDetail.appendChild(dl);
    }

    // Fun Fact Callout
    if (item.fun) {
      const funBox = document.createElement('div');
      funBox.className = 'dossier-fun';
      const h4 = document.createElement('h4');
      h4.textContent = isProbe ? '✦ 彩蛋亮点 · MISSION HIGHLIGHT' : '✦ 深空趣闻 · FUN FACT';
      const p = document.createElement('p');
      p.textContent = item.fun;
      funBox.append(h4, p);
      codexDetail.appendChild(funBox);
    }

    // Exploration History
    if (item.hist) {
      const histSec = document.createElement('section');
      histSec.className = 'dossier-section';
      const h4 = document.createElement('h4');
      h4.textContent = isProbe ? '任务历程 · MISSION HISTORY' : '人类探测史 · EXPLORATION HISTORY';
      const p = document.createElement('p');
      p.textContent = item.hist;
      histSec.append(h4, p);
      codexDetail.appendChild(histSec);
    }

    // Verified NASA / ESA Sources
    if (Array.isArray(item.sources) && item.sources.length > 0) {
      const srcSec = document.createElement('section');
      srcSec.className = 'dossier-section';
      const h4 = document.createElement('h4');
      h4.textContent = '权威参考来源 · REFERENCES';

      const ul = document.createElement('ul');
      ul.className = 'dossier-sources';
      item.sources.forEach((src) => {
        const label = Array.isArray(src) ? src[0] : src?.label || src?.title || String(src);
        const url = Array.isArray(src) ? src[1] : src?.url;
        if (!url) return;
        const li = document.createElement('li');
        const a = document.createElement('a');
        a.href = url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = `↗ ${label}`;
        li.appendChild(a);
        ul.appendChild(li);
      });

      srcSec.append(h4, ul);
      if (item.checkedOn) {
        const note = document.createElement('p');
        note.className = 'dossier-checked';
        note.textContent = `数据核对日期：${item.checkedOn}`;
        srcSec.appendChild(note);
      }
      codexDetail.appendChild(srcSec);
    }
  }

  // Settings control bindings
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
    const enabled = Boolean(setReducedMotion.checked);
    callbacks.onUpdateSetting?.('reducedMotion', enabled);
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
      // ignore file read error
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

  function closeAll() {
    allDialogs.forEach(safeCloseDialog);
  }

  function updateCodex(unlockedIds = []) {
    const entries = Array.from(unlockedIds || []);
    const newlyUnlocked = entries.filter((id) => CODEX_BY_ID.has(id) && !unlockedSet.has(id));
    if (newlyUnlocked.length) latestUnlockedId = newlyUnlocked.at(-1);
    unlockedSet = new Set(entries);
    if (!unlockedSet.has(latestUnlockedId)) latestUnlockedId = null;
    renderCodexProgress();
    if (codexDialog?.open) {
      renderCodexGrid();
      renderCodexDetail();
    }
  }

  function openCodex(focusId) {
    closeAll();
    const preferredId = CODEX_BY_ID.has(focusId) ? focusId : latestUnlockedId;
    if (preferredId) {
      selectedId = preferredId;
      latestUnlockedId = null;
      activeTab = 'all';
      codexTabButtons.forEach((b) => {
        const isAll = b.dataset.codexTab === 'all';
        b.classList.toggle('active', isAll);
        b.setAttribute('aria-selected', String(isAll));
      });
    } else if (!selectedId || !CODEX_BY_ID.has(selectedId)) {
      const firstUnlocked = ALL_CODEX.find((it) => unlockedSet.has(it.id));
      selectedId = firstUnlocked?.id || ALL_CODEX[0]?.id || null;
    }

    renderCodexProgress();
    renderCodexGrid();
    renderCodexDetail();
    safeOpenDialog(codexDialog);

    if (selectedId && codexGrid) {
      const activeCard = codexGrid.querySelector(`[data-codex-id="${CSS.escape(selectedId)}"]`);
      activeCard?.scrollIntoView({ block: 'nearest' });
    }
  }

  function openSettings(settings = {}, playtestEnabled = false) {
    closeAll();
    clearResetConfirm();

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

    const rm = Boolean(settings.reducedMotion);
    if (setReducedMotion) setReducedMotion.checked = rm;

    if (setUnlockAll) setUnlockAll.checked = Boolean(settings.unlockAll);
    if (setShowGhost) setShowGhost.checked = settings.showGhost !== false;
    if (setPlaytest) setPlaytest.checked = playtestEnabled;
    if (playtestExportStatus) playtestExportStatus.textContent = '数据保存在当前页面内。';

    safeOpenDialog(settingsDialog);
  }

  function renderHangar(save) {
    const unlockedIds = new Set(save?.unlockedCodex || []);
    let stars = 0;
    let probes = 0;
    for (const lv of LEVELS) {
      stars += Math.max(0, Math.min(3, Number(getLevelRecord(save, lv)?.stars) || 0));
      if (unlockedIds.has(lv.hiddenProbeId)) probes += 1;
    }
    const unlockAll = Boolean(save?.settings?.unlockAll);
    const stats = { stars, probes };
    const equippedSkin = save?.hangar?.skin || 'solaris';
    const equippedMod = save?.hangar?.module || 'balanced';

    if (hangarStatsBadge) {
      hangarStatsBadge.textContent = `★ ${stars} / ${LEVELS.length * 3} · ◆ ${probes} / ${PROBES.length}`;
    }

    if (hangarSkinGrid) {
      hangarSkinGrid.innerHTML = '';
      for (const skin of HANGAR_SKINS) {
        const unlocked = unlockAll || skin.req(stats);
        const equipped = equippedSkin === skin.id;
        const card = document.createElement('button');
        card.type = 'button';
        card.setAttribute('role', 'radio');
        card.setAttribute('aria-checked', String(equipped));
        card.className = `hangar-card${equipped ? ' is-equipped' : ''}${unlocked ? '' : ' is-locked'}`;
        card.disabled = !unlocked;
        card.dataset.skinId = skin.id;
        const swatch = document.createElement('span');
        swatch.className = 'hangar-swatch';
        swatch.style.background = skin.color;
        const title = document.createElement('strong');
        title.textContent = skin.name;
        const desc = document.createElement('p');
        desc.textContent = skin.desc;
        const state = document.createElement('span');
        state.className = 'hangar-state';
        state.textContent = equipped ? '✓ 已装备' : unlocked ? '点击装备' : `🔒 ${skin.reqLabel}`;
        card.append(swatch, title, desc, state);
        card.addEventListener('click', () => {
          clickSfx();
          callbacks.onSelectSkin?.(skin.id);
        });
        hangarSkinGrid.appendChild(card);
      }
    }

    if (hangarModuleGrid) {
      hangarModuleGrid.innerHTML = '';
      for (const mod of HANGAR_MODULES) {
        const unlocked = unlockAll || mod.req(stats);
        const equipped = equippedMod === mod.id;
        const card = document.createElement('button');
        card.type = 'button';
        card.setAttribute('role', 'radio');
        card.setAttribute('aria-checked', String(equipped));
        card.className = `hangar-card${equipped ? ' is-equipped' : ''}${unlocked ? '' : ' is-locked'}`;
        card.disabled = !unlocked;
        card.dataset.moduleId = mod.id;
        const title = document.createElement('strong');
        title.textContent = mod.name;
        const desc = document.createElement('p');
        desc.textContent = mod.desc;
        const state = document.createElement('span');
        state.className = 'hangar-state';
        state.textContent = equipped ? '✓ 已装配' : unlocked ? '点击装配' : `🔒 ${mod.reqLabel}`;
        card.append(title, desc, state);
        card.addEventListener('click', () => {
          clickSfx();
          callbacks.onSelectModule?.(mod.id);
        });
        hangarModuleGrid.appendChild(card);
      }
    }
  }

  function openHangar(save) {
    closeAll();
    renderHangar(save);
    safeOpenDialog(hangarDialog);
  }

  function openHelp() {
    closeAll();
    safeOpenDialog(helpDialog);
  }

  function isOpen() {
    return allDialogs.some((d) => d.open);
  }

  return {
    openCodex,
    openSettings,
    openHelp,
    openHangar,
    updateHangar: renderHangar,
    closeAll,
    updateCodex,
    isOpen,
  };
}

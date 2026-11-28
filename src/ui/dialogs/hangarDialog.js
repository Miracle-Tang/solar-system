import { PROBES } from '../../core/codexData.js';
import { HANGAR_SKINS, HANGAR_MODULES } from '../../core/hangarData.js';
import { LEVELS } from '../../game/levels.js';
import { getLevelRecord } from '../../core/save.js';
import { safeOpenDialog } from './dialogBase.js';

export function createHangarDialog(hangarDialog, callbacks = {}) {
  const hangarStatsBadge = document.getElementById('hangarStatsBadge');
  const hangarSkinGrid = document.getElementById('hangarSkinGrid');
  const hangarModuleGrid = document.getElementById('hangarModuleGrid');

  const clickSfx = () => callbacks.onClickSfx?.();

  function render(save) {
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

  function open(save) {
    render(save);
    safeOpenDialog(hangarDialog);
  }

  return { render, open };
}

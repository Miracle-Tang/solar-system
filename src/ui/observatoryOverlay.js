import { BODIES, BODIES_BY_ID } from '../core/codexData.js';

/**
 * Solar System Observatory Free-Roam UI controller.
 * Manages body selector strip, orbital speed toggles, and free-pilot mode button.
 */

export function createObservatoryOverlay({
  setOverlayVisible,
  isReducedMotion,
  onClickSound,
  onSelectBody,
  onSelectSpeed,
  onToggleFreePilot,
  onOpenPhoto,
  onBack,
}) {
  const screenEl = document.getElementById('observatoryScreen');
  const backBtn = document.getElementById('obsBackBtn');
  const bodyTitleEl = document.getElementById('obsBodyTitle');
  const bodyMetaEl = document.getElementById('obsBodyMeta');
  const pilotToggleBtn = document.getElementById('obsPilotToggleBtn');
  const photoBtn = document.getElementById('obsPhotoBtn');
  const stripEl = document.getElementById('observatoryBodyStrip');
  const speedButtons = screenEl ? Array.from(screenEl.querySelectorAll('[data-obs-speed]')) : [];
  const filterButtons = screenEl ? Array.from(screenEl.querySelectorAll('[data-obs-filter]')) : [];
  const bodyChips = [];

  if (stripEl && !stripEl.childElementCount) {
    for (const body of BODIES) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'obs-body-chip';
      chip.setAttribute('aria-pressed', 'false');
      chip.dataset.bodyId = body.id;
      chip.textContent = body.name;
      chip.addEventListener('click', () => {
        onClickSound?.();
        onSelectBody?.(body.id);
      });
      const item = document.createElement('span');
      item.setAttribute('role', 'listitem');
      item.appendChild(chip);
      stripEl.appendChild(item);
      bodyChips.push({ body, chip, item });
    }
  }

  for (const button of filterButtons) {
    button.addEventListener('click', () => {
      onClickSound?.();
      const filter = button.dataset.obsFilter;
      for (const candidate of filterButtons) {
        const active = candidate === button;
        candidate.classList.toggle('active', active);
        candidate.setAttribute('aria-pressed', String(active));
      }
      for (const { body, item } of bodyChips) {
        item.hidden = filter !== 'all' && (body.parentId ? 'moon' : 'primary') !== filter;
      }
      stripEl.scrollLeft = 0;
    });
  }

  speedButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      onClickSound?.();
      onSelectSpeed?.(Number(btn.dataset.obsSpeed));
    });
  });

  pilotToggleBtn?.addEventListener('click', () => {
    onClickSound?.();
    onToggleFreePilot?.();
  });

  photoBtn?.addEventListener('click', () => {
    onClickSound?.();
    onOpenPhoto?.();
  });

  backBtn?.addEventListener('click', () => {
    onClickSound?.();
    onBack?.();
  });

  function updateInfo({ bodyId, timeScale, freePilot }) {
    const body = BODIES_BY_ID.get(bodyId) || BODIES[0];
    if (bodyTitleEl && body) {
      bodyTitleEl.textContent = `${body.name} · ${body.en || ''}`;
    }
    if (bodyMetaEl && body) {
      const parts = [body.dist, body.dia ? `直径 ${body.dia}` : '', body.type];
      if (freePilot) {
        const isCoarse = Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);
        parts.push(isCoarse ? '触控虚拟按键飞行与扫描' : 'WASD 飞行 · S 制动 · Shift 曲速 · Space 扫描');
      }
      bodyMetaEl.textContent = parts.filter(Boolean).join(' · ');
    }
    for (const { body: candidate, chip } of bodyChips) {
      const active = candidate.id === bodyId;
      chip.classList.toggle('active', active);
      chip.setAttribute('aria-pressed', String(active));
    }
    if (pilotToggleBtn) {
      pilotToggleBtn.textContent = freePilot ? '切换：行星伴飞视角' : '切换：自由驾驶';
      pilotToggleBtn.setAttribute('aria-pressed', String(Boolean(freePilot)));
    }
    speedButtons.forEach((b) => {
      const active = Number(b.dataset.obsSpeed) === timeScale;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    });
  }

  return {
    show: () => setOverlayVisible(screenEl, true, isReducedMotion),
    hide: () => setOverlayVisible(screenEl, false, isReducedMotion),
    updateInfo,
  };
}

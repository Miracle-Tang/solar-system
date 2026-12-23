/**
 * Photo / Wallpaper Mode UI controller.
 * Manages crop and framing presets, FOV readout, pointer orbit drag,
 * wheel zoom, and mobile two-finger pinch-to-zoom.
 */

export function createPhotoOverlay({
  canvas,
  getWallpaperFrame,
  getExportFrame,
  setOverlayVisible,
  isReducedMotion,
  onClickSound,
  onOrbit,
  onZoom,
  onSetFov,
  onResetView,
  onCapture,
  onSpeedChange,
  onFramingChange,
  onExit,
  isActive,
}) {
  const screenEl = document.getElementById('photoScreen');
  const toolbarEl = document.getElementById('photoToolbar');
  const revealUiBtn = document.getElementById('photoRevealUiBtn');
  const frameEl = document.getElementById('photoFrame');
  const fovInput = document.getElementById('photoFovInput');
  const fovValEl = document.getElementById('photoFovVal');
  const soloBtn = document.getElementById('photoSoloBtn');
  const placementSelect = document.getElementById('photoPlacement');
  const exportSize = document.getElementById('photoExportSize');
  const aspectButtons = [...screenEl.querySelectorAll('[data-photo-aspect]')];
  const hideUiBtn = document.getElementById('photoHideUiBtn');
  const resetBtn = document.getElementById('photoResetBtn');
  const saveBtn = document.getElementById('photoSaveBtn');
  const exitBtn = document.getElementById('photoExitBtn');
  const speedButtons = screenEl ? Array.from(screenEl.querySelectorAll('[data-photo-speed]')) : [];

  let solo = false;
  let uiHidden = false;
  let aspect = 0;
  let timeScale = 0;

  // Pointer drag & two-finger pinch state
  const activePointers = new Map();
  let lastPinchDist = 0;
  let tapOrigin = null;

  function updateFovLabel(val) {
    if (fovValEl) fovValEl.textContent = `${Math.round(val)}°`;
  }

  function syncFrame() {
    const actual = getExportFrame?.(aspect);
    exportSize.textContent = actual ? `${actual.width} × ${actual.height}` : '';
    if (!frameEl) return;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const frame = getWallpaperFrame(width, height, aspect);
    frameEl.hidden = frame.width === width && frame.height === height;
    if (frameEl.hidden) return;
    const left = (100 * frame.x) / width;
    const top = (100 * frame.y) / height;
    const right = (100 * (width - frame.x - frame.width)) / width;
    const bottom = (100 * (height - frame.y - frame.height)) / height;
    frameEl.style.inset = `${top}% ${right}% ${bottom}% ${left}%`;
  }

  function syncUi() {
    if (toolbarEl) toolbarEl.hidden = uiHidden;
    if (revealUiBtn) revealUiBtn.hidden = !uiHidden;
    syncFrame();
    for (const button of aspectButtons) {
      const active = Number(button.dataset.photoAspect) === aspect;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    hideUiBtn?.classList.toggle('active', uiHidden);
    speedButtons.forEach((b) => {
      const active = Number(b.dataset.photoSpeed) === timeScale;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    });
  }

  function applyFraming() {
    soloBtn.classList.toggle('active', solo);
    soloBtn.setAttribute('aria-pressed', String(solo));
    onFramingChange?.(aspect, placementSelect.value, solo);
  }

  soloBtn.addEventListener('click', () => {
    onClickSound?.();
    solo = !solo;
    applyFraming();
  });

  function show() {
    solo = false;
    uiHidden = false;
    timeScale = 0;
    if (fovInput) fovInput.value = '45';
    updateFovLabel(45);
    setOverlayVisible(screenEl, true, isReducedMotion);
    applyFraming();
    syncUi();
  }

  function hide() {
    activePointers.clear();
    tapOrigin = null;
    lastPinchDist = 0;
    setOverlayVisible(screenEl, false, isReducedMotion);
  }

  speedButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      onClickSound?.();
      timeScale = Number(btn.dataset.photoSpeed) || 0;
      onSpeedChange?.(timeScale);
      syncUi();
    });
  });

  fovInput?.addEventListener('input', () => {
    const val = Number(fovInput.value) || 45;
    updateFovLabel(val);
    onSetFov?.(val);
  });

  for (const button of aspectButtons) {
    button.addEventListener('click', () => {
      onClickSound?.();
      aspect = Number(button.dataset.photoAspect);
      applyFraming();
      syncUi();
    });
  }

  placementSelect.addEventListener('change', () => {
    applyFraming();
  });

  hideUiBtn?.addEventListener('click', () => {
    onClickSound?.();
    uiHidden = true;
    syncUi();
    revealUiBtn?.focus({ preventScroll: true });
  });

  revealUiBtn?.addEventListener('click', () => {
    onClickSound?.();
    uiHidden = false;
    syncUi();
  });

  resetBtn?.addEventListener('click', () => {
    onClickSound?.();
    if (fovInput) fovInput.value = '45';
    updateFovLabel(45);
    onResetView?.();
  });

  saveBtn?.addEventListener('click', () => {
    onCapture?.(aspect);
  });

  exitBtn?.addEventListener('click', () => {
    onClickSound?.();
    onExit?.();
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (!isActive()) return;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    tapOrigin = uiHidden && activePointers.size === 1 ? { x: e.clientX, y: e.clientY } : null;
    canvas.setPointerCapture?.(e.pointerId);
    if (activePointers.size === 2) {
      const pts = Array.from(activePointers.values());
      lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!isActive() || !activePointers.has(e.pointerId)) return;
    if (tapOrigin && Math.hypot(e.clientX - tapOrigin.x, e.clientY - tapOrigin.y) > 5) tapOrigin = null;
    const prev = activePointers.get(e.pointerId);
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    prev.x = e.clientX;
    prev.y = e.clientY;

    if (activePointers.size >= 2) {
      const pts = Array.from(activePointers.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (lastPinchDist > 0) {
        onZoom?.((lastPinchDist - dist) * 0.08);
      }
      lastPinchDist = dist;
    } else {
      onOrbit?.(-dx * 0.006, dy * 0.005);
    }
  });

  const endPointer = (e) => {
    if (tapOrigin && e.type === 'pointerup' && uiHidden && isActive()) {
      uiHidden = false;
      syncUi();
    }
    tapOrigin = null;
    activePointers.delete(e.pointerId);
    if (activePointers.size < 2) lastPinchDist = 0;
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('lostpointercapture', endPointer);
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (!isActive()) return;
      e.preventDefault();
      onZoom?.(e.deltaY * 0.012);
    },
    { passive: false }
  );

  return {
    show,
    hide,
    syncFrame,
    syncUi,
    getTimeScale: () => timeScale,
    getUiHidden: () => uiHidden,
    revealUi: () => {
      uiHidden = false;
      syncUi();
    },
  };
}

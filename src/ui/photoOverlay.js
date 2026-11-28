/**
 * Photo / Wallpaper Mode UI controller.
 * Manages DOM toolbar, 2.39:1 cinema frame sync, FOV readout, pointer orbit drag,
 * wheel zoom, and mobile two-finger pinch-to-zoom.
 */

export function createPhotoOverlay({
  canvas,
  getWallpaperFrame,
  setOverlayVisible,
  onClickSound,
  onOrbit,
  onZoom,
  onSetFov,
  onResetView,
  onCapture,
  onSpeedChange,
  onCinemaChange,
  onExit,
  isActive,
}) {
  const screenEl = document.getElementById('photoScreen');
  const toolbarEl = document.getElementById('photoToolbar');
  const revealUiBtn = document.getElementById('photoRevealUiBtn');
  const frameEl = document.getElementById('photoFrame');
  const fovInput = document.getElementById('photoFovInput');
  const fovValEl = document.getElementById('photoFovVal');
  const cinemaBtn = document.getElementById('photoCinemaBtn');
  const hideUiBtn = document.getElementById('photoHideUiBtn');
  const resetBtn = document.getElementById('photoResetBtn');
  const saveBtn = document.getElementById('photoSaveBtn');
  const exitBtn = document.getElementById('photoExitBtn');
  const speedButtons = screenEl ? Array.from(screenEl.querySelectorAll('[data-photo-speed]')) : [];

  let uiHidden = false;
  let cinema = false;
  let timeScale = 0;

  // Pointer drag & two-finger pinch state
  const activePointers = new Map();
  let lastPinchDist = 0;

  function updateFovLabel(val) {
    if (fovValEl) fovValEl.textContent = `${Math.round(val)}°`;
  }

  function syncFrame() {
    if (!frameEl) return;
    frameEl.hidden = !cinema;
    if (!cinema) return;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const frame = getWallpaperFrame(width, height, true);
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
    cinemaBtn?.setAttribute('aria-pressed', String(cinema));
    cinemaBtn?.classList.toggle('active', cinema);
    hideUiBtn?.classList.toggle('active', uiHidden);
    speedButtons.forEach((b) => {
      const active = Number(b.dataset.photoSpeed) === timeScale;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    });
  }

  function show() {
    uiHidden = false;
    timeScale = 0;
    if (fovInput) fovInput.value = '45';
    updateFovLabel(45);
    setOverlayVisible(screenEl, true);
    syncUi();
  }

  function hide() {
    activePointers.clear();
    lastPinchDist = 0;
    setOverlayVisible(screenEl, false);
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

  cinemaBtn?.addEventListener('click', () => {
    onClickSound?.();
    cinema = !cinema;
    onCinemaChange?.(cinema);
    syncUi();
  });

  hideUiBtn?.addEventListener('click', () => {
    onClickSound?.();
    uiHidden = true;
    syncUi();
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
    onCapture?.(cinema);
  });

  exitBtn?.addEventListener('click', () => {
    onClickSound?.();
    onExit?.();
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (!isActive()) return;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    canvas.setPointerCapture?.(e.pointerId);
    if (activePointers.size === 2) {
      const pts = Array.from(activePointers.values());
      lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!isActive() || !activePointers.has(e.pointerId)) return;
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
    activePointers.delete(e.pointerId);
    if (activePointers.size < 2) lastPinchDist = 0;
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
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
    isCinema: () => cinema,
    getTimeScale: () => timeScale,
    getUiHidden: () => uiHidden,
    revealUi: () => {
      uiHidden = false;
      syncUi();
    },
  };
}

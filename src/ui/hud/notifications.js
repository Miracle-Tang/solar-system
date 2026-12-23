/**
 * HUD phase transition banner, Top-Layer popover toast, damage edge flash, and energy-denied pulse.
 */
export function createHudNotifications({
  phaseBannerEl,
  phaseBannerTitleEl,
  phaseBannerSubtitleEl,
  toastEl,
  damageVignetteEl,
  energyTrackEl,
  isReducedMotionActive,
}) {
  let bannerTimer = null;
  let bannerAnim = null;
  let toastTimer = null;
  let deniedTimer = null;
  let damageAnim = null;

  function clearTransient() {
    if (bannerTimer) {
      clearTimeout(bannerTimer);
      bannerTimer = null;
    }
    if (bannerAnim) {
      bannerAnim.cancel();
      bannerAnim = null;
    }
    if (deniedTimer) {
      clearTimeout(deniedTimer);
      deniedTimer = null;
    }
    energyTrackEl?.classList.remove('is-denied');
    if (phaseBannerEl) phaseBannerEl.hidden = true;
  }

  function showPhaseBanner(title, subtitle = 'MISSION PHASE') {
    if (!phaseBannerEl || !phaseBannerTitleEl) return;
    if (bannerTimer) clearTimeout(bannerTimer);
    if (bannerAnim) {
      bannerAnim.cancel();
      bannerAnim = null;
    }
    phaseBannerTitleEl.textContent = title || '';
    if (phaseBannerSubtitleEl) phaseBannerSubtitleEl.textContent = subtitle || 'MISSION PHASE';
    phaseBannerEl.hidden = false;
    const inner = phaseBannerEl.querySelector('.phase-banner-inner');
    const reduced = isReducedMotionActive();
    if (inner && typeof inner.animate === 'function') {
      bannerAnim = inner.animate(
        reduced
          ? [{ opacity: 0 }, { opacity: 1 }]
          : [
              { opacity: 0, transform: 'translateY(-10px) scale(0.95)' },
              { opacity: 1, transform: 'translateY(0) scale(1)' },
            ],
        { duration: reduced ? 120 : 380, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' }
      );
    }
    bannerTimer = setTimeout(() => {
      if (bannerAnim) {
        bannerAnim.cancel();
        bannerAnim = null;
      }
      if (inner && typeof inner.animate === 'function' && !reduced) {
        bannerAnim = inner.animate(
          [
            { opacity: 1, transform: 'translateY(0) scale(1)' },
            { opacity: 0, transform: 'translateY(-6px) scale(0.97)' },
          ],
          { duration: 220, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' }
        );
        bannerTimer = setTimeout(() => {
          if (bannerAnim) {
            bannerAnim.cancel();
            bannerAnim = null;
          }
          phaseBannerEl.hidden = true;
          bannerTimer = null;
        }, 220);
      } else {
        if (bannerAnim) {
          bannerAnim.cancel();
          bannerAnim = null;
        }
        phaseBannerEl.hidden = true;
        bannerTimer = null;
      }
    }, 2400);
  }

  function showToast(msg) {
    if (!toastEl || !msg) return;
    if (toastTimer) clearTimeout(toastTimer);
    toastEl.textContent = msg;
    if (typeof toastEl.showPopover === 'function') {
      try {
        if (!toastEl.matches(':popover-open')) toastEl.showPopover();
      } catch {
        // ignore if unsupported or detached
      }
    }
    toastEl.classList.add('is-visible');
    toastTimer = setTimeout(() => {
      toastEl.classList.remove('is-visible');
      if (typeof toastEl.hidePopover === 'function') {
        try {
          if (toastEl.matches(':popover-open')) toastEl.hidePopover();
        } catch {
          // ignore
        }
      }
      toastTimer = null;
    }, 2400);
  }

  function clearToast() {
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    toastEl?.classList.remove('is-visible');
    if (toastEl && typeof toastEl.hidePopover === 'function') {
      try {
        if (toastEl.matches(':popover-open')) toastEl.hidePopover();
      } catch {
        // ignore
      }
    }
  }

  function flashDamage() {
    if (!damageVignetteEl) return;
    if (typeof damageVignetteEl.animate === 'function') {
      if (damageAnim) {
        damageAnim.cancel();
        damageAnim = null;
      }
      const anim = damageVignetteEl.animate(
        [{ opacity: 0.92 }, { opacity: 0.52, offset: 0.4 }, { opacity: 0 }],
        { duration: 480, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
      );
      damageAnim = anim;
      anim.onfinish = () => {
        if (damageAnim === anim) damageAnim = null;
      };
    } else {
      damageVignetteEl.classList.remove('is-flashing');
      void damageVignetteEl.offsetWidth;
      damageVignetteEl.classList.add('is-flashing');
    }
  }

  function flashEnergyDenied() {
    if (!energyTrackEl) return;
    if (deniedTimer) clearTimeout(deniedTimer);
    energyTrackEl.classList.add('is-denied');
    if (!isReducedMotionActive() && typeof energyTrackEl.animate === 'function') {
      energyTrackEl.animate(
        [
          { transform: 'translateX(0)' },
          { transform: 'translateX(-4px)' },
          { transform: 'translateX(4px)' },
          { transform: 'translateX(-2px)' },
          { transform: 'translateX(0)' },
        ],
        { duration: 240, easing: 'ease-out' }
      );
    }
    deniedTimer = setTimeout(() => {
      energyTrackEl.classList.remove('is-denied');
      deniedTimer = null;
    }, 360);
  }

  return {
    clearTransient,
    showPhaseBanner,
    showToast,
    clearToast,
    flashDamage,
    flashEnergyDenied,
  };
}

/**
 * Shared overlay show/hide transition helper supporting reduced-motion mode.
 */
const overlayHideTimers = new WeakMap();

export function setOverlayVisible(el, show, isReducedMotion = () => false) {
  if (!el) return;
  const prevTimer = overlayHideTimers.get(el);
  if (prevTimer) {
    clearTimeout(prevTimer);
    overlayHideTimers.delete(el);
  }
  if (show) {
    el.classList.remove('is-leaving');
    el.removeAttribute('aria-hidden');
    el.hidden = false;
    return;
  }
  if (el.hidden) return;
  if (isReducedMotion()) {
    el.classList.remove('is-leaving');
    el.removeAttribute('aria-hidden');
    el.hidden = true;
    return;
  }
  el.classList.add('is-leaving');
  el.setAttribute('aria-hidden', 'true');
  const timer = setTimeout(() => {
    overlayHideTimers.delete(el);
    el.classList.remove('is-leaving');
    el.removeAttribute('aria-hidden');
    el.hidden = true;
  }, 150);
  overlayHideTimers.set(el, timer);
}

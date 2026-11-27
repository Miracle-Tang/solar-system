export function formatTime(sec, withTenths = false) {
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

export function formatHudTimer(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const mins = Math.floor(s / 60);
  const rem = s - mins * 60;
  const whole = Math.floor(rem);
  const tenths = Math.floor((rem - whole) * 10);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${tenths}`;
}

export function formatShortTime(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return '--:--';
  const mins = Math.floor(sec / 60);
  const whole = Math.floor(sec - mins * 60);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}`;
}

export function formatScore(score) {
  const n = Math.max(0, Math.round(Number(score) || 0));
  return n.toLocaleString('en-US');
}

export function getOrbModifierClass(bodyId) {
  if (bodyId === 'saturn') return 'has-ring';
  if (bodyId === 'uranus') return 'has-tilt-ring';
  if (bodyId === 'titan') return 'orb-titan';
  if (bodyId === 'enceladus') return 'orb-enceladus';
  if (bodyId === 'ceres') return 'orb-ceres';
  return '';
}

export function computeStardustPoints(combo = 1) {
  return 100 + Math.min(Math.max(1, Math.floor(Number(combo) || 1)), 12) * 25;
}

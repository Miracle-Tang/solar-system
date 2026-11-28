/**
 * Declarative level-authoring helpers to keep new stages concise, readable, and bug-free.
 */

export function stardustLine(prefix, anchorBodyId, towardBodyId, {
  count = 6,
  tStart = 0.25,
  tEnd = 0.75,
  zigzagPerp = 0,
  startIndex = 1,
} = {}) {
  const items = [];
  const denom = Math.max(1, count - 1);
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? (tStart + tEnd) * 0.5 : tStart + (tEnd - tStart) * (i / denom);
    const perp = zigzagPerp ? (i % 2 === 0 ? -zigzagPerp : zigzagPerp) : 0;
    items.push({
      id: `${prefix}_s${startIndex + i}`,
      anchorBodyId,
      offset: { towardBodyId, t: Number(t.toFixed(3)), perp },
    });
  }
  return items;
}

export function stardustArc(prefix, anchorBodyId, {
  count = 6,
  orbitRadius = 18,
  startAngle = 0,
  stepAngle = 0.65,
  startIndex = 1,
} = {}) {
  const items = [];
  for (let i = 0; i < count; i++) {
    items.push({
      id: `${prefix}_s${startIndex + i}`,
      anchorBodyId,
      offset: {
        orbitRadius,
        orbitAngle: Number((startAngle + i * stepAngle).toFixed(3)),
      },
    });
  }
  return items;
}

export function orbitHazard(id, type, anchorBodyId, {
  orbitRadius,
  orbitAngle = 0,
  orbitSpeed = 0.3,
  radius = 2.6,
  phaseMin = 0,
  extra = {},
} = {}) {
  return {
    id,
    type,
    anchorBodyId,
    phaseMin,
    radius,
    offset: { orbitRadius, orbitAngle, orbitSpeed },
    ...extra,
  };
}

export function scanObjective(id, label, anchorBodyId, offset, scanRadius = 14.5, extra = {}) {
  return {
    id,
    kind: 'scan',
    label,
    anchorBodyId,
    offset,
    scanRadius,
    ...extra,
  };
}

export function gateSequence(prefix, anchorBodyId, points, { radius = 9.0, labelPrefix = '航道门' } = {}) {
  return points.map((offset, idx) => ({
    id: `${prefix}_g${idx + 1}`,
    kind: 'gate',
    sequential: true,
    label: `${labelPrefix} #${idx + 1}`,
    anchorBodyId,
    offset,
    radius,
  }));
}

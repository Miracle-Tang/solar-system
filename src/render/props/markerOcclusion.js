import * as THREE from 'three';
import { damp } from '../../core/math.js';

const COMPACT_MARKER_RADIUS = 1.35;
const MARKER_MARGIN = 0.45;
const MARKER_OFFSETS = [4, 7, 11, 16, 23, 32, 44];

function markerIsClear(position, radius, blockers, eye) {
  const vx = position.x - eye.x;
  const vy = position.y - eye.y;
  const vz = position.z - eye.z;
  const rayLengthSq = vx * vx + vy * vy + vz * vz;
  for (const blocker of blockers) {
    const blockerRadius = blocker.radius ?? blocker.size;
    const separation = radius + blockerRadius + MARKER_MARGIN;
    const dx = position.x - blocker.x;
    const dy = position.y - blocker.y;
    const dz = position.z - blocker.z;
    if (dx * dx + dy * dy + dz * dz < separation * separation) return false;
    if (!rayLengthSq) continue;

    const bx = blocker.x - eye.x;
    const by = blocker.y - eye.y;
    const bz = blocker.z - eye.z;
    const depth = (bx * vx + by * vy + bz * vz) / rayLengthSq;
    if (depth <= 0 || depth >= 1) continue;
    const gapX = bx - vx * depth;
    const gapY = by - vy * depth;
    const gapZ = bz - vz * depth;
    const sightlineRadius = blockerRadius + radius * depth + MARKER_MARGIN;
    if (gapX * gapX + gapY * gapY + gapZ * gapZ < sightlineRadius * sightlineRadius) return false;
  }
  return true;
}

export function findClearMarker(origin, radius, blockers, view, candidate) {
  if (markerIsClear(origin, radius, blockers, view.eye)) return 'full';
  for (const offset of MARKER_OFFSETS) {
    for (const direction of view.offsetDirections) {
      candidate.copy(origin).addScaledVector(direction, offset);
      if (markerIsClear(candidate, COMPACT_MARKER_RADIUS, blockers, view.eye)) return 'compact';
    }
  }
  return 'hidden';
}

export function getMarkerRadius(obj) {
  if (obj.kind === 'dock') return (obj.radius || 8.5) + 0.3;
  if (obj.kind === 'gate' || obj.kind === 'boost') return (obj.radius || 8.5) * 0.8 + 0.35;
  if (obj.kind === 'collect_crystal' || obj.kind === 'pickup_cell') return 1.7;
  return 3.6;
}

function makeCompactMarker(entry, color) {
  const full = new THREE.Group();
  for (const child of [...entry.group.children]) full.add(child);
  entry.group.add(full);

  const compact = new THREE.Group();
  const diamondGeometry = new THREE.OctahedronGeometry(0.9);
  const outline = new THREE.EdgesGeometry(diamondGeometry);
  diamondGeometry.dispose();
  const outlineMaterial = new THREE.LineBasicMaterial({ color });
  const diamond = new THREE.LineSegments(outline, outlineMaterial);
  const tetherGeometry = new THREE.BufferGeometry();
  const tetherPositions = new Float32Array(6);
  tetherGeometry.setAttribute('position', new THREE.BufferAttribute(tetherPositions, 3));
  const tether = new THREE.Line(
    tetherGeometry,
    new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.52 })
  );
  tether.frustumCulled = false;
  compact.add(diamond, tether);
  entry.group.add(compact);
  return { full, compact, diamond, tetherGeometry, tetherPositions };
}

export function placeMissionMarker(entry, origin, radius, blockers, view, candidate, color, dt = 0.016) {
  const rawStyle = view ? findClearMarker(origin, radius, blockers, view, candidate) : 'full';
  const ms = (entry.markerState ??= {
    style: rawStyle,
    compactTimer: 0,
    dx: 0,
    dy: 0,
    dz: 0,
    hasCompactPos: false,
  });

  if (rawStyle === 'compact') {
    if (ms.style === 'full' && dt > 0) {
      ms.compactTimer += dt;
      if (ms.compactTimer >= 0.12) {
        ms.style = 'compact';
        ms.hasCompactPos = false;
      }
    } else {
      ms.style = 'compact';
    }
  } else {
    ms.compactTimer = 0;
    ms.style = rawStyle;
    if (rawStyle === 'full') ms.hasCompactPos = false;
  }

  const style = ms.style;
  entry.group.visible = style !== 'hidden';
  entry.group.position.copy(origin);
  if (style === 'hidden') return;
  if (style === 'compact') {
    entry.presentation ??= makeCompactMarker(entry, color);
    const { diamond, tetherGeometry, tetherPositions } = entry.presentation;
    const tx = candidate.x - origin.x;
    const ty = candidate.y - origin.y;
    const tz = candidate.z - origin.z;
    if (!ms.hasCompactPos || dt <= 0) {
      ms.dx = tx;
      ms.dy = ty;
      ms.dz = tz;
      ms.hasCompactPos = true;
    } else {
      ms.dx = damp(ms.dx, tx, 14, dt);
      ms.dy = damp(ms.dy, ty, 14, dt);
      ms.dz = damp(ms.dz, tz, 14, dt);
    }
    diamond.position.set(ms.dx, ms.dy, ms.dz);
    tetherPositions[3] = ms.dx;
    tetherPositions[4] = ms.dy;
    tetherPositions[5] = ms.dz;
    tetherGeometry.getAttribute('position').needsUpdate = true;
    blockers.push({ x: origin.x + ms.dx, y: origin.y + ms.dy, z: origin.z + ms.dz, radius: COMPACT_MARKER_RADIUS });
  } else {
    blockers.push({ x: origin.x, y: origin.y, z: origin.z, radius });
  }
  if (entry.presentation) {
    entry.presentation.full.visible = style === 'full';
    entry.presentation.compact.visible = style === 'compact';
  }
}

import * as THREE from 'three';
import { TAU, clamp } from '../../core/math.js';
import { RENDER_PALETTE, createIrregularRockGeometry } from '../constants.js';
import { getHazardSurfaceTexture } from '../textures.js';
import { createHologramBeamMaterial } from '../shaders.js';

function createFlatChevronGeo(tipX, wingX, wingZ, notchX) {
  const shape = new THREE.Shape();
  shape.moveTo(tipX, 0);
  shape.lineTo(wingX, wingZ);
  shape.lineTo(notchX, 0);
  shape.lineTo(wingX, -wingZ);
  shape.closePath();
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function buildSolidDebrisMesh(h, group) {
  const isIce = h.type === 'ice_shard';
  const r = h.radius || 2.6;
  const seed = (h.id || '').split('').reduce((acc, c) => acc + c.charCodeAt(0) * 17, 131);
  const rockGeo = isIce
    ? createIrregularRockGeometry(r * 0.74, 2, seed + 19, 0.36)
    : createIrregularRockGeometry(r * 0.9, 2, seed, 0.28);
  const rockMat = new THREE.MeshStandardMaterial({
    map: getHazardSurfaceTexture(isIce ? 'ice' : 'rock'),
    color: isIce ? 0xdcf4ff : 0xb39a8c,
    emissive: isIce ? 0x165a82 : 0x2b110d,
    emissiveIntensity: isIce ? 0.35 : 0.24,
    roughness: isIce ? 0.16 : 0.86,
    metalness: isIce ? 0.22 : 0.1,
  });
  const rock = new THREE.Mesh(rockGeo, rockMat);
  if (isIce) rock.scale.set(1.25, 0.78, 0.82);
  const positions = rockGeo.getAttribute('position');
  const point = new THREE.Vector3();
  let maxRadius = 0;
  for (let i = 0; i < positions.count; i++) {
    maxRadius = Math.max(maxRadius, point.fromBufferAttribute(positions, i).multiply(rock.scale).length());
  }
  if (maxRadius > r) rock.scale.multiplyScalar(r / maxRadius);
  group.add(rock);

  const dangerRingGeo = new THREE.RingGeometry(r * 1.06, r * 1.14, 32);
  dangerRingGeo.rotateX(-Math.PI / 2);
  const dangerRingMat = new THREE.MeshBasicMaterial({
    color: isIce ? 0x7dd3fc : 0xfb7185,
    transparent: true,
    opacity: 0.2,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  group.add(new THREE.Mesh(dangerRingGeo, dangerRingMat));
  return { rock };
}

export const HAZARD_MESH_BUILDERS = {
  heatwave(_h, group) {
    const ringGeo = new THREE.RingGeometry(0.92, 1.0, 64);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xff6230,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    group.add(ring);
    return { ring, ringMat };
  },
  plume(h, group) {
    const r = h.radius || 10;
    const discGeo = new THREE.RingGeometry(r * 0.25, r, 48);
    discGeo.rotateX(-Math.PI / 2);
    const discMat = new THREE.MeshBasicMaterial({
      color: 0xffae34,
      transparent: true,
      opacity: 0.35,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const disc = new THREE.Mesh(discGeo, discMat);
    group.add(disc);

    const coneGeo = new THREE.CylinderGeometry(r * 0.6, r * 0.14, r * 1.45, 20, 1, true);
    const coneMat = createHologramBeamMaterial(0xff8430);
    coneMat.uniforms.uOpacity.value = 0.48;
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.y = r * 0.72;
    group.add(cone);
    return { disc, discMat, cone, coneMat };
  },
  solar_flare(h, group) {
    const minR = h.minR || 20;
    const maxR = h.maxR || 125;
    const halfW = h.arcHalfWidth || 0.34;
    const flareRoot = new THREE.Group();

    const wedgeGeo = new THREE.RingGeometry(minR, maxR, 28, 1, -halfW, halfW * 2);
    wedgeGeo.rotateX(-Math.PI / 2);
    const wedgeMat = new THREE.MeshBasicMaterial({
      color: 0xff7a29,
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const wedge = new THREE.Mesh(wedgeGeo, wedgeMat);
    flareRoot.add(wedge);

    const chargeGeo = new THREE.RingGeometry(0.16, 1.0, 28, 1, -halfW, halfW * 2);
    chargeGeo.rotateX(-Math.PI / 2);
    const chargeMat = new THREE.MeshBasicMaterial({
      color: 0xffc857,
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const chargeWedge = new THREE.Mesh(chargeGeo, chargeMat);
    chargeWedge.position.y = 0.08;
    flareRoot.add(chargeWedge);

    group.add(flareRoot);
    return { flareRoot, wedge, wedgeMat, chargeWedge, chargeMat, minR, maxR };
  },
  slipstream(h, group) {
    const orbitR = h.orbitRadius || 19.4;
    const halfW = h.halfWidth || 3.4;
    const [start, end] = h.guideArc ?? [0, TAU];
    const arcSpan = end - start;
    const bandGeo = new THREE.RingGeometry(orbitR - halfW * 0.55, orbitR + halfW * 0.55, 84, 1, -end, arcSpan);
    bandGeo.rotateX(-Math.PI / 2);
    const bandMat = new THREE.MeshBasicMaterial({
      color: 0x67e8f9,
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    group.add(new THREE.Mesh(bandGeo, bandMat));

    const guideMat = new THREE.MeshBasicMaterial({
      color: 0xaff3ff,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    for (const edge of [orbitR - halfW * 0.55, orbitR + halfW * 0.55]) {
      const rail = new THREE.RingGeometry(edge - 0.10, edge + 0.10, 84, 1, -end, arcSpan);
      rail.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(rail, guideMat);
      mesh.position.y = 0.18;
      group.add(mesh);
    }

    const chevGeo = createFlatChevronGeo(1.25, -0.75, 1.1, -0.25);
    const chevMat = new THREE.MeshBasicMaterial({
      color: 0xffd288,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const chevrons = [];
    const count = Math.ceil(10 * arcSpan / TAU);
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(chevGeo, chevMat);
      group.add(m);
      chevrons.push({ mesh: m, offset: (i + 0.5) / count * arcSpan });
    }
    return { bandMat, chevMat, guideMat, chevrons, orbitR, start, arcSpan };
  },
  wind(h, group) {
    const r = h.radius || 22;
    const zoneGeo = new THREE.RingGeometry(r * 0.9, r, 48);
    zoneGeo.rotateX(-Math.PI / 2);
    const zoneMat = new THREE.MeshBasicMaterial({
      color: RENDER_PALETTE.cyan,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    group.add(new THREE.Mesh(zoneGeo, zoneMat));

    const streamGroup = new THREE.Group();
    const chevGeo = createFlatChevronGeo(1.5, -0.9, 1.45, -0.35);
    const chevMat = new THREE.MeshBasicMaterial({
      color: 0x8ef0ff,
      transparent: true,
      opacity: 0.44,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const ribbons = [];
    const lanes = [-0.62, -0.22, 0.22, 0.62];
    for (let l = 0; l < lanes.length; l++) {
      for (let k = 0; k < 2; k++) {
        const m = new THREE.Mesh(chevGeo, chevMat);
        const zOff = lanes[l] * r * 0.85;
        m.position.set(0, 0.22, zOff);
        m.scale.setScalar(clamp(r / 20, 0.75, 1.4));
        streamGroup.add(m);
        ribbons.push({ mesh: m, phase: (l * 0.23 + k * 0.5) % 1, zOff });
      }
    }
    group.add(streamGroup);
    return { streamGroup, ribbons, radius: r, chevMat, zoneMat };
  },
  rock: buildSolidDebrisMesh,
  asteroid: buildSolidDebrisMesh,
  ice_shard: buildSolidDebrisMesh,
};

export function buildHazardMesh(h) {
  const group = new THREE.Group();
  const builder = HAZARD_MESH_BUILDERS[h.type] || buildSolidDebrisMesh;
  return { group, type: h.type, refs: builder(h, group) };
}

export const HAZARD_MESH_SYNCERS = {
  heatwave(entry, h) {
    const { ring, ringMat } = entry.refs;
    if (h.active) {
      ring.visible = true;
      ring.scale.setScalar(Math.max(1, h.currentRadius || 8));
      ringMat.color.setHex(0xff5e2b);
      ringMat.opacity = 0.78;
    } else if (h.warning) {
      ring.visible = true;
      ring.scale.setScalar(h.minRadius || 8);
      ringMat.color.setHex(0xffc966);
      ringMat.opacity = 0.32 + 0.3 * h.warningProgress;
    } else {
      ring.visible = false;
    }
  },
  plume(entry, h, elapsed) {
    const { discMat, cone, coneMat } = entry.refs;
    if (coneMat?.uniforms) coneMat.uniforms.uTime.value = elapsed;
    if (h.active) {
      entry.group.visible = true;
      discMat.color.setHex(0xff6b24);
      discMat.opacity = 0.65;
      cone.visible = true;
      cone.rotation.y = elapsed * 2.5;
      cone.scale.set(1, 0.9 + 0.2 * Math.sin(elapsed * 14), 1);
      if (coneMat?.uniforms) coneMat.uniforms.uOpacity.value = 0.62;
    } else if (h.warning) {
      entry.group.visible = true;
      discMat.color.setHex(0xffd266);
      discMat.opacity = 0.26 + 0.31 * h.warningProgress;
      cone.visible = false;
    } else {
      entry.group.visible = false;
    }
  },
  solar_flare(entry, h) {
    const { flareRoot, wedge, wedgeMat, chargeWedge, chargeMat, minR, maxR } = entry.refs;
    flareRoot.rotation.y = -(h.angle || 0);
    if (h.active) {
      flareRoot.visible = true;
      wedge.visible = true;
      wedgeMat.color.setHex(0xff5e24);
      wedgeMat.opacity = 0.62;
      chargeWedge.visible = true;
      chargeWedge.scale.setScalar(maxR);
      chargeMat.color.setHex(0xffe09e);
      chargeMat.opacity = 0.38;
    } else if (h.warning) {
      flareRoot.visible = true;
      wedge.visible = true;
      wedgeMat.color.setHex(0xffb84d);
      wedgeMat.opacity = 0.18;
      const wp = clamp(h.warningProgress || 0, 0, 1);
      chargeWedge.visible = true;
      chargeWedge.scale.setScalar(minR + (maxR - minR) * wp);
      chargeMat.color.setHex(0xffd270);
      chargeMat.opacity = 0.16 + wp * 0.32;
    } else {
      flareRoot.visible = false;
    }
  },
  slipstream(entry, h, elapsed, _dt, ship, sessionPhase) {
    const { chevrons, orbitR, bandMat, chevMat, guideMat, start, arcSpan } = entry.refs;
    const exiting = h.guideArc && sessionPhase > 0;
    const dir = h.direction >= 0 ? 1 : -1;
    for (const c of chevrons) {
      const ang = start + ((c.offset + elapsed * 0.48 * dir) % arcSpan + arcSpan) % arcSpan;
      c.mesh.position.set(Math.cos(ang) * orbitR, 0.24, Math.sin(ang) * orbitR);
      c.mesh.rotation.y = -ang + (dir > 0 ? -Math.PI / 2 : Math.PI / 2);
      const dx = h.x + c.mesh.position.x - (ship?.x ?? Infinity);
      const dz = h.z + c.mesh.position.z - (ship?.z ?? Infinity);
      c.mesh.visible = !exiting && dx * dx + dz * dz > 16;
    }
    bandMat.opacity = exiting ? 0.08 : ship?.inSlipstream ? 0.27 : 0.15;
    guideMat.opacity = exiting ? 0.15 : 0.60;
    chevMat.opacity = ship?.inSlipstream ? 0.88 : 0.64;
  },
  wind(entry, h, elapsed) {
    const { streamGroup, ribbons, radius, chevMat } = entry.refs;
    const fx = h.forceX || 0;
    const fz = h.forceZ || 0;
    const forceMag = Math.hypot(fx, fz);
    const dirAngle = forceMag > 1e-3 ? Math.atan2(fz, fx) : 0;
    streamGroup.rotation.y = -dirAngle;
    const flowSpeed = clamp(0.48 + forceMag * 0.025, 0.55, 1.55);
    for (const r of ribbons) {
      const t = ((elapsed * flowSpeed + r.phase) % 1) - 0.5;
      r.mesh.position.x = t * radius * 1.45;
      const edgeFade = 1 - Math.abs(t * 2);
      r.mesh.scale.setScalar(clamp(radius / 20, 0.72, 1.35) * (0.65 + edgeFade * 0.45));
    }
    if (chevMat) chevMat.color.setHex(forceMag > 16 ? RENDER_PALETTE.gold : 0x8ef0ff);
  },
};

export function syncHazardMesh(entry, h, elapsed, dt, ship, sessionPhase) {
  const syncer = HAZARD_MESH_SYNCERS[h.type];
  if (syncer) {
    syncer(entry, h, elapsed, dt, ship, sessionPhase);
  } else if (entry.refs.rock) {
    entry.refs.rock.rotation.x += dt * 0.85;
    entry.refs.rock.rotation.y += dt * 1.15;
  }
}

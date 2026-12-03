import * as THREE from 'three';
import { TAU, clamp, damp } from '../../core/math.js';
import { RENDER_PALETTE } from '../constants.js';
import { createHologramBeamMaterial } from '../shaders.js';

function buildDockMesh(obj, group) {
  const r = obj.radius || 8.5;
  const outerGeo = new THREE.RingGeometry(r * 0.88, r, 64);
  outerGeo.rotateX(-Math.PI / 2);
  const outerMat = new THREE.MeshBasicMaterial({
    color: 0x4ade80,
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const outerRing = new THREE.Mesh(outerGeo, outerMat);
  group.add(outerRing);

  const fillGeo = new THREE.CircleGeometry(r * 0.86, 48);
  fillGeo.rotateX(-Math.PI / 2);
  const fillMat = new THREE.MeshBasicMaterial({
    color: 0x4ade80,
    transparent: true,
    opacity: 0.14,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const fillDisc = new THREE.Mesh(fillGeo, fillMat);
  fillDisc.scale.setScalar(0.05);
  group.add(fillDisc);

  const pillarGeo = new THREE.CylinderGeometry(0.14, 0.22, 2.4, 8);
  const pillarMat = new THREE.MeshStandardMaterial({
    color: RENDER_PALETTE.emerald,
    emissive: 0x22c55e,
    emissiveIntensity: 0.9,
    metalness: 0.4,
    roughness: 0.25,
  });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU;
    const p = new THREE.Mesh(pillarGeo, pillarMat);
    p.position.set(Math.cos(a) * r, 0.9, Math.sin(a) * r);
    group.add(p);
  }
  return { outerRing, outerMat, fillDisc, fillMat };
}

function buildGateOrBoostMesh(obj, group) {
  const isBoost = obj.kind === 'boost';
  const r = (obj.radius || 8.5) * 0.62;
  const primaryHex = isBoost ? RENDER_PALETTE.gold : RENDER_PALETTE.cyan;

  const torus = new THREE.Mesh(
    new THREE.TorusGeometry(r, 0.4, 16, 48),
    new THREE.MeshStandardMaterial({
      color: primaryHex,
      emissive: isBoost ? 0xff9f2e : 0x2ec4ff,
      emissiveIntensity: 1.25,
      metalness: 0.62,
      roughness: 0.18,
    })
  );
  group.add(torus);

  const innerTorus = new THREE.Mesh(
    new THREE.TorusGeometry(r * 0.78, 0.13, 10, 40),
    new THREE.MeshBasicMaterial({
      color: isBoost ? 0xfff0b8 : 0xbef5ff,
      transparent: true,
      opacity: 0.8,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  group.add(innerTorus);

  const discMat = new THREE.MeshBasicMaterial({
    color: isBoost ? 0xffb84d : 0x45d8ff,
    transparent: true,
    opacity: 0.18,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const disc = new THREE.Mesh(new THREE.CircleGeometry(r * 0.85, 32), discMat);
  group.add(disc);

  const baseGeo = new THREE.RingGeometry(r * 1.12, r * 1.26, 48);
  baseGeo.rotateX(-Math.PI / 2);
  group.add(
    new THREE.Mesh(
      baseGeo,
      new THREE.MeshBasicMaterial({
        color: primaryHex,
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    )
  );

  const gateBeamMat = createHologramBeamMaterial(primaryHex);
  gateBeamMat.uniforms.uOpacity.value = 0.16;
  const gateBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.95, 16, 16, 1, true), gateBeamMat);
  gateBeam.position.y = 8.0;
  group.add(gateBeam);

  let exitMark;
  if (isBoost) {
    const length = obj.radius * 1.7;
    const material = new THREE.MeshBasicMaterial({ color: RENDER_PALETTE.gold, transparent: true, opacity: 0.88 });
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(length, 0.12, 0.22), material);
    shaft.position.x = length / 2;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(1, 3, 3), material);
    tip.rotation.z = -Math.PI / 2;
    tip.position.x = length + 1.2;
    exitMark = new THREE.Group();
    exitMark.position.y = 0.65;
    exitMark.add(shaft, tip);
    group.add(exitMark);
  }
  return { torus, torusMat: torus.material, innerTorus, disc, discMat, gateBeamMat, exitMark };
}

function buildPickupMesh(obj, group) {
  const isCell = obj.kind === 'pickup_cell';
  const core = new THREE.Group();
  if (isCell) {
    const cellMat = new THREE.MeshStandardMaterial({
      color: 0x54ffbd,
      emissive: 0x1ee39b,
      emissiveIntensity: 1.25,
      roughness: 0.18,
      metalness: 0.35,
    });
    const bodyMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 1.45, 10), cellMat);
    const capGeo = new THREE.CylinderGeometry(0.48, 0.48, 0.2, 10);
    const capMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.7, roughness: 0.25 });
    const topCap = new THREE.Mesh(capGeo, capMat);
    topCap.position.y = 0.75;
    const botCap = new THREE.Mesh(capGeo, capMat);
    botCap.position.y = -0.75;
    core.add(bodyMesh, topCap, botCap);
  } else {
    const crystalMat = new THREE.MeshStandardMaterial({
      color: 0xbef5ff,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.2,
      roughness: 0.1,
      metalness: 0.32,
    });
    const mainSpire = new THREE.Mesh(new THREE.OctahedronGeometry(0.72, 0), crystalMat);
    mainSpire.scale.set(0.62, 1.55, 0.62);
    const sideA = new THREE.Mesh(new THREE.OctahedronGeometry(0.48, 0), crystalMat);
    sideA.scale.set(0.55, 1.4, 0.55);
    sideA.position.set(0.36, -0.1, 0.18);
    sideA.rotation.z = -0.42;
    const sideB = new THREE.Mesh(new THREE.OctahedronGeometry(0.44, 0), crystalMat);
    sideB.scale.set(0.52, 1.35, 0.52);
    sideB.position.set(-0.34, -0.14, -0.16);
    sideB.rotation.z = 0.38;
    sideB.rotation.x = 0.24;
    core.add(mainSpire, sideA, sideB);
  }
  group.add(core);

  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(1.55, 0.06, 8, 32),
    new THREE.MeshBasicMaterial({
      color: isCell ? RENDER_PALETTE.emerald : 0xbae6fd,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  halo.rotation.x = Math.PI / 3;
  group.add(halo);
  if (obj.scanCollect === false) {
    const ring = new THREE.RingGeometry(obj.radius - 0.16, obj.radius, 48);
    ring.rotateX(-Math.PI * 0.5);
    const captureRing = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    }));
    group.add(captureRing);
  }
  return { core, halo };
}

function buildScanBeaconMesh(_obj, group) {
  const coreMat = new THREE.MeshStandardMaterial({
    color: 0x7ae8ff,
    emissive: 0x38cfff,
    emissiveIntensity: 1.35,
    metalness: 0.3,
    roughness: 0.18,
  });
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(1.15, 0), coreMat);
  core.position.y = 1.1;
  group.add(core);

  const ring1 = new THREE.Mesh(
    new THREE.TorusGeometry(2.3, 0.11, 10, 36),
    new THREE.MeshBasicMaterial({
      color: RENDER_PALETTE.cyan,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  ring1.position.y = 1.1;
  group.add(ring1);

  const ring2 = new THREE.Mesh(
    new THREE.TorusGeometry(3.1, 0.075, 8, 36),
    new THREE.MeshBasicMaterial({
      color: 0xffd288,
      transparent: true,
      opacity: 0.58,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  ring2.position.y = 1.1;
  group.add(ring2);

  const rangeGeo = new THREE.RingGeometry(4.55, 4.65, 64);
  rangeGeo.rotateX(-Math.PI / 2);
  const rangeMat = new THREE.MeshBasicMaterial({
    color: RENDER_PALETTE.cyan,
    transparent: true,
    opacity: 0.34,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const rangeRing = new THREE.Mesh(rangeGeo, rangeMat);
  group.add(rangeRing);

  const beamMat = createHologramBeamMaterial(RENDER_PALETTE.cyan);
  beamMat.uniforms.uOpacity.value = 0.18;
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.68, 16, 16, 1, true), beamMat);
  beam.position.y = 8.0;
  group.add(beam);

  const bracketGroup = new THREE.Group();
  bracketGroup.position.y = 0.25;
  const bracketMat = new THREE.MeshBasicMaterial({
    color: RENDER_PALETTE.cyan,
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const bracketArcGeo = new THREE.RingGeometry(0.88, 1.0, 10, 1, -0.26, 0.52);
  bracketArcGeo.rotateX(-Math.PI / 2);
  for (let i = 0; i < 4; i++) {
    const b = new THREE.Mesh(bracketArcGeo, bracketMat);
    b.rotation.y = (i / 4) * TAU;
    bracketGroup.add(b);
  }
  bracketGroup.scale.setScalar(5.8);
  group.add(bracketGroup);

  return { core, coreMat, ring1, ring2, rangeRing, rangeMat, beamMat, bracketGroup, bracketMat, lockTighten: 0 };
}

export const OBJECTIVE_MESH_BUILDERS = {
  dock: buildDockMesh,
  gate: buildGateOrBoostMesh,
  boost: buildGateOrBoostMesh,
  collect_crystal: buildPickupMesh,
  pickup_cell: buildPickupMesh,
  scan: buildScanBeaconMesh,
};

export function buildObjectiveMesh(obj) {
  const group = new THREE.Group();
  const kind = obj.kind || 'scan';
  const builder = OBJECTIVE_MESH_BUILDERS[kind] || buildScanBeaconMesh;
  return { group, kind, refs: builder(obj, group) };
}

function syncGateOrBoostMesh(entry, obj, elapsed, _dt, _primaryTargetId, pulse) {
  const isBoost = entry.kind === 'boost';
  const { torus, torusMat, innerTorus, discMat, gateBeamMat, exitMark } = entry.refs;
  torus.rotation.y = elapsed * (obj.locked ? 0.2 : 0.85);
  innerTorus.rotation.z = -elapsed * 2.1;
  innerTorus.rotation.y = elapsed * 0.85;
  if (exitMark) {
    exitMark.visible = !obj.locked;
    exitMark.rotation.y = -obj.exitHeading;
  }
  if (gateBeamMat?.uniforms) gateBeamMat.uniforms.uTime.value = elapsed;
  if (obj.locked) {
    torusMat.color.setHex(0x64748b);
    torusMat.emissiveIntensity = 0.18;
    discMat.opacity = 0.04;
    if (gateBeamMat?.uniforms) gateBeamMat.uniforms.uOpacity.value = 0.03;
  } else {
    torusMat.color.setHex(isBoost ? RENDER_PALETTE.gold : RENDER_PALETTE.cyan);
    torusMat.emissiveIntensity = 1.25 * pulse;
    discMat.opacity = 0.22 * pulse;
    if (gateBeamMat?.uniforms) gateBeamMat.uniforms.uOpacity.value = 0.16 * pulse;
  }
}

function syncPickupMesh(entry, _obj, elapsed) {
  const { core, halo } = entry.refs;
  core.rotation.y = elapsed * 2.2;
  core.position.y = 0.6 + Math.sin(elapsed * 3.4) * 0.32;
  halo.rotation.z = elapsed * 1.9;
  halo.position.y = core.position.y;
}

function syncScanBeaconMesh(entry, obj, elapsed, dt, primaryTargetId) {
  const { core, ring1, ring2, rangeRing, rangeMat, beamMat, bracketGroup, bracketMat } = entry.refs;
  core.rotation.y = elapsed * 1.9;
  core.position.y = 1.1 + Math.sin(elapsed * 3.2) * 0.25;
  ring1.rotation.x = elapsed * 1.4;
  ring1.rotation.y = elapsed * 0.9;
  ring2.rotation.y = -elapsed * 1.2;
  ring2.rotation.z = elapsed * 0.7;
  const primary = obj.id === primaryTargetId;
  core.material.emissiveIntensity = primary ? 1.35 : 0.45;
  core.scale.setScalar(primary ? 1 : 0.72);
  ring1.material.opacity = primary ? 0.82 : 0.30;
  ring2.visible = primary && obj.inRange;
  rangeRing.scale.setScalar(obj.scanRadius / 4.65);
  rangeRing.visible = !obj.locked && primary;
  rangeMat.opacity = obj.inRange ? 0.46 : 0.12;
  if (beamMat?.uniforms) {
    beamMat.uniforms.uTime.value = elapsed;
    beamMat.uniforms.uOpacity.value = primary ? (obj.inRange ? 0.18 : 0.07) : 0;
    beamMat.uniforms.uColor.value.setHex(obj.inRange ? 0xffd288 : RENDER_PALETTE.cyan);
  }
  if (bracketGroup && bracketMat) {
    bracketGroup.visible = !obj.locked && primary;
    entry.refs.lockTighten = damp(entry.refs.lockTighten || 0, obj.inRange ? 1 : 0, 10, dt);
    const lt = entry.refs.lockTighten;
    bracketGroup.scale.setScalar(5.9 - lt * 2.35);
    bracketGroup.rotation.y += dt * (0.65 + lt * 1.85);
    bracketMat.color.setHex(lt > 0.35 ? 0xffd288 : RENDER_PALETTE.cyan);
    bracketMat.opacity = 0.15 + lt * 0.55;
  }
}

export const OBJECTIVE_MESH_SYNCERS = {
  dock(entry, obj, elapsed, _dt, _primaryTargetId, pulse) {
    const { outerRing, outerMat, fillDisc, fillMat } = entry.refs;
    outerRing.rotation.y = elapsed * 0.5;
    outerMat.opacity = obj.inRange ? 0.95 : 0.65 * pulse;
    outerMat.color.setHex(obj.inRange && !obj.speedQualified ? RENDER_PALETTE.gold : 0x4ade80);
    const p = clamp(obj.progress || 0, 0, 1);
    fillDisc.scale.setScalar(Math.max(0.06, p));
    fillMat.opacity = 0.16 + p * 0.42;
  },
  gate: syncGateOrBoostMesh,
  boost: syncGateOrBoostMesh,
  collect_crystal: syncPickupMesh,
  pickup_cell: syncPickupMesh,
  scan: syncScanBeaconMesh,
};

export function syncObjectiveMesh(entry, obj, elapsed, dt, primaryTargetId) {
  const pulse = 0.85 + 0.15 * Math.sin(elapsed * 4.5);
  const syncer = OBJECTIVE_MESH_SYNCERS[entry.kind] || syncScanBeaconMesh;
  syncer(entry, obj, elapsed, dt, primaryTargetId, pulse);
}

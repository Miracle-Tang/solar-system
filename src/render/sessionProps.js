import * as THREE from 'three';
import { damp } from '../core/math.js';
import { MAX_GHOST_POINTS, THERMAL_SHADOW_CONFIG } from '../game/constants.js';
import { RENDER_PALETTE, disposeObject3D, createIrregularRockGeometry } from './constants.js';
import { findClearMarker, getMarkerRadius, placeMissionMarker } from './props/markerOcclusion.js';
import { buildObjectiveMesh, syncObjectiveMesh } from './props/objectiveMeshes.js';
import { buildHazardMesh, syncHazardMesh } from './props/hazardMeshes.js';
import { buildProbeMesh, syncProbeMesh } from './props/probeMesh.js';
import { createTitanHazeMaterial, createShadowCorridorMaterial } from './shaders.js';

export { findClearMarker, createIrregularRockGeometry };

const MAX_STARDUST_INSTANCES = 64;
const SOLID_DEBRIS = new Set(['asteroid', 'rock', 'ice_shard']);

export function createSessionPropsManager(scene) {
  const root = new THREE.Group();
  root.name = 'SessionPropsRoot';
  scene.add(root);

  const objectiveMeshes = new Map();
  const hazardMeshes = new Map();
  let probeMesh = null;

  // Stardust crystals (InstancedMesh)
  const dustGeo = new THREE.OctahedronGeometry(0.54, 0);
  const dustMat = new THREE.MeshStandardMaterial({
    color: 0xffe49e,
    emissive: 0xffbe42,
    emissiveIntensity: 1.32,
    roughness: 0.14,
    metalness: 0.38,
  });
  const dustInstanced = new THREE.InstancedMesh(dustGeo, dustMat, MAX_STARDUST_INSTANCES);
  dustInstanced.count = 0;
  dustInstanced.frustumCulled = false;
  const lastDustColors = new Int32Array(MAX_STARDUST_INSTANCES).fill(-1);
  root.add(dustInstanced);

  // Best-Run Ghost Trajectory Line
  const ghostPositions = new Float32Array(MAX_GHOST_POINTS * 3);
  const ghostGeo = new THREE.BufferGeometry();
  ghostGeo.setAttribute('position', new THREE.BufferAttribute(ghostPositions, 3));
  ghostGeo.setAttribute('lineDistance', new THREE.BufferAttribute(new Float32Array(MAX_GHOST_POINTS), 1));
  ghostGeo.setDrawRange(0, 0);
  const ghostMat = new THREE.LineDashedMaterial({
    color: 0xc4b5fd,
    transparent: true,
    opacity: 0.34,
    dashSize: 1.8,
    gapSize: 1.2,
    depthWrite: false,
  });
  const ghostLine = new THREE.Line(ghostGeo, ghostMat);
  ghostLine.frustumCulled = false;
  ghostLine.visible = false;
  root.add(ghostLine);
  let cachedGhostPoints = null;

  // Mercury Shadow Cooling Corridor Overlay
  const shadowGeo = new THREE.PlaneGeometry(2, 1);
  shadowGeo.rotateX(-Math.PI / 2);
  shadowGeo.translate(0, 0, 0.5);
  const shadowMat = createShadowCorridorMaterial();
  const thermalShadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  thermalShadowMesh.visible = false;
  root.add(thermalShadowMesh);

  // Titan Atmospheric Amber Haze Overlay Ring
  const hazeGeo = new THREE.RingGeometry(4.0, 25, 64);
  hazeGeo.rotateX(-Math.PI / 2);
  const hazeMat = createTitanHazeMaterial();
  const titanHazeMesh = new THREE.Mesh(hazeGeo, hazeMat);
  titanHazeMesh.visible = false;
  root.add(titanHazeMesh);

  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();
  let elapsed = 0;
  const markerOrigin = new THREE.Vector3();
  const markerCandidate = new THREE.Vector3();
  const markerUp = new THREE.Vector3();
  const markerRight = new THREE.Vector3();
  const markerLeft = new THREE.Vector3();
  const markerDown = new THREE.Vector3();
  const markerView = { eye: null, offsetDirections: [markerUp, markerRight, markerLeft, markerDown] };
  const markerBlockers = [];

  function sync(session, dt = 0.016, vfx = null, reducedMotion = false, primaryTargetId = null, ghostPoints = null, camera = null) {
    if (!reducedMotion) elapsed += dt;
    if (!session) {
      root.visible = false;
      return;
    }
    root.visible = true;
    const planeY = session.planeY || 0;
    markerBlockers.length = 0;
    for (const body of session.bodyPositions.values()) markerBlockers.push(body);
    for (const hazard of session.hazards || []) {
      if (hazard.visible && SOLID_DEBRIS.has(hazard.type)) markerBlockers.push(hazard);
    }
    if (camera) {
      markerView.eye = camera.position;
      markerRight.setFromMatrixColumn(camera.matrixWorld, 0);
      markerUp.setFromMatrixColumn(camera.matrixWorld, 1);
      markerLeft.copy(markerRight).negate();
      markerDown.copy(markerUp).negate();
    }

    // 1. Sync Mission Objectives (place primary target first)
    let objs = session.objectives || [];
    const primaryIndex = objs.findIndex((obj) => obj.id === primaryTargetId);
    if (primaryIndex > 0) {
      objs = objs.slice();
      objs.unshift(objs.splice(primaryIndex, 1)[0]);
    }
    const activeObjIds = new Set();
    for (const obj of objs) {
      if (obj.kind === 'collect_stardust') continue;
      activeObjIds.add(obj.id);
      let entry = objectiveMeshes.get(obj.id);
      if (!entry) {
        entry = buildObjectiveMesh(obj);
        root.add(entry.group);
        objectiveMeshes.set(obj.id, entry);
      }

      if (obj.completed || (obj.locked && obj.scanCollect === false)) {
        entry.group.visible = false;
        continue;
      }
      markerOrigin.set(obj.x, obj.y ?? planeY, obj.z);
      const color = obj.kind === 'boost' ? RENDER_PALETTE.gold :
        (obj.kind === 'dock' || obj.kind === 'pickup_cell') ? RENDER_PALETTE.emerald : RENDER_PALETTE.cyan;
      placeMissionMarker(entry, markerOrigin, getMarkerRadius(obj), markerBlockers, camera && markerView, markerCandidate, color, dt);
      syncObjectiveMesh(entry, obj, elapsed, dt, primaryTargetId);
    }

    for (const [id, entry] of objectiveMeshes) {
      if (!activeObjIds.has(id)) {
        root.remove(entry.group);
        disposeObject3D(entry.group);
        objectiveMeshes.delete(id);
      }
    }

    // 2. Sync Stardust Crystals
    const dustList = session.stardust || [];
    const ship = session.ship;
    let visibleDust = 0;
    let dustColorDirty = false;
    for (let i = 0; i < dustList.length && visibleDust < MAX_STARDUST_INSTANCES; i++) {
      const d = dustList[i];
      if (d.collected) continue;
      const bob = Math.sin(elapsed * 3.8 + i * 0.9) * 0.35;
      const scale = d.magnetized ? 1.28 : 0.95 + 0.12 * Math.sin(elapsed * 5 + i);
      dummy.position.set(d.x, planeY + 0.55 + bob, d.z);
      dummy.rotation.set(elapsed * 1.1 + i, elapsed * 2.4 + i * 0.7, 0);
      dummy.scale.set(scale * 0.82, scale * 1.25, scale * 0.82);
      dummy.updateMatrix();
      dustInstanced.setMatrixAt(visibleDust, dummy.matrix);
      const colorHex = i % 2 === 0 ? 0xffd678 : 0x72ebff;
      if (lastDustColors[visibleDust] !== colorHex) {
        lastDustColors[visibleDust] = colorHex;
        tmpColor.setHex(colorHex);
        dustInstanced.setColorAt(visibleDust, tmpColor);
        dustColorDirty = true;
      }
      visibleDust++;

      if (d.magnetized && vfx && ship && Math.random() < 0.35) {
        vfx.emitMagnetTrail(d.x, d.z, ship.x, ship.z, planeY);
      }
    }
    dustInstanced.count = visibleDust;
    if (visibleDust > 0) {
      dustInstanced.instanceMatrix.needsUpdate = true;
      if (dustColorDirty && dustInstanced.instanceColor) dustInstanced.instanceColor.needsUpdate = true;
    }

    // 3. Sync Hidden Historical Probe Relic
    const probe = session.probe;
    if (probe?.visible && !probe.found) {
      if (!probeMesh) {
        probeMesh = buildProbeMesh(probe.id);
        root.add(probeMesh.group);
      }
      markerOrigin.set(probe.x, probe.y ?? planeY, probe.z);
      placeMissionMarker(probeMesh, markerOrigin, 3.3, markerBlockers, camera && markerView, markerCandidate, RENDER_PALETTE.violet, dt);
      syncProbeMesh(probeMesh, probe, elapsed);
    } else if (probeMesh) {
      probeMesh.group.visible = false;
    }

    // 4. Sync Hazards & Environmental Streams
    const hazList = session.hazards || [];
    const activeHazIds = new Set();
    for (const h of hazList) {
      activeHazIds.add(h.id);
      let entry = hazardMeshes.get(h.id);
      if (!entry) {
        entry = buildHazardMesh(h);
        root.add(entry.group);
        hazardMeshes.set(h.id, entry);
      }

      if (!h.visible) {
        entry.group.visible = false;
        continue;
      }
      entry.group.visible = true;
      entry.group.position.set(h.x, h.y ?? planeY, h.z);
      syncHazardMesh(entry, h, elapsed, dt, ship, session.phaseIndex);
    }

    for (const [id, entry] of hazardMeshes) {
      if (!activeHazIds.has(id)) {
        root.remove(entry.group);
        disposeObject3D(entry.group);
        hazardMeshes.delete(id);
      }
    }

    // 5. Sync Mercury Thermal Shadow Corridor Visual
    const thermal = session.level?.thermal;
    const focusBody = thermal && session.bodyPositions?.get(thermal.anchorBodyId || session.level.focusBodyId);
    if (thermal && focusBody) {
      thermalShadowMesh.visible = true;
      thermalShadowMesh.position.set(focusBody.x, planeY + 0.04, focusBody.z);
      const sunToBodyAngle = Math.atan2(focusBody.z, focusBody.x);
      thermalShadowMesh.rotation.y = -sunToBodyAngle + Math.PI / 2;
      thermalShadowMesh.scale.set(
        focusBody.size + (thermal.shadowExtraWidth ?? THERMAL_SHADOW_CONFIG.extraWidth),
        1,
        thermal.shadowLength ?? THERMAL_SHADOW_CONFIG.length
      );
      shadowMat.uniforms.uTime.value = elapsed;
      shadowMat.uniforms.uActive.value = damp(shadowMat.uniforms.uActive.value, ship?.inShadow ? 1 : 0, 8, dt);
    } else {
      thermalShadowMesh.visible = false;
    }

    // 6. Sync Titan Amber Atmospheric Haze Veil
    const titanPos = session.level?.amberHaze && session.bodyPositions?.get('titan');
    if (titanPos) {
      titanHazeMesh.visible = true;
      titanHazeMesh.position.set(titanPos.x, planeY + 0.4, titanPos.z);
      hazeMat.uniforms.uTime.value = elapsed;
      hazeMat.uniforms.uReveal.value = damp(
        hazeMat.uniforms.uReveal.value,
        session.sonarRevealTimer > 0 ? 1 : 0,
        5,
        dt
      );
      hazeMat.uniforms.uOpacity.value = damp(
        hazeMat.uniforms.uOpacity.value,
        session.sonarRevealTimer > 0 ? 0.22 : 0.36,
        6,
        dt
      );
    } else {
      titanHazeMesh.visible = false;
    }

    // 7. Sync Saved Best-Run Ghost Trail
    const anchor = session.bodyPositions?.get(session.level?.focusBodyId);
    if (Array.isArray(ghostPoints) && ghostPoints.length >= 2 && anchor) {
      if (ghostPoints !== cachedGhostPoints) {
        cachedGhostPoints = ghostPoints;
        const count = Math.min(ghostPoints.length, MAX_GHOST_POINTS);
        for (let i = 0; i < count; i++) {
          ghostPositions[i * 3] = ghostPoints[i][0];
          ghostPositions[i * 3 + 2] = ghostPoints[i][1];
        }
        ghostGeo.getAttribute('position').needsUpdate = true;
        ghostGeo.setDrawRange(0, count);
        const distances = ghostGeo.getAttribute('lineDistance');
        distances.array[0] = 0;
        for (let i = 1; i < count; i++) {
          const dx = ghostPositions[i * 3] - ghostPositions[(i - 1) * 3];
          const dz = ghostPositions[i * 3 + 2] - ghostPositions[(i - 1) * 3 + 2];
          distances.array[i] = distances.array[i - 1] + Math.hypot(dx, dz);
        }
        distances.needsUpdate = true;
      }
      ghostLine.position.set(anchor.x, planeY + 0.28, anchor.z);
      ghostLine.visible = true;
    } else {
      ghostLine.visible = false;
    }
  }

  function clear() {
    for (const entry of objectiveMeshes.values()) {
      root.remove(entry.group);
      disposeObject3D(entry.group);
    }
    objectiveMeshes.clear();
    for (const entry of hazardMeshes.values()) {
      root.remove(entry.group);
      disposeObject3D(entry.group);
    }
    hazardMeshes.clear();
    if (probeMesh) {
      root.remove(probeMesh.group);
      disposeObject3D(probeMesh.group);
      probeMesh = null;
    }
    dustInstanced.count = 0;
    ghostLine.visible = false;
    thermalShadowMesh.visible = false;
    titanHazeMesh.visible = false;
  }

  function dispose() {
    clear();
    scene.remove(root);
    dustInstanced.dispose();
    dustGeo.dispose();
    dustMat.dispose();
    ghostGeo.dispose();
    ghostMat.dispose();
    shadowGeo.dispose();
    shadowMat.dispose();
    hazeGeo.dispose();
    hazeMat.dispose();
  }

  return { sync, clear, dispose };
}

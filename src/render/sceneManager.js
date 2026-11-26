import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { clamp, damp } from '../core/math.js';
import { createSolarSystem, createSessionPropsManager } from './solarObjects.js';
import { createShipMesh } from './shipMesh.js';
import { createVfxSystem } from './vfx.js';

function createUnsupportedFallback() {
  return {
    supported: false,
    resize() {},
    setQuality() {},
    setReducedMotion() {},
    setCameraMode() {},
    syncSolarSystem() {},
    syncSession() {},
    emitVfx() {},
    projectToScreen() {
      return { x: 0, y: 0, visible: false, inFront: false };
    },
    render() {},
    disposeSession() {},
    dispose() {},
  };
}

/**
 * Main Three.js Scene Manager for SOLARIS: Orbital Odyssey.
 * Handles renderer, ACES Filmic tone mapping, optional UnrealBloomPass postprocessing,
 * dynamic camera modes ('title' | 'briefing' | 'chase' | 'tactical'),
 * 3D solar system sync, gameplay session props, spacecraft & VFX, and strict M4 thermal hygiene.
 */
export function createSceneManager(canvas, { quality = 'high', reducedMotion = false } = {}) {
  if (!canvas) {
    return createUnsupportedFallback();
  }

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
  } catch {
    return createUnsupportedFallback();
  }

  let currentQuality = quality === 'standard' ? 'standard' : 'high';
  let isReducedMotion = Boolean(reducedMotion);
  let width = Math.max(1, canvas.clientWidth || window.innerWidth || 1280);
  let height = Math.max(1, canvas.clientHeight || window.innerHeight || 800);
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  renderer.setPixelRatio(dpr);
  renderer.setSize(width, height, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x03050d);

  const camera = new THREE.PerspectiveCamera(52, width / height, 0.5, 3600);
  camera.position.set(110, 56, 132);
  camera.lookAt(12, 0, 10);

  // ---------------- Lighting System ----------------
  // Primary warm solar light at origin (decay=0 so outer ice giants stay crisply illuminated)
  const sunLight = new THREE.PointLight(0xfff1d6, 3.1, 0, 0);
  sunLight.position.set(0, 0, 0);
  scene.add(sunLight);

  // Soft cosmic hemisphere fill so planet night sides show readable contour detail
  const hemiLight = new THREE.HemisphereLight(0x5274b8, 0x0d152e, 0.44);
  scene.add(hemiLight);

  const ambientLight = new THREE.AmbientLight(0x182442, 0.24);
  scene.add(ambientLight);

  // ---------------- Post-Processing (High Quality Bloom) ----------------
  let composer = null;
  let bloomPass = null;

  function buildComposer() {
    if (composer) {
      composer.dispose();
      composer = null;
      bloomPass = null;
    }
    const renderPass = new RenderPass(scene, camera);
    bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      0.46, // Subtle cinema bloom strength (never washes out details)
      0.42, // Radius
      0.84  // High threshold: only Sun, engine flames, scan pulses, crystals & shields bloom
    );
    const outputPass = new OutputPass();

    composer = new EffectComposer(renderer);
    composer.setPixelRatio(dpr);
    composer.setSize(width, height);
    composer.addPass(renderPass);
    composer.addPass(bloomPass);
    composer.addPass(outputPass);
  }

  if (currentQuality === 'high') {
    buildComposer();
  }

  // ---------------- Core 3D Subsystems ----------------
  const solarSystem = createSolarSystem(scene);
  const sessionProps = createSessionPropsManager(scene);
  const shipMesh = createShipMesh();
  shipMesh.group.visible = false;
  scene.add(shipMesh.group);
  scene.add(shipMesh.trajectoryLine);

  const vfx = createVfxSystem(scene);

  // ---------------- Camera State Machine ----------------
  let cameraMode = 'title';
  let focusBodyId = 'earth';
  let cameraTime = 0;
  let lastShip = null;
  let lastGravityInfo = null;
  let currentFov = 52;

  const camPos = camera.position.clone();
  const camTarget = new THREE.Vector3(10, 0, 8);
  const desiredPos = new THREE.Vector3();
  const desiredTarget = new THREE.Vector3();
  const tmpForward = new THREE.Vector3();
  const tmpRight = new THREE.Vector3();
  const upAxis = new THREE.Vector3(0, 1, 0);
  const shakeVec = new THREE.Vector3();
  const projVec = new THREE.Vector3();

  function computeBriefingCamera(bodyId, timeVal, outPos, outTarget) {
    const pos = solarSystem.getBodyPosition(bodyId);
    const size = solarSystem.getBodySize(bodyId);
    const isSaturn = bodyId === 'saturn';
    const isComet = bodyId === 'comet';
    const dist = isSaturn
      ? size * 4.9 + 16
      : isComet
        ? 30
        : Math.max(24, size * 4.1 + 12);
    const height = isSaturn
      ? size * 2.55 + 15
      : isComet
        ? 15
        : size * 1.45 + 7.5;

    const sweep = isReducedMotion ? 0.0 : Math.sin(timeVal * 0.16) * 0.22;
    const sunAngle = Math.atan2(-pos.z, -pos.x);
    // For Saturn, position on the -X sunlit side so axial tilt opens the rings & planet shadow dramatically!
    const camAngle = isSaturn ? sunAngle - 0.86 + sweep : sunAngle + 0.56 + sweep;

    outPos.set(
      pos.x + Math.cos(camAngle) * dist,
      (pos.y || 0) + height,
      pos.z + Math.sin(camAngle) * dist
    );

    // Offset look-at slightly toward camera-left so the hero planet sits cleanly in the unobstructed right ~62% of viewport
    tmpForward.set(pos.x - outPos.x, (pos.y || 0) - outPos.y, pos.z - outPos.z).normalize();
    tmpRight.crossVectors(tmpForward, upAxis).normalize();
    const rightShift = dist * (isSaturn ? 0.17 : 0.185);
    outTarget.set(
      pos.x - tmpRight.x * rightShift,
      pos.y || 0,
      pos.z - tmpRight.z * rightShift
    );
  }

  // Initialize solar system to an iconic default formation right away
  solarSystem.update(0, 0, null, null, isReducedMotion);

  function resize() {
    width = Math.max(1, canvas.clientWidth || window.innerWidth || 1280);
    height = Math.max(1, canvas.clientHeight || window.innerHeight || 800);
    dpr = Math.min(window.devicePixelRatio || 1, 2);

    camera.aspect = width / height;
    camera.updateProjectionMatrix();

    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);

    if (composer) {
      composer.setPixelRatio(dpr);
      composer.setSize(width, height);
    }
    if (bloomPass) {
      bloomPass.resolution.set(width, height);
    }
    solarSystem.setPixelRatio(dpr);
    vfx.setPixelRatio(dpr);
  }

  function setQuality(q) {
    const next = q === 'standard' ? 'standard' : 'high';
    if (next === currentQuality) return;
    currentQuality = next;
    if (currentQuality === 'high') {
      buildComposer();
    } else if (composer) {
      composer.dispose();
      composer = null;
      bloomPass = null;
    }
  }

  function setReducedMotion(flag) {
    isReducedMotion = Boolean(flag);
  }

  function setCameraMode(mode, nextFocusBodyId = null) {
    cameraMode = mode || 'title';
    if (nextFocusBodyId) {
      focusBodyId = nextFocusBodyId;
    }
    if (cameraMode === 'briefing') {
      computeBriefingCamera(focusBodyId, cameraTime, desiredPos, desiredTarget);
      if (camPos.distanceTo(desiredPos) > 75) {
        camPos.copy(desiredPos);
        camTarget.copy(desiredTarget);
        camera.position.copy(camPos);
        camera.lookAt(camTarget);
      }
      return;
    }
    // Snap cleanly closer when entering chase/tactical from a distant star region
    if ((cameraMode === 'chase' || cameraMode === 'tactical') && lastShip) {
      const dist = Math.hypot(camPos.x - lastShip.x, camPos.z - lastShip.z);
      if (dist > 140) {
        const fx = lastShip.forwardX ?? Math.cos(lastShip.angle || 0);
        const fz = lastShip.forwardZ ?? Math.sin(lastShip.angle || 0);
        camTarget.set(lastShip.x, 0, lastShip.z);
        camPos.set(
          lastShip.x - fx * 26,
          cameraMode === 'tactical' ? 76 : 24,
          lastShip.z - fz * 26 + (cameraMode === 'tactical' ? 32 : 8)
        );
      }
    }
  }

  let syncedThisFrame = false;

  function syncSolarSystem(simTimeSec, bodiesSnapshot = null) {
    syncedThisFrame = true;
    solarSystem.update(simTimeSec, 0.016, bodiesSnapshot, lastGravityInfo, isReducedMotion);
  }

  function syncSession(session, dt = 0.016) {
    syncedThisFrame = true;
    const safeDt = clamp(Number.isFinite(dt) ? dt : 0.016, 0, 0.05);
    if (!session) {
      shipMesh.group.visible = false;
      shipMesh.setTrajectory(null, false);
      sessionProps.sync(null, safeDt, vfx);
      lastShip = null;
      lastGravityInfo = null;
      return;
    }

    const ship = session.ship;
    lastShip = ship;
    lastGravityInfo = ship?.nearestGravityBody || null;

    // Sync solar system bodies using session's live positions
    solarSystem.update(
      session.simTimeSec || 0,
      safeDt,
      session.bodyPositions || session.bodies || null,
      lastGravityInfo,
      isReducedMotion
    );

    if (cameraMode === 'briefing') {
      computeBriefingCamera(focusBodyId, cameraTime, desiredPos, desiredTarget);
      if (camPos.distanceTo(desiredPos) > 75) {
        camPos.copy(desiredPos);
        camTarget.copy(desiredTarget);
        camera.position.copy(camPos);
        camera.lookAt(camTarget);
      }
    }

    // Sync spacecraft mesh & trajectory preview
    if (ship) {
      shipMesh.group.visible = true;
      shipMesh.update(ship, safeDt, isReducedMotion);
      const traj = session.trajectory;
      const showTraj =
        Array.isArray(traj) &&
        traj.length >= 2 &&
        ((ship.gravityStrength || 0) > 0.1 || ship.braking || (ship.boostTimer || 0) > 0);
      const trajOpacity = ship.braking ? 0.72 : clamp(0.28 + (ship.gravityStrength || 0) * 0.58, 0.28, 0.8);
      shipMesh.setTrajectory(traj, showTraj, trajOpacity);
    } else {
      shipMesh.group.visible = false;
      shipMesh.setTrajectory(null, false);
    }

    // Sync mission objectives, stardust, hidden probe & hazards
    sessionProps.sync(session, safeDt, vfx);
  }

  function emitVfx(type, payload = {}) {
    vfx.emit(type, payload);
    if (type === 'damage') {
      shipMesh.flashShield(1.0);
    } else if (type === 'dash' || type === 'boost') {
      shipMesh.flashShield(0.45);
    }
  }

  function updateCamera(dt) {
    cameraTime += dt;
    let targetFov = 52;
    let lerpRate = 4.5;

    if (cameraMode === 'title') {
      // Majestic slow sweeping showcase across the boiling Sun & inner/outer planets
      const orbitAngle = (isReducedMotion ? 0.55 : 0.55 + cameraTime * 0.062);
      const r = 158;
      const h = 54 + (isReducedMotion ? 0 : Math.sin(cameraTime * 0.14) * 10);
      desiredPos.set(Math.cos(orbitAngle) * r, h, Math.sin(orbitAngle) * r);
      desiredTarget.set(Math.cos(orbitAngle + 1.1) * 26, -2, Math.sin(orbitAngle + 1.1) * 26);
      lerpRate = 2.4;
      targetFov = 50;
    } else if (cameraMode === 'briefing') {
      // Hero close-up sweeping smoothly around the level's featured planet (framed clear of left briefing card)
      computeBriefingCamera(focusBodyId, cameraTime, desiredPos, desiredTarget);
      lerpRate = 3.8;
      targetFov = 48;
    } else if (cameraMode === 'tactical' && lastShip) {
      // Elevated strategic overview centered smoothly on ship & surrounding theater
      const vx = lastShip.vx || 0;
      const vz = lastShip.vz || 0;
      desiredTarget.set(lastShip.x + vx * 0.25, 0, lastShip.z + vz * 0.25);
      desiredPos.set(lastShip.x + vx * 0.12, 86, lastShip.z + 44 + vz * 0.12);
      lerpRate = 5.2;
      targetFov = 50;
    } else if (lastShip) {
      // Dynamic angled third-person 'chase' camera with velocity look-ahead & warp FOV punch
      const fx = lastShip.forwardX ?? Math.cos(lastShip.angle || 0);
      const fz = lastShip.forwardZ ?? Math.sin(lastShip.angle || 0);
      const vx = lastShip.vx || 0;
      const vz = lastShip.vz || 0;
      const speed = lastShip.speed ?? Math.hypot(vx, vz);
      const isDash = (lastShip.dashTimer || 0) > 0;
      const isBoost = (lastShip.boostTimer || 0) > 0;

      // Blend oblique south-trailing offset with behind-ship framing for effortless XZ plane piloting
      const backDist = 23 + clamp(speed * 0.14, 0, 7);
      const heightOff = 24 + clamp(speed * 0.08, 0, 5);
      desiredPos.set(
        lastShip.x - fx * backDist * 0.62,
        heightOff,
        lastShip.z - fz * backDist * 0.62 + 16.5
      );
      desiredTarget.set(
        lastShip.x + fx * 6.5 + vx * 0.22,
        0,
        lastShip.z + fz * 6.5 + vz * 0.22
      );
      lerpRate = 6.2;

      if (!isReducedMotion) {
        targetFov = isDash ? 64 : isBoost ? 60 : 52 + clamp(speed / 34, 0, 1) * 4.5;
      }
    } else {
      desiredPos.set(110, 56, 132);
      desiredTarget.set(0, 0, 0);
    }

    camPos.x = damp(camPos.x, desiredPos.x, lerpRate, dt);
    camPos.y = damp(camPos.y, desiredPos.y, lerpRate, dt);
    camPos.z = damp(camPos.z, desiredPos.z, lerpRate, dt);

    camTarget.x = damp(camTarget.x, desiredTarget.x, lerpRate * 1.15, dt);
    camTarget.y = damp(camTarget.y, desiredTarget.y, lerpRate * 1.15, dt);
    camTarget.z = damp(camTarget.z, desiredTarget.z, lerpRate * 1.15, dt);

    currentFov = damp(currentFov, targetFov, 7.5, dt);
    if (Math.abs(camera.fov - currentFov) > 0.02) {
      camera.fov = currentFov;
      camera.updateProjectionMatrix();
    }

    vfx.getShakeOffset(shakeVec, isReducedMotion);
    camera.position.copy(camPos).add(shakeVec);
    camera.lookAt(camTarget);
  }

  function projectToScreen(x, y = 0, z = 0) {
    projVec.set(x, y, z);
    projVec.project(camera);
    const inFront = projVec.z >= -1 && projVec.z <= 1;
    let sx = (projVec.x * 0.5 + 0.5) * width;
    let sy = (-projVec.y * 0.5 + 0.5) * height;

    if (!inFront) {
      // Mirror behind-camera coordinates so HUD edge pointers still indicate true direction
      sx = width - sx;
      sy = height - sy;
    }

    const margin = 26;
    const visible =
      inFront &&
      sx >= margin &&
      sx <= width - margin &&
      sy >= margin &&
      sy <= height - margin;

    return { x: sx, y: sy, visible, inFront };
  }

  let passiveSimTime = 0;

  function render(dt = 0.016) {
    const safeDt = clamp(Number.isFinite(dt) ? dt : 0.016, 0, 0.05);

    // When on Title / Map screen without external sync, keep the 3D Solar System gracefully alive
    if (!syncedThisFrame && !lastShip) {
      passiveSimTime += safeDt * 0.6;
      solarSystem.update(passiveSimTime, safeDt, null, null, isReducedMotion);
    }
    syncedThisFrame = false;

    const cometPos = solarSystem.getBodyPosition('comet');
    vfx.update(safeDt, {
      ship: lastShip,
      shipMesh: lastShip ? shipMesh : null,
      cometPos,
      reducedMotion: isReducedMotion,
    });

    updateCamera(safeDt);

    if (currentQuality === 'high' && composer) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
  }

  function disposeSession() {
    sessionProps.clear();
    vfx.reset();
    shipMesh.group.visible = false;
    shipMesh.setTrajectory(null, false);
    lastShip = null;
    lastGravityInfo = null;
  }

  function dispose() {
    disposeSession();
    sessionProps.dispose();
    shipMesh.dispose();
    vfx.dispose();
    solarSystem.dispose();
    if (composer) {
      composer.dispose();
      composer = null;
    }
    renderer.dispose();
  }

  return {
    supported: true,
    resize,
    setQuality,
    setReducedMotion,
    setCameraMode,
    syncSolarSystem,
    syncSession,
    emitVfx,
    projectToScreen,
    render,
    disposeSession,
    dispose,
  };
}

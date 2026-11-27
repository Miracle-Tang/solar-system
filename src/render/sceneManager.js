import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { clamp, damp } from '../core/math.js';
import { createSolarSystem } from './solarObjects.js';
import { createSessionPropsManager } from './sessionProps.js';
import { disposeAllCachedTextures } from './textures.js';
import { createShipMesh } from './shipMesh.js';
import { createVfxSystem } from './vfx.js';
import { CinematicFinishShader } from './shaders.js';

const PERFORMANCE_PIXEL_BUDGET = 1280 * 720;
const PERFORMANCE_SCALES = [1, 0.85, 0.7, 0.6, 0.5];
const FRAME_SAMPLE_COUNT = 36;

export function createFrameBudget() {
  let qualityStep = 0;
  let frames = 0;
  let slowFrames = 0;
  let fastFrames = 0;
  let fastWindows = 0;

  function resetSamples() {
    frames = 0;
    slowFrames = 0;
    fastFrames = 0;
    fastWindows = 0;
  }

  return {
    get scale() {
      return PERFORMANCE_SCALES[qualityStep];
    },
    resetSamples,
    sample(elapsedSec) {
      frames++;
      if (elapsedSec > 0.022) slowFrames++;
      if (elapsedSec <= 0.019) fastFrames++;
      if (frames < FRAME_SAMPLE_COUNT) return false;

      const previousStep = qualityStep;
      if (slowFrames >= FRAME_SAMPLE_COUNT * 2 / 3) {
        qualityStep = Math.min(qualityStep + 1, PERFORMANCE_SCALES.length - 1);
      }
      fastWindows = fastFrames >= FRAME_SAMPLE_COUNT * 0.9 ? fastWindows + 1 : 0;
      if (fastWindows >= 5) {
        qualityStep = Math.max(0, qualityStep - 1);
        fastWindows = 0;
      }

      frames = 0;
      slowFrames = 0;
      fastFrames = 0;
      return qualityStep !== previousStep;
    },
  };
}

function createUnsupportedFallback() {
  return {
    supported: false,
    resize() {},
    adaptResolution() {},
    resetFrameBudget() {},
    setQuality() {},
    setReducedMotion() {},
    setCameraMode() {},
    setShipSkin() {},
    orbitPhoto() {},
    zoomPhoto() {},
    setPhotoFov() {},
    resetPhotoView() {},
    captureWallpaperDataUrl() { return null; },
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

export function getWallpaperFrame(width, height, cinema) {
  const aspect = 2.39;
  const cropWidth = cinema ? Math.min(width, Math.max(1, Math.round(height * aspect))) : width;
  const cropHeight = cinema ? Math.min(height, Math.max(1, Math.round(width / aspect))) : height;
  return {
    x: Math.floor((width - cropWidth) / 2),
    y: Math.floor((height - cropHeight) / 2),
    width: cropWidth,
    height: cropHeight,
  };
}

export function projectViewPoint(point, camera, width, height) {
  const depth = -point.z;
  const projection = camera.projectionMatrix.elements;
  const distance = Math.max(Math.abs(depth), camera.near);
  const x = (0.5 + (point.x * projection[0]) / (2 * distance)) * width;
  const y = (0.5 - (point.y * projection[5]) / (2 * distance)) * height;
  const inFront = depth > 0;
  const margin = 26;
  const visible = depth >= camera.near && depth <= camera.far &&
    x >= margin && x <= width - margin && y >= margin && y <= height - margin;
  return { x, y, visible, inFront };
}

/**
 * Main Three.js Scene Manager for SOLARIS: Orbital Odyssey.
 * Handles renderer, ACES Filmic tone mapping, optional UnrealBloomPass postprocessing,
 * dynamic camera modes ('title' | 'briefing' | 'chase' | 'tactical'),
 * 3D solar system sync, gameplay session props, spacecraft & VFX, and strict M4 thermal hygiene.
 */
export function createSceneManager(canvas, { quality = 'standard', reducedMotion = false } = {}) {
  if (!canvas) {
    return createUnsupportedFallback();
  }

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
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
  const frameBudget = createFrameBudget();
  let dpr = getPlaybackDpr();

  renderer.setDrawingBufferSize(width, height, dpr);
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
  const sunLight = new THREE.PointLight(0xfff1d6, 3.25, 0, 0);
  sunLight.position.set(0, 0, 0);
  scene.add(sunLight);

  // Restrained deep-space hemisphere fill so day/night contrast feels cinematic
  const hemiLight = new THREE.HemisphereLight(0x4b6cb0, 0x091024, 0.24);
  scene.add(hemiLight);

  const ambientLight = new THREE.AmbientLight(0x14203d, 0.12);
  scene.add(ambientLight);

  // ---------------- Post-Processing (High Quality Bloom + Cinema Finish) ----------------
  let composer = null;
  let finishPass = null;

  function disposeComposer() {
    if (!composer) return;
    for (const pass of composer.passes) {
      if (typeof pass.dispose === 'function') pass.dispose();
    }
    composer.dispose();
    composer = null;
    finishPass = null;
  }

  function buildComposer() {
    const rtWidth = Math.max(1, Math.round(width * dpr));
    const rtHeight = Math.max(1, Math.round(height * dpr));
    const rtOptions = { type: THREE.HalfFloatType };
    if (renderer.capabilities.isWebGL2) {
      rtOptions.samples = 4;
    }
    const renderTarget = new THREE.WebGLRenderTarget(rtWidth, rtHeight, rtOptions);
    renderTarget.texture.name = 'SolarisComposer.rt1';

    const renderPass = new RenderPass(scene, camera);
    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      0.42,
      0.52,
      0.82
    );
    finishPass = new ShaderPass(CinematicFinishShader);
    const outputPass = new OutputPass();

    composer = new EffectComposer(renderer, renderTarget);
    composer.setPixelRatio(dpr);
    composer.setSize(width, height);
    composer.addPass(renderPass);
    composer.addPass(bloomPass);
    composer.addPass(finishPass);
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
  scene.add(shipMesh.compassRoot);
  scene.add(shipMesh.trailGroup);
  scene.add(shipMesh.trajectoryLine);

  const vfx = createVfxSystem(scene);

  // ---------------- Camera State Machine ----------------
  let cameraMode = 'title';
  let focusBodyId = 'earth';
  let cameraTime = 0;
  let lastShip = null;
  let lastGravityInfo = null;
  let currentFov = 52;
  let warpAmount = 0;

  // Interactive Photo / Wallpaper Mode orbit parameters
  const photoState = {
    yaw: 0.6,
    pitch: 0.32,
    dist: 26,
    fov: 45,
    anchorMode: 'auto', // 'auto' | 'ship' | 'body'
  };

  function resetPhotoView() {
    const bodySize = solarSystem.getBodySize(focusBodyId);
    const pos = solarSystem.getBodyPosition(focusBodyId);
    const sunAngle = pos ? Math.atan2(pos.z, pos.x) + Math.PI : 0.65;
    photoState.yaw = lastShip ? 0.65 : sunAngle + 0.52;
    photoState.pitch = 0.28;
    photoState.dist = lastShip ? 22 : Math.max(15, bodySize * 3.4 + 7.5);
    photoState.fov = 45;
  }

  function orbitPhoto(deltaYaw, deltaPitch) {
    photoState.yaw += deltaYaw;
    photoState.pitch = clamp(photoState.pitch + deltaPitch, -1.25, 1.25);
  }

  function zoomPhoto(delta) {
    photoState.dist = clamp(photoState.dist + delta, 7, 260);
  }

  function setPhotoFov(fov) {
    photoState.fov = clamp(Number(fov) || 45, 28, 72);
  }

  const camPos = camera.position.clone();
  const camTarget = new THREE.Vector3(10, 0, 8);
  const desiredPos = new THREE.Vector3();
  const desiredTarget = new THREE.Vector3();
  const tmpForward = new THREE.Vector3();
  const tmpRight = new THREE.Vector3();
  const upAxis = new THREE.Vector3(0, 1, 0);
  const shakeVec = new THREE.Vector3();
  const projVec = new THREE.Vector3();

  function computeBriefingCamera(bodyId, timeVal, outPos, outTarget, isPreview = false) {
    const pos = solarSystem.getBodyPosition(bodyId);
    const size = solarSystem.getBodySize(bodyId);
    const sweep = isReducedMotion ? 0.0 : Math.sin(timeVal * 0.16) * 0.18;
    const sunAngle = Math.atan2(-pos.z, -pos.x);

    let dist = Math.max(22, size * 4.1 + 11.5);
    let height = size * 1.45 + 7.2;
    let camAngle = sunAngle + 0.56 + sweep;
    let rightBias = isPreview ? 0.08 : 0.185;

    if (bodyId === 'saturn') {
      dist = size * 4.9 + 16;
      height = size * 2.55 + 15;
      // -X sunlit side opens Saturn's axial-tilted rings & geometric planet shadow dramatically
      camAngle = sunAngle - 0.86 + sweep;
      rightBias = isPreview ? 0.07 : 0.17;
    } else if (bodyId === 'titan') {
      // Frame golden-amber Titan in foreground with Saturn & its glowing rings gleaming behind it!
      const satPos = solarSystem.getBodyPosition('saturn');
      const awaySatAngle = Math.atan2(pos.z - satPos.z, pos.x - satPos.x);
      dist = 17.5;
      height = 7.4;
      // Blend away-from-Saturn sightline with slight sunlit angle so Titan has a glowing amber crescent + Saturn backdrop
      camAngle = awaySatAngle + 0.34 + sweep * 0.65;
      rightBias = isPreview ? 0.06 : 0.17;
    } else if (bodyId === 'mercury') {
      // Dramatic sunlit/shadow terminator close-up with boiling Sun gleaming nearby
      dist = 18.5;
      height = 6.2;
      camAngle = sunAngle + 1.15 + sweep * 0.6;
      rightBias = isPreview ? 0.06 : 0.18;
    } else if (bodyId === 'uranus') {
      // Ensure strong +-X component so Uranus's 98 deg vertical tilted ring is displayed wide & unmistakable
      dist = size * 4.3 + 13;
      height = size * 1.4 + 6.5;
      const candA = sunAngle + 0.58;
      const candB = sunAngle + 1.18;
      const candC = sunAngle - 1.18;
      const best =
        Math.abs(Math.cos(candA)) >= 0.66
          ? candA
          : Math.abs(Math.cos(candB)) >= Math.abs(Math.cos(candC))
            ? candB
            : candC;
      camAngle = best + sweep * 0.7;
      rightBias = isPreview ? 0.07 : 0.18;
    } else if (bodyId === 'neptune') {
      dist = size * 4.1 + 12;
      height = size * 1.35 + 6.5;
      camAngle = sunAngle + 0.52 + sweep;
    } else if (bodyId === 'ceres') {
      dist = 15.5;
      height = 5.2;
      camAngle = sunAngle + 0.52 + sweep * 0.7;
      rightBias = isPreview ? 0.06 : 0.175;
    } else if (bodyId === 'pluto') {
      // Close-up framing Tombaugh Regio heart plain with icy Kuiper rocks sparkling behind
      dist = 16.5;
      height = 5.4;
      camAngle = sunAngle + 0.44 + sweep * 0.7;
      rightBias = isPreview ? 0.06 : 0.175;
    } else if (bodyId === 'comet') {
      dist = 28;
      height = 14.5;
      camAngle = sunAngle + 0.72 + sweep;
      rightBias = isPreview ? 0.06 : 0.16;
    }

    outPos.set(
      pos.x + Math.cos(camAngle) * dist,
      (pos.y || 0) + height,
      pos.z + Math.sin(camAngle) * dist
    );

    // Offset look-at slightly toward camera-left so the hero planet sits cleanly in the unobstructed right ~62%
    tmpForward.set(pos.x - outPos.x, (pos.y || 0) - outPos.y, pos.z - outPos.z).normalize();
    tmpRight.crossVectors(tmpForward, upAxis).normalize();
    const rightShift = dist * rightBias;
    outTarget.set(
      pos.x - tmpRight.x * rightShift,
      pos.y || 0,
      pos.z - tmpRight.z * rightShift
    );
  }

  // Initialize solar system to an iconic default formation right away
  solarSystem.update(0, 0, null, null, isReducedMotion, currentQuality === 'standard');

  function getPhotoDpr() {
    return Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(3840 * 2160 / (width * height)));
  }

  function getPlaybackDpr() {
    if (currentQuality === 'high') return getPhotoDpr();
    const cappedDpr = Math.min(window.devicePixelRatio || 1, 1, Math.sqrt(PERFORMANCE_PIXEL_BUDGET / (width * height)));
    return cappedDpr * frameBudget.scale;
  }

  function updateDrawBuffer() {
    dpr = getPlaybackDpr();
    renderer.setDrawingBufferSize(width, height, dpr);

    if (composer) {
      composer.setPixelRatio(dpr);
      composer.setSize(width, height);
    }
    solarSystem.setPixelRatio(dpr);
    vfx.setPixelRatio(dpr);
  }

  function resize() {
    width = Math.max(1, canvas.clientWidth || window.innerWidth || 1280);
    height = Math.max(1, canvas.clientHeight || window.innerHeight || 800);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    frameBudget.resetSamples();
    updateDrawBuffer();
  }

  function adaptResolution(elapsedSec) {
    if (currentQuality === 'standard' && frameBudget.sample(elapsedSec)) updateDrawBuffer();
  }

  function setQuality(q) {
    const next = q === 'standard' ? 'standard' : 'high';
    if (next === currentQuality) return;
    currentQuality = next;
    disposeComposer();
    resize();
    if (currentQuality === 'high') buildComposer();
  }

  function setReducedMotion(flag) {
    isReducedMotion = Boolean(flag);
  }

  function ensureFocusClusterTextures(bodyId) {
    if (!bodyId) return;
    solarSystem.ensureBodyTextures(bodyId);
    if (bodyId === 'titan' || bodyId === 'enceladus') {
      solarSystem.ensureBodyTextures(['saturn', 'titan', 'enceladus']);
    } else if (bodyId === 'earth' || bodyId === 'moon') {
      solarSystem.ensureBodyTextures(['earth', 'moon']);
    } else if (bodyId === 'jupiter') {
      solarSystem.ensureBodyTextures(['jupiter', 'io', 'europa', 'ganymede', 'callisto']);
    } else if (bodyId === 'uranus' || bodyId === 'neptune') {
      solarSystem.ensureBodyTextures(['uranus', 'neptune']);
    }
  }

  function setCameraMode(mode, nextFocusBodyId = null) {
    const startingFlight = cameraMode === 'briefing' || cameraMode === 'preview' || cameraMode === 'title' || cameraMode === 'observatory';
    const prevMode = cameraMode;
    const prevBodyId = focusBodyId;
    cameraMode = mode || 'title';
    if (nextFocusBodyId) {
      focusBodyId = nextFocusBodyId;
    }
    if (cameraMode === 'photo' && prevMode !== 'photo') {
      ensureFocusClusterTextures(focusBodyId);
      resetPhotoView();
      updateCamera(0, true);
      return;
    }
    if (cameraMode === 'briefing') {
      ensureFocusClusterTextures(focusBodyId);
      computeBriefingCamera(focusBodyId, cameraTime, desiredPos, desiredTarget, false);
      if (camPos.distanceTo(desiredPos) > 75) {
        camPos.copy(desiredPos);
        camTarget.copy(desiredTarget);
        camera.position.copy(camPos);
        camera.lookAt(camTarget);
      }
      return;
    }
    if (cameraMode === 'preview' || cameraMode === 'observatory') {
      ensureFocusClusterTextures(focusBodyId);
      computeBriefingCamera(focusBodyId, cameraTime, desiredPos, desiredTarget, true);
      if (cameraMode === 'observatory' && (prevMode !== 'observatory' || prevBodyId !== focusBodyId || camPos.distanceTo(desiredPos) > 45)) {
        updateCamera(0, true);
      } else if (camPos.distanceTo(desiredPos) > 220) {
        camPos.lerp(desiredPos, 0.55);
        camTarget.lerp(desiredTarget, 0.55);
      }
      return;
    }
    // Snap cleanly closer when entering chase/tactical from a distant star region
    if ((cameraMode === 'chase' || cameraMode === 'tactical') && lastShip) {
      if (startingFlight) {
        updateCamera(0, true);
        return;
      }
      const dist = Math.hypot(camPos.x - lastShip.x, camPos.z - lastShip.z);
      if (dist > 140) {
        const fx = lastShip.forwardX ?? Math.cos(lastShip.angle || 0);
        const fz = lastShip.forwardZ ?? Math.sin(lastShip.angle || 0);
        const sy = lastShip.y || 0;
        camTarget.set(lastShip.x, sy, lastShip.z);
        camPos.set(
          lastShip.x - fx * 26,
          sy + (cameraMode === 'tactical' ? 76 : 24),
          lastShip.z - fz * 26 + (cameraMode === 'tactical' ? 32 : 8)
        );
      }
    }
  }

  let syncedThisFrame = false;

  function syncSolarSystem(simTimeSec, dt = 0.016) {
    syncedThisFrame = true;
    solarSystem.update(
      simTimeSec,
      dt,
      null,
      lastGravityInfo,
      isReducedMotion,
      currentQuality === 'standard',
      camera.position
    );
  }

  function syncSession(session, dt = 0.016, primaryTarget = null, ghostPoints = null) {
    syncedThisFrame = true;
    const safeDt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.05);
    if (!session) {
      shipMesh.group.visible = false;
      shipMesh.setTrajectory(null, false);
      sessionProps.sync(null, safeDt, vfx);
      lastShip = null;
      lastGravityInfo = null;
      return;
    }

    if (session.level) {
      ensureFocusClusterTextures(session.level.focusBodyId);
      if (Array.isArray(session.level.unlockBodyIds)) {
        solarSystem.ensureBodyTextures(session.level.unlockBodyIds);
      }
    }

    const inBriefing = session.state === 'briefing';
    const ship = inBriefing ? null : session.ship;
    lastShip = ship;
    lastGravityInfo = ship?.nearestGravityBody || null;

    // Sync solar system bodies using session's live positions
    solarSystem.update(
      session.simTimeSec || 0,
      safeDt,
      session.bodyPositions || session.bodies || null,
      lastGravityInfo,
      isReducedMotion,
      currentQuality === 'standard',
      camera.position,
      session.freeRoamOrbitOnly ? null : ship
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

    // Sync spacecraft mesh, world-space compass chevron, ribbon trails & trajectory preview
    if (ship) {
      shipMesh.group.visible = !session.freeRoamOrbitOnly;
      shipMesh.update(ship, safeDt, isReducedMotion);

      shipMesh.setCompassTarget(
        ship,
        session.state === 'playing' && !session.isFreeRoam ? primaryTarget : null,
        safeDt,
        isReducedMotion
      );

      const traj = session.trajectory;
      const showTraj =
        !session.freeRoamOrbitOnly &&
        Array.isArray(traj) &&
        traj.length >= 2 &&
        ((ship.gravityStrength || 0) > 0.1 || ship.braking || (ship.boostTimer || 0) > 0);
      const trajOpacity = ship.braking ? 0.72 : clamp(0.28 + (ship.gravityStrength || 0) * 0.58, 0.28, 0.8);
      shipMesh.setTrajectory(traj, showTraj, trajOpacity);
    } else {
      shipMesh.group.visible = false;
      shipMesh.setCompassTarget(null, null, safeDt, isReducedMotion);
      shipMesh.setTrajectory(null, false);
    }

    // Sync mission objectives, stardust, hidden probe & hazards
    sessionProps.sync(inBriefing ? null : session, safeDt, vfx, isReducedMotion, primaryTarget?.id, ghostPoints, camera);
  }

  function emitVfx(type, payload = {}) {
    vfx.emit(type, payload);
    if (type === 'damage') {
      shipMesh.flashShield(1.0);
    } else if (type === 'dash' || type === 'boost' || type === 'slingshot') {
      shipMesh.flashShield(0.45);
    } else if (type === 'shield_regen') {
      shipMesh.flashShield(0.62);
    } else if (type === 'bounce' || type === 'dash_deflect') {
      shipMesh.flashShield(0.35);
    }
  }

  function updateCamera(dt, snap = false) {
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
      computeBriefingCamera(focusBodyId, cameraTime, desiredPos, desiredTarget, false);
      lerpRate = 3.8;
      targetFov = 48;
    } else if (cameraMode === 'photo') {
      const anchor = lastShip && shipMesh.group.visible
        ? { x: lastShip.x, y: lastShip.y || 0, z: lastShip.z }
        : solarSystem.getBodyPosition(focusBodyId);
      const ax = anchor.x || 0;
      const ay = anchor.y || 0;
      const az = anchor.z || 0;
      const cosP = Math.cos(photoState.pitch);
      desiredTarget.set(ax, ay, az);
      desiredPos.set(
        ax + Math.cos(photoState.yaw) * cosP * photoState.dist,
        ay + Math.sin(photoState.pitch) * photoState.dist,
        az + Math.sin(photoState.yaw) * cosP * photoState.dist
      );
      lerpRate = 9.5;
      targetFov = photoState.fov;
    } else if (cameraMode === 'preview' || cameraMode === 'observatory') {
      // Smooth Star Map / Observatory live 3D planet preview
      computeBriefingCamera(focusBodyId, cameraTime, desiredPos, desiredTarget, true);
      lerpRate = 3.4;
      targetFov = 50;
    } else if (cameraMode === 'tactical' && lastShip) {
      // Elevated strategic overview centered smoothly on ship & surrounding theater
      const vx = lastShip.vx || 0;
      const vz = lastShip.vz || 0;
      const sy = lastShip.y || 0;
      desiredTarget.set(lastShip.x + vx * 0.25, sy, lastShip.z + vz * 0.25);
      desiredPos.set(lastShip.x + vx * 0.12, sy + 86, lastShip.z + 44 + vz * 0.12);
      lerpRate = 5.2;
      targetFov = 50;
    } else if (lastShip) {
      // Dynamic angled third-person 'chase' camera with velocity look-ahead & warp FOV punch
      const fx = lastShip.forwardX ?? Math.cos(lastShip.angle || 0);
      const fz = lastShip.forwardZ ?? Math.sin(lastShip.angle || 0);
      const vx = lastShip.vx || 0;
      const vz = lastShip.vz || 0;
      const sy = lastShip.y || 0;
      const speed = lastShip.speed ?? Math.hypot(vx, vz);
      const isDash = (lastShip.dashTimer || 0) > 0;
      const isBoost = (lastShip.boostTimer || 0) > 0;

      // Blend oblique south-trailing offset with behind-ship framing for effortless XZ plane piloting
      const narrow = camera.aspect < 0.85;
      const backDist = 23 + clamp(speed * 0.14, 0, 7) + (narrow ? 6 : 0);
      const heightOff = 24 + clamp(speed * 0.08, 0, 5) + (narrow ? 13 : 0);
      const headingLead = narrow ? 2.5 : 5.5;
      const velocityLead = narrow ? 0.09 : 0.19;
      const headingFollow = isReducedMotion ? 0.35 : 0.53;
      desiredPos.set(
        lastShip.x - fx * backDist * headingFollow,
        sy + heightOff,
        lastShip.z - fz * backDist * headingFollow + 16.5
      );
      desiredTarget.set(
        lastShip.x + fx * headingLead + vx * velocityLead,
        sy,
        lastShip.z + fz * headingLead + vz * velocityLead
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
    if (snap) {
      camPos.copy(desiredPos);
      camTarget.copy(desiredTarget);
      currentFov = targetFov;
    }
    if (Math.abs(camera.fov - currentFov) > 0.02) {
      camera.fov = currentFov;
      camera.updateProjectionMatrix();
    }

    vfx.getShakeOffset(shakeVec, isReducedMotion);
    camera.position.copy(camPos).add(shakeVec);
    camera.lookAt(camTarget);
    camera.updateMatrixWorld();
  }

  function projectToScreen(x, y = 0, z = 0) {
    projVec.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
    return projectViewPoint(projVec, camera, width, height);
  }

  let passiveSimTime = 0;

  function render(dt = 0.016, cameraDt = dt) {
    const safeDt = clamp(Number.isFinite(dt) ? dt : 0.016, 0, 0.05);

    // When on Title / Map screen without external sync, keep the 3D Solar System gracefully alive
    if (!syncedThisFrame && !lastShip) {
      passiveSimTime += safeDt * 0.6;
      solarSystem.update(
        passiveSimTime,
        safeDt,
        null,
        null,
        isReducedMotion,
        currentQuality === 'standard',
        camera.position
      );
    }
    syncedThisFrame = false;

    const cometPos = solarSystem.getBodyPosition('comet');
    vfx.update(safeDt, {
      ship: lastShip,
      shipMesh: lastShip ? shipMesh : null,
      cometPos,
      cameraPos: camera.position,
      reducedMotion: isReducedMotion,
    });

    updateCamera(clamp(cameraDt, 0, 0.05));

    const targetWarp = !isReducedMotion && lastShip && ((lastShip.dashTimer || 0) > 0 || (lastShip.boostTimer || 0) > 0 || lastShip.slingshotActive)
      ? ((lastShip.dashTimer || 0) > 0 ? 1.0 : 0.55)
      : 0;
    warpAmount = damp(warpAmount, targetWarp, 10, safeDt);
    if (finishPass?.uniforms?.uWarpAmount) {
      finishPass.uniforms.uWarpAmount.value = warpAmount;
    }

    drawFrame();
  }

  function drawFrame() {
    if (currentQuality === 'high' && composer) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
  }

  function captureWallpaperDataUrl(cinema = false) {
    const exportDpr = getPhotoDpr();
    const resizeForExport = exportDpr !== dpr;
    if (resizeForExport) {
      renderer.setDrawingBufferSize(width, height, exportDpr);
      solarSystem.setPixelRatio(exportDpr);
      vfx.setPixelRatio(exportDpr);
    }
    try {
      drawFrame();
      if (!cinema) return canvas.toDataURL('image/png');
      const frame = getWallpaperFrame(canvas.width, canvas.height, cinema);
      const image = document.createElement('canvas');
      image.width = frame.width;
      image.height = frame.height;
      const context = image.getContext('2d');
      if (!context) return null;
      context.drawImage(canvas, frame.x, frame.y, frame.width, frame.height, 0, 0, image.width, image.height);
      return image.toDataURL('image/png');
    } catch {
      return null;
    } finally {
      if (resizeForExport) updateDrawBuffer();
    }
  }

  function disposeSession() {
    sessionProps.clear();
    vfx.reset();
    shipMesh.group.visible = false;
    shipMesh.resetEffects();
    lastShip = null;
    lastGravityInfo = null;
  }

  function dispose() {
    disposeSession();
    sessionProps.dispose();
    shipMesh.dispose();
    vfx.dispose();
    solarSystem.dispose();
    disposeAllCachedTextures();
    disposeComposer();
    renderer.dispose();
  }

  return {
    supported: true,
    resize,
    adaptResolution,
    resetFrameBudget: frameBudget.resetSamples,
    setQuality,
    setReducedMotion,
    setCameraMode,
    setShipSkin: (skinId) => shipMesh.setSkin(skinId),
    orbitPhoto,
    zoomPhoto,
    setPhotoFov,
    resetPhotoView,
    captureWallpaperDataUrl,
    syncSolarSystem,
    syncSession,
    emitVfx,
    projectToScreen,
    render,
    disposeSession,
    dispose,
  };
}

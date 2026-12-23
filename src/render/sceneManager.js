import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { clamp, damp, lerp } from '../core/math.js';
import { createSolarSystem } from './solarObjects.js';
import { BRIEFING_CAMERA_PRESETS } from './solar/bodyVisuals.js';
import { createSessionPropsManager } from './sessionProps.js';
import { disposeAllCachedTextures } from './textures.js';
import { createShipMesh } from './shipMesh.js';
import { createVfxSystem } from './vfx.js';
import { CinematicFinishShader, bakeNebulaEnvironment } from './shaders.js';
import { RING_BOUNDS } from './constants.js';

const PERFORMANCE_PIXEL_BUDGET = 1280 * 720;
const HIGH_PIXEL_BUDGET = 1440 * 810;
const BLOOM_SCALE = 0.38;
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
    setMotionEffects() {},
    setCameraMode() {},
    setShipSkin() {},
    orbitPhoto() {},
    zoomPhoto() {},
    setPhotoFov() {},
    setPhotoFraming() {},
    getPhotoExportFrame() { return null; },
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

export function getWallpaperFrame(width, height, aspect) {
  const ratio = aspect === true ? 2.39 : aspect;
  const cropWidth = ratio > 0 ? Math.min(width, Math.max(1, Math.round(height * ratio))) : width;
  const cropHeight = ratio > 0 ? Math.min(height, Math.max(1, Math.round(width / ratio))) : height;
  return {
    x: Math.floor((width - cropWidth) / 2),
    y: Math.floor((height - cropHeight) / 2),
    width: cropWidth,
    height: cropHeight,
  };
}

// Reframe the projection itself so portrait exports never need a giant landscape canvas.
export function getWallpaperProjection(width, height, aspect, fov) {
  const ratio = aspect > 0 ? aspect : width / height;
  const crop = Math.min(1, width / height / ratio);
  const radians = Math.PI / 360;
  const longEdge = Math.min(3840, Math.sqrt(3840 * 2160 * Math.max(ratio, 1 / ratio)));
  return {
    width: Math.max(1, Math.round(longEdge * Math.min(1, ratio))),
    height: Math.max(1, Math.round(longEdge / Math.max(1, ratio))),
    fov: Math.atan(Math.tan(fov * radians) * crop) / radians,
    crop,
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
export function createSceneManager(canvas, { quality = 'standard', reducedMotion = false, motionEffects = {} } = {}) {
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
  let cameraShakeEnabled = motionEffects.cameraShake !== false;
  let speedLinesEnabled = motionEffects.speedLines !== false;
  let width = Math.max(1, canvas.clientWidth || window.innerWidth || 1280);
  let height = Math.max(1, canvas.clientHeight || window.innerHeight || 800);
  const frameBudget = createFrameBudget();
  let dpr = getPlaybackDpr();

  renderer.setDrawingBufferSize(width, height, dpr);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;

  const scene = new THREE.Scene();
  function bindNebulaEnvironment() {
    const environment = bakeNebulaEnvironment(renderer);
    scene.background = environment.backgroundTexture;
    scene.environment = environment.envTexture;
    return environment;
  }

  let bakedEnv = bindNebulaEnvironment();
  let contextLost = false;
  function onContextLost(e) {
    e.preventDefault();
    contextLost = true;
    disposeComposer();
    bakedEnv?.dispose();
    bakedEnv = null;
  }
  function onContextRestored() {
    bakedEnv = bindNebulaEnvironment();
    if (currentQuality === 'high') buildComposer();
    resize();
    contextLost = false;
    drawFrame();
  }
  canvas.addEventListener('webglcontextlost', onContextLost, false);
  canvas.addEventListener('webglcontextrestored', onContextRestored, false);
  scene.environmentIntensity = 0.65;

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
  let bloomPass = null;
  let finishPass = null;

  function disposeComposer() {
    if (!composer) return;
    for (const pass of composer.passes) {
      if (typeof pass.dispose === 'function') pass.dispose();
    }
    composer.dispose();
    composer = null;
    bloomPass = null;
    finishPass = null;
  }

  function buildComposer() {
    const rtWidth = Math.max(1, Math.round(width * dpr));
    const rtHeight = Math.max(1, Math.round(height * dpr));
    const isWebGL2 = Boolean(renderer.capabilities.isWebGL2);
    const supportsHalfFloat = isWebGL2
      ? Boolean(
        renderer.extensions.has('EXT_color_buffer_float') ||
        renderer.extensions.has('EXT_color_buffer_half_float')
      )
      : Boolean(renderer.extensions.has('EXT_color_buffer_half_float'));
    const rtOptions = {
      type: supportsHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
    };
    if (renderer.capabilities.isWebGL2) {
      rtOptions.samples = 2;
    }
    const renderTarget = new THREE.WebGLRenderTarget(rtWidth, rtHeight, rtOptions);
    renderTarget.texture.name = 'SolarisComposer.rt1';

    const bloomWidth = Math.max(1, Math.round(rtWidth * BLOOM_SCALE));
    const bloomHeight = Math.max(1, Math.round(rtHeight * BLOOM_SCALE));
    const renderPass = new RenderPass(scene, camera);
    bloomPass = new UnrealBloomPass(
      new THREE.Vector2(bloomWidth, bloomHeight),
      0.38,
      0.48,
      1.06
    );
    finishPass = new ShaderPass(CinematicFinishShader);
    const outputPass = new OutputPass();

    composer = new EffectComposer(renderer, renderTarget);
    composer.setPixelRatio(1);
    composer.setSize(rtWidth, rtHeight);
    composer.addPass(renderPass);
    composer.addPass(bloomPass);
    composer.addPass(outputPass);
    composer.addPass(finishPass);
    // addPass uses the full composer size, so restore the bloom budget after adding it.
    bloomPass.setSize(bloomWidth, bloomHeight);
  }

  if (currentQuality === 'high') {
    buildComposer();
  }

  // ---------------- Core 3D Subsystems ----------------
  const solarSystem = createSolarSystem(scene);
  solarSystem.setPerformanceMode(currentQuality === 'standard');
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
  let transitionWarp = 0;
  let camTransition = null;

  // Interactive Photo / Wallpaper Mode orbit parameters
  const photoState = {
    yaw: 0.6,
    pitch: 0.32,
    dist: 26,
    fov: 45,
    aspect: 0,
    placement: 'center',
    solo: false,
    cropWidth: width / height,
    cropHeight: 1,
  };

  function resetPhotoView() {
    const bodySize = solarSystem.getBodySize(focusBodyId);
    const pos = solarSystem.getBodyPosition(focusBodyId);
    const sunAngle = pos ? Math.atan2(pos.z, pos.x) + Math.PI : 0.65;
    const shipInFrame = lastShip && shipMesh.group.visible;
    const saturn = focusBodyId === 'saturn' && !shipInFrame;
    const portrait = isJupiterPortrait(focusBodyId) && !shipInFrame
      ? BRIEFING_CAMERA_PRESETS[focusBodyId]({
          pos, size: bodySize, sweep: 0, isPreview: true, getBodyPosition: solarSystem.getBodyPosition,
        })
      : null;
    photoState.yaw = portrait?.camAngle ?? (shipInFrame ? 0.65 : sunAngle + (saturn ? 0.87 : focusBodyId === 'earth' ? 1.04 : 0.78));
    photoState.pitch = portrait ? Math.atan2(portrait.height, portrait.dist) : saturn ? 0.43 : 0.28;
    photoState.dist = shipInFrame ? 22 : Math.max(bodySize * 3.95, bodySize * 3.2 + 3.5);
    if (portrait) photoState.dist = Math.hypot(portrait.dist, portrait.height);
    if (saturn) photoState.dist = bodySize * RING_BOUNDS.saturnOuterRatio * 2.65;
    if (focusBodyId === 'comet' && !shipInFrame) {
      photoState.yaw = sunAngle + 1.16;
      photoState.pitch = 0.46;
      photoState.dist = 19;
    }
    photoState.fov = 45;
  }

  function orbitPhoto(deltaYaw, deltaPitch) {
    photoState.yaw += deltaYaw;
    photoState.pitch = clamp(photoState.pitch + deltaPitch, -1.25, 1.25);
  }

  function zoomPhoto(delta) {
    photoState.dist = clamp(photoState.dist + delta, shipMesh.group.visible ? 4 : solarSystem.getBodySize(focusBodyId) * 1.26, 260);
  }

  function setPhotoFov(fov) {
    photoState.fov = clamp(Number(fov) || 45, 28, 72);
  }

  function syncPhotoCrop() {
    const frame = getWallpaperFrame(width, height, photoState.aspect);
    photoState.cropWidth = frame.width / height;
    photoState.cropHeight = frame.height / height;
  }

  function setPhotoFraming(aspect, placement, solo = false) {
    photoState.solo = solo;
    photoState.aspect = aspect;
    photoState.placement = placement;
    syncPhotoCrop();
    if (cameraMode === 'photo') updateCamera(0, true);
  }

  const camPos = camera.position.clone();
  const camTarget = new THREE.Vector3(10, 0, 8);
  const desiredPos = new THREE.Vector3();
  const desiredTarget = new THREE.Vector3();
  const tmpForward = new THREE.Vector3();
  const tmpRight = new THREE.Vector3();
  const tmpUp = new THREE.Vector3();
  const upAxis = new THREE.Vector3(0, 1, 0);
  const shakeVec = new THREE.Vector3();
  const projVec = new THREE.Vector3();

  function isJupiterPortrait(bodyId) {
    return bodyId === 'io' || bodyId === 'europa';
  }

  function computeBriefingCamera(bodyId, timeVal, outPos, outTarget, isPreview = false) {
    const pos = solarSystem.getBodyPosition(bodyId);
    const size = solarSystem.getBodySize(bodyId);
    const sweep = isReducedMotion ? 0.0 : Math.sin(timeVal * 0.16) * 0.18;
    const sunAngle = Math.atan2(-pos.z, -pos.x);

    const presetFn = BRIEFING_CAMERA_PRESETS[bodyId];
    const preset = presetFn
      ? presetFn({ pos, size, sunAngle, sweep, isPreview, getBodyPosition: solarSystem.getBodyPosition })
      : null;

    const fit = isJupiterPortrait(bodyId) ? Math.max(1, 0.78 / camera.aspect) : 1;
    const dist = (preset?.dist ?? Math.max(22, size * 4.1 + 11.5)) * fit;
    const height = preset?.height ?? size * 1.45 + 7.2;
    const camAngle = preset?.camAngle ?? sunAngle + 0.56 + sweep;
    const rightBias = preset?.rightBias ?? (isPreview ? 0.08 : 0.185);

    outPos.set(
      pos.x + Math.cos(camAngle) * dist,
      (pos.y || 0) + height,
      pos.z + Math.sin(camAngle) * dist
    );

    // Offset look-at slightly toward camera-left so the hero planet sits cleanly in the unobstructed right ~62%
    tmpForward.set(pos.x - outPos.x, (pos.y || 0) - outPos.y, pos.z - outPos.z).normalize();
    tmpRight.crossVectors(tmpForward, upAxis).normalize();
    const rightShift = dist * rightBias * Math.min(1, camera.aspect);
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
    if (currentQuality === 'high') {
      const cap = Math.sqrt(HIGH_PIXEL_BUDGET / (width * height));
      return Math.min(getPhotoDpr(), cap) * Math.max(0.6, frameBudget.scale);
    }
    const cappedDpr = Math.min(window.devicePixelRatio || 1, 1, Math.sqrt(PERFORMANCE_PIXEL_BUDGET / (width * height)));
    return cappedDpr * frameBudget.scale;
  }

  function updateDrawBuffer(overrideDpr = null) {
    dpr = overrideDpr ?? getPlaybackDpr();
    renderer.setDrawingBufferSize(width, height, dpr);

    if (composer) {
      const rtWidth = Math.max(1, Math.round(width * dpr));
      const rtHeight = Math.max(1, Math.round(height * dpr));
      composer.setSize(rtWidth, rtHeight);
      if (bloomPass) {
        bloomPass.setSize(
          Math.max(1, Math.round(rtWidth * BLOOM_SCALE)),
          Math.max(1, Math.round(rtHeight * BLOOM_SCALE))
        );
      }
    }
    solarSystem.setPixelRatio(dpr);
    vfx.setPixelRatio(dpr);
  }

  function resize() {
    width = Math.max(1, canvas.clientWidth || window.innerWidth || 1280);
    height = Math.max(1, canvas.clientHeight || window.innerHeight || 800);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    syncPhotoCrop();
    frameBudget.resetSamples();
    updateDrawBuffer();
  }

  let hydratedLastFrame = false;

  function adaptResolution(elapsedSec) {
    if (hydratedLastFrame) {
      hydratedLastFrame = false;
      return;
    }
    if (frameBudget.sample(elapsedSec)) updateDrawBuffer();
  }

  function setQuality(q) {
    const next = q === 'standard' ? 'standard' : 'high';
    if (next === currentQuality) return;
    currentQuality = next;
    solarSystem.setPerformanceMode(currentQuality === 'standard');
    disposeComposer();
    resize();
    if (currentQuality === 'high' && !contextLost) buildComposer();
  }

  function setReducedMotion(flag) {
    isReducedMotion = Boolean(flag);
    if (isReducedMotion) {
      camTransition = null;
      transitionWarp = 0;
    }
  }

  function setMotionEffects({ cameraShake, speedLines }) {
    cameraShakeEnabled = cameraShake !== false;
    speedLinesEnabled = speedLines !== false;
  }

  function ensureFocusClusterTextures(bodyId) {
    if (!bodyId) return;
    if (bodyId === 'saturn' || bodyId === 'titan' || bodyId === 'enceladus') {
      solarSystem.ensureBodyTextures([bodyId, 'saturn', 'titan', 'enceladus'], { immediateFirstOnly: true });
    } else if (bodyId === 'earth' || bodyId === 'moon') {
      solarSystem.ensureBodyTextures([bodyId, 'earth', 'moon'], { immediateFirstOnly: true });
    } else if (bodyId === 'jupiter' || isJupiterPortrait(bodyId)) {
      solarSystem.ensureBodyTextures([bodyId, 'jupiter', 'io', 'europa', 'ganymede', 'callisto'], { immediateFirstOnly: true });
    } else if (bodyId === 'uranus' || bodyId === 'neptune') {
      solarSystem.ensureBodyTextures([bodyId, 'uranus', 'neptune'], { immediateFirstOnly: true });
    } else {
      solarSystem.ensureBodyTextures(bodyId);
    }
  }

  function computeTargetPose(mode, bodyId, timeVal, ship, outPos, outTarget) {
    let targetFov = 52;
    let lerpRate = 4.5;

    if (mode === 'title') {
      const orbitAngle = isReducedMotion ? 0.55 : 0.55 + timeVal * 0.062;
      const r = 158;
      const h = 54 + (isReducedMotion ? 0 : Math.sin(timeVal * 0.14) * 10);
      outPos.set(Math.cos(orbitAngle) * r, h, Math.sin(orbitAngle) * r);
      outTarget.set(Math.cos(orbitAngle + 1.1) * 26, -2, Math.sin(orbitAngle + 1.1) * 26);
      lerpRate = 2.4;
      targetFov = 50;
    } else if (mode === 'briefing') {
      computeBriefingCamera(bodyId, timeVal, outPos, outTarget, false);
      lerpRate = 3.8;
      targetFov = 48;
    } else if (mode === 'photo') {
      const anchor = ship && shipMesh.group.visible
        ? { x: ship.x, y: ship.y || 0, z: ship.z }
        : solarSystem.getBodyPosition(bodyId);
      const ax = anchor.x || 0;
      const ay = anchor.y || 0;
      const az = anchor.z || 0;
      const cosP = Math.cos(photoState.pitch);
      const { cropWidth, cropHeight, placement } = photoState;
      const saturn = bodyId === 'saturn' && !shipMesh.group.visible;
      const verticalRoom = cropHeight * (saturn ? 1.55 : 1);
      const portraitMargin = saturn && cropWidth < cropHeight ? 1.12 : 1;
      const horizontalSpace = cropWidth * (placement === 'left' || placement === 'right' ? 0.78 : 1);
      const distance = photoState.dist * portraitMargin / Math.max(0.1, Math.min(1, horizontalSpace, verticalRoom));

      outTarget.set(ax, ay, az);
      outPos.set(
        ax + Math.cos(photoState.yaw) * cosP * distance,
        ay + Math.sin(photoState.pitch) * distance,
        az + Math.sin(photoState.yaw) * cosP * distance
      );
      if (placement !== 'center') {
        const halfHeight = distance * Math.tan(THREE.MathUtils.degToRad(photoState.fov / 2));
        tmpForward.subVectors(outTarget, outPos).normalize();
        tmpRight.crossVectors(tmpForward, upAxis).normalize();
        tmpUp.crossVectors(tmpRight, tmpForward);
        const horizontal = placement === 'left' || placement === 'right';
        const shiftAxis = horizontal ? tmpRight : tmpUp;
        const sign = placement === 'left' || placement === 'bottom' ? -1 : 1;
        const shift = sign * halfHeight * (horizontal ? cropWidth * 0.32 : cropHeight * 0.24);
        outTarget.addScaledVector(shiftAxis, shift);
        outPos.addScaledVector(shiftAxis, shift);
      }
      lerpRate = 9.5;
      targetFov = photoState.fov;
    } else if (mode === 'preview' || mode === 'observatory') {
      computeBriefingCamera(bodyId, timeVal, outPos, outTarget, true);
      lerpRate = 3.4;
      targetFov = 50;
    } else if (mode === 'tactical' && ship) {
      const vx = ship.vx || 0;
      const vz = ship.vz || 0;
      const sy = ship.y || 0;
      outTarget.set(ship.x + vx * 0.25, sy, ship.z + vz * 0.25);
      outPos.set(ship.x + vx * 0.12, sy + 86, ship.z + 44 + vz * 0.12);
      lerpRate = 5.2;
      targetFov = 50;
    } else if (ship) {
      const fx = ship.forwardX ?? Math.cos(ship.angle || 0);
      const fz = ship.forwardZ ?? Math.sin(ship.angle || 0);
      const vx = ship.vx || 0;
      const vz = ship.vz || 0;
      const sy = ship.y || 0;
      const speed = ship.speed ?? Math.hypot(vx, vz);
      const isDash = (ship.dashTimer || 0) > 0;
      const isBoost = (ship.boostTimer || 0) > 0;

      const narrow = camera.aspect < 0.85;
      const backDist = 20 + clamp(speed * 0.14, 0, 7) + (narrow ? 7 : 0);
      const heightOff = 21 + clamp(speed * 0.08, 0, 5) + (narrow ? 14 : 0);
      const headingLead = narrow ? 2.5 : 5.5;
      const velocityLead = narrow ? 0.09 : 0.19;
      const headingFollow = isReducedMotion ? 0.35 : 0.53;
      outPos.set(
        ship.x - fx * backDist * headingFollow,
        sy + heightOff,
        ship.z - fz * backDist * headingFollow + 16.5
      );
      outTarget.set(
        ship.x + fx * headingLead + vx * velocityLead,
        sy,
        ship.z + fz * headingLead + vz * velocityLead
      );
      lerpRate = 6.2;

      if (!isReducedMotion) {
        targetFov = isDash ? 64 : isBoost ? 60 : 52 + clamp(speed / 34, 0, 1) * 4.5;
      }
    } else {
      outPos.set(110, 56, 132);
      outTarget.set(0, 0, 0);
    }

    return { targetFov, lerpRate };
  }

  function startWarpTransition(travel = true) {
    camTransition = {
      type: 'warp',
      elapsed: 0,
      duration: 0.48,
      travel,
      startPos: camPos.clone(),
      startTarget: camTarget.clone(),
      startFov: currentFov,
      swapped: false,
      arrivePos: null,
      arriveTarget: null,
    };
  }

  function setCameraMode(mode, nextFocusBodyId = null) {
    const prevMode = cameraMode;
    const prevBodyId = focusBodyId;
    const startingFlight = prevMode === 'briefing' || prevMode === 'preview' || prevMode === 'title' || prevMode === 'observatory';
    cameraMode = mode || 'title';
    if (nextFocusBodyId) {
      focusBodyId = nextFocusBodyId;
    }

    if (cameraMode === 'photo' && prevMode !== 'photo') {
      camTransition = null;
      transitionWarp = 0;
      ensureFocusClusterTextures(focusBodyId);
      resetPhotoView();
      updateCamera(0, true);
      return;
    }

    const previewing = cameraMode === 'briefing' || cameraMode === 'preview' || cameraMode === 'observatory';
    if (previewing) ensureFocusClusterTextures(focusBodyId);

    const enteringMoonView = previewing && isJupiterPortrait(focusBodyId);
    const leavingMoonView = prevMode === 'observatory' && isJupiterPortrait(prevBodyId);
    if ((prevBodyId !== focusBodyId || prevMode !== cameraMode) &&
        (previewing || cameraMode === 'title') && (enteringMoonView || leavingMoonView)) {
      // Blend the field of view around a cut without translating through Jupiter.
      if (isReducedMotion) updateCamera(0, true);
      else startWarpTransition(false);
      return;
    }

    computeTargetPose(cameraMode, focusBodyId, cameraTime, lastShip, desiredPos, desiredTarget);
    const jumpDist = camPos.distanceTo(desiredPos);

    if ((cameraMode === 'chase' || cameraMode === 'tactical') && lastShip) {
      if (isReducedMotion) {
        camTransition = null;
        transitionWarp = 0;
        if (startingFlight || jumpDist > 140) updateCamera(0, true);
        return;
      }
      if (startingFlight && jumpDist <= 140) {
        camTransition = {
          type: 'dive',
          elapsed: 0,
          duration: 0.72,
          startPos: camPos.clone(),
          startTarget: camTarget.clone(),
          startFov: currentFov,
        };
        return;
      }
      if (jumpDist > 140) {
        startWarpTransition();
        return;
      }
      return;
    }

    if (jumpDist > 68) {
      if (isReducedMotion) {
        camTransition = null;
        transitionWarp = 0;
        camPos.copy(desiredPos);
        camTarget.copy(desiredTarget);
        camera.position.copy(camPos);
        camera.lookAt(camTarget);
      } else if (!(camTransition?.type === 'warp' && !camTransition.swapped && prevMode === cameraMode && prevBodyId === focusBodyId)) {
        startWarpTransition();
      }
    }
  }

  let syncedThisFrame = false;
  let textureLevel = null;

  function syncSolarSystem(simTimeSec, dt = 0.016) {
    syncedThisFrame = true;
    const isPhoto = cameraMode === 'photo';
    const closePortrait = cameraMode === 'observatory' && isJupiterPortrait(focusBodyId);
    if (solarSystem.update(
      simTimeSec,
      dt,
      null,
      lastGravityInfo,
      isReducedMotion,
      currentQuality === 'standard',
      {
        orbitOpacityScale: isPhoto || closePortrait ? 0 : cameraMode === 'title' ? 0.32 : 1,
        showGravityGuides: !isPhoto && !closePortrait,
        showDebris: !isPhoto && !closePortrait,
      }
    )) {
      hydratedLastFrame = true;
    }
  }

  function syncSession(session, dt = 0.016, primaryTarget = null, ghostPoints = null, alpha = 1, photoTimeOffset = 0) {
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

    if (session.level && session.level !== textureLevel) {
      textureLevel = session.level;
      ensureFocusClusterTextures(textureLevel.focusBodyId);
      // The spawn body can differ from the preview body on multi-planet routes.
      solarSystem.ensureBodyTextures(
        [textureLevel.spawn?.anchorBodyId, ...(textureLevel.unlockBodyIds || [])],
        { immediateFirstOnly: true }
      );
    }

    const inBriefing = session.state === 'briefing';
    const inPhoto = cameraMode === 'photo';
    const rState = session.getRenderState ? session.getRenderState(alpha) : {
      ship: session.ship,
      simTimeSec: session.simTimeSec,
      planeY: session.planeY,
    };
    const ship = inBriefing ? null : rState.ship;
    lastShip = ship;
    lastGravityInfo = ship?.nearestGravityBody || null;

    const liveBodiesSnapshot = photoTimeOffset !== 0 ? null : (session.bodyPositions || session.bodies || null);

    // Sync solar system bodies using session's live positions (or free orbit offset in Photo Mode)
    const performanceMode = currentQuality === 'standard';
    const deferBackgroundTextures = performanceMode && !session.isFreeRoam &&
      (inBriefing || session.state === 'playing');
    if (solarSystem.update(
      (rState.simTimeSec || 0) + photoTimeOffset,
      safeDt,
      liveBodiesSnapshot,
      lastGravityInfo,
      isReducedMotion,
      performanceMode,
      {
        ship: session.freeRoamOrbitOnly ? null : ship,
        deferBackgroundTextures,
        showDebris: !inPhoto,
        flightFocus: !inPhoto && session.state === 'playing' && !session.isFreeRoam,
        showGravityGuides: !inPhoto,
        orbitOpacityScale: inPhoto ? 0 : session.state === 'playing' && !session.isFreeRoam ? 0.16 : 1,
      }
    )) {
      hydratedLastFrame = true;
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

      if (inPhoto) shipMesh.compassRoot.visible = false;
      const traj = session.trajectory;
      const showTraj = !inPhoto && !session.freeRoamOrbitOnly && session.state === 'playing' && traj?.length >= 2;
      const trajOpacity = ship.braking ? 0.72 : clamp(0.28 + (ship.gravityStrength || 0) * 0.58, 0.28, 0.8);
      shipMesh.setTrajectory(traj, showTraj, trajOpacity, ship.braking);
    } else {
      shipMesh.group.visible = false;
      shipMesh.setCompassTarget(null, null, safeDt, isReducedMotion);
      shipMesh.setTrajectory(null, false);
    }

    // Sync mission objectives, stardust, hidden probe & hazards
    sessionProps.sync(inBriefing || inPhoto ? null : session, safeDt, vfx, isReducedMotion, primaryTarget?.id, ghostPoints, camera);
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
    const { targetFov, lerpRate } = computeTargetPose(
      cameraMode,
      focusBodyId,
      cameraTime,
      lastShip,
      desiredPos,
      desiredTarget
    );

    if (snap) {
      camTransition = null;
      transitionWarp = 0;
      camPos.copy(desiredPos);
      camTarget.copy(desiredTarget);
      currentFov = targetFov;
    } else if (camTransition) {
      camTransition.elapsed += dt;
      const u = clamp(camTransition.elapsed / camTransition.duration, 0, 1);

      if (camTransition.type === 'dive') {
        const ease = 1 - Math.pow(1 - u, 3);
        const arcLift = Math.sin(u * Math.PI) * 4.5;
        camPos.lerpVectors(camTransition.startPos, desiredPos, ease);
        camPos.y += arcLift;
        camTarget.lerpVectors(camTransition.startTarget, desiredTarget, ease);
        currentFov = lerp(camTransition.startFov, targetFov, ease);
        transitionWarp = 0;
        if (u >= 1) camTransition = null;
      } else if (camTransition.type === 'warp') {
        const split = 0.42;
        if (u < split) {
          const p = u / split;
          const easeIn = p * p;
          tmpForward.subVectors(camTransition.startTarget, camTransition.startPos).normalize();
          camPos.copy(camTransition.startPos).addScaledVector(tmpForward, camTransition.travel ? easeIn * 14 : 0);
          camTarget.copy(camTransition.startTarget);
          currentFov = camTransition.startFov + easeIn * 15;
          transitionWarp = easeIn * 0.92;
        } else {
          if (!camTransition.swapped) {
            camTransition.swapped = true;
            tmpForward.subVectors(desiredTarget, desiredPos).normalize();
            camTransition.arrivePos = desiredPos.clone().addScaledVector(tmpForward, camTransition.travel ? -16 : 0);
            camTransition.arriveTarget = desiredTarget.clone();
          }
          const p = (u - split) / (1 - split);
          const easeOut = 1 - Math.pow(1 - p, 3);
          camPos.lerpVectors(camTransition.arrivePos, desiredPos, easeOut);
          camTarget.lerpVectors(camTransition.arriveTarget, desiredTarget, easeOut);
          currentFov = lerp(camTransition.startFov + 15, targetFov, easeOut);
          transitionWarp = (1 - easeOut) * 0.92;
        }
        if (u >= 1) {
          camTransition = null;
          transitionWarp = 0;
        }
      }
    } else {
      transitionWarp = 0;
      camPos.x = damp(camPos.x, desiredPos.x, lerpRate, dt);
      camPos.y = damp(camPos.y, desiredPos.y, lerpRate, dt);
      camPos.z = damp(camPos.z, desiredPos.z, lerpRate, dt);

      camTarget.x = damp(camTarget.x, desiredTarget.x, lerpRate * 1.15, dt);
      camTarget.y = damp(camTarget.y, desiredTarget.y, lerpRate * 1.15, dt);
      camTarget.z = damp(camTarget.z, desiredTarget.z, lerpRate * 1.15, dt);

      currentFov = damp(currentFov, targetFov, 7.5, dt);
    }

    if (Math.abs(camera.fov - currentFov) > 0.02) {
      camera.fov = currentFov;
      camera.updateProjectionMatrix();
    }

    vfx.getShakeOffset(shakeVec, cameraMode === 'photo' || isReducedMotion || !cameraShakeEnabled);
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
    if (contextLost) return;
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
        currentQuality === 'standard'
      );
    }
    syncedThisFrame = false;

    updateCamera(clamp(cameraDt, 0, 0.05), cameraMode === 'photo' && safeDt === 0);
    const solo = soloSubject();
    const cometPos = !solo || solo === 'comet' ? solarSystem.getBodyPosition('comet') : null;
    vfx.update(safeDt, {
      ship: lastShip,
      shipMesh: lastShip ? shipMesh : null,
      cometPos,
      cameraPos: camera.position,
      reducedMotion: isReducedMotion,
      speedLinesEnabled: speedLinesEnabled && cameraMode !== 'photo',
      photo: cameraMode === 'photo',
    });

    const shipWarpTarget = !isReducedMotion && lastShip && ((lastShip.dashTimer || 0) > 0 || (lastShip.boostTimer || 0) > 0 || lastShip.slingshotActive)
      ? ((lastShip.dashTimer || 0) > 0 ? 1.0 : 0.55)
      : 0;
    const targetWarp = isReducedMotion ? 0 : Math.max(shipWarpTarget, transitionWarp);
    warpAmount = damp(warpAmount, targetWarp, 12, safeDt);
    if (finishPass?.uniforms?.uWarpAmount) {
      finishPass.uniforms.uWarpAmount.value = warpAmount;
    }

    drawFrame();
  }

  function soloSubject() {
    if (cameraMode !== 'photo' || !photoState.solo) return null;
    return shipMesh.group.visible ? 'ship' : focusBodyId;
  }

  function drawFrame() {
    solarSystem.updateDetail(camera, canvas.height, soloSubject());
    if (cameraMode !== 'photo' && currentQuality === 'high' && composer) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
  }

  function getPhotoExportFrame(aspect) {
    return getWallpaperProjection(width, height, aspect, camera.fov);
  }

  function captureWallpaperDataUrl(aspect = 0) {
    if (contextLost) return null;
    const frame = getPhotoExportFrame(aspect);
    const oldFov = camera.fov;
    const oldAspect = camera.aspect;
    try {
      camera.aspect = frame.width / frame.height;
      camera.fov = frame.fov;
      camera.updateProjectionMatrix();
      const scale = Math.min(5, frame.height / (height * frame.crop));
      renderer.setDrawingBufferSize(frame.width, frame.height, 1);
      solarSystem.setPixelRatio(scale);
      vfx.setPixelRatio(scale);
      // Render straight into the final PNG buffer, without 4K multisampled HDR intermediates.
      solarSystem.updateDetail(camera, frame.height, soloSubject());
      renderer.render(scene, camera);
      return canvas.toDataURL('image/png');
    } catch {
      return null;
    } finally {
      camera.aspect = oldAspect;
      camera.fov = oldFov;
      camera.updateProjectionMatrix();
      renderer.setDrawingBufferSize(width, height, dpr);
      solarSystem.setPixelRatio(dpr);
      vfx.setPixelRatio(dpr);
      drawFrame();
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
    canvas.removeEventListener('webglcontextlost', onContextLost, false);
    canvas.removeEventListener('webglcontextrestored', onContextRestored, false);
    disposeSession();
    sessionProps.dispose();
    shipMesh.dispose();
    vfx.dispose();
    solarSystem.dispose();
    bakedEnv?.dispose();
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
    setMotionEffects,
    setCameraMode,
    setShipSkin: (skinId) => shipMesh.setSkin(skinId),
    resetShipEffects: () => shipMesh.resetEffects(),
    orbitPhoto,
    zoomPhoto,
    setPhotoFov,
    setPhotoFraming,
    resetPhotoView,
    getPhotoExportFrame,
    hasPendingPortrait: () => solarSystem.hasPendingPortrait(),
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

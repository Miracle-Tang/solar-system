import * as THREE from 'three';
import { clamp, mod, TAU } from '../core/math.js';
import { createShipMesh } from './shipMesh.js';

export function createHangarPreview(canvas) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
  let renderer;
  let ship;
  let active = false;
  let skin;
  let yaw = 1;
  let pitch = 0.56;
  const observer = new ResizeObserver(draw);

  function initialize() {
    try {
      renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    } catch {
      return false;
    }
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    const key = new THREE.DirectionalLight(0xffe8c5, 3.4);
    key.position.set(4, 8, 5);
    const rim = new THREE.DirectionalLight(0x88caff, 2.6);
    rim.position.set(-6, 3, -5);
    scene.add(key, rim, new THREE.HemisphereLight(0xc3dcf7, 0x384668, 1.3));
    ship = createShipMesh();
    ship.resetEffects();
    scene.add(ship.group);
    return true;
  }

  function draw() {
    if (!active || !renderer || renderer.getContext().isContextLost()) return;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const size = Math.min(window.devicePixelRatio || 1, 1.5);
    if (canvas.width !== Math.floor(width * size) || canvas.height !== Math.floor(height * size)) {
      renderer.setDrawingBufferSize(width, height, size);
    }
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    const distance = 14 / Math.min(1, camera.aspect);
    const lateral = distance * Math.cos(pitch);
    camera.position.set(Math.cos(yaw) * lateral, distance * Math.sin(pitch), Math.sin(yaw) * lateral);
    camera.lookAt(0, 0.15, 0);
    renderer.render(scene, camera);
  }

  function reset() {
    yaw = 1;
    pitch = 0.56;
    draw();
  }

  function handleContextLost(e) {
    e.preventDefault();
  }

  canvas.addEventListener('webglcontextlost', handleContextLost);
  canvas.addEventListener('webglcontextrestored', draw);

  return {
    show(skinId, resetPose) {
      if (!renderer && !initialize()) return false;
      if (!active) observer.observe(canvas);
      active = true;
      if (skin !== skinId) {
        skin = skinId;
        ship.setSkin(skinId);
        ship.update({ thrustLevel: 0.28 }, 0.2, true);
      }
      if (resetPose) reset();
      else draw();
      return true;
    },
    rotate(yawDelta, pitchDelta = 0) {
      yaw = mod(yaw + yawDelta, TAU);
      pitch = clamp(pitch + pitchDelta, 0.08, 1.32);
      draw();
    },
    reset,
    hide() {
      active = false;
      observer.disconnect();
    },
    dispose() {
      observer.disconnect();
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', draw);
      ship?.dispose();
      renderer?.dispose();
    },
  };
}

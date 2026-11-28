import * as THREE from 'three';
import { TAU } from '../../core/math.js';
import { RENDER_PALETTE } from '../constants.js';

export function buildProbeMesh() {
  const group = new THREE.Group();
  const goldFoil = new THREE.MeshStandardMaterial({
    color: RENDER_PALETTE.gold,
    emissive: 0x7c48ff,
    emissiveIntensity: 0.55,
    metalness: 0.82,
    roughness: 0.25,
  });
  const solarMat = new THREE.MeshStandardMaterial({
    color: 0x5c3dc4,
    emissive: 0x7e54ff,
    emissiveIntensity: 0.72,
    metalness: 0.5,
    roughness: 0.2,
  });
  const dishMat = new THREE.MeshStandardMaterial({
    color: 0xf4edff,
    emissive: RENDER_PALETTE.violet,
    emissiveIntensity: 0.45,
    roughness: 0.3,
    metalness: 0.4,
    side: THREE.DoubleSide,
  });

  const craft = new THREE.Group();
  const bus = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.85, 1.2, 8), goldFoil);
  craft.add(bus);

  const dish = new THREE.Mesh(new THREE.SphereGeometry(1.05, 16, 10, 0, TAU, 0, Math.PI * 0.42), dishMat);
  dish.position.y = 0.85;
  dish.rotation.x = Math.PI;
  craft.add(dish);

  const wingGeo = new THREE.BoxGeometry(3.2, 0.08, 0.85);
  const leftWing = new THREE.Mesh(wingGeo, solarMat);
  leftWing.position.set(-2.2, 0, 0);
  const rightWing = new THREE.Mesh(wingGeo, solarMat);
  rightWing.position.set(2.2, 0, 0);
  craft.add(leftWing, rightWing);

  const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.8, 6), goldFoil);
  boom.rotation.z = Math.PI / 3;
  boom.position.set(0.8, -0.8, 0);
  craft.add(boom);

  craft.scale.setScalar(0.72);
  craft.position.y = 1.25;
  group.add(craft);

  const ring1Geo = new THREE.RingGeometry(2.35, 2.55, 48);
  ring1Geo.rotateX(-Math.PI / 2);
  const ring1Mat = new THREE.MeshBasicMaterial({
    color: RENDER_PALETTE.violet,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const ring1 = new THREE.Mesh(ring1Geo, ring1Mat);

  const ring2Geo = new THREE.RingGeometry(3.65, 3.82, 48);
  ring2Geo.rotateX(-Math.PI / 2);
  const ring2Mat = new THREE.MeshBasicMaterial({
    color: 0xffd288,
    transparent: true,
    opacity: 0.5,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const ring2 = new THREE.Mesh(ring2Geo, ring2Mat);

  const sonarGeo = new THREE.RingGeometry(0.95, 1.0, 56);
  sonarGeo.rotateX(-Math.PI / 2);
  const sonarMat = new THREE.MeshBasicMaterial({
    color: RENDER_PALETTE.violet,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const sonarRing = new THREE.Mesh(sonarGeo, sonarMat);

  group.add(ring1, ring2, sonarRing);

  return { group, craft, ring1, ring1Mat, ring2, ring2Mat, sonarRing, sonarMat };
}

export function syncProbeMesh(probeMesh, probe, elapsed) {
  probeMesh.craft.rotation.y = elapsed * 0.55;
  probeMesh.craft.rotation.z = Math.sin(elapsed * 1.4) * 0.12;
  probeMesh.craft.position.y = 1.35 + Math.sin(elapsed * 2.4) * 0.25;

  const p1 = (elapsed * 0.9) % 1;
  const p2 = (elapsed * 0.9 + 0.5) % 1;
  probeMesh.ring1.scale.setScalar(0.8 + p1 * 1.6);
  probeMesh.ring1Mat.opacity = (1 - p1) * (probe.inRange ? 0.95 : 0.65);
  probeMesh.ring2.scale.setScalar(0.75 + p2 * 1.5);
  probeMesh.ring2Mat.opacity = (1 - p2) * (probe.inRange ? 0.85 : 0.45);

  const sonarPhase = (elapsed / 2.8) % 1;
  const sonarEase = 1 - Math.pow(1 - sonarPhase, 2.2);
  probeMesh.sonarRing.scale.setScalar(2.6 + sonarEase * 17.5);
  probeMesh.sonarMat.opacity = Math.pow(1 - sonarPhase, 1.8) * (probe.inRange ? 0.65 : 0.36);
}

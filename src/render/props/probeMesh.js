import * as THREE from 'three';
import { TAU } from '../../core/math.js';
import { RENDER_PALETTE } from '../constants.js';

export function buildProbeMesh(probeId) {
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
  if (probeId === 'apollo11') {
    const descent = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.3, 0.72, 8), goldFoil);
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.55, 1, 1.4), dishMat);
    cabin.position.y = 0.76;
    craft.add(descent, cabin);
    const legGeo = new THREE.CylinderGeometry(0.06, 0.08, 1.55, 7);
    const padGeo = new THREE.CylinderGeometry(0.36, 0.4, 0.10, 8);
    for (let i = 0; i < 4; i++) {
      const support = new THREE.Group();
      support.rotation.y = Math.PI / 4 + i * Math.PI / 2;
      const leg = new THREE.Mesh(legGeo, goldFoil);
      leg.position.set(1.42, -0.46, 0);
      leg.rotation.z = 0.78;
      const foot = new THREE.Mesh(padGeo, dishMat);
      foot.position.set(1.99, -1.02, 0);
      support.add(leg, foot);
      craft.add(support);
    }
  } else if (probeId === 'voyager1' || probeId === 'voyager2') {
    const bus = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 0.96, 0.8, 10), goldFoil);
    const dish = new THREE.Mesh(new THREE.SphereGeometry(1.9, 24, 12, 0, TAU, 0, Math.PI * 0.4), dishMat);
    dish.position.y = 0.1;
    dish.rotation.x = Math.PI;
    const feed = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 1.2, 8), goldFoil);
    feed.position.y = 1.05;
    const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.075, 3.5, 6), dishMat);
    boom.rotation.z = Math.PI / 2;
    boom.position.set(1.8, -0.15, 0.3);
    craft.add(bus, dish, feed, boom);
  } else if (probeId === 'parker') {
    const bus = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.35, 1.25), goldFoil);
    const shield = new THREE.Mesh(new THREE.CylinderGeometry(1.58, 1.58, 0.17, 6), dishMat);
    shield.position.y = 1.12;
    craft.add(bus, shield);
    const panelGeo = new THREE.BoxGeometry(1.05, 0.08, 0.9);
    for (const side of [-1, 1]) {
      const panel = new THREE.Mesh(panelGeo, solarMat);
      panel.position.set(side * 1.17, -0.35, 0);
      panel.rotation.z = side * -0.18;
      craft.add(panel);
    }
  } else {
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
  }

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

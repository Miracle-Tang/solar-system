import * as THREE from 'three';
import { clamp, damp } from '../core/math.js';
import { createShieldMaterial } from './shaders.js';

const MAX_TRAJ_POINTS = 48;

/**
 * Procedural 3D Hero Spacecraft ("SOLARIS Navigator")
 * Local coordinate convention:
 *   +X = nose / forward direction (matches physics.js forwardX = cos(angle), forwardZ = sin(angle) via root.rotation.y = -angle)
 *   +Y = dorsal / up
 *   +Z = starboard / right wing (so hull.rotation.x = +roll dips starboard wing on right turn)
 */
export function createShipMesh() {
  const root = new THREE.Group();
  root.name = 'PlayerShipRoot';

  // Inner hull group handles hover bob + roll banking without affecting trajectory line
  const hull = new THREE.Group();
  hull.name = 'PlayerShipHull';
  root.add(hull);

  // Materials
  const titaniumMat = new THREE.MeshStandardMaterial({
    color: 0xeef3fa,
    metalness: 0.42,
    roughness: 0.28,
  });
  const darkAlloyMat = new THREE.MeshStandardMaterial({
    color: 0x263146,
    metalness: 0.65,
    roughness: 0.35,
  });
  const goldTrimMat = new THREE.MeshStandardMaterial({
    color: 0xf4c878,
    metalness: 0.78,
    roughness: 0.24,
    emissive: 0x3b2608,
    emissiveIntensity: 0.25,
  });
  const canopyMat = new THREE.MeshStandardMaterial({
    color: 0x58dcff,
    metalness: 0.15,
    roughness: 0.1,
    emissive: 0x36c8ff,
    emissiveIntensity: 1.35,
  });
  const portLightMat = new THREE.MeshBasicMaterial({ color: 0xff5a6e });
  const starLightMat = new THREE.MeshBasicMaterial({ color: 0x54ffbd });

  // 1. Sleek tapered fuselage body (along +X)
  const noseGeo = new THREE.ConeGeometry(0.62, 2.35, 10);
  noseGeo.rotateZ(-Math.PI / 2);
  const nose = new THREE.Mesh(noseGeo, titaniumMat);
  nose.position.set(1.25, 0.02, 0);
  nose.scale.set(1, 0.62, 0.85);
  hull.add(nose);

  const midBodyGeo = new THREE.CylinderGeometry(0.56, 0.68, 1.85, 10);
  midBodyGeo.rotateZ(-Math.PI / 2);
  const midBody = new THREE.Mesh(midBodyGeo, titaniumMat);
  midBody.position.set(-0.35, 0.0, 0);
  midBody.scale.set(1, 0.64, 0.92);
  hull.add(midBody);

  // Spine keel ridge (champagne gold accent)
  const spineGeo = new THREE.BoxGeometry(2.35, 0.14, 0.26);
  const spine = new THREE.Mesh(spineGeo, goldTrimMat);
  spine.position.set(0.05, 0.34, 0);
  hull.add(spine);

  // Underside intake / chassis core
  const bellyGeo = new THREE.BoxGeometry(1.75, 0.24, 0.72);
  const belly = new THREE.Mesh(bellyGeo, darkAlloyMat);
  belly.position.set(-0.3, -0.24, 0);
  hull.add(belly);

  // 2. Glowing cyan cockpit canopy
  const canopyGeo = new THREE.SphereGeometry(0.46, 16, 12);
  const canopy = new THREE.Mesh(canopyGeo, canopyMat);
  canopy.position.set(0.45, 0.3, 0);
  canopy.scale.set(1.85, 0.56, 0.78);
  hull.add(canopy);

  // 3. Swept champagne-gold delta wings (ExtrudeGeometry)
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0.85, 0.32);
  wingShape.lineTo(-1.15, 2.18);
  wingShape.lineTo(-1.55, 1.98);
  wingShape.lineTo(-1.05, 0.32);
  wingShape.closePath();

  const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
    depth: 0.09,
    bevelEnabled: true,
    bevelSize: 0.025,
    bevelThickness: 0.025,
    bevelSegments: 2,
  });
  wingGeo.rotateX(Math.PI / 2);

  // Starboard wing (+Z)
  const starboardWing = new THREE.Mesh(wingGeo, goldTrimMat);
  starboardWing.position.set(0, 0.02, 0);
  hull.add(starboardWing);

  // Port wing (-Z) mirrored
  const portWing = new THREE.Mesh(wingGeo, goldTrimMat);
  portWing.scale.set(1, 1, -1);
  portWing.position.set(0, 0.02, 0);
  hull.add(portWing);

  // Inner titanium wing armor plates
  const plateGeo = new THREE.BoxGeometry(1.15, 0.12, 1.85);
  const wingPlate = new THREE.Mesh(plateGeo, titaniumMat);
  wingPlate.position.set(-0.52, 0.05, 0);
  hull.add(wingPlate);

  // Canted twin vertical winglets
  const finGeo = new THREE.BoxGeometry(0.92, 0.56, 0.07);
  const leftFin = new THREE.Mesh(finGeo, titaniumMat);
  leftFin.position.set(-1.12, 0.28, -1.32);
  leftFin.rotation.x = -0.34;
  leftFin.rotation.y = 0.18;
  hull.add(leftFin);

  const rightFin = new THREE.Mesh(finGeo, titaniumMat);
  rightFin.position.set(-1.12, 0.28, 1.32);
  rightFin.rotation.x = 0.34;
  rightFin.rotation.y = -0.18;
  hull.add(rightFin);

  // Wingtip navigation beacons
  const tipGeo = new THREE.SphereGeometry(0.085, 8, 8);
  const portTip = new THREE.Mesh(tipGeo, portLightMat);
  portTip.position.set(-1.32, 0.02, -2.08);
  hull.add(portTip);

  const starTip = new THREE.Mesh(tipGeo, starLightMat);
  starTip.position.set(-1.32, 0.02, 2.08);
  hull.add(starTip);

  // Forward sensor spike & dorsal telemetry mast
  const spikeGeo = new THREE.CylinderGeometry(0.02, 0.05, 0.55, 6);
  spikeGeo.rotateZ(-Math.PI / 2);
  const spike = new THREE.Mesh(spikeGeo, goldTrimMat);
  spike.position.set(2.58, 0.02, 0);
  hull.add(spike);

  const mastGeo = new THREE.CylinderGeometry(0.025, 0.04, 0.42, 6);
  const mast = new THREE.Mesh(mastGeo, goldTrimMat);
  mast.position.set(-0.78, 0.56, 0);
  mast.rotation.z = 0.28;
  hull.add(mast);

  // 4. Twin Ion Thruster Nozzles + Animated Plasma Cones
  const nozzleGeo = new THREE.CylinderGeometry(0.24, 0.3, 0.48, 12);
  nozzleGeo.rotateZ(-Math.PI / 2);

  const flameOuterGeo = new THREE.ConeGeometry(0.26, 1.9, 12, 1, true);
  flameOuterGeo.rotateZ(Math.PI / 2); // Tip points toward -X
  flameOuterGeo.translate(-0.95, 0, 0);

  const flameCoreGeo = new THREE.ConeGeometry(0.14, 1.35, 10, 1, true);
  flameCoreGeo.rotateZ(Math.PI / 2);
  flameCoreGeo.translate(-0.675, 0, 0);

  const flameOuterMat = new THREE.MeshBasicMaterial({
    color: 0x45d8ff,
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const flameCoreMat = new THREE.MeshBasicMaterial({
    color: 0xe6fbff,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const thrusters = [];
  for (const zOff of [-0.42, 0.42]) {
    const nozzle = new THREE.Mesh(nozzleGeo, darkAlloyMat);
    nozzle.position.set(-1.36, -0.02, zOff);
    hull.add(nozzle);

    const flameGroup = new THREE.Group();
    flameGroup.position.set(-1.55, -0.02, zOff);

    const outer = new THREE.Mesh(flameOuterGeo, flameOuterMat);
    const core = new THREE.Mesh(flameCoreGeo, flameCoreMat);
    flameGroup.add(outer, core);
    hull.add(flameGroup);
    thrusters.push(flameGroup);
  }

  // Soft thruster engine point light (subtle glow on tail wings)
  const engineLight = new THREE.PointLight(0x52dcff, 1.4, 12, 1.6);
  engineLight.position.set(-2.0, 0.1, 0);
  hull.add(engineLight);

  // 5. Side RCS micro-thruster jets (puff when turning) + retro brake jets
  const rcsGeo = new THREE.ConeGeometry(0.11, 0.75, 8, 1, true);
  const rcsMatLeft = new THREE.MeshBasicMaterial({
    color: 0x9ef0ff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const rcsMatRight = rcsMatLeft.clone();

  // Left turn fires starboard-front RCS outward (+Z)
  const rcsTurnLeft = new THREE.Mesh(rcsGeo, rcsMatLeft);
  rcsTurnLeft.rotation.x = Math.PI / 2;
  rcsTurnLeft.position.set(1.15, 0.0, 0.65);
  hull.add(rcsTurnLeft);

  // Right turn fires port-front RCS outward (-Z)
  const rcsTurnRight = new THREE.Mesh(rcsGeo, rcsMatRight);
  rcsTurnRight.rotation.x = -Math.PI / 2;
  rcsTurnRight.position.set(1.15, 0.0, -0.65);
  hull.add(rcsTurnRight);

  // Retro brake jets (amber-cyan glow facing forward when pressing S)
  const brakeMat = new THREE.MeshBasicMaterial({
    color: 0xffc470,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const brakeConeGeo = new THREE.ConeGeometry(0.14, 0.85, 8, 1, true);
  brakeConeGeo.rotateZ(-Math.PI / 2);
  const brakeLeft = new THREE.Mesh(brakeConeGeo, brakeMat);
  brakeLeft.position.set(0.85, -0.02, -0.78);
  const brakeRight = new THREE.Mesh(brakeConeGeo, brakeMat);
  brakeRight.position.set(0.85, -0.02, 0.78);
  hull.add(brakeLeft, brakeRight);

  // 6. Translucent Hexagonal Energy Shield Shell
  const shieldGeo = new THREE.SphereGeometry(2.35, 24, 18);
  const shieldMat = createShieldMaterial();
  const shieldMesh = new THREE.Mesh(shieldGeo, shieldMat);
  shieldMesh.scale.set(1.22, 0.72, 1.05);
  hull.add(shieldMesh);

  // 7. Pre-allocated 3D Dashed Trajectory Preview Line (in world space, attached to scene via root.parent or separate object)
  const trajPositions = new Float32Array(MAX_TRAJ_POINTS * 3);
  const trajGeo = new THREE.BufferGeometry();
  trajGeo.setAttribute('position', new THREE.BufferAttribute(trajPositions, 3));
  trajGeo.setDrawRange(0, 0);
  const trajMat = new THREE.LineDashedMaterial({
    color: 0xffd288,
    transparent: true,
    opacity: 0.68,
    dashSize: 1.4,
    gapSize: 0.85,
    depthWrite: false,
  });
  const trajectoryLine = new THREE.Line(trajGeo, trajMat);
  trajectoryLine.frustumCulled = false;
  trajectoryLine.visible = false;

  let elapsed = 0;
  let manualShieldFlash = 0;
  let smoothThrust = 0.25;
  let smoothRoll = 0;
  const cyanCol = new THREE.Color(0x45d8ff);
  const dashCol = new THREE.Color(0xffd27a);

  function update(ship, dt = 0.016, reducedMotion = false) {
    elapsed += dt;
    if (!ship) return;

    const x = ship.x || 0;
    const y = ship.y || 0;
    const z = ship.z || 0;
    const angle = Number.isFinite(ship.angle) ? ship.angle : (ship.heading || 0);

    root.position.set(x, y, z);
    root.rotation.y = -angle;

    // Gentle Y-axis hover bob + smooth 3D roll banking
    const bob = reducedMotion ? 0 : Math.sin(elapsed * 3.1) * 0.16;
    hull.position.y = bob;

    const targetRoll = Number.isFinite(ship.roll) ? ship.roll : 0;
    smoothRoll = damp(smoothRoll, targetRoll, 12, dt);
    hull.rotation.x = smoothRoll;

    // Subtle pitch-up on boost/dash or nose-down on braking
    const isDash = (ship.dashTimer || 0) > 0 || (ship.boostTimer || 0) > 0;
    const targetPitch = ship.braking ? -0.1 : isDash ? 0.07 : 0;
    hull.rotation.z = damp(hull.rotation.z, targetPitch, 9, dt);

    // Thruster plasma flame animation
    const targetThrust = isDash ? 1.65 : clamp(ship.thrustLevel ?? 0, 0, 1);
    smoothThrust = damp(smoothThrust, targetThrust, 14, dt);
    const flicker = reducedMotion ? 1.0 : 0.92 + 0.16 * Math.sin(elapsed * 46) * Math.cos(elapsed * 29);

    const flameLen = (0.28 + smoothThrust * 1.15) * flicker;
    const flameRad = (0.62 + smoothThrust * 0.45) * (isDash ? 1.25 : 1.0);
    for (let i = 0; i < thrusters.length; i++) {
      thrusters[i].scale.set(flameLen, flameRad, flameRad);
    }

    flameOuterMat.color.lerpColors(cyanCol, dashCol, isDash ? 0.65 : 0);
    flameOuterMat.opacity = clamp(0.28 + smoothThrust * 0.55, 0.22, 0.96);
    flameCoreMat.opacity = clamp(0.35 + smoothThrust * 0.6, 0.25, 1.0);
    engineLight.intensity = 0.7 + smoothThrust * 2.1;
    engineLight.color.copy(flameOuterMat.color);

    // RCS micro-thruster jets on turn
    const turn = ship.turnInput || 0;
    rcsMatLeft.opacity = damp(rcsMatLeft.opacity, turn < -0.1 ? 0.85 : 0, 18, dt);
    rcsMatRight.opacity = damp(rcsMatRight.opacity, turn > 0.1 ? 0.85 : 0, 18, dt);
    brakeMat.opacity = damp(brakeMat.opacity, ship.braking ? 0.82 : 0, 16, dt);

    // Hexagonal energy shield visibility & hit flash
    if (manualShieldFlash > 0) {
      manualShieldFlash = Math.max(0, manualShieldFlash - dt * 2.4);
    }
    const damageFlash = Math.max(ship.damageFlash || 0, manualShieldFlash);
    const invuln = (ship.invulnTimer || 0) > 0;
    const invulnPulse = invuln ? 0.42 + 0.25 * Math.sin(elapsed * 24) : 0;
    const dashShield = (ship.dashTimer || 0) > 0 ? 0.55 : 0;

    shieldMat.uniforms.uTime.value = elapsed;
    shieldMat.uniforms.uFlash.value = damageFlash;
    shieldMat.uniforms.uOpacity.value = clamp(
      Math.max(damageFlash * 0.95, invulnPulse, dashShield),
      0,
      0.95
    );
    shieldMesh.visible = shieldMat.uniforms.uOpacity.value > 0.01;
  }

  function setTrajectory(points, visible = false, opacity = 0.68) {
    if (!visible || !points || points.length < 2) {
      trajectoryLine.visible = false;
      return;
    }
    const count = Math.min(points.length, MAX_TRAJ_POINTS);
    const attr = trajGeo.getAttribute('position');
    const arr = attr.array;
    for (let i = 0; i < count; i++) {
      const p = points[i];
      arr[i * 3] = p.x;
      arr[i * 3 + 1] = (p.y || 0) + 0.15;
      arr[i * 3 + 2] = p.z;
    }
    attr.needsUpdate = true;
    trajGeo.setDrawRange(0, count);
    trajectoryLine.computeLineDistances();
    trajMat.opacity = clamp(opacity, 0.08, 0.85);
    trajectoryLine.visible = true;
  }

  function flashShield(intensity = 1) {
    manualShieldFlash = Math.max(manualShieldFlash, clamp(intensity, 0, 1));
  }

  function getNozzleWorldPositions(outLeft, outRight) {
    thrusters[0].getWorldPosition(outLeft);
    thrusters[1].getWorldPosition(outRight);
  }

  function dispose() {
    root.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
    trajGeo.dispose();
    trajMat.dispose();
  }

  return {
    group: root,
    trajectoryLine,
    update,
    setTrajectory,
    flashShield,
    getNozzleWorldPositions,
    dispose,
  };
}

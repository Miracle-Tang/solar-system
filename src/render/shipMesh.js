import * as THREE from 'three';
import { clamp, damp, angleDiff } from '../core/math.js';
import { SHIP_SKINS } from '../core/hangarData.js';
import { createShieldMaterial, createThrusterFlameMaterial } from './shaders.js';
import { getShipHullTexture } from './textures.js';

export { SHIP_SKINS };

const MAX_TRAJ_POINTS = 48;
const TRAIL_SEGMENTS = 34;

/**
 * Create a single zero-allocation ring-buffered 3D engine ribbon strip in world space.
 */
function createEngineRibbon() {
  const vertCount = TRAIL_SEGMENTS * 2;
  const positions = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const indices = [];
  for (let i = 0; i < TRAIL_SEGMENTS - 1; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c, b, d, c);
  }

  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  const colAttr = new THREE.BufferAttribute(colors, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  colAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('color', colAttr);
  geo.setIndex(indices);

  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  let baseTrailRgb = [0.28, 0.84, 1.0];

  // Ring buffer of trail nodes: { x, y, z, rx, rz, width, intensity }
  const nodes = Array.from({ length: TRAIL_SEGMENTS }, () => ({
    x: 0,
    y: 0,
    z: 0,
    rx: 0,
    rz: 1,
    width: 0,
    intensity: 0,
    dashMix: 0,
  }));
  let initialized = false;
  let sampleAccum = 0;

  function reset() {
    initialized = false;
    sampleAccum = 0;
    for (let i = 0; i < TRAIL_SEGMENTS; i++) {
      nodes[i].width = 0;
      nodes[i].intensity = 0;
    }
    mesh.visible = false;
  }

  function update(worldX, worldY, worldZ, sideX, sideZ, width, intensity, dashMix, dt, reducedMotion) {
    if (reducedMotion || intensity < 0.03) {
      // Smoothly decay existing trail nodes
      let maxInt = 0;
      for (let i = 0; i < TRAIL_SEGMENTS; i++) {
        nodes[i].intensity = Math.max(0, nodes[i].intensity - dt * 4.0);
        maxInt = Math.max(maxInt, nodes[i].intensity);
      }
      if (maxInt < 0.015) {
        mesh.visible = false;
        initialized = false;
        return;
      }
    }

    if (!initialized) {
      for (let i = 0; i < TRAIL_SEGMENTS; i++) {
        nodes[i].x = worldX;
        nodes[i].y = worldY;
        nodes[i].z = worldZ;
        nodes[i].rx = sideX;
        nodes[i].rz = sideZ;
        nodes[i].width = 0;
        nodes[i].intensity = 0;
        nodes[i].dashMix = dashMix;
      }
      initialized = true;
    }

    // Shift ring nodes cleanly by distance or ~62Hz cadence for silky curved trails on high-refresh displays
    sampleAccum += dt;
    const stepInterval = 0.016;
    const dxHead = worldX - nodes[1].x;
    const dyHead = worldY - nodes[1].y;
    const dzHead = worldZ - nodes[1].z;
    const movedEnough = dxHead * dxHead + dyHead * dyHead + dzHead * dzHead >= 0.42 * 0.42;
    if (sampleAccum >= stepInterval || movedEnough) {
      sampleAccum = 0;
      for (let i = TRAIL_SEGMENTS - 1; i > 0; i--) {
        const prev = nodes[i - 1];
        const cur = nodes[i];
        cur.x = prev.x;
        cur.y = prev.y;
        cur.z = prev.z;
        cur.rx = prev.rx;
        cur.rz = prev.rz;
        cur.width = prev.width * 0.96;
        cur.intensity = prev.intensity * 0.935;
        cur.dashMix = prev.dashMix;
      }
    }

    // Always anchor head node directly to the live nozzle position
    nodes[0].x = worldX;
    nodes[0].y = worldY;
    nodes[0].z = worldZ;
    nodes[0].rx = sideX;
    nodes[0].rz = sideZ;
    nodes[0].width = width;
    nodes[0].intensity = intensity;
    nodes[0].dashMix = dashMix;

    mesh.visible = true;

    for (let i = 0; i < TRAIL_SEGMENTS; i++) {
      const n = nodes[i];
      const frac = 1 - i / (TRAIL_SEGMENTS - 1);
      const taper = Math.pow(frac, 1.55);
      const halfW = n.width * taper;
      const vIdx = i * 6;

      positions[vIdx] = n.x + n.rx * halfW;
      positions[vIdx + 1] = n.y;
      positions[vIdx + 2] = n.z + n.rz * halfW;

      positions[vIdx + 3] = n.x - n.rx * halfW;
      positions[vIdx + 4] = n.y;
      positions[vIdx + 5] = n.z - n.rz * halfW;

      const bright = n.intensity * taper;
      const r = (baseTrailRgb[0] + n.dashMix * (1.0 - baseTrailRgb[0])) * bright;
      const g = (baseTrailRgb[1] + n.dashMix * (0.88 - baseTrailRgb[1])) * bright;
      const b = (baseTrailRgb[2] + n.dashMix * (0.52 - baseTrailRgb[2])) * bright;

      colors[vIdx] = r;
      colors[vIdx + 1] = g;
      colors[vIdx + 2] = b;
      colors[vIdx + 3] = r;
      colors[vIdx + 4] = g;
      colors[vIdx + 5] = b;
    }

    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
  }

  function setBaseColor(rgb) {
    if (Array.isArray(rgb) && rgb.length === 3) baseTrailRgb = rgb;
  }

  function dispose() {
    geo.dispose();
    mat.dispose();
  }

  return { mesh, update, reset, setBaseColor, dispose };
}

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

  // Inner hull group handles hover bob + roll banking without affecting trajectory or compass
  const hull = new THREE.Group();
  hull.name = 'PlayerShipHull';
  root.add(hull);

  // Materials
  const hullTex = getShipHullTexture();
  const titaniumMat = new THREE.MeshStandardMaterial({
    color: 0xeef3fa,
    map: hullTex,
    metalness: 0.52,
    roughness: 0.25,
  });
  const darkAlloyMat = new THREE.MeshStandardMaterial({
    color: 0x263146,
    metalness: 0.68,
    roughness: 0.34,
  });
  const goldTrimMat = new THREE.MeshStandardMaterial({
    color: 0xf4c878,
    metalness: 0.84,
    roughness: 0.22,
    emissive: 0x3b2608,
    emissiveIntensity: 0.32,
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

  const starboardWing = new THREE.Mesh(wingGeo, goldTrimMat);
  starboardWing.position.set(0, 0.02, 0);
  hull.add(starboardWing);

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
  flameOuterGeo.rotateZ(Math.PI / 2);
  flameOuterGeo.translate(-0.95, 0, 0);

  const flameCoreGeo = new THREE.ConeGeometry(0.14, 1.35, 10, 1, true);
  flameCoreGeo.rotateZ(Math.PI / 2);
  flameCoreGeo.translate(-0.675, 0, 0);

  const flameOuterMat = createThrusterFlameMaterial();
  const flameCoreMat = new THREE.MeshBasicMaterial({
    color: 0xeefcff,
    transparent: true,
    opacity: 0.92,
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

  const engineLight = new THREE.PointLight(0x52dcff, 1.4, 12, 1.6);
  engineLight.position.set(-2.0, 0.1, 0);
  hull.add(engineLight);

  // 5. Side RCS micro-thruster jets (puff when turning) + crisp forward-angled cyan retro-brake jets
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

  const rcsTurnLeft = new THREE.Mesh(rcsGeo, rcsMatLeft);
  rcsTurnLeft.rotation.x = Math.PI / 2;
  rcsTurnLeft.position.set(1.15, 0.0, 0.65);
  hull.add(rcsTurnLeft);

  const rcsTurnRight = new THREE.Mesh(rcsGeo, rcsMatRight);
  rcsTurnRight.rotation.x = -Math.PI / 2;
  rcsTurnRight.position.set(1.15, 0.0, -0.65);
  hull.add(rcsTurnRight);

  // Crisp forward-angled cyan retro-brake jets on the ship's bow
  const brakeOuterMat = new THREE.MeshBasicMaterial({
    color: 0x62ebff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const brakeCoreMat = new THREE.MeshBasicMaterial({
    color: 0xeafcff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const brakeOuterGeo = new THREE.ConeGeometry(0.16, 1.25, 10, 1, true);
  brakeOuterGeo.rotateZ(-Math.PI / 2); // Tip points toward +X (forward)
  brakeOuterGeo.translate(0.62, 0, 0);
  const brakeCoreGeo = new THREE.ConeGeometry(0.08, 0.82, 8, 1, true);
  brakeCoreGeo.rotateZ(-Math.PI / 2);
  brakeCoreGeo.translate(0.41, 0, 0);

  const brakeJets = [];
  for (const side of [-1, 1]) {
    const bGroup = new THREE.Group();
    bGroup.position.set(1.38, -0.02, side * 0.56);
    bGroup.rotation.y = -side * 0.28; // Splayed slightly outward from bow
    bGroup.add(new THREE.Mesh(brakeOuterGeo, brakeOuterMat), new THREE.Mesh(brakeCoreGeo, brakeCoreMat));
    hull.add(bGroup);
    brakeJets.push(bGroup);
  }

  // 6. Translucent Hexagonal Energy Shield Shell
  const shieldGeo = new THREE.SphereGeometry(2.35, 24, 18);
  const shieldMat = createShieldMaterial();
  const shieldMesh = new THREE.Mesh(shieldGeo, shieldMat);
  shieldMesh.scale.set(1.22, 0.72, 1.05);
  hull.add(shieldMesh);

  // 7. World-Space Holographic Compass Chevron (hovering softly ~4.2u around ship pointing at primary target)
  const compassRoot = new THREE.Group();
  compassRoot.name = 'ShipCompassRoot';
  compassRoot.visible = false;

  // Faint perimeter orientation arc + sleek forward chevron arrow at +X = 4.25
  const chevShape = new THREE.Shape();
  chevShape.moveTo(0.82, 0);
  chevShape.lineTo(-0.32, 0.56);
  chevShape.lineTo(-0.08, 0);
  chevShape.lineTo(-0.32, -0.56);
  chevShape.closePath();

  const chevGeo = new THREE.ShapeGeometry(chevShape);
  chevGeo.rotateX(-Math.PI / 2);
  const chevMat = new THREE.MeshBasicMaterial({
    color: 0x6ce5ff,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const chevMesh = new THREE.Mesh(chevGeo, chevMat);
  chevMesh.position.set(4.35, 0.22, 0);
  compassRoot.add(chevMesh);

  const arcGeo = new THREE.RingGeometry(3.72, 3.86, 20, 1, -0.34, 0.68);
  arcGeo.rotateX(-Math.PI / 2);
  const arcMat = new THREE.MeshBasicMaterial({
    color: 0xffd288,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const arcMesh = new THREE.Mesh(arcGeo, arcMat);
  arcMesh.position.y = 0.2;
  compassRoot.add(arcMesh);

  // 8. Paired World-Space Engine Ribbon Trails (one per twin nozzle)
  const trailGroup = new THREE.Group();
  trailGroup.name = 'ShipEngineTrails';
  const leftRibbon = createEngineRibbon();
  const rightRibbon = createEngineRibbon();
  trailGroup.add(leftRibbon.mesh, rightRibbon.mesh);

  // 9. Pre-allocated 3D Dashed Trajectory Preview Line (zero per-frame VBO allocations)
  const trajPositions = new Float32Array(MAX_TRAJ_POINTS * 3);
  const trajDistances = new Float32Array(MAX_TRAJ_POINTS);
  const trajGeo = new THREE.BufferGeometry();
  trajGeo.setAttribute('position', new THREE.BufferAttribute(trajPositions, 3));
  trajGeo.setAttribute('lineDistance', new THREE.BufferAttribute(trajDistances, 1));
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

  const brakeMarker = new THREE.Mesh(
    new THREE.RingGeometry(0.55, 0.82, 24).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffdf9a, side: THREE.DoubleSide, depthWrite: false })
  );
  brakeMarker.visible = false;
  trajectoryLine.add(brakeMarker);

  const headingGeometry = new THREE.BufferGeometry();
  headingGeometry.setAttribute('position', new THREE.Float32BufferAttribute([
    3.4, 0.32, 0, 5.9, 0.32, 0,
    5.15, 0.32, -0.63, 5.9, 0.32, 0,
    5.9, 0.32, 0, 5.15, 0.32, 0.63,
  ], 3));
  const headingTick = new THREE.LineSegments(headingGeometry, new THREE.LineBasicMaterial({ color: 0xb5f7ff }));
  headingTick.visible = false;
  root.add(headingTick);

  let elapsed = 0;
  let manualShieldFlash = 0;
  let smoothThrust = 0.25;
  let smoothRoll = 0;
  let smoothBrake = 0;
  let compassAngle = 0;
  let compassOpacity = 0;
  const cyanCol = new THREE.Color(0x45d8ff);
  const dashCol = new THREE.Color(0xffd27a);
  const tmpLeftPos = new THREE.Vector3();
  const tmpRightPos = new THREE.Vector3();

  function update(ship, dt = 0.016, reducedMotion = false) {
    elapsed += dt;
    if (!ship) return;

    const x = ship.x || 0;
    const y = ship.y || 0;
    const z = ship.z || 0;
    const angle = Number.isFinite(ship.angle) ? ship.angle : (ship.heading || 0);

    root.position.set(x, y, z);
    root.rotation.y = -angle;
    compassRoot.position.set(x, y, z);

    // Gentle Y-axis hover bob + smooth 3D roll banking
    const bob = reducedMotion ? 0 : Math.sin(elapsed * 3.1) * 0.16;
    hull.position.y = bob;

    const targetRoll = Number.isFinite(ship.roll) ? ship.roll : 0;
    smoothRoll = damp(smoothRoll, targetRoll, 12, dt);
    hull.rotation.x = smoothRoll;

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

    flameOuterMat.uniforms.uTime.value = elapsed;
    flameOuterMat.uniforms.uColor.value.lerpColors(cyanCol, dashCol, isDash ? 0.68 : 0);
    flameOuterMat.uniforms.uOpacity.value = clamp(0.3 + smoothThrust * 0.58, 0.24, 0.98);
    flameCoreMat.opacity = clamp(0.32 + smoothThrust * 0.56, 0.22, 0.96);
    engineLight.intensity = 0.7 + smoothThrust * 2.1;
    engineLight.color.copy(flameOuterMat.uniforms.uColor.value);

    // Side RCS jets
    const turn = ship.turnInput || 0;
    rcsMatLeft.opacity = damp(rcsMatLeft.opacity, turn < -0.1 ? 0.85 : 0, 18, dt);
    rcsMatRight.opacity = damp(rcsMatRight.opacity, turn > 0.1 ? 0.85 : 0, 18, dt);

    // Crisp bow retro-brake jets
    smoothBrake = damp(smoothBrake, ship.braking ? 1 : 0, 18, dt);
    const brakeScale = 0.55 + smoothBrake * 0.75 * flicker;
    for (let i = 0; i < brakeJets.length; i++) {
      brakeJets[i].scale.set(brakeScale, 0.7 + smoothBrake * 0.4, 0.7 + smoothBrake * 0.4);
      brakeJets[i].visible = smoothBrake > 0.03;
    }
    brakeOuterMat.opacity = smoothBrake * 0.84;
    brakeCoreMat.opacity = smoothBrake * 0.96;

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

    // Update world matrices so twin ribbon trails lock seamlessly to moving nozzles
    root.updateMatrixWorld(true);
    thrusters[0].getWorldPosition(tmpLeftPos);
    thrusters[1].getWorldPosition(tmpRightPos);

    const speed = ship.speed ?? Math.hypot(ship.vx || 0, ship.vz || 0);
    const sideX = -Math.sin(angle);
    const sideZ = Math.cos(angle);
    const trailInt = ship.alive && speed > 1.8
      ? clamp((speed / 34) * 0.65 + smoothThrust * 0.35 + (isDash ? 0.35 : 0), 0, 1.0)
      : 0;
    const trailWidth = isDash ? 0.44 : 0.22 + smoothThrust * 0.14;
    const dashMix = isDash ? 0.85 : (ship.slingshotActive ? 0.65 : 0);

    leftRibbon.update(
      tmpLeftPos.x,
      tmpLeftPos.y,
      tmpLeftPos.z,
      sideX,
      sideZ,
      trailWidth,
      trailInt,
      dashMix,
      dt,
      reducedMotion
    );
    rightRibbon.update(
      tmpRightPos.x,
      tmpRightPos.y,
      tmpRightPos.z,
      sideX,
      sideZ,
      trailWidth,
      trailInt,
      dashMix,
      dt,
      reducedMotion
    );
  }

  function setCompassTarget(ship, target, dt = 0.016, reducedMotion = false) {
    if (!ship || !target || !ship.alive) {
      compassOpacity = damp(compassOpacity, 0, 10, dt);
    } else {
      const dx = target.x - ship.x;
      const dz = target.z - ship.z;
      const dist = Math.hypot(dx, dz);
      const desiredOp = dist > 7.5 ? clamp((dist - 7.5) / 10, 0, 0.78) : 0;
      compassOpacity = damp(compassOpacity, desiredOp, 9, dt);

      if (dist > 0.5) {
        const targetAngle = Math.atan2(dz, dx);
        const delta = angleDiff(compassAngle, targetAngle);
        compassAngle += delta * Math.min(1, dt * 14);
        compassRoot.rotation.y = -compassAngle;
      }

      const kind = target.kind || 'scan';
      if (kind === 'dock') {
        chevMat.color.setHex(0x4ade80);
        arcMat.color.setHex(0x86efac);
      } else if (kind === 'boost' || kind === 'stardust' || kind === 'collect_stardust') {
        chevMat.color.setHex(0xffd288);
        arcMat.color.setHex(0xffe7ad);
      } else {
        chevMat.color.setHex(0x6ce5ff);
        arcMat.color.setHex(0xffd288);
      }
    }

    const pulse = reducedMotion ? 1.0 : 0.86 + 0.14 * Math.sin(elapsed * 5.2);
    chevMat.opacity = compassOpacity * pulse;
    arcMat.opacity = compassOpacity * 0.45 * pulse;
    compassRoot.visible = compassOpacity > 0.02;
  }

  function setTrajectory(points, visible = false, opacity = 0.68, braking = false) {
    headingTick.visible = visible;
    if (!visible || !points || points.length < 2) {
      trajectoryLine.visible = false;
      return;
    }
    const count = Math.min(points.length, MAX_TRAJ_POINTS);
    const attr = trajGeo.getAttribute('position');
    const distAttr = trajGeo.getAttribute('lineDistance');
    const arr = attr.array;
    const distArr = distAttr.array;
    let accum = 0;
    for (let i = 0; i < count; i++) {
      const p = points[i];
      const x = p.x;
      const y = (p.y || 0) + 0.15;
      const z = p.z;
      arr[i * 3] = x;
      arr[i * 3 + 1] = y;
      arr[i * 3 + 2] = z;
      if (i > 0) {
        accum += Math.hypot(x - arr[(i - 1) * 3], y - arr[(i - 1) * 3 + 1], z - arr[(i - 1) * 3 + 2]);
      }
      distArr[i] = accum;
    }
    attr.needsUpdate = true;
    distAttr.needsUpdate = true;
    trajGeo.setDrawRange(0, count);
    trajMat.opacity = clamp(opacity, 0.08, 0.85);
    brakeMarker.visible = braking;
    if (braking) {
      const end = points[count - 1];
      brakeMarker.position.set(end.x, end.y + 0.2, end.z);
    }
    trajectoryLine.visible = true;
  }

  function flashShield(intensity = 1) {
    manualShieldFlash = Math.max(manualShieldFlash, clamp(intensity, 0, 1));
  }

  function getNozzleWorldPositions(outLeft, outRight) {
    thrusters[0].getWorldPosition(outLeft);
    thrusters[1].getWorldPosition(outRight);
  }

  function resetEffects() {
    leftRibbon.reset();
    rightRibbon.reset();
    manualShieldFlash = 0;
    smoothThrust = 0;
    smoothRoll = 0;
    smoothBrake = 0;
    shieldMesh.visible = false;
    brakeOuterMat.opacity = 0;
    brakeCoreMat.opacity = 0;
    compassOpacity = 0;
    compassRoot.visible = false;
    headingTick.visible = false;
    trajectoryLine.visible = false;
  }

  function dispose() {
    root.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
    compassRoot.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) obj.material.dispose();
    });
    leftRibbon.dispose();
    rightRibbon.dispose();
    trajGeo.dispose();
    trajMat.dispose();
    brakeMarker.geometry.dispose();
    brakeMarker.material.dispose();
  }

  function setSkin(skinId = 'solaris') {
    const skin = SHIP_SKINS[skinId] || SHIP_SKINS.solaris;
    titaniumMat.color.setHex(skin.hull);
    goldTrimMat.color.setHex(skin.trim);
    goldTrimMat.emissive.setHex(skin.trimEmissive);
    canopyMat.color.setHex(skin.canopy);
    canopyMat.emissive.setHex(skin.canopy);
    cyanCol.setHex(skin.flame);
    dashCol.setHex(skin.dashFlame);
    leftRibbon.setBaseColor(skin.trailRgb);
    rightRibbon.setBaseColor(skin.trailRgb);
  }

  return {
    group: root,
    compassRoot,
    trailGroup,
    trajectoryLine,
    update,
    setCompassTarget,
    setTrajectory,
    setSkin,
    flashShield,
    getNozzleWorldPositions,
    resetEffects,
    dispose,
  };
}

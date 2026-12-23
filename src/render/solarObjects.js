import * as THREE from 'three';
import { TAU, clamp, damp, mulberry32 } from '../core/math.js';
import { BODIES, BODIES_BY_ID } from '../core/codexData.js';
import { getBodyPosition3D, getOrbitPoints3D } from '../game/orbits.js';
import { getBodyTextures, getRadialGlowTexture } from './textures.js';
import {
  createSunMaterial,
  createProminenceMaterial,
  createEarthMaterial,
  createEarthCloudMaterial,
  createPlanetMaterial,
  createPlanetaryRingMaterial,
  createAtmosphereMaterial,
  createStarfieldMaterial,
} from './shaders.js';
import { LANDMARK_LON, RING_BOUNDS, createIrregularRockGeometry, disposeObject3D } from './constants.js';
import { EAGER_TEXTURE_BODIES, PLANET_SHADER_CONFIGS, ATMO_CONFIGS } from './solar/bodyVisuals.js';
import {
  createDebrisOrbits,
  createSaturnPebblesBelt,
  createMainAsteroidBelt,
  createKuiperBelt,
} from './solar/debrisBelts.js';

export { createDebrisOrbits };

function createRadialRingGeometry(innerR, outerR, segments = 128) {
  const geo = new THREE.RingGeometry(innerR, outerR, segments, 1);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const span = Math.max(0.0001, outerR - innerR);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const r = Math.hypot(x, y);
    const u = clamp((r - innerR) / span, 0, 1);
    uv.setXY(i, u, 0.5);
  }
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function createStarfield(scene) {
  const count = 15800;
  const rng = mulberry32(202601);
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);

  const spectral = [
    [0.65, 0.80, 1.00],
    [0.84, 0.91, 1.00],
    [0.98, 0.98, 1.00],
    [1.00, 0.95, 0.82],
    [1.00, 0.84, 0.62],
    [1.00, 0.70, 0.48],
  ];

  for (let i = 0; i < count; i++) {
    const u = rng() * 2 - 1;
    const phi = rng() * TAU;
    const sinTheta = Math.sqrt(Math.max(0, 1 - u * u));
    const dist = 940 + rng() * 540;
    positions[i * 3] = Math.cos(phi) * sinTheta * dist;
    positions[i * 3 + 1] = u * dist;
    positions[i * 3 + 2] = Math.sin(phi) * sinTheta * dist;

    // Concentrate faint stars along the same inclined plane as the baked dust lanes.
    if (i >= 10500) {
      const k = i * 3;
      const h = positions[k] * 0.46 + positions[k + 1] * 0.76 - positions[k + 2] * 0.45;
      positions[k] -= h * 0.39;
      positions[k + 1] -= h * 0.65;
      positions[k + 2] += h * 0.38;
    }
    const pick = rng();
    const specIdx =
      pick < 0.14 ? 0 : pick < 0.34 ? 1 : pick < 0.60 ? 2 : pick < 0.80 ? 3 : pick < 0.93 ? 4 : 5;
    const col = spectral[specIdx];
    const bright = 0.22 + Math.pow(rng(), 2.1) * 0.75;
    colors[i * 3] = col[0] * bright;
    colors[i * 3 + 1] = col[1] * bright;
    colors[i * 3 + 2] = col[2] * bright;

    sizes[i] = 1.35 + Math.pow(rng(), 7) * (i >= 10500 ? 1.3 : 7.8);
    phases[i] = rng() * TAU;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

  const mat = createStarfieldMaterial();
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  scene.add(points);
  return { points, geo, mat };
}

function createSolarProminences(sunRadius) {
  const group = new THREE.Group();
  const rng = mulberry32(9907);
  const promMat = createProminenceMaterial();

  for (let i = 0; i < 6; i++) {
    const lon = (i / 6) * TAU + rng() * 0.5;
    const lat = (rng() - 0.5) * 0.95;
    const span = 0.24 + rng() * 0.16;
    const archH = sunRadius * (1.28 + rng() * 0.24);

    const p0 = new THREE.Vector3(
      Math.cos(lon - span) * Math.cos(lat) * sunRadius * 0.96,
      Math.sin(lat) * sunRadius * 0.96,
      Math.sin(lon - span) * Math.cos(lat) * sunRadius * 0.96
    );
    const p3 = new THREE.Vector3(
      Math.cos(lon + span) * Math.cos(lat + 0.08) * sunRadius * 0.96,
      Math.sin(lat + 0.08) * sunRadius * 0.96,
      Math.sin(lon + span) * Math.cos(lat + 0.08) * sunRadius * 0.96
    );
    const midDir = p0.clone().add(p3).normalize();
    const tilt = new THREE.Vector3((rng() - 0.5) * 0.35, 0.35 + rng() * 0.3, (rng() - 0.5) * 0.35);
    const p1 = p0.clone().lerp(midDir.clone().multiplyScalar(archH), 0.65).addScaledVector(tilt, 2.2);
    const p2 = p3.clone().lerp(midDir.clone().multiplyScalar(archH), 0.65).addScaledVector(tilt, 2.2);

    const curve = new THREE.CubicBezierCurve3(p0, p1, p2, p3);
    const tubeGeo = new THREE.TubeGeometry(curve, 24, 0.36 + rng() * 0.22, 8, false);
    group.add(new THREE.Mesh(tubeGeo, promMat));
  }
  return { group, material: promMat };
}

function createGravityRingGroup(bodySize) {
  const group = new THREE.Group();
  const innerR = bodySize * 1.9 + 5.5;
  const outerR = bodySize * 3.8 + 16;

  const rings = [];
  const radii = [innerR, (innerR + outerR) * 0.5, outerR];
  for (let i = 0; i < radii.length; i++) {
    const r = radii[i];
    const pts = [];
    const segs = 72;
    for (let s = 0; s <= segs; s++) {
      const a = (s / segs) * TAU;
      pts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineDashedMaterial({
      color: i === 0 ? 0xff9f66 : 0xffd288,
      transparent: true,
      opacity: 0,
      dashSize: 2.0 + i * 0.8,
      gapSize: 1.4 + i * 0.6,
      depthWrite: false,
    });
    const line = new THREE.Line(geo, mat);
    line.computeLineDistances();
    group.add(line);
    rings.push({ line, mat, weight: 1 - i * 0.26 });
  }
  group.visible = false;
  return { group, rings, currentOpacity: 0 };
}

export function createSolarSystem(scene) {
  const root = new THREE.Group();
  root.name = 'SolarSystemRoot';
  scene.add(root);

  const starfield = createStarfield(root);

  const bodyEntries = new Map();
  const orbitLines = [];
  let lastOrbitOpacityScale = 1;
  const pendingTextureIds = [];
  const priorityTextureIds = [];
  let sunMat = null;
  const sunCoronaSprites = [];
  let sunProminences = null;
  let saturnRingMat = null;
  let uranusRingMat = null;
  let saturnPebbles = null;
  let earthCloudMat = null;
  // Shared unit spheres. Only the subject of a close-up needs a finely rounded silhouette.
  const spheres = [16, 36, 72, 160].map(n => new THREE.SphereGeometry(1, n, n / 2));

  function updateDetail(camera, pixelHeight, soloId = null) {
    const focal = pixelHeight / (2 * Math.tan(camera.fov * Math.PI / 360));
    for (const entry of bodyEntries.values()) {
      entry.root.visible = !soloId || entry.body.id === soloId;
      if (!entry.root.visible || entry.body.id === 'comet') continue;
      const distance = camera.position.distanceTo(entry.root.position);
      const radius = focal * entry.body.size / Math.max(0.01, distance);
      const geometry = spheres[radius < 12 ? 0 : radius < 64 ? 1 : radius < 280 ? 2 : 3];
      entry.spinMesh.geometry = geometry;
      if (entry.cloudMesh) entry.cloudMesh.geometry = geometry;
    }
  }

  for (const body of BODIES) {
    const bodyRoot = new THREE.Group();
    bodyRoot.name = `Body_${body.id}`;
    root.add(bodyRoot);

    const tiltGroup = new THREE.Group();
    tiltGroup.rotation.z = body.axialTilt || 0;
    bodyRoot.add(tiltGroup);

    const entry = {
      body,
      root: bodyRoot,
      tiltGroup,
      spinMesh: null,
      cloudMesh: null,
      gravityRings: null,
      hydrated: true,
      ringAdded: false,
      pos: { x: 0, y: 0, z: 0 },
    };

    if (body.id === 'sun') {
      sunMat = createSunMaterial();
      const sunMesh = new THREE.Mesh(spheres[1], sunMat);
      tiltGroup.add(sunMesh);
      entry.spinMesh = sunMesh;

      const innerCoronaTex = getRadialGlowTexture('sun_inner', [
        [0.0, 'rgba(255, 252, 232, 0.95)'],
        [0.24, 'rgba(255, 212, 118, 0.65)'],
        [0.58, 'rgba(255, 130, 36, 0.18)'],
        [1.0, 'rgba(255, 90, 16, 0.0)'],
      ]);
      const outerCoronaTex = getRadialGlowTexture('sun_outer', [
        [0.0, 'rgba(255, 198, 96, 0.42)'],
        [0.35, 'rgba(255, 132, 42, 0.16)'],
        [0.72, 'rgba(210, 74, 24, 0.04)'],
        [1.0, 'rgba(180, 40, 10, 0.0)'],
      ]);
      for (const l of [
        { tex: innerCoronaTex, scale: body.size * 3.3, opacity: 0.82 },
        { tex: outerCoronaTex, scale: body.size * 5.6, opacity: 0.62 },
        { tex: outerCoronaTex, scale: body.size * 8.4, opacity: 0.32 },
      ]) {
        const sprite = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: l.tex,
            transparent: true,
            opacity: l.opacity,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        sprite.scale.set(l.scale, l.scale, 1);
        bodyRoot.add(sprite);
        sunCoronaSprites.push({ sprite, baseScale: l.scale, baseOpacity: l.opacity });
      }

      const flareTex = getRadialGlowTexture('sun_flare', [
        [0.0, 'rgba(255, 248, 224, 0.55)'],
        [0.35, 'rgba(255, 200, 118, 0.16)'],
        [1.0, 'rgba(255, 140, 40, 0.0)'],
      ]);
      const flareSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: flareTex,
          transparent: true,
          opacity: 0.42,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      flareSprite.scale.set(body.size * 10.5, body.size * 1.15, 1);
      bodyRoot.add(flareSprite);
      sunCoronaSprites.push({ sprite: flareSprite, baseScale: body.size * 10.5, baseScaleY: body.size * 1.15, baseOpacity: 0.42 });

      bodyRoot.add(
        new THREE.Mesh(
          new THREE.SphereGeometry(body.size * 1.18, 40, 28),
          createAtmosphereMaterial(0xffaa3b, { intensity: 0.82, power: 2.3, sunAware: false, limbRatio: 0.53 })
        )
      );

      sunProminences = createSolarProminences(body.size);
      tiltGroup.add(sunProminences.group);
    } else if (body.id === 'earth') {
      const tex = getBodyTextures('earth');
      const mesh = new THREE.Mesh(spheres[1], createEarthMaterial(tex));
      tiltGroup.add(mesh);
      entry.spinMesh = mesh;

      earthCloudMat = createEarthCloudMaterial(tex.cloudsMap);
      const cloudMesh = new THREE.Mesh(spheres[1], earthCloudMat);
      cloudMesh.renderOrder = 1;
      tiltGroup.add(cloudMesh);
      entry.cloudMesh = cloudMesh;

      const atmoMesh = new THREE.Mesh(
        new THREE.SphereGeometry(body.size * 1.18, 40, 28),
        createAtmosphereMaterial(0x52b2ff, { intensity: 0.88, power: 2.6, sunAware: true, limbRatio: 0.53 })
      );
      atmoMesh.renderOrder = 2;
      bodyRoot.add(atmoMesh);
    } else if (body.id === 'comet') {
      const eager = EAGER_TEXTURE_BODIES.has(body.id);
      const tex = eager ? getBodyTextures('comet') : null;
      const mesh = new THREE.Mesh(
        createIrregularRockGeometry(body.size, 4, 8821, 0.32),
        createPlanetMaterial({
          map: tex?.map, bumpMap: tex?.bumpMap, fallbackColor: 0x639fda,
          bumpScale: 0.13, roughness: 0.22, specularStrength: 0.36,
          rimColor: 0x74efff, rimIntensity: 0.88, isComet: true,
        })
      );
      tiltGroup.add(mesh);
      entry.spinMesh = mesh;
      if (!eager) {
        entry.hydrated = false;
        pendingTextureIds.push(body.id);
      }

      const comaTex = getRadialGlowTexture('comet_coma', [
        [0.0, 'rgba(220, 250, 255, 0.95)'],
        [0.28, 'rgba(116, 224, 255, 0.58)'],
        [0.65, 'rgba(64, 165, 255, 0.14)'],
        [1.0, 'rgba(40, 120, 255, 0.0)'],
      ]);
      const comaSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: comaTex,
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      comaSprite.scale.set(body.size * 7.2, body.size * 7.2, 1);
      bodyRoot.add(comaSprite);
    } else {
      const eager = EAGER_TEXTURE_BODIES.has(body.id);
      const tex = eager ? getBodyTextures(body.id) : null;
      const pCfg = PLANET_SHADER_CONFIGS[body.id] || {};
      const isSaturn = body.id === 'saturn';
      const satInner = isSaturn ? body.size * (body.ring?.inner || RING_BOUNDS.saturnInnerRatio) : 1;
      const satOuter = isSaturn ? body.size * (body.ring?.outer || RING_BOUNDS.saturnOuterRatio) : 2;
      const mat = createPlanetMaterial({
        map: tex?.map || null,
        bumpMap: tex?.bumpMap || null,
        fallbackColor: body.color || '#cbd5e1',
        bumpScale: pCfg.bumpScale ?? 0.14,
        roughness: pCfg.roughness ?? 0.84,
        specularStrength: pCfg.specularStrength ?? 0.08,
        diffuseWrap: pCfg.diffuseWrap ?? 0.08,
        rimColor: pCfg.rimColor ?? 0x67b8ff,
        rimPower: pCfg.rimPower ?? 3.2,
        rimIntensity: pCfg.rimIntensity ?? 0.28,
        terminatorStrength: pCfg.terminatorStrength ?? 0.08,
        hasRingShadow: isSaturn && Boolean(tex?.ringMap),
        ringMap: isSaturn ? tex?.ringMap : null,
        ringInner: satInner,
        ringOuter: satOuter,
        isTitanHaze: Boolean(pCfg.isTitanHaze),
      });
      if (isSaturn) {
        const ringNormal = new THREE.Vector3(0, 1, 0).applyEuler(tiltGroup.rotation).normalize();
        mat.uniforms.uRingNormal.value.copy(ringNormal);
      }
      const texImg = tex?.bumpMap?.image || tex?.map?.image;
      if (mat.uniforms?.uTexelSize && texImg?.width && texImg?.height) {
        mat.uniforms.uTexelSize.value.set(1 / texImg.width, 1 / texImg.height);
      }
      const mesh = new THREE.Mesh(spheres[1], mat);
      tiltGroup.add(mesh);
      entry.spinMesh = mesh;
      if (!eager) {
        entry.hydrated = false;
        pendingTextureIds.push(body.id);
      }

      const cfg = ATMO_CONFIGS[body.id];
      if (cfg) {
        bodyRoot.add(
          new THREE.Mesh(
            new THREE.SphereGeometry(body.size * cfg.scale, 36, 26),
            createAtmosphereMaterial(cfg.color, {
              intensity: cfg.intensity,
              power: cfg.power,
              sunAware: true,
              limbRatio: cfg.limbRatio,
            })
          )
        );
      }

      if (body.id === 'enceladus') {
        const plumeTex = getRadialGlowTexture('enceladus_geyser', [
          [0.0, 'rgba(220, 248, 255, 0.85)'],
          [0.35, 'rgba(130, 224, 255, 0.38)'],
          [0.75, 'rgba(80, 185, 255, 0.08)'],
          [1.0, 'rgba(60, 160, 255, 0.0)'],
        ]);
        const geyser = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: plumeTex,
            transparent: true,
            opacity: 0.72,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        geyser.position.set(0, -body.size * 1.18, 0);
        geyser.scale.set(body.size * 2.2, body.size * 2.6, 1);
        tiltGroup.add(geyser);
      }

      if (body.id === 'saturn' && tex?.ringMap) {
        const innerR = body.size * (body.ring?.inner || RING_BOUNDS.saturnInnerRatio);
        const outerR = body.size * (body.ring?.outer || RING_BOUNDS.saturnOuterRatio);
        saturnRingMat = createPlanetaryRingMaterial(tex.ringMap, body.size, {
          shadowTint: 0x101728,
          phaseBright: 1.08,
        });
        const ringMesh = new THREE.Mesh(createRadialRingGeometry(innerR, outerR, 256), saturnRingMat);
        ringMesh.renderOrder = 1;
        tiltGroup.add(ringMesh);

        saturnPebbles = createSaturnPebblesBelt(innerR, outerR);
        tiltGroup.add(saturnPebbles.mesh);
      }
    }

    if (body.category === 'planet' || body.id === 'sun') {
      const gRings = createGravityRingGroup(body.size);
      bodyRoot.add(gRings.group);
      entry.gravityRings = gRings;
    }

    if (body.id !== 'sun') {
      const pts3D = getOrbitPoints3D(body, body.id === 'comet' ? 180 : 144);
      if (pts3D.length > 2) {
        const vecs = pts3D.map((p) => new THREE.Vector3(p.x, p.y || 0, p.z));
        const oMat = new THREE.LineBasicMaterial({
          color: new THREE.Color(body.color || '#88a8d8'),
          transparent: true,
          opacity: body.parentId ? 0.22 : body.id === 'comet' ? 0.34 : 0.18,
          depthWrite: false,
        });
        const oLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(vecs), oMat);
        if (body.parentId) {
          orbitLines.push({ line: oLine, parentId: body.parentId, baseOpacity: oMat.opacity });
        } else {
          root.add(oLine);
          orbitLines.push({ line: oLine, parentId: null, baseOpacity: oMat.opacity });
        }
      }
    }

    if (body.id !== 'comet') entry.spinMesh.scale.setScalar(body.size);
    if (entry.cloudMesh) entry.cloudMesh.scale.setScalar(body.size * 1.012);
    bodyEntries.set(body.id, entry);
  }

  for (const item of orbitLines) {
    if (item.parentId) {
      const parentEntry = bodyEntries.get(item.parentId);
      if (parentEntry) parentEntry.root.add(item.line);
    }
  }

  const mainBelt = createMainAsteroidBelt();
  root.add(mainBelt.mesh);

  const kuiperBelt = createKuiperBelt();
  root.add(kuiperBelt.mesh);

  function hydrateBody(id) {
    const entry = bodyEntries.get(id);
    if (!entry || entry.hydrated) return;
    entry.hydrated = true;

    const pendingIdx = pendingTextureIds.indexOf(id);
    if (pendingIdx >= 0) pendingTextureIds.splice(pendingIdx, 1);
    const prioIdx = priorityTextureIds.indexOf(id);
    if (prioIdx >= 0) priorityTextureIds.splice(prioIdx, 1);

    const tex = getBodyTextures(id);
    if (entry.spinMesh && entry.spinMesh.material) {
      const mat = entry.spinMesh.material;
      if (mat.uniforms) {
        if (mat.uniforms.uMap) {
          mat.uniforms.uMap.value = tex.map || null;
          mat.uniforms.uHasMap.value = tex.map ? 1.0 : 0.0;
        }
        if (mat.uniforms.uBumpMap) {
          mat.uniforms.uBumpMap.value = tex.bumpMap || null;
          mat.uniforms.uHasBump.value = tex.bumpMap ? 1.0 : 0.0;
        }
        const texImg = tex.bumpMap?.image || tex.map?.image;
        if (mat.uniforms.uTexelSize && texImg?.width && texImg?.height) {
          mat.uniforms.uTexelSize.value.set(1 / texImg.width, 1 / texImg.height);
        }
      } else {
        mat.color.setHex(0xffffff);
        mat.map = tex.map || null;
        mat.bumpMap = tex.bumpMap || null;
        mat.needsUpdate = true;
      }
    }

    if (id === 'uranus' && tex.ringMap && !entry.ringAdded) {
      const innerR = entry.body.size * (entry.body.ring?.inner || RING_BOUNDS.uranusInnerRatio);
      const outerR = entry.body.size * (entry.body.ring?.outer || RING_BOUNDS.uranusOuterRatio);
      uranusRingMat = createPlanetaryRingMaterial(tex.ringMap, entry.body.size, {
        shadowTint: 0x0b1626,
        phaseBright: 1.05,
        opacityScale: 0.72,
      });
      uranusRingMat.uniforms.uPlanetCenter.value.set(entry.pos.x, entry.pos.y || 0, entry.pos.z);
      entry.tiltGroup.add(new THREE.Mesh(createRadialRingGeometry(innerR, outerR, 192), uranusRingMat));
      entry.ringAdded = true;
    }
  }

  function ensureBodyTextures(idsOrId, { immediateFirstOnly = false } = {}) {
    const ids = Array.isArray(idsOrId) ? idsOrId : [idsOrId];
    let hydratedImmediate = false;
    for (const id of ids) {
      if (!id) continue;
      const entry = bodyEntries.get(id);
      if (!entry || entry.hydrated) continue;
      if (!immediateFirstOnly || !hydratedImmediate) {
        hydrateBody(id);
        hydratedImmediate = true;
      } else if (!priorityTextureIds.includes(id)) {
        priorityTextureIds.push(id);
      }
    }
  }

  let animTime = 0;
  let lastSimTime = null;
  let hydrationCooldown = 0.06;
  const reusableSnapMap = new Map();

  let flightDebrisFocus = false;

  function setPerformanceMode(standardQuality) {
    const qualityScale = standardQuality ? 0.35 : 1.0;
    const scale = qualityScale * (flightDebrisFocus ? 0.72 : 1);
    mainBelt.mesh.count = Math.max(160, Math.round(mainBelt.totalCount * scale));
    kuiperBelt.mesh.count = Math.max(100, Math.round(kuiperBelt.totalCount * scale));
    if (saturnPebbles) {
      saturnPebbles.mesh.count = Math.max(160, Math.round(saturnPebbles.totalCount * qualityScale));
    }
  }

  function syncRingShipClearance(material, body, position, ship) {
    const outerRadius = body.size * (body.ring?.outer || 2.4) + 12;
    const dx = (ship?.x ?? Infinity) - position.x;
    const dz = (ship?.z ?? Infinity) - position.z;
    const nearRing = Boolean(ship) && dx * dx + dz * dz <= outerRadius * outerRadius;
    material.uniforms.uClearAroundShip.value = nearRing;
    if (nearRing) material.uniforms.uShipPosition.value.set(ship.x, ship.y || 0, ship.z);
  }

  function update(
    simTimeSec,
    dt = 0.016,
    bodiesSnapshot = null,
    gravityInfo = null,
    reducedMotion = false,
    performanceMode = false,
    { ship = null, deferBackgroundTextures = false, orbitOpacityScale = 1, flightFocus = false, showGravityGuides = true, showDebris = true } = {}
  ) {
    const jumped = lastSimTime === null || Math.abs(simTimeSec - lastSimTime) > 1.5;
    lastSimTime = simTimeSec;
    if (!reducedMotion) animTime += dt;
    if (flightFocus !== flightDebrisFocus) {
      flightDebrisFocus = flightFocus;
      setPerformanceMode(performanceMode);
    }
    if (orbitOpacityScale !== lastOrbitOpacityScale) {
      lastOrbitOpacityScale = orbitOpacityScale;
      for (const { line, baseOpacity } of orbitLines) {
        line.visible = orbitOpacityScale > 0;
        line.material.opacity = baseOpacity * orbitOpacityScale;
      }
    }

    let didHydrate = false;
    if (priorityTextureIds.length > 0) {
      hydrateBody(priorityTextureIds.shift());
      didHydrate = true;
    } else if (!deferBackgroundTextures && pendingTextureIds.length > 0 && dt > 0) {
      hydrationCooldown -= dt;
      if (hydrationCooldown <= 0) {
        hydrateBody(pendingTextureIds.shift());
        hydrationCooldown = performanceMode ? 0.16 : 0.06;
        didHydrate = true;
      }
    }

    if (sunMat) sunMat.uniforms.uTime.value = animTime;
    if (sunProminences) sunProminences.material.uniforms.uTime.value = animTime;
    starfield.mat.uniforms.uTime.value = animTime;
    starfield.mat.uniforms.uReducedMotion.value = reducedMotion ? 1 : 0;

    for (let i = 0; i < sunCoronaSprites.length; i++) {
      const s = sunCoronaSprites[i];
      const pulse = reducedMotion ? 1 : 1 + Math.sin(animTime * (1.2 + i * 0.45) + i) * 0.032;
      s.sprite.scale.set(s.baseScale * pulse, (s.baseScaleY || s.baseScale) * pulse, 1);
    }

    let snapMap = null;
    if (bodiesSnapshot instanceof Map) {
      snapMap = bodiesSnapshot;
    } else if (Array.isArray(bodiesSnapshot)) {
      reusableSnapMap.clear();
      for (let i = 0; i < bodiesSnapshot.length; i++) {
        reusableSnapMap.set(bodiesSnapshot[i].id, bodiesSnapshot[i]);
      }
      snapMap = reusableSnapMap;
    }

    for (const [id, entry] of bodyEntries) {
      const snap = snapMap ? snapMap.get(id) : null;
      const pos = snap || getBodyPosition3D(entry.body, simTimeSec, BODIES_BY_ID);
      entry.pos = pos;
      entry.root.position.set(pos.x, pos.y || 0, pos.z);

      if (entry.spinMesh) {
        if (jumped && (id === 'jupiter' || id === 'pluto' || id === 'neptune')) {
          const sunAngle = Math.atan2(-pos.z, -pos.x);
          const targetWorldAngle = sunAngle + 0.34;
          if (id === 'jupiter') {
            entry.spinMesh.rotation.y = (Math.PI - LANDMARK_LON.jupiterGreatRedSpot) - targetWorldAngle;
          } else if (id === 'pluto') {
            entry.spinMesh.rotation.y = LANDMARK_LON.plutoTombaughHeart + targetWorldAngle;
          } else if (id === 'neptune') {
            entry.spinMesh.rotation.y = (Math.PI - LANDMARK_LON.neptuneDarkSpot) - targetWorldAngle;
          }
        } else {
          const spinMul = id === 'jupiter' || id === 'pluto' ? 0.35 : 1.0;
          entry.spinMesh.rotation.y += (entry.body.spinSpeed || 0.15) * spinMul * dt;
        }
      }
      if (entry.cloudMesh) {
        entry.cloudMesh.rotation.y += ((entry.body.spinSpeed || 0.26) * 1.28) * dt;
      }

      if (id === 'saturn') {
        if (saturnRingMat) {
          saturnRingMat.uniforms.uPlanetCenter.value.set(pos.x, pos.y || 0, pos.z);
          syncRingShipClearance(saturnRingMat, entry.body, pos, ship);
        }
        if (entry.spinMesh?.material?.uniforms?.uPlanetCenter) {
          entry.spinMesh.material.uniforms.uPlanetCenter.value.set(pos.x, pos.y || 0, pos.z);
        }
      } else if (id === 'uranus' && uranusRingMat) {
        uranusRingMat.uniforms.uPlanetCenter.value.set(pos.x, pos.y || 0, pos.z);
        syncRingShipClearance(uranusRingMat, entry.body, pos, ship);
      }

      if (entry.gravityRings) {
        const isNearest = gravityInfo && gravityInfo.id === id;
        const targetOpacity = isNearest ? clamp((gravityInfo.strength || 0) * 0.85, 0, 0.78) : 0;
        entry.gravityRings.currentOpacity = damp(entry.gravityRings.currentOpacity, targetOpacity, 6.5, dt);
        const cur = entry.gravityRings.currentOpacity;
        entry.gravityRings.group.visible = showGravityGuides && cur > 0.015;
        if (entry.gravityRings.group.visible) {
          entry.gravityRings.group.rotation.y += dt * 0.22;
          for (const r of entry.gravityRings.rings) {
            r.mat.opacity = cur * r.weight;
          }
        }
      }
    }

    mainBelt.mesh.visible = showDebris;
    kuiperBelt.mesh.visible = showDebris;
    if (saturnPebbles) {
      saturnPebbles.mesh.visible = showDebris;
      const u = saturnPebbles.mat.userData.debrisUniforms;
      u.uOrbitTime.value = animTime;
      u.uAnimTime.value = animTime;
    }
    const beltU = mainBelt.mat.userData.debrisUniforms;
    beltU.uOrbitTime.value = simTimeSec;
    beltU.uAnimTime.value = animTime;

    const kuiperU = kuiperBelt.mat.userData.debrisUniforms;
    kuiperU.uOrbitTime.value = simTimeSec;
    kuiperU.uAnimTime.value = animTime;
    return didHydrate;
  }

  function getBodyPosition(id) {
    const entry = bodyEntries.get(id);
    return entry ? entry.pos : { x: 0, y: 0, z: 0 };
  }

  function getBodySize(id) {
    const entry = bodyEntries.get(id);
    return entry ? entry.body.size : 4;
  }

  function setPixelRatio(dpr) {
    starfield.mat.uniforms.uPixelRatio.value = dpr;
  }

  function dispose() {
    scene.remove(root);
    for (const entry of bodyEntries.values()) {
      if (entry.body.id !== 'comet') entry.spinMesh.geometry = null;
      if (entry.cloudMesh) entry.cloudMesh.geometry = null;
    }
    for (const geometry of spheres) geometry.dispose();
    disposeObject3D(root);
    if (earthCloudMat) earthCloudMat.dispose();
  }

  return {
    root,
    update,
    updateDetail,
    hasPendingPortrait: () => priorityTextureIds.length > 0,
    ensureBodyTextures,
    setPerformanceMode,
    getBodyPosition,
    getBodySize,
    setPixelRatio,
    dispose,
  };
}

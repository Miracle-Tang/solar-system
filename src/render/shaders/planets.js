import * as THREE from 'three';
import { COLORSPACE_FOOTER_GLSL } from './common.js';

/**
 * Earth Day/Night shader with ocean specular glint, cloud shadow, terminator twilight, and city lights.
 */
export function createEarthMaterial({ map, nightMap, roughnessMap, bumpMap, cloudsMap }) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uDayMap: { value: map },
      uNightMap: { value: nightMap },
      uRoughnessMap: { value: roughnessMap },
      uBumpMap: { value: bumpMap },
      uCloudsMap: { value: cloudsMap || null },
      uHasClouds: { value: cloudsMap ? 1.0 : 0.0 },
      uSunPosition: { value: new THREE.Vector3(0, 0, 0) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vWorldTangent;
      varying vec3 vWorldBitangent;

      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vec3 ln = normalize(normal);
        vec3 upRefL = abs(ln.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
        vec3 tL = normalize(cross(upRefL, ln));
        vec3 bL = cross(ln, tL);
        mat3 nMat = mat3(modelMatrix);
        vWorldNormal = normalize(nMat * ln);
        vWorldTangent = normalize(nMat * tL);
        vWorldBitangent = normalize(nMat * bL);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uDayMap;
      uniform sampler2D uNightMap;
      uniform sampler2D uRoughnessMap;
      uniform sampler2D uBumpMap;
      uniform sampler2D uCloudsMap;
      uniform float uHasClouds;
      uniform vec3 uSunPosition;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vWorldTangent;
      varying vec3 vWorldBitangent;

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 T = normalize(vWorldTangent);
        vec3 B = normalize(vWorldBitangent);
        vec3 sunDir = normalize(uSunPosition - vWorldPos);
        vec3 viewDir = normalize(cameraPosition - vWorldPos);

        vec2 texel = vec2(1.0 / 1024.0, 1.0 / 512.0);
        float hL = texture2D(uBumpMap, vUv - vec2(texel.x, 0.0)).r;
        float hR = texture2D(uBumpMap, vUv + vec2(texel.x, 0.0)).r;
        float hD = texture2D(uBumpMap, vUv - vec2(0.0, texel.y)).r;
        float hU = texture2D(uBumpMap, vUv + vec2(0.0, texel.y)).r;
        vec3 bumpedN = normalize(N + (T * (hL - hR) + B * (hD - hU)) * 1.15);

        float ndotlRaw = dot(N, sunDir);
        float ndotl = dot(bumpedN, sunDir);

        vec3 dayTex = texture2D(uDayMap, vUv).rgb;
        vec3 nightTex = texture2D(uNightMap, vUv).rgb;
        float rough = texture2D(uRoughnessMap, vUv).r;

        float cloudShadow = 1.0;
        if (uHasClouds > 0.5 && ndotlRaw > 0.0) {
          vec2 shadowUv = vUv + vec2(dot(T, sunDir), dot(B, sunDir)) * 0.0055;
          float cAlpha = texture2D(uCloudsMap, shadowUv).a;
          cloudShadow = 1.0 - cAlpha * 0.34 * smoothstep(0.0, 0.28, ndotlRaw);
        }

        float dayFactor = smoothstep(-0.08, 0.18, ndotl);
        float diffuse = max(ndotl, 0.0) * cloudShadow;

        vec3 H = normalize(sunDir + viewDir);
        float specMask = clamp(1.0 - rough * 1.15, 0.0, 1.0);
        float spec = pow(max(dot(bumpedN, H), 1e-4), 46.0) * specMask * 0.78 * smoothstep(0.0, 0.22, ndotlRaw);

        float twArg = (ndotlRaw - 0.02) / 0.11;
        float twilight = exp(-(twArg * twArg)) * 0.25;
        vec3 twilightCol = vec3(0.98, 0.44, 0.18) * twilight;

        vec3 nightAmbient = dayTex * vec3(0.048, 0.072, 0.138);
        float nightMask = smoothstep(0.06, -0.14, ndotlRaw);
        vec3 cityGlow = nightTex * nightMask * vec3(1.48, 1.26, 0.94);

        float fresnel = pow(max(1.0 - max(dot(N, viewDir), 0.0), 1e-4), 3.1);
        vec3 scatter = vec3(0.24, 0.62, 1.0) * fresnel * smoothstep(-0.24, 0.45, ndotlRaw) * 0.68;

        vec3 litDay = dayTex * (diffuse * 1.2 + 0.035) + vec3(1.0, 0.96, 0.88) * spec;
        vec3 color = mix(nightAmbient, litDay, dayFactor) + twilightCol + cityGlow + scatter;

        gl_FragColor = vec4(color, 1.0);
        ${COLORSPACE_FOOTER_GLSL}
      }
    `,
  });
}

/**
 * Sun-aware Earth Cloud Deck Shader.
 */
export function createEarthCloudMaterial(cloudsMap) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uCloudsMap: { value: cloudsMap },
      uSunPosition: { value: new THREE.Vector3(0, 0, 0) },
    },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uCloudsMap;
      uniform vec3 uSunPosition;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      void main() {
        vec4 tex = texture2D(uCloudsMap, vUv);
        if (tex.a <= 0.01) discard;

        vec3 N = normalize(vWorldNormal);
        vec3 sunDir = normalize(uSunPosition - vWorldPos);
        float ndotl = dot(N, sunDir);

        float dayMask = smoothstep(-0.14, 0.28, ndotl);
        float cTwArg = (ndotl - 0.02) / 0.13;
        float twilight = exp(-(cTwArg * cTwArg)) * 0.35;
        vec3 dayCol = vec3(0.96, 0.98, 1.0) * (0.25 + 0.95 * max(ndotl, 0.0));
        vec3 nightCol = vec3(0.08, 0.12, 0.22);
        vec3 col = mix(nightCol, dayCol, dayMask) + vec3(0.98, 0.56, 0.26) * twilight;

        float alpha = tex.a * mix(0.09, 0.86, dayMask);
        gl_FragColor = vec4(col, alpha);
        ${COLORSPACE_FOOTER_GLSL}
      }
    `,
  });
}

/**
 * Unified Cinema-Grade Planet & Moon Shader (bump, Fresnel limb, Saturn ring shadow, Titan haze).
 */
export function createPlanetMaterial({
  map = null,
  bumpMap = null,
  fallbackColor = 0xcbd5e1,
  bumpScale = 0.2,
  roughness = 0.84,
  specularStrength = 0.08,
  diffuseWrap = 0.08,
  rimColor = 0x67b8ff,
  rimPower = 3.2,
  rimIntensity = 0.32,
  terminatorTint = 0xff8040,
  terminatorStrength = 0.08,
  hasRingShadow = false,
  ringMap = null,
  ringInner = 1.32,
  ringOuter = 2.38,
  isTitanHaze = false,
} = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: map },
      uHasMap: { value: map ? 1.0 : 0.0 },
      uBumpMap: { value: bumpMap },
      uHasBump: { value: bumpMap ? 1.0 : 0.0 },
      uFallbackColor: { value: new THREE.Color(fallbackColor) },
      uBumpScale: { value: bumpScale },
      uRoughness: { value: roughness },
      uSpecularStrength: { value: specularStrength },
      uDiffuseWrap: { value: diffuseWrap },
      uRimColor: { value: new THREE.Color(rimColor) },
      uRimPower: { value: rimPower },
      uRimIntensity: { value: rimIntensity },
      uTerminatorTint: { value: new THREE.Color(terminatorTint) },
      uTerminatorStrength: { value: terminatorStrength },
      uTexelSize: { value: new THREE.Vector2(1 / 1024, 1 / 512) },
      uSunPosition: { value: new THREE.Vector3(0, 0, 0) },
      uHasRingShadow: { value: hasRingShadow ? 1.0 : 0.0 },
      uRingMap: { value: ringMap },
      uRingNormal: { value: new THREE.Vector3(0, 1, 0) },
      uPlanetCenter: { value: new THREE.Vector3(0, 0, 0) },
      uRingInner: { value: ringInner },
      uRingOuter: { value: ringOuter },
      uIsTitanHaze: { value: isTitanHaze ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vWorldTangent;
      varying vec3 vWorldBitangent;

      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vec3 ln = normalize(normal);
        vec3 upRefL = abs(ln.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
        vec3 tL = normalize(cross(upRefL, ln));
        vec3 bL = cross(ln, tL);
        mat3 nMat = mat3(modelMatrix);
        vWorldNormal = normalize(nMat * ln);
        vWorldTangent = normalize(nMat * tL);
        vWorldBitangent = normalize(nMat * bL);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uHasMap;
      uniform sampler2D uBumpMap;
      uniform float uHasBump;
      uniform vec3 uFallbackColor;
      uniform float uBumpScale;
      uniform float uRoughness;
      uniform float uSpecularStrength;
      uniform float uDiffuseWrap;
      uniform vec3 uRimColor;
      uniform float uRimPower;
      uniform float uRimIntensity;
      uniform vec3 uTerminatorTint;
      uniform float uTerminatorStrength;
      uniform vec2 uTexelSize;
      uniform vec3 uSunPosition;

      uniform float uHasRingShadow;
      uniform sampler2D uRingMap;
      uniform vec3 uRingNormal;
      uniform vec3 uPlanetCenter;
      uniform float uRingInner;
      uniform float uRingOuter;
      uniform float uIsTitanHaze;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec3 vWorldTangent;
      varying vec3 vWorldBitangent;

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 sunDir = normalize(uSunPosition - vWorldPos);
        vec3 viewDir = normalize(cameraPosition - vWorldPos);

        vec3 surfN = N;
        if (uHasBump > 0.5) {
          vec2 texel = uTexelSize;
          float hL = texture2D(uBumpMap, vUv - vec2(texel.x, 0.0)).r;
          float hR = texture2D(uBumpMap, vUv + vec2(texel.x, 0.0)).r;
          float hD = texture2D(uBumpMap, vUv - vec2(0.0, texel.y)).r;
          float hU = texture2D(uBumpMap, vUv + vec2(0.0, texel.y)).r;
          vec3 T = normalize(vWorldTangent);
          vec3 B = normalize(vWorldBitangent);
          surfN = normalize(N + (T * (hL - hR) + B * (hD - hU)) * (uBumpScale * 4.5));
        }

        vec3 albedo = uHasMap > 0.5 ? texture2D(uMap, vUv).rgb : uFallbackColor;

        float ndotlRaw = dot(N, sunDir);
        float ndotl = dot(surfN, sunDir);
        float wrapDiff = clamp((ndotl + uDiffuseWrap) / (1.0 + uDiffuseWrap), 0.0, 1.0);
        float dayMask = smoothstep(-0.10, 0.18, ndotl);

        float ringShadow = 1.0;
        if (uHasRingShadow > 0.5 && ndotlRaw > -0.05) {
          vec3 rN = normalize(uRingNormal);
          float denom = dot(sunDir, rN);
          if (abs(denom) > 0.001) {
            float tHit = dot(uPlanetCenter - vWorldPos, rN) / denom;
            if (tHit > 0.0) {
              vec3 hitPos = vWorldPos + sunDir * tHit;
              float rDist = length(hitPos - uPlanetCenter);
              if (rDist > uRingInner && rDist < uRingOuter) {
                float uRing = (rDist - uRingInner) / max(0.001, uRingOuter - uRingInner);
                float rAlpha = texture2D(uRingMap, vec2(uRing, 0.5)).a;
                ringShadow = 1.0 - rAlpha * 0.72 * smoothstep(-0.04, 0.14, ndotlRaw);
              }
            }
          }
        }

        vec3 H = normalize(sunDir + viewDir);
        float shininess = mix(64.0, 10.0, clamp(uRoughness, 0.0, 1.0));
        float spec = pow(max(dot(surfN, H), 1e-4), shininess) * uSpecularStrength * smoothstep(0.0, 0.25, ndotlRaw) * ringShadow;

        float termArg = (ndotlRaw - 0.02) / 0.14;
        float termBand = exp(-(termArg * termArg)) * uTerminatorStrength;
        vec3 termGlow = uTerminatorTint * termBand;

        vec3 nightFill = albedo * vec3(0.036, 0.055, 0.108);
        vec3 litSurface = albedo * (wrapDiff * 1.18 * ringShadow + 0.03) + vec3(0.98, 0.99, 1.0) * spec;
        vec3 color = mix(nightFill, litSurface, dayMask) + termGlow;

        float fresnel = pow(max(1.0 - max(dot(N, viewDir), 0.0), 1e-4), uRimPower);
        float sunLimbMod = smoothstep(-0.28, 0.5, ndotlRaw) * 0.88 + 0.12;
        color += uRimColor * fresnel * uRimIntensity * sunLimbMod * mix(0.45, 1.0, ringShadow);

        if (uIsTitanHaze > 0.5) {
          float outerFresnel = pow(max(1.0 - max(dot(N, viewDir), 0.0), 1e-4), 5.2);
          color += vec3(0.42, 0.68, 0.98) * outerFresnel * smoothstep(-0.1, 0.6, ndotlRaw) * 0.36;
        }

        gl_FragColor = vec4(color, 1.0);
        ${COLORSPACE_FOOTER_GLSL}
      }
    `,
  });
}

/**
 * Planetary Ring shader with geometric planet shadow and foreground ship sightline clearance.
 */
export function createPlanetaryRingMaterial(
  ringMap,
  planetRadius,
  { shadowTint = 0x101728, phaseBright = 1.08, opacityScale = 1.0 } = {}
) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uRingMap: { value: ringMap },
      uSunPosition: { value: new THREE.Vector3(0, 0, 0) },
      uPlanetCenter: { value: new THREE.Vector3(0, 0, 0) },
      uPlanetRadius: { value: planetRadius },
      uShadowTint: { value: new THREE.Color(shadowTint) },
      uPhaseBright: { value: phaseBright },
      uOpacityScale: { value: opacityScale },
      uShipPosition: { value: new THREE.Vector3() },
      uClearAroundShip: { value: false },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;

      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uRingMap;
      uniform vec3 uSunPosition;
      uniform vec3 uPlanetCenter;
      uniform float uPlanetRadius;
      uniform vec3 uShadowTint;
      uniform float uPhaseBright;
      uniform float uOpacityScale;
      uniform vec3 uShipPosition;
      uniform bool uClearAroundShip;

      varying vec2 vUv;
      varying vec3 vWorldPos;

      void main() {
        vec4 tex = texture2D(uRingMap, vec2(vUv.x, 0.5));
        float alpha = tex.a * uOpacityScale;
        if (uClearAroundShip) {
          vec3 shipRay = uShipPosition - cameraPosition;
          vec3 fragmentRay = vWorldPos - cameraPosition;
          float rawDepth = dot(fragmentRay, shipRay) / max(dot(shipRay, shipRay), 0.0001);
          if (rawDepth > 0.05 && rawDepth < 0.98) {
            vec3 fromShipSightline = (fragmentRay - shipRay * rawDepth) / rawDepth;
            alpha *= smoothstep(9.0, 36.0, dot(fromShipSightline, fromShipSightline));
          }
        }
        if (alpha < 0.008) discard;

        vec3 sunToPlanet = uPlanetCenter - uSunPosition;
        vec3 lightDir = normalize(sunToPlanet);
        vec3 rel = vWorldPos - uPlanetCenter;

        float along = dot(rel, lightDir);
        vec3 perpVec = rel - lightDir * along;
        float perpDist = length(perpVec);

        float behindMask = smoothstep(0.0, uPlanetRadius * 0.16, along);
        float umbra = smoothstep(uPlanetRadius * 0.94, uPlanetRadius * 1.05, perpDist);
        float litFactor = mix(1.0, umbra, behindMask);

        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float forwardScatter = pow(max(dot(viewDir, lightDir), 1e-4), 4.0) * 0.28;
        float phase = 0.88 + 0.18 * abs(dot(viewDir, lightDir)) + forwardScatter;

        vec3 litColor = tex.rgb * phase * uPhaseBright;
        vec3 color = mix(tex.rgb * uShadowTint, litColor, litFactor);

        gl_FragColor = vec4(color, alpha);
        ${COLORSPACE_FOOTER_GLSL}
      }
    `,
  });
}

/**
 * Outer BackSide volumetric atmospheric halo shader.
 */
export function createAtmosphereMaterial(
  colorHex,
  { intensity = 0.72, power = 3.2, sunAware = true, limbRatio = 0.58 } = {}
) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uIntensity: { value: intensity },
      uPower: { value: power },
      uSunPosition: { value: new THREE.Vector3(0, 0, 0) },
      uSunAware: { value: sunAware ? 1.0 : 0.0 },
      uLimbRatio: { value: limbRatio },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.BackSide,
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uIntensity;
      uniform float uPower;
      uniform vec3 uSunPosition;
      uniform float uSunAware;
      uniform float uLimbRatio;

      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndotv = clamp(dot(-N, V), 0.0, 1.0);
        float halo = pow(max(clamp(ndotv / max(uLimbRatio, 0.2), 0.0, 1.0), 1e-4), uPower);

        float sunMod = 1.0;
        if (uSunAware > 0.5) {
          vec3 L = normalize(uSunPosition - vWorldPos);
          float mie = pow(max(dot(-L, V), 1e-4), 4.0) * 0.32;
          sunMod = smoothstep(-0.32, 0.58, dot(N, L)) * 0.88 + 0.12 + mie;
        }

        float alpha = halo * uIntensity * sunMod;
        if (alpha <= 0.002) discard;
        gl_FragColor = vec4(uColor * alpha * 1.12, alpha);
        ${COLORSPACE_FOOTER_GLSL}
      }
    `,
  });
}

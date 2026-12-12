import * as THREE from 'three';
import { COLORSPACE_FOOTER_GLSL } from './common.js';

/**
 * Feathered Volumetric Atmospheric Amber Haze Veil Shader for Titan (Stage 08).
 */
export function createTitanHazeMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0.34 },
      uReveal: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vLocalPos;

      void main() {
        vLocalPos = position.xz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      uniform float uReveal;
      varying vec2 vLocalPos;

      void main() {
        if (uOpacity <= 0.004) discard;
        float dist = length(vLocalPos);
        float rNorm = clamp((dist - 4.0) / 21.0, 0.0, 1.0);

        float innerFade = smoothstep(0.0, 0.24, rNorm);
        float outerFade = smoothstep(1.0, 0.56, rNorm);
        float radialMask = innerFade * outerFade;
        if (radialMask <= 0.004) discard;

        float angle = atan(vLocalPos.y, vLocalPos.x);
        float swirlA = sin(angle * 3.0 + rNorm * 6.5 - uTime * 0.45) * 0.5 + 0.5;
        float swirlB = cos(angle * 5.0 - rNorm * 9.0 + uTime * 0.32) * 0.5 + 0.5;
        float bands = 0.62 + 0.38 * (swirlA * 0.6 + swirlB * 0.4);

        float clearMask = mix(1.0, smoothstep(0.18, 0.72, rNorm) * 0.62 + 0.14, clamp(uReveal, 0.0, 1.0));
        float alpha = radialMask * bands * clearMask * uOpacity;
        if (alpha <= 0.003) discard;

        vec3 amberCore = vec3(0.92, 0.58, 0.22);
        vec3 goldEdge = vec3(1.0, 0.78, 0.42);
        vec3 col = mix(amberCore, goldEdge, swirlA * 0.55);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.65));
        ${COLORSPACE_FOOTER_GLSL}
      }
    `,
  });
}

/**
 * Feathered Anti-Sunward Thermal Shadow Cooling Corridor Shader for Mercury (Stage 02).
 */
export function createShadowCorridorMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uActive: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;

      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uActive;
      varying vec2 vUv;

      void main() {
        float sideDist = abs(vUv.x - 0.5) * 2.0;
        float edgeFade = smoothstep(1.0, 0.22, sideDist);
        float lenFade = smoothstep(0.0, 0.14, vUv.y) * pow(max(smoothstep(1.0, 0.12, vUv.y), 1e-4), 1.45);
        float railArg = (sideDist - 0.64) / 0.12;
        float rail = exp(-(railArg * railArg)) * 0.48;
        float flow = 0.78 + 0.22 * sin(vUv.y * 22.0 - uTime * 3.4);

        float intensity = (edgeFade * 0.62 + rail) * lenFade * flow;
        float alpha = intensity * mix(0.24, 0.44, clamp(uActive, 0.0, 1.0));
        if (alpha <= 0.003) discard;

        vec3 col = mix(vec3(0.22, 0.74, 0.98), vec3(0.68, 0.96, 1.0), rail + uActive * 0.35);
        gl_FragColor = vec4(col * alpha * 1.25, alpha);
        ${COLORSPACE_FOOTER_GLSL}
      }
    `,
  });
}

/**
 * Flowing holographic ribbon shader for Halley's Comet dual ion + dust tails.
 */
export function createCometTailMaterial(colorHex, { opacity = 0.55, speed = 1.4, frequency = 6.0 } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
      uSpeed: { value: speed },
      uFreq: { value: frequency },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;

      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uSpeed;
      uniform float uFreq;
      varying vec2 vUv;

      void main() {
        float crossFade = sin(clamp(vUv.y, 0.0, 1.0) * 3.14159265);
        crossFade = pow(max(crossFade, 1e-4), 1.6);
        float lenFade = smoothstep(0.0, 0.06, vUv.x) * pow(max(clamp(1.0 - vUv.x, 0.0, 1.0), 1e-4), 1.45);
        float streak1 = 0.65 + 0.35 * sin(vUv.y * uFreq * 3.14159 + vUv.x * 8.0 - uTime * uSpeed * 3.5);
        float streak2 = 0.72 + 0.28 * cos(vUv.y * (uFreq * 1.8) * 3.14159 - vUv.x * 12.0 + uTime * uSpeed * 2.1);

        float strand = (vUv.y - 0.5) * 2.0 + 0.14 * sin(vUv.x * 9.0 - uTime * uSpeed);
        float core = exp(-strand * strand * 34.0);
        float alpha = crossFade * lenFade * (0.26 + streak1 * streak2 + core * 0.65) * uOpacity;
        if (alpha <= 0.003) discard;

        vec3 col = mix(vec3(0.55), uColor, smoothstep(0.0, 0.12, vUv.x));
        gl_FragColor = vec4(col * (0.66 + core * 0.74), alpha);
        ${COLORSPACE_FOOTER_GLSL}
      }
    `,
  });
}

/**
 * Exponentially feathered hologram beacon/gate vertical light pillar shader.
 */
export function createHologramBeamMaterial(colorHex = 0x6ce5ff) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: 0.16 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;

      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;

      void main() {
        if (uOpacity <= 0.004) discard;
        float yFade = smoothstep(0.0, 0.14, vUv.y) * pow(max(clamp(1.0 - vUv.y, 0.0, 1.0), 1e-4), 1.85);
        float edgeFade = pow(max(abs(dot(normalize(vWorldNormal), normalize(vViewDir))), 1e-4), 0.85);
        float scan = 0.82 + 0.18 * sin(vUv.y * 28.0 - uTime * 3.2);
        float alpha = yFade * edgeFade * scan * uOpacity;
        if (alpha <= 0.002) discard;
        gl_FragColor = vec4(uColor * alpha * 1.3, alpha);
        ${COLORSPACE_FOOTER_GLSL}
      }
    `,
  });
}

/**
 * Feathered ion thruster plasma cone shader.
 */
export function createThrusterFlameMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(0x45d8ff) },
      uCoreColor: { value: new THREE.Color(0xeefcff) },
      uOpacity: { value: 0.85 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;

      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform vec3 uCoreColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;

      void main() {
        if (uOpacity <= 0.005) discard;
        float along = clamp(vUv.y, 0.0, 1.0);
        float tipFade = pow(max(along, 1e-4), 1.55);
        float rim = pow(max(abs(dot(normalize(vWorldNormal), normalize(vViewDir))), 1e-4), 1.1);
        float ripple = 0.86 + 0.14 * sin(along * 24.0 + uTime * 34.0);
        float alpha = tipFade * rim * ripple * uOpacity;
        vec3 col = mix(uColor, uCoreColor, pow(max(along, 1e-4), 2.2));
        gl_FragColor = vec4(col * alpha * 1.45, clamp(alpha, 0.0, 1.0));
        ${COLORSPACE_FOOTER_GLSL}
      }
    `,
  });
}

/**
 * Feathered holographic shockwave ring shader.
 */
export function createPulseRingMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0x6ce5ff) },
      uOpacity: { value: 0 },
      uProgress: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vLocalPos;

      void main() {
        vLocalPos = position.xz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uProgress;

      varying vec2 vLocalPos;

      void main() {
        if (uOpacity <= 0.005) discard;
        float r = length(vLocalPos);
        if (r > 1.0 || r < 0.62) discard;

        float t = clamp((r - 0.62) / 0.38, 0.0, 1.0);
        float wake = pow(max(t, 1e-4), 2.4) * smoothstep(1.0, 0.96, r);
        float crestArg = (r - 0.955) / 0.032;
        float crest = exp(-(crestArg * crestArg));

        float angle = atan(vLocalPos.y, vLocalPos.x);
        float shimmer = 0.88 + 0.12 * sin(angle * 6.0 - uProgress * 12.0);

        float alpha = (wake * 0.52 + crest * 0.92) * shimmer * uOpacity;
        vec3 col = mix(uColor, vec3(1.0), crest * 0.38) * (1.15 + crest * 0.45);
        gl_FragColor = vec4(col * alpha, clamp(alpha, 0.0, 1.0));
        ${COLORSPACE_FOOTER_GLSL}
      }
    `,
  });
}

/**
 * Translucent hexagonal energy shield shader for the player's spacecraft.
 */
export function createShieldMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uFlash: { value: 0 },
      uColor: { value: new THREE.Color(0x6ce5ff) },
      uHitColor: { value: new THREE.Color(0xff9266) },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;

      void main() {
        vLocalPos = position;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vNormal = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      uniform float uFlash;
      uniform vec3 uColor;
      uniform vec3 uHitColor;

      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;

      float hexPattern(vec2 p) {
        p *= 5.0;
        vec2 r = vec2(1.0, 1.73205);
        vec2 h = r * 0.5;
        vec2 a = mod(p, r) - h;
        vec2 b = mod(p - h, r) - h;
        vec2 gv = dot(a, a) < dot(b, b) ? a : b;
        float d = max(abs(gv.x), dot(abs(gv), normalize(r)));
        return smoothstep(0.43, 0.485, d);
      }

      void main() {
        if (uOpacity <= 0.005) discard;
        float fresnel = pow(max(1.0 - abs(dot(normalize(vNormal), normalize(vViewDir))), 1e-4), 3.2);
        vec2 uv = vec2(atan(vLocalPos.z, vLocalPos.x + 1e-5) * 0.65, vLocalPos.y * 0.9);
        float hex = hexPattern(uv + vec2(0.0, uTime * 0.12));
        float scan = 0.7 + 0.3 * sin(vLocalPos.y * 6.0 - uTime * 5.0);

        vec3 baseCol = mix(uColor, uHitColor, clamp(uFlash, 0.0, 1.0));
        float centerMask = 0.18 + fresnel * 0.82;
        float alpha = uOpacity * (fresnel * 0.88 + hex * 0.28 * scan * centerMask + uFlash * 0.22 * centerMask);
        gl_FragColor = vec4(baseCol * (1.18 + uFlash * 0.75), clamp(alpha, 0.0, 0.86));
        ${COLORSPACE_FOOTER_GLSL}
      }
    `,
  });
}

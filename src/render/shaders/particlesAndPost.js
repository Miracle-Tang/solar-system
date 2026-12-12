import * as THREE from 'three';
import { COLORSPACE_FOOTER_GLSL } from './common.js';

/**
 * Twinkling spectral starfield shader with 4-point optical diffraction spikes on bright stars.
 */
export function createStarfieldMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1 },
      uReducedMotion: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute vec3 aColor;
      attribute float aPhase;

      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uReducedMotion;

      varying vec3 vColor;
      varying float vAlpha;
      varying float vSpike;

      void main() {
        vColor = aColor;
        float twinkle = mix(0.91 + 0.09 * sin(uTime * 1.4 + aPhase), 0.94, uReducedMotion);
        vAlpha = twinkle * mix(0.44, 1.0, smoothstep(1.35, 4.5, aSize));
        vSpike = smoothstep(7.2, 9.2, aSize);
        // Stars are effectively at infinity. Translation would move them through the planets.
        vec4 mvPosition = vec4(mat3(viewMatrix) * normalize(position) * 2600.0, 1.0);
        gl_PointSize = clamp((aSize + vSpike * 16.0) * uPixelRatio, 1.45, 72.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vAlpha;
      varying float vSpike;

      void main() {
        vec2 c = gl_PointCoord - vec2(0.5);
        float d = length(c) * 2.0;
        if (d > 1.0) discard;
        float core = exp(-d * d * mix(5.6, 76.0, vSpike));
        float halo = exp(-d * d * 5.0) * 0.16;

        vec2 axes = abs(c) * vec2(1.25, 1.0);
        float diamond = max(axes.x, axes.y) + 9.0 * min(axes.x, axes.y);
        float spikes = (1.0 - smoothstep(0.16, 0.52, diamond)) * vSpike * 0.92;

        float a = clamp((core + halo + spikes) * vAlpha, 0.0, 1.0);
        gl_FragColor = vec4(vColor * (1.0 + core * 0.45 + spikes * 0.6), a);
        ${COLORSPACE_FOOTER_GLSL}
      }
    `,
  });
}

/**
 * GPU-friendly pooled particle shader supporting per-particle color, size, and alpha.
 */
export function createParticlePointMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uPixelRatio: { value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aAlpha;
      attribute vec3 aColor;

      uniform float uPixelRatio;

      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        vColor = aColor;
        vAlpha = aAlpha;
        if (aAlpha <= 0.004) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          return;
        }
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(aSize * uPixelRatio * (180.0 / max(-mvPosition.z, 1.0)), 1.0, 48.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        vec2 p = gl_PointCoord - vec2(0.5);
        float d = length(p) * 2.0;
        if (d > 1.0) discard;
        float glow = exp(-d * d * 4.2);
        gl_FragColor = vec4(vColor * (1.0 + glow * 0.5), glow * vAlpha);
        ${COLORSPACE_FOOTER_GLSL}
      }
    `,
  });
}

/**
 * Lightweight cinema finish ShaderPass definition (vignette, film dither, warp aberration).
 */
export const CinematicFinishShader = {
  uniforms: {
    tDiffuse: { value: null },
    uWarpAmount: { value: 0 },
    uVignette: { value: 0.24 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;

    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uWarpAmount;
    uniform float uVignette;
    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec2 centered = vUv - vec2(0.5);
      float distSq = dot(centered, centered);

      vec3 col;
      if (uWarpAmount > 0.005) {
        vec2 shift = centered * (0.0045 * uWarpAmount * (0.3 + distSq * 2.0));
        col.r = texture2D(tDiffuse, clamp(vUv + shift, 0.001, 0.999)).r;
        col.g = texture2D(tDiffuse, vUv).g;
        col.b = texture2D(tDiffuse, clamp(vUv - shift, 0.001, 0.999)).b;
      } else {
        col = texture2D(tDiffuse, vUv).rgb;
      }

      float vig = 1.0 - smoothstep(0.18, 0.72, distSq) * uVignette;
      col *= vig;

      float dither = (hash12(gl_FragCoord.xy) - 0.5) * (1.0 / 255.0);
      col += vec3(dither);

      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }
  `,
};

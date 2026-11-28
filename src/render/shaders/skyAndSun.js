import * as THREE from 'three';
import { SIMPLEX_3D_GLSL, COLORSPACE_FOOTER_GLSL } from './common.js';

/**
 * Infinite-resolution GPU Procedural Milky Way & Deep-Space Nebula Skybox Shader.
 */
export function createNebulaSkyMaterial({ linearOutput = false } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uPerformanceMode: { value: false },
    },
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: !linearOutput,
    vertexShader: /* glsl */ `
      varying vec3 vDir;

      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      uniform bool uPerformanceMode;
      ${SIMPLEX_3D_GLSL}

      vec3 nebulaColor(vec3 d) {
        if (uPerformanceMode) {
          float band = d.y * 0.76 + d.x * 0.46 - d.z * 0.45;
          float clouds = 0.55 + 0.45 * snoise(d * 4.2);
          float glow = exp(-7.5 * band * band) * clouds;
          float warmth = smoothstep(-0.7, 0.8, d.x * 0.6 + d.z * 0.8);
          return vec3(0.006, 0.010, 0.026) +
            mix(vec3(0.028, 0.042, 0.105), vec3(0.068, 0.042, 0.072), warmth) * glow;
        }

        float galCoord = d.y * 0.76 + d.x * 0.46 - d.z * 0.45;
        float galWarp = snoise(d * 2.1) * 0.09;
        float bandArg = (galCoord + galWarp) * 3.35;
        float wideArg = (galCoord + galWarp * 0.5) * 1.55;
        float band = exp(-(bandArg * bandArg));
        float wideBand = exp(-(wideArg * wideArg));

        float n1 = sunFbm(d * 2.6 + vec3(1.2, -0.7, 2.4));
        float n2 = sunFbm(d * 5.8 + vec3(n1 * 0.7, -n1 * 0.45, 0.9));
        float fine = sunFbm(d * 13.5 - vec3(n2 * 0.6));
        float dustRift = smoothstep(0.42, 0.72, sunFbm(d * 6.8 + vec3(4.1, 1.3, -2.8)));
        float coreMask = smoothstep(-0.15, 0.85, d.x * 0.6 + d.z * 0.8) * band;

        vec3 col = vec3(0.006, 0.010, 0.026);
        float mw = band * smoothstep(0.28, 0.86, n1) * (1.0 - dustRift * 0.72);
        col += vec3(0.058, 0.088, 0.225) * mw * 0.78;

        float violetWisp = wideBand * smoothstep(0.54, 0.90, n2) * (1.0 - dustRift * 0.62);
        col += vec3(0.095, 0.055, 0.175) * violetWisp * 0.36;

        float goldCloud = coreMask * smoothstep(0.40, 0.84, n2 * 0.7 + fine * 0.3) * (1.0 - dustRift * 0.60);
        col += vec3(0.26, 0.155, 0.075) * goldCloud * 0.68;

        float teal = smoothstep(0.62, 0.90, n1 * n2 * 1.85) * (0.3 + 0.7 * wideBand);
        col += vec3(0.028, 0.125, 0.180) * teal * 0.46;

        float starDust = pow(max(smoothstep(0.58, 0.94, fine), 1e-4), 2.2) * band * (1.0 - dustRift * 0.78);
        col += vec3(0.15, 0.18, 0.25) * starDust * 0.36;
        return col;
      }

      void main() {
        gl_FragColor = vec4(nebulaColor(normalize(vDir)), 1.0);
        ${linearOutput ? '' : COLORSPACE_FOOTER_GLSL}
      }
    `,
  });
}

/**
 * One-time GPU bake of the procedural Milky Way cubemap + PMREM IBL environment map.
 */
export function bakeNebulaEnvironment(renderer) {
  const isWebGL2 = Boolean(renderer?.capabilities?.isWebGL2);
  const cubeRT = new THREE.WebGLCubeRenderTarget(512, {
    type: isWebGL2 ? THREE.HalfFloatType : THREE.UnsignedByteType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  cubeRT.texture.name = 'SolarisBakedNebulaCube';

  const bakeScene = new THREE.Scene();
  const bakeGeo = new THREE.SphereGeometry(100, 32, 24);
  const bakeMat = createNebulaSkyMaterial({ linearOutput: true });
  bakeMat.uniforms.uPerformanceMode.value = false;
  bakeScene.add(new THREE.Mesh(bakeGeo, bakeMat));

  const cubeCamera = new THREE.CubeCamera(1, 200, cubeRT);
  cubeCamera.update(renderer, bakeScene);

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileCubemapShader();
  const envRT = pmrem.fromCubemap(cubeRT.texture);
  envRT.texture.name = 'SolarisBakedPMREM';

  pmrem.dispose();
  bakeGeo.dispose();
  bakeMat.dispose();

  return {
    backgroundTexture: cubeRT.texture,
    envTexture: envRT.texture,
    dispose() {
      cubeRT.dispose();
      envRT.dispose();
    },
  };
}

/**
 * Animated boiling Sun surface shader.
 */
export function createSunMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocalPos;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;

      void main() {
        vLocalPos = normalize(position);
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vLocalPos;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;

      ${SIMPLEX_3D_GLSL}

      void main() {
        float t = uTime * 0.16;
        vec3 p = vLocalPos * 3.1;
        float w1 = snoise(p + vec3(t, -t * 0.6, t * 0.4));
        float w2 = snoise(p * 1.9 + vec3(-t * 0.8, t * 0.5, w1 * 0.9));
        float gran = sunFbm(p * 1.45 + vec3(w1 * 0.45, w2 * 0.45, t * 0.35));
        float fineCells = snoise(vLocalPos * 16.0 + vec3(t * 1.4, -t * 1.1, w2)) * 0.5 + 0.5;
        float spots = smoothstep(0.24, 0.36, sunFbm(vLocalPos * 2.5 + vec3(0.0, t * 0.08, 0.0)));
        float plage = smoothstep(0.68, 0.92, gran) * 0.25;

        float heat = clamp(gran * 0.72 + fineCells * 0.28 + plage, 0.0, 1.0) * mix(0.38, 1.0, spots);

        vec3 deepRed = vec3(0.76, 0.16, 0.03);
        vec3 plasmaOrange = vec3(1.08, 0.48, 0.08);
        vec3 golden = vec3(1.30, 0.90, 0.34);
        vec3 coreWhite = vec3(1.52, 1.40, 1.10);

        vec3 col = mix(deepRed, plasmaOrange, smoothstep(0.14, 0.48, heat));
        col = mix(col, golden, smoothstep(0.44, 0.76, heat));
        col = mix(col, coreWhite, smoothstep(0.74, 0.96, heat));

        float ndotv = max(dot(normalize(vWorldNormal), normalize(vViewDir)), 0.0);
        float limbDark = pow(max(ndotv, 1e-4), 0.42);
        float chromoRim = pow(max(1.0 - ndotv, 1e-4), 3.0);
        col = col * mix(0.60, 1.16, limbDark) + vec3(1.35, 0.55, 0.14) * chromoRim * 0.95;

        gl_FragColor = vec4(col, 1.0);
        ${COLORSPACE_FOOTER_GLSL}
      }
    `,
    toneMapped: true,
  });
}

/**
 * Animated magnetic plasma prominence shader with smooth footpoint & edge fade.
 */
export function createProminenceMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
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
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;

      void main() {
        float archFade = sin(clamp(vUv.x, 0.0, 1.0) * 3.14159265);
        archFade = pow(max(archFade, 1e-4), 1.35);
        float radialFade = pow(max(abs(dot(normalize(vWorldNormal), normalize(vViewDir))), 1e-4), 1.35);

        float flow = 0.62 + 0.38 * sin(vUv.x * 18.0 - uTime * 2.8) * cos(vUv.y * 6.283 + uTime * 1.6);
        float alpha = archFade * radialFade * flow * 0.68;
        if (alpha <= 0.005) discard;

        vec3 col = mix(vec3(1.0, 0.38, 0.08), vec3(1.25, 0.82, 0.32), archFade * 0.7);
        gl_FragColor = vec4(col * alpha * 1.4, alpha);
        ${COLORSPACE_FOOTER_GLSL}
      }
    `,
  });
}

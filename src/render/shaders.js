import * as THREE from 'three';

// Shared compact 3D Simplex Noise GLSL snippet (Ashima Arts / Gustavson)
const SIMPLEX_3D_GLSL = /* glsl */ `
vec4 permute(vec4 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod(i, 289.0);
  vec4 p = permute(permute(permute(
    i.z + vec4(0.0, i1.z, i2.z, 1.0))
    + i.y + vec4(0.0, i1.y, i2.y, 1.0))
    + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 1.0 / 7.0;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

float sunFbm(vec3 p) {
  float f = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    f += a * (snoise(p) * 0.5 + 0.5);
    p = p * 2.07 + vec3(13.1, 7.7, 5.3);
    a *= 0.5;
  }
  return f;
}
`;

/**
 * Animated boiling Sun surface shader with convective granulation, active plages,
 * warm limb darkening and bright HDR photosphere core for UnrealBloomPass.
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
        // Domain-warped convective plasma
        float w1 = snoise(p + vec3(t, -t * 0.6, t * 0.4));
        float w2 = snoise(p * 1.9 + vec3(-t * 0.8, t * 0.5, w1 * 0.9));
        float gran = sunFbm(p * 1.45 + vec3(w1 * 0.45, w2 * 0.45, t * 0.35));
        float fineCells = snoise(vLocalPos * 14.0 + vec3(t * 1.4, -t * 1.1, w2)) * 0.5 + 0.5;
        float spots = smoothstep(0.24, 0.34, sunFbm(vLocalPos * 2.4 + vec3(0.0, t * 0.1, 0.0)));

        float heat = clamp(gran * 0.72 + fineCells * 0.28, 0.0, 1.0) * mix(0.42, 1.0, spots);

        vec3 deepRed = vec3(0.76, 0.17, 0.03);
        vec3 plasmaOrange = vec3(1.05, 0.48, 0.08);
        vec3 golden = vec3(1.26, 0.88, 0.32);
        vec3 coreWhite = vec3(1.48, 1.38, 1.08);

        vec3 col = mix(deepRed, plasmaOrange, smoothstep(0.15, 0.48, heat));
        col = mix(col, golden, smoothstep(0.44, 0.76, heat));
        col = mix(col, coreWhite, smoothstep(0.74, 0.96, heat));

        // Realistic solar limb darkening + bright hot chromosphere edge
        float ndotv = max(dot(normalize(vWorldNormal), normalize(vViewDir)), 0.0);
        float limbDark = pow(ndotv, 0.42);
        float chromoRim = pow(1.0 - ndotv, 3.2);
        col = col * mix(0.62, 1.14, limbDark) + vec3(1.25, 0.52, 0.12) * chromoRim * 0.95;

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    toneMapped: true,
  });
}

/**
 * Earth Day/Night shader:
 * - Lit hemisphere: diffuse continents, specular ocean glint, bump-perturbed mountain relief
 * - Twilight terminator: subtle warm sunset scatter
 * - Dark hemisphere: crisp golden city lights illuminated strictly away from the Sun
 * - Rim: subtle blue Rayleigh scattering
 */
export function createEarthMaterial({ map, nightMap, roughnessMap, bumpMap }) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uDayMap: { value: map },
      uNightMap: { value: nightMap },
      uRoughnessMap: { value: roughnessMap },
      uBumpMap: { value: bumpMap },
      uSunPosition: { value: new THREE.Vector3(0, 0, 0) },
    },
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
      uniform sampler2D uDayMap;
      uniform sampler2D uNightMap;
      uniform sampler2D uRoughnessMap;
      uniform sampler2D uBumpMap;
      uniform vec3 uSunPosition;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 sunDir = normalize(uSunPosition - vWorldPos);
        vec3 viewDir = normalize(cameraPosition - vWorldPos);

        // Subtle UV-space terrain relief perturbation
        vec2 texel = vec2(1.0 / 1024.0, 1.0 / 512.0);
        float hL = texture2D(uBumpMap, vUv - vec2(texel.x, 0.0)).r;
        float hR = texture2D(uBumpMap, vUv + vec2(texel.x, 0.0)).r;
        float hD = texture2D(uBumpMap, vUv - vec2(0.0, texel.y)).r;
        float hU = texture2D(uBumpMap, vUv + vec2(0.0, texel.y)).r;
        vec3 upRef = abs(N.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
        vec3 T = normalize(cross(upRef, N));
        vec3 B = cross(N, T);
        vec3 bumpedN = normalize(N + (T * (hL - hR) + B * (hD - hU)) * 1.15);

        float ndotlRaw = dot(N, sunDir);
        float ndotl = dot(bumpedN, sunDir);

        vec3 dayTex = texture2D(uDayMap, vUv).rgb;
        vec3 nightTex = texture2D(uNightMap, vUv).rgb;
        float rough = texture2D(uRoughnessMap, vUv).r;

        // Smooth day/night terminator
        float dayFactor = smoothstep(-0.08, 0.18, ndotl);
        float diffuse = max(ndotl, 0.0);

        // Ocean specular glint (glossy water vs matte land)
        vec3 H = normalize(sunDir + viewDir);
        float specMask = clamp(1.0 - rough * 1.15, 0.0, 1.0);
        float spec = pow(max(dot(bumpedN, H), 0.0), 42.0) * specMask * 0.72 * smoothstep(0.0, 0.22, ndotlRaw);

        // Subtle warm twilight band right on the terminator
        float twilight = exp(-pow((ndotlRaw - 0.02) / 0.11, 2.0)) * 0.22;
        vec3 twilightCol = vec3(0.95, 0.42, 0.18) * twilight;

        // Ambient deep-space blue fill so dark side continents stay faintly readable
        vec3 nightAmbient = dayTex * vec3(0.055, 0.08, 0.145);

        // City lights illuminate cleanly ONLY on the dark hemisphere (dot < 0.05)
        float nightMask = smoothstep(0.06, -0.14, ndotlRaw);
        vec3 cityGlow = nightTex * nightMask * vec3(1.45, 1.25, 0.95);

        // Subtle Rayleigh blue scatter on sunlit limb
        float fresnel = pow(1.0 - max(dot(N, viewDir), 0.0), 3.4);
        vec3 scatter = vec3(0.24, 0.58, 1.0) * fresnel * smoothstep(-0.22, 0.45, ndotlRaw) * 0.52;

        vec3 litDay = dayTex * (diffuse * 1.18 + 0.04) + vec3(1.0, 0.96, 0.88) * spec;
        vec3 color = mix(nightAmbient, litDay, dayFactor) + twilightCol + cityGlow + scatter;

        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Saturn Ring shader with exact geometric planet shadow cast away from the Sun (origin).
 * Computes cylinder shadow behind Saturn along sunDir = normalize(uPlanetCenter - uSunPosition).
 */
export function createSaturnRingMaterial(ringMap, planetRadius) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uRingMap: { value: ringMap },
      uSunPosition: { value: new THREE.Vector3(0, 0, 0) },
      uPlanetCenter: { value: new THREE.Vector3(0, 0, 0) },
      uPlanetRadius: { value: planetRadius },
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

      varying vec2 vUv;
      varying vec3 vWorldPos;

      void main() {
        vec4 tex = texture2D(uRingMap, vec2(vUv.x, 0.5));
        if (tex.a < 0.01) discard;

        // Ray-cylinder shadow cast by Saturn sphere away from Sun
        vec3 sunToPlanet = uPlanetCenter - uSunPosition;
        vec3 lightDir = normalize(sunToPlanet);
        vec3 rel = vWorldPos - uPlanetCenter;

        float along = dot(rel, lightDir);
        vec3 perpVec = rel - lightDir * along;
        float perpDist = length(perpVec);

        // Shadow applies only on the far side behind Saturn (along > 0)
        float behindMask = smoothstep(0.0, uPlanetRadius * 0.16, along);
        float umbra = smoothstep(uPlanetRadius * 0.94, uPlanetRadius * 1.045, perpDist);
        float litFactor = mix(1.0, umbra, behindMask);

        // Subtle phase sheen from sunlit ice crystals
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float phase = 0.88 + 0.22 * abs(dot(viewDir, lightDir));

        vec3 shadowTint = vec3(0.075, 0.095, 0.155);
        vec3 litColor = tex.rgb * phase * 1.08;
        vec3 color = mix(tex.rgb * shadowTint, litColor, litFactor);

        gl_FragColor = vec4(color, tex.a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Reusable atmospheric Fresnel glow shader (Earth, Venus, Mars, Uranus, Neptune, Jupiter, Sun).
 */
export function createAtmosphereMaterial(
  colorHex,
  { intensity = 0.72, power = 3.2, sunAware = true, side = THREE.FrontSide } = {}
) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uIntensity: { value: intensity },
      uPower: { value: power },
      uSunPosition: { value: new THREE.Vector3(0, 0, 0) },
      uSunAware: { value: sunAware ? 1.0 : 0.0 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side,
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

      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndotv = abs(dot(N, V));
        float fresnel = pow(clamp(1.0 - ndotv, 0.0, 1.0), uPower);
        float edgeFeather = smoothstep(0.0, 0.34, ndotv);

        float sunMod = 1.0;
        if (uSunAware > 0.5) {
          vec3 L = normalize(uSunPosition - vWorldPos);
          sunMod = smoothstep(-0.35, 0.55, dot(N, L)) * 0.85 + 0.15;
        }

        float alpha = fresnel * edgeFeather * uIntensity * 1.24 * sunMod;
        gl_FragColor = vec4(uColor * alpha * 1.18, alpha);
      }
    `,
  });
}

/**
 * Feathered holographic shockwave ring shader (sharp leading edge + soft inner trail).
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

        // Sharp outer leading rim at r ~ 0.96, soft feathered inner wake toward 0.62
        float t = clamp((r - 0.62) / 0.38, 0.0, 1.0);
        float wake = pow(t, 2.4) * smoothstep(1.0, 0.96, r);
        float crest = exp(-pow((r - 0.955) / 0.032, 2.0));

        float angle = atan(vLocalPos.y, vLocalPos.x);
        float shimmer = 0.88 + 0.12 * sin(angle * 6.0 - uProgress * 12.0);

        float alpha = (wake * 0.52 + crest * 0.92) * shimmer * uOpacity;
        vec3 col = mix(uColor, vec3(1.0), crest * 0.38) * (1.15 + crest * 0.45);
        gl_FragColor = vec4(col * alpha, clamp(alpha, 0.0, 1.0));
      }
    `,
  });
}

/**
 * Twinkling spectral starfield shader for THREE.Points.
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

      void main() {
        vColor = aColor;
        float twinkle = mix(0.76 + 0.24 * sin(uTime * 1.8 + aPhase), 0.94, uReducedMotion);
        vAlpha = twinkle;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(aSize * uPixelRatio * (520.0 / max(-mvPosition.z, 1.0)), 1.2, 11.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        vec2 c = gl_PointCoord - vec2(0.5);
        float d = length(c) * 2.0;
        if (d > 1.0) discard;
        float core = exp(-d * d * 5.2);
        float halo = pow(1.0 - d, 2.2) * 0.45;
        float a = (core + halo) * vAlpha;
        gl_FragColor = vec4(vColor * (1.0 + core * 0.45), a);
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

      // Fast procedural hexagonal grid
      float hexPattern(vec2 p) {
        p *= 7.5;
        vec2 r = vec2(1.0, 1.73205);
        vec2 h = r * 0.5;
        vec2 a = mod(p, r) - h;
        vec2 b = mod(p - h, r) - h;
        vec2 gv = dot(a, a) < dot(b, b) ? a : b;
        float d = max(abs(gv.x), dot(abs(gv), normalize(r)));
        return smoothstep(0.41, 0.48, d);
      }

      void main() {
        if (uOpacity <= 0.005) discard;
        float fresnel = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewDir))), 2.2);
        vec2 uv = vec2(atan(vLocalPos.z, vLocalPos.x) * 0.65, vLocalPos.y * 0.9);
        float hex = hexPattern(uv + vec2(0.0, uTime * 0.12));
        float scan = 0.7 + 0.3 * sin(vLocalPos.y * 6.0 - uTime * 5.0);

        vec3 baseCol = mix(uColor, uHitColor, clamp(uFlash, 0.0, 1.0));
        float alpha = uOpacity * (fresnel * 0.85 + hex * 0.42 * scan + uFlash * 0.35);
        gl_FragColor = vec4(baseCol * (1.2 + uFlash * 0.8), clamp(alpha, 0.0, 0.92));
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
      }
    `,
  });
}

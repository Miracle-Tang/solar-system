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

        // Tilted galactic plane & subtle warp (use x*x instead of pow(neg, 2.0) to avoid GLSL ES NaN)
        float galCoord = d.y * 0.76 + d.x * 0.46 - d.z * 0.45;
        float galWarp = snoise(d * 2.1) * 0.09;
        float bandArg = (galCoord + galWarp) * 3.35;
        float wideArg = (galCoord + galWarp * 0.5) * 1.55;
        float band = exp(-(bandArg * bandArg));
        float wideBand = exp(-(wideArg * wideArg));

        // Multi-scale nebula structure & dark interstellar dust rift
        float n1 = sunFbm(d * 2.6 + vec3(1.2, -0.7, 2.4));
        float n2 = sunFbm(d * 5.8 + vec3(n1 * 0.7, -n1 * 0.45, 0.9));
        float fine = sunFbm(d * 13.5 - vec3(n2 * 0.6));
        float dustRift = smoothstep(0.42, 0.72, sunFbm(d * 6.8 + vec3(4.1, 1.3, -2.8)));
        float coreMask = smoothstep(-0.15, 0.85, d.x * 0.6 + d.z * 0.8) * band;

        // Deep observatory obsidian-navy void base
        vec3 col = vec3(0.006, 0.010, 0.026);

        // Indigo-sapphire galactic band
        float mw = band * smoothstep(0.28, 0.86, n1) * (1.0 - dustRift * 0.72);
        col += vec3(0.058, 0.088, 0.225) * mw * 0.78;

        // Subtle violet emission wisps along outer arms (restrained so foreground planets pop)
        float violetWisp = wideBand * smoothstep(0.54, 0.90, n2) * (1.0 - dustRift * 0.62);
        col += vec3(0.095, 0.055, 0.175) * violetWisp * 0.36;

        // Warm champagne-amber galactic core glow
        float goldCloud = coreMask * smoothstep(0.40, 0.84, n2 * 0.7 + fine * 0.3) * (1.0 - dustRift * 0.60);
        col += vec3(0.26, 0.155, 0.075) * goldCloud * 0.68;

        // Delicate cyan-teal ionized deep-space pockets
        float teal = smoothstep(0.62, 0.90, n1 * n2 * 1.85) * (0.3 + 0.7 * wideBand);
        col += vec3(0.028, 0.125, 0.180) * teal * 0.46;

        // Fine unresolved starlight shimmer inside the Milky Way band
        float starDust = pow(smoothstep(0.58, 0.94, fine), 2.2) * band * (1.0 - dustRift * 0.78);
        col += vec3(0.15, 0.18, 0.25) * starDust * 0.36;
        return col;
      }

      void main() {
        gl_FragColor = vec4(nebulaColor(normalize(vDir)), 1.0);
        ${linearOutput ? '' : '#include <tonemapping_fragment>\n        #include <colorspace_fragment>'}
      }
    `,
  });
}

/**
 * One-time GPU bake of the procedural Milky Way cubemap + PMREM IBL environment map.
 * Eliminates per-frame 17-octave fullscreen 3D simplex noise while giving metallic ships & icy worlds real reflections.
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
 * Animated boiling Sun surface shader with convective granulation, active plages,
 * sunspot penumbra, warm limb darkening and bright HDR photosphere core.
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

        // Solar limb darkening + hot incandescent chromosphere rim
        float ndotv = max(dot(normalize(vWorldNormal), normalize(vViewDir)), 0.0);
        float limbDark = pow(ndotv, 0.42);
        float chromoRim = pow(1.0 - ndotv, 3.0);
        col = col * mix(0.60, 1.16, limbDark) + vec3(1.35, 0.55, 0.14) * chromoRim * 0.95;

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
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
        archFade = pow(max(archFade, 0.0), 1.35);
        float radialFade = pow(abs(dot(normalize(vWorldNormal), normalize(vViewDir))), 1.35);

        float flow = 0.62 + 0.38 * sin(vUv.x * 18.0 - uTime * 2.8) * cos(vUv.y * 6.283 + uTime * 1.6);
        float alpha = archFade * radialFade * flow * 0.68;
        if (alpha <= 0.005) discard;

        vec3 col = mix(vec3(1.0, 0.38, 0.08), vec3(1.25, 0.82, 0.32), archFade * 0.7);
        gl_FragColor = vec4(col * alpha * 1.4, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Earth Day/Night shader:
 * - Lit hemisphere: diffuse continents, specular ocean glint, bump-perturbed mountain relief
 * - Twilight terminator: subtle warm sunset scatter
 * - Dark hemisphere: crisp golden city lights illuminated strictly away from the Sun
 * - Rim: smooth Rayleigh scattering integrated on surface (no floating seam!)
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

        // Local-space UV terrain relief perturbation (respects axial tilt accurately)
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

        // Subtle cloud shadow projected onto sunlit ground/ocean
        float cloudShadow = 1.0;
        if (uHasClouds > 0.5 && ndotlRaw > 0.0) {
          vec2 shadowUv = vUv + vec2(dot(T, sunDir), dot(B, sunDir)) * 0.0055;
          float cAlpha = texture2D(uCloudsMap, shadowUv).a;
          cloudShadow = 1.0 - cAlpha * 0.34 * smoothstep(0.0, 0.28, ndotlRaw);
        }

        float dayFactor = smoothstep(-0.08, 0.18, ndotl);
        float diffuse = max(ndotl, 0.0) * cloudShadow;

        // Ocean specular glint (glossy water vs matte land)
        vec3 H = normalize(sunDir + viewDir);
        float specMask = clamp(1.0 - rough * 1.15, 0.0, 1.0);
        float spec = pow(max(dot(bumpedN, H), 0.0), 46.0) * specMask * 0.78 * smoothstep(0.0, 0.22, ndotlRaw);

        // Warm sunset band along terminator
        float twArg = (ndotlRaw - 0.02) / 0.11;
        float twilight = exp(-(twArg * twArg)) * 0.25;
        vec3 twilightCol = vec3(0.98, 0.44, 0.18) * twilight;

        // Ambient deep-space starlight fill so dark side stays dimly contoured
        vec3 nightAmbient = dayTex * vec3(0.048, 0.072, 0.138);

        // City lights illuminate cleanly ONLY on the dark hemisphere
        float nightMask = smoothstep(0.06, -0.14, ndotlRaw);
        vec3 cityGlow = nightTex * nightMask * vec3(1.48, 1.26, 0.94);

        // Integrated Rayleigh blue scatter on sunlit limb (zero floating seam)
        float fresnel = pow(max(1.0 - max(dot(N, viewDir), 0.0), 1e-4), 3.1);
        vec3 scatter = vec3(0.24, 0.62, 1.0) * fresnel * smoothstep(-0.24, 0.45, ndotlRaw) * 0.68;

        vec3 litDay = dayTex * (diffuse * 1.2 + 0.035) + vec3(1.0, 0.96, 0.88) * spec;
        vec3 color = mix(nightAmbient, litDay, dayFactor) + twilightCol + cityGlow + scatter;

        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Sun-aware Earth Cloud Deck Shader:
 * Bright sunlit cloud swirls, subtle warm twilight tint along terminator,
 * and heavily attenuated night-side clouds so golden city lights stay crisp.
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
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Unified Cinema-Grade Planet & Moon Shader:
 * - Seamless surface-integrated Fresnel atmospheric scatter (eliminates FrontSide dark seam!)
 * - Optional tangent-space bump relief & icy specular highlight
 * - Optional real-time planetary ring shadow projection onto cloud tops (Saturn!)
 * - Optional Titan dual-layer golden-amber + stratospheric blue haze scatter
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

        // Ring shadow projected onto planet sphere (e.g., Saturn's rings casting stripes onto cloud tops!)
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

        // Specular sheen (icy worlds like Europa & Enceladus)
        vec3 H = normalize(sunDir + viewDir);
        float shininess = mix(64.0, 10.0, clamp(uRoughness, 0.0, 1.0));
        float spec = pow(max(dot(surfN, H), 0.0), shininess) * uSpecularStrength * smoothstep(0.0, 0.25, ndotlRaw) * ringShadow;

        // Subtle terminator scattering glow
        float termArg = (ndotlRaw - 0.02) / 0.14;
        float termBand = exp(-(termArg * termArg)) * uTerminatorStrength;
        vec3 termGlow = uTerminatorTint * termBand;

        // Subtle cool cosmic starlight fill on night hemisphere
        vec3 nightFill = albedo * vec3(0.036, 0.055, 0.108);
        vec3 litSurface = albedo * (wrapDiff * 1.18 * ringShadow + 0.03) + vec3(0.98, 0.99, 1.0) * spec;
        vec3 color = mix(nightFill, litSurface, dayMask) + termGlow;

        // Surface-integrated atmospheric limb scattering
        float fresnel = pow(max(1.0 - max(dot(N, viewDir), 0.0), 1e-4), uRimPower);
        float sunLimbMod = smoothstep(-0.28, 0.5, ndotlRaw) * 0.88 + 0.12;
        color += uRimColor * fresnel * uRimIntensity * sunLimbMod * mix(0.45, 1.0, ringShadow);

        // Titan extra detached stratospheric blue-violet upper haze layer
        if (uIsTitanHaze > 0.5) {
          float outerFresnel = pow(max(1.0 - max(dot(N, viewDir), 0.0), 1e-4), 5.2);
          color += vec3(0.42, 0.68, 0.98) * outerFresnel * smoothstep(-0.1, 0.6, ndotlRaw) * 0.36;
        }

        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Planetary Ring shader with exact geometric planet shadow cast away from the Sun (origin).
 * Works cleanly for both Saturn's golden-ice rings and Uranus's 98-deg tilted rings.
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
          // Only fade ring fragments IN FRONT of the ship (never punch holes behind the ship)
          if (rawDepth > 0.05 && rawDepth < 0.98) {
            vec3 fromShipSightline = (fragmentRay - shipRay * rawDepth) / rawDepth;
            alpha *= smoothstep(9.0, 36.0, dot(fromShipSightline, fromShipSightline));
          }
        }
        if (alpha < 0.008) discard;

        // Ray-cylinder shadow cast by planet sphere away from Sun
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
        float forwardScatter = pow(max(dot(viewDir, lightDir), 0.0), 4.0) * 0.28;
        float phase = 0.88 + 0.18 * abs(dot(viewDir, lightDir)) + forwardScatter;

        vec3 litColor = tex.rgb * phase * uPhaseBright;
        vec3 color = mix(tex.rgb * uShadowTint, litColor, litFactor);

        gl_FragColor = vec4(color, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Feathered Volumetric Atmospheric Amber Haze Veil Shader for Titan (Stage 08):
 * Eliminates hard geometric ring seams with radial edge feathering, drifting methane bands,
 * and a sonar-sweep clearing ripple when Space scan is fired.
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

        // Sonar scan clears an inner-to-outer mist window
        float clearMask = mix(1.0, smoothstep(0.18, 0.72, rNorm) * 0.62 + 0.14, clamp(uReveal, 0.0, 1.0));
        float alpha = radialMask * bands * clearMask * uOpacity;
        if (alpha <= 0.003) discard;

        vec3 amberCore = vec3(0.92, 0.58, 0.22);
        vec3 goldEdge = vec3(1.0, 0.78, 0.42);
        vec3 col = mix(amberCore, goldEdge, swirlA * 0.55);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.65));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Feathered Anti-Sunward Thermal Shadow Cooling Corridor Shader for Mercury (Stage 02):
 * Replaces hard rectangular plane edges with soft umbra feathering and subtle coolant flow ripples.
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
        // vUv.x: 0..1 across width; vUv.y: 0 near planet -> 1 far tail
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
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Outer BackSide volumetric atmospheric halo shader (Earth, Venus, Mars, Jupiter, Saturn, Titan, Uranus, Neptune, Sun).
 * Uses BackSide rendering so the glow feathers seamlessly outward from the planet limb with ZERO dark gap or hard outline!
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
        // BackSide normal faces outward; dot(-N, V) is 0 at outer edge and ~uLimbRatio at planet horizon
        float ndotv = clamp(dot(-N, V), 0.0, 1.0);
        float halo = pow(max(clamp(ndotv / max(uLimbRatio, 0.2), 0.0, 1.0), 1e-4), uPower);

        float sunMod = 1.0;
        if (uSunAware > 0.5) {
          vec3 L = normalize(uSunPosition - vWorldPos);
          float mie = pow(max(dot(-L, V), 0.0), 4.0) * 0.32;
          sunMod = smoothstep(-0.32, 0.58, dot(N, L)) * 0.88 + 0.12 + mie;
        }

        float alpha = halo * uIntensity * sunMod;
        if (alpha <= 0.002) discard;
        gl_FragColor = vec4(uColor * alpha * 1.12, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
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
        // vUv.x: 0 at nucleus -> 1 at tail tip; vUv.y: 0..1 across ribbon width
        float crossFade = sin(clamp(vUv.y, 0.0, 1.0) * 3.14159265);
        crossFade = pow(max(crossFade, 0.0), 1.6);
        float lenFade = smoothstep(0.0, 0.06, vUv.x) * pow(clamp(1.0 - vUv.x, 0.0, 1.0), 1.45);
        float streak1 = 0.65 + 0.35 * sin(vUv.y * uFreq * 3.14159 + vUv.x * 8.0 - uTime * uSpeed * 3.5);
        float streak2 = 0.72 + 0.28 * cos(vUv.y * (uFreq * 1.8) * 3.14159 - vUv.x * 12.0 + uTime * uSpeed * 2.1);

        float alpha = crossFade * lenFade * streak1 * streak2 * uOpacity;
        if (alpha <= 0.003) discard;

        vec3 col = mix(vec3(1.0), uColor, smoothstep(0.0, 0.32, vUv.x));
        gl_FragColor = vec4(col * alpha * 1.25, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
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
        // Smooth fade to zero at top and very bottom
        float yFade = smoothstep(0.0, 0.14, vUv.y) * pow(clamp(1.0 - vUv.y, 0.0, 1.0), 1.85);
        float edgeFade = pow(abs(dot(normalize(vWorldNormal), normalize(vViewDir))), 0.85);
        float scan = 0.82 + 0.18 * sin(vUv.y * 28.0 - uTime * 3.2);
        float alpha = yFade * edgeFade * scan * uOpacity;
        if (alpha <= 0.002) discard;
        gl_FragColor = vec4(uColor * alpha * 1.3, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Feathered ion thruster plasma cone shader (eliminates hard geometric cone edge).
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
        // ConeGeometry vUv.y runs 0 at tip (tail end) -> 1 at base (nozzle)
        float along = clamp(vUv.y, 0.0, 1.0);
        float tipFade = pow(along, 1.55);
        float rim = pow(abs(dot(normalize(vWorldNormal), normalize(vViewDir))), 1.1);
        float ripple = 0.86 + 0.14 * sin(along * 24.0 + uTime * 34.0);
        float alpha = tipFade * rim * ripple * uOpacity;
        vec3 col = mix(uColor, uCoreColor, pow(max(along, 1e-4), 2.2));
        gl_FragColor = vec4(col * alpha * 1.45, clamp(alpha, 0.0, 1.0));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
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

        float t = clamp((r - 0.62) / 0.38, 0.0, 1.0);
        float wake = pow(max(t, 1e-4), 2.4) * smoothstep(1.0, 0.96, r);
        float crestArg = (r - 0.955) / 0.032;
        float crest = exp(-(crestArg * crestArg));

        float angle = atan(vLocalPos.y, vLocalPos.x);
        float shimmer = 0.88 + 0.12 * sin(angle * 6.0 - uProgress * 12.0);

        float alpha = (wake * 0.52 + crest * 0.92) * shimmer * uOpacity;
        vec3 col = mix(uColor, vec3(1.0), crest * 0.38) * (1.15 + crest * 0.45);
        gl_FragColor = vec4(col * alpha, clamp(alpha, 0.0, 1.0));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Twinkling spectral starfield shader with delicate 4-point optical diffraction spikes on bright stars.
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
        float twinkle = mix(0.76 + 0.24 * sin(uTime * 1.8 + aPhase), 0.94, uReducedMotion);
        vAlpha = twinkle;
        vSpike = smoothstep(3.8, 6.2, aSize);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(aSize * uPixelRatio * (520.0 / max(-mvPosition.z, 1.0)), 1.2, 16.0);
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
        float core = exp(-d * d * 5.6);
        float halo = pow(1.0 - d, 2.4) * 0.42;

        // Subtle 4-point observatory diffraction spikes on bright stars only
        float spikeX = exp(-abs(c.y) * 28.0) * exp(-abs(c.x) * 4.5);
        float spikeY = exp(-abs(c.x) * 28.0) * exp(-abs(c.y) * 4.5);
        float spikes = (spikeX + spikeY) * vSpike * 0.55;

        float a = clamp((core + halo + spikes) * vAlpha, 0.0, 1.0);
        gl_FragColor = vec4(vColor * (1.0 + core * 0.45 + spikes * 0.6), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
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
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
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
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/**
 * Lightweight cinema finish ShaderPass definition:
 * - Subtle optical lens vignette
 * - Ultra-fine triangular-PDF film dithering to eliminate dark sky banding
 * - Dynamic radial chromatic aberration during warp dash / slingshot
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

      // Soft cinema vignette
      float vig = 1.0 - smoothstep(0.18, 0.72, distSq) * uVignette;
      col *= vig;

      // Subtle anti-banding film dither
      float dither = (hash12(gl_FragCoord.xy) - 0.5) * (1.0 / 255.0);
      col += vec3(dither);

      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }
  `,
};

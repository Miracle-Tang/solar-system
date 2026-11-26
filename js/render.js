(() => {
"use strict";

const { TAU, clamp, lerp, mod, rand, catalog, orbits } = Solaris;
const { sun, comet, planets:BODIES, moons } = catalog;
const { orbitPoint, orbitalAngle } = orbits;
const bodies = [...catalog.primary, ...moons];

function createRenderer(canvas) {
const ctx = canvas.getContext("2d");
const { drawPlanet, drawSun, drawComet } = Solaris.createBodyArt(ctx);
let W = 1, H = 1, CX = 0.5, CY = 0.5;
const orbitPaths = new Map();
let orbitTilt;
const cometOrbit = Array.from({ length:128 }, (_, i) => orbitPoint(comet, i * TAU / 128));
const fx = [];
const cometParts = [];
let emission = 0;

const streaks = [];                                     // 速度线缓存（角度/起点随机）
(function initStreaks() {
  for (let i = 0; i < 36; i++) streaks.push({ ang: rand(0, TAU), r0: rand(0.34, 0.6), len: rand(0.14, 0.32), w: rand(1.0, 2.4) });
})();

const solarWind = [];
(function initWind() {
  for (let i = 0; i < 130; i++) {
    solarWind.push({
      ang: rand(0, TAU),
      r: rand(38, 470),            // 起点 > 太阳半径（此时 sun 尚未初始化）
      spd: rand(7, 18),
      a: rand(0.12, 0.4),
      size: rand(0.6, 1.5),
    });
  }
})();

/* ---------- 小行星带 / 柯伊伯带 ---------- */
const asteroids = [];
const kuiper = [];
(function initBelts() {
  for (let i = 0; i < 760; i++) {
    const a = rand(214, 246) + rand(-6, 6);
    asteroids.push({
      a,
      phase: rand(0, TAU),
      spd: TAU * Math.pow(150 / a, 1.5) * rand(0.9, 1.1),
      size: rand(0.4, 1.4),
      tone: rand(0.45, 0.9),
    });
  }
  for (let i = 0; i < 520; i++) {
    const a = rand(575, 635) + rand(-8, 8);
    kuiper.push({
      a,
      phase: rand(0, TAU),
      spd: TAU * Math.pow(150 / a, 1.5) * rand(0.9, 1.1),
      size: rand(0.4, 1.2),
      tone: rand(0.25, 0.6),
    });
  }
})();

/* ---------- 星空层（预渲染 + 视差） ---------- */
const starLayers = [];
const twinkles = [];        // 顶层亮星:实时呼吸闪烁(带视差)
// 固定种子伪随机:窗口 resize 重建星空时布局比例不变,星星不会"洗牌"跳动
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function buildStars() {
  starLayers.length = 0;
  twinkles.length = 0;
  const rng = mulberry32(20260902);
  const rr = (a, b) => a + rng() * (b - a);
  const defs = [
    { n: 190, f: 0.030, sMin: 0.4, sMax: 1.0, alpha: 0.5 },
    { n: 120, f: 0.070, sMin: 0.7, sMax: 1.5, alpha: 0.75 },
    { n: 55,  f: 0.130, sMin: 1.1, sMax: 2.1, alpha: 1.0 },
  ];
  for (const d of defs) {
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const g = c.getContext("2d");
    // 银河尘埃带（仅最远层）：沿对角线的星云团块 + 密集星尘
    if (d.f === 0.030) {
      // 深空背景星系:三个细小椭圆雾斑,给背景加纵深
      for (let i = 0; i < 3; i++) {
        const gx = rr(0, W), gy = rr(0, H);
        const gr = rr(16, 30), ga = rr(0.05, 0.11);
        const col = rng() < 0.5 ? "190, 205, 255" : "255, 222, 200";
        g.save(); g.translate(gx, gy); g.rotate(rr(0, Math.PI)); g.scale(1, rr(0.32, 0.55));
        const ggx = g.createRadialGradient(0, 0, 0, 0, 0, gr);
        ggx.addColorStop(0, `rgba(${col}, ${ga})`);
        ggx.addColorStop(0.6, `rgba(${col}, ${ga * 0.45})`);
        ggx.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = ggx;
        g.beginPath(); g.arc(0, 0, gr, 0, TAU); g.fill();
        g.globalAlpha = Math.min(1, ga * 1.8); g.fillStyle = "#fff";
        g.beginPath(); g.arc(0, 0, 1.1, 0, TAU); g.fill();
        g.globalAlpha = 1; g.restore();
      }
      const bandN = 46;
      for (let i = 0; i < bandN; i++) {
        const t = i / bandN + rr(-0.03, 0.03);
        const bx = t * W * 1.2 - W * 0.1;
        const by = H * 0.72 - t * H * 0.5 + rr(-H * 0.07, H * 0.07);
        const br = rr(60, 170);
        const hue = rng() < 0.55 ? "255, 225, 190" : "170, 190, 255";
        const gg = g.createRadialGradient(bx, by, 0, bx, by, br);
        gg.addColorStop(0, `rgba(${hue}, ${rr(0.020, 0.050)})`);
        gg.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = gg;
        g.beginPath(); g.arc(bx, by, br, 0, TAU); g.fill();
      }
      for (let i = 0; i < 260; i++) {
        const t = rng();
        const bx = t * W * 1.2 - W * 0.1;
        const by = H * 0.72 - t * H * 0.5 + rr(-H * 0.09, H * 0.09);
        g.globalAlpha = rr(0.10, 0.42);
        g.fillStyle = "#e8e4ff";
        g.fillRect(bx, by, rr(0.5, 1.1), rr(0.5, 1.1));
      }
      g.globalAlpha = 1;
      // 只淡化银河层的边缘，平铺时保留星点并避免星云亮度在接缝处突变。
      g.globalCompositeOperation = "destination-in";
      for (const [x, y] of [[W, 0], [0, H]]) {
        const edge = g.createLinearGradient(0, 0, x, y);
        edge.addColorStop(0, "transparent");
        edge.addColorStop(.08, "#fff");
        edge.addColorStop(.92, "#fff");
        edge.addColorStop(1, "transparent");
        g.fillStyle = edge;
        g.fillRect(0, 0, W, H);
      }
      g.globalCompositeOperation = "source-over";
    }
    for (let i = 0; i < d.n; i++) {
      const x = rr(0, W), y = rr(0, H), s = rr(d.sMin, d.sMax);
      const hue = pickStarColor(rng);
      g.globalAlpha = d.alpha * rr(0.4, 1);
      g.fillStyle = hue;
      g.beginPath(); g.arc(x, y, s, 0, TAU); g.fill();
      if (s > 1.6) { g.globalAlpha *= 0.25; g.beginPath(); g.arc(x, y, s * 2.4, 0, TAU); g.fill(); }
    }
    // 顶层星再挑 34 颗做实时闪烁(位置/相位同种子,resize 稳定)
    if (d.f === 0.130) {
      for (let i = 0; i < 34; i++) {
        twinkles.push({ x: rr(0, W), y: rr(0, H), r: rr(0.8, 1.5), a: rr(0.5, 0.95), ph: rr(0, TAU), spd: rr(0.8, 2.2) });
      }
    }
    starLayers.push({ canvas: c, f: d.f });
  }
}
function pickStarColor(rng) {
  const t = rng();
  return t < 0.62 ? "#cdd8ff" : t < 0.85 ? "#ffffff" : t < 0.95 ? "#ffe3c4" : "#ffc4d4";
}

/* ---------- 偶发流星 & 电影感暗角 ---------- */
const meteor = { active: false, x: 0, y: 0, vx: 0, vy: 0, t: 0, life: 1, len: 120, next: rand(4, 9) };
function spawnMeteor(animT) {
  const sp = rand(700, 1100);
  const ang = rand(0.5, 0.9);                        // 向下的斜向轨迹
  const dir = Math.random() < 0.5 ? 1 : -1;
  meteor.active = true; meteor.t = 0;
  meteor.life = rand(0.8, 1.3); meteor.len = rand(90, 170);
  meteor.x = rand(W * 0.15, W * 0.85); meteor.y = rand(-30, H * 0.22);
  meteor.vx = Math.cos(ang) * sp * dir;
  meteor.vy = Math.sin(ang) * sp;
  meteor.next = animT + rand(7, 18);
}
let vignette = null;                                  // 暗角(按尺寸预渲染,每帧一次 drawImage)
function buildVignette() {
  vignette = document.createElement("canvas");
  vignette.width = W; vignette.height = H;
  const g = vignette.getContext("2d");
  const rg = g.createRadialGradient(CX, CY, Math.min(W, H) * 0.42, CX, CY, Math.hypot(CX, CY) * 1.02);
  rg.addColorStop(0, "rgba(2,3,10,0)");
  rg.addColorStop(1, "rgba(2,3,10,0.42)");
  g.fillStyle = rg; g.fillRect(0, 0, W, H);
}

/* ---------- 尺寸 ---------- */
function resize() {
  const DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = Math.max(1, window.innerWidth); H = Math.max(1, window.innerHeight);
  CX = W / 2; CY = H / 2;
  canvas.width = Math.max(1, Math.floor(W * DPR));
  canvas.height = Math.max(1, Math.floor(H * DPR));
  canvas.style.width = W + "px"; canvas.style.height = H + "px";
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  buildStars();
  buildVignette();
}
function render({ sim, camera:cam, settings:CFG, focus:focusBody, hover:hb, reducedMotion, warpAmount }) {
  const tiltCur = cam.tilt, animT = reducedMotion ? 0 : sim.animationTime;
  const bodyPos = body => sim.point(body);
  const onScreen = (x, y, radius) =>
    x + radius >= cam.x - cam.cx / cam.zoom && x - radius <= cam.x + (W - cam.cx) / cam.zoom &&
    y + radius >= cam.y - cam.cy / cam.zoom && y - radius <= cam.y + (H - cam.cy) / cam.zoom;
  ctx.clearRect(0, 0, W, H);

  /* --- 星空视差 --- */
  for (const L of starLayers) {
    const ox = mod(-cam.x * cam.zoom * L.f, W);
    const oy = mod(-cam.y * cam.zoom * L.f, H);
    ctx.drawImage(L.canvas, ox, oy);
    ctx.drawImage(L.canvas, ox - W, oy);
    ctx.drawImage(L.canvas, ox, oy - H);
    ctx.drawImage(L.canvas, ox - W, oy - H);
  }

  /* --- 闪烁星（顶层视差 + animT 呼吸;暂停冻结） --- */
  if (twinkles.length) {
    const f = 0.13;
    const ox = ((-cam.x * cam.zoom * f) % W + W) % W;
    const oy = ((-cam.y * cam.zoom * f) % H + H) % H;
    const amp = reducedMotion ? 0 : 0.45;
    ctx.fillStyle = "#ffffff";
    for (const t of twinkles) {
      const sx = ((t.x + ox) % W + W) % W;
      const sy = ((t.y + oy) % H + H) % H;
      ctx.globalAlpha = t.a * (1 - amp + amp * (0.5 + 0.5 * Math.sin(animT * t.spd + t.ph)));
      ctx.beginPath(); ctx.arc(sx, sy, t.r, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /* --- 偶发流星:白亮头部 + 渐隐尾迹 --- */
  if (meteor.active) {
    const a = Math.sin(Math.PI * clamp(meteor.t / meteor.life, 0, 1)) * 0.9;
    const sp = Math.hypot(meteor.vx, meteor.vy);
    const dx = meteor.vx / sp, dy = meteor.vy / sp;
    const x1 = meteor.x - dx * meteor.len, y1 = meteor.y - dy * meteor.len;
    const lg = ctx.createLinearGradient(meteor.x, meteor.y, x1, y1);
    lg.addColorStop(0, `rgba(255,255,255,${a})`);
    lg.addColorStop(0.3, `rgba(190,215,255,${a * 0.5})`);
    lg.addColorStop(1, "rgba(150,180,255,0)");
    ctx.strokeStyle = lg; ctx.lineWidth = 1.6; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(meteor.x, meteor.y); ctx.lineTo(x1, y1); ctx.stroke();
    ctx.lineCap = "butt";
    ctx.fillStyle = `rgba(255,255,255,${a})`;
    ctx.beginPath(); ctx.arc(meteor.x, meteor.y, 1.7, 0, TAU); ctx.fill();
  }

  /* --- 世界坐标 --- */
  ctx.save();
  ctx.translate(cam.cx, cam.cy);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.x, -cam.y);

  if (CFG.orbits) {
    if (tiltCur !== orbitTilt) {
      orbitTilt = tiltCur;
      orbitPaths.clear();
      for (const b of BODIES) {
        const path = new Path2D();
        path.ellipse(0, 0, b.r, b.r * tiltCur, 0, 0, TAU);
        orbitPaths.set(b, path);
      }
      const path = new Path2D();
      for (const [i, point] of cometOrbit.entries()) {
        if (i === 0) path.moveTo(point.x, point.y * tiltCur);
        else path.lineTo(point.x, point.y * tiltCur);
      }
      path.closePath();
      orbitPaths.set(comet, path);
    }
    for (const [body, path] of orbitPaths) {
      const highlight = hb === body || focusBody === body;
      ctx.lineWidth = (highlight ? 1.5 : 1) / cam.zoom;
      ctx.strokeStyle = body === comet
        ? (highlight ? "rgba(140,220,250,.38)" : "rgba(120,200,235,.14)")
        : (highlight ? "rgba(255,214,150,.4)" : "rgba(150,170,230,.16)");
      ctx.stroke(path);
    }
    for (const moon of moons) {
      const center = bodyPos(moon.parent);
      if (!onScreen(center.x, center.y * tiltCur, moon.r)) continue;
      if (cam.zoom < 1.5 && hb !== moon && focusBody !== moon && focusBody !== moon.parent) continue;
      ctx.strokeStyle = hb === moon || focusBody === moon ? "rgba(255,214,150,.45)" : "rgba(150,170,230,.20)";
      ctx.lineWidth = 1 / cam.zoom;
      ctx.beginPath();
      ctx.ellipse(center.x, center.y * tiltCur, moon.r, moon.r * tiltCur, 0, 0, TAU);
      ctx.stroke();
    }
  }

  /* --- 太阳风：从太阳径向吹出的微粒 --- */
  ctx.fillStyle = "rgb(255, 205, 130)";
  for (const p of solarWind) {
    const fade = clamp(1 - p.r / 500, 0, 1);
    ctx.globalAlpha = p.a * fade;
    const x = Math.cos(p.ang) * p.r, y = Math.sin(p.ang) * p.r * tiltCur;
    if (onScreen(x, y, p.size)) ctx.fillRect(x - p.size / 2, y - p.size / 2, p.size, p.size);
  }
  ctx.globalAlpha = 1;

  /* --- 小行星带 / 柯伊伯带（zoom 大时淡出，避免遮挡行星特写） --- */
  const particleScale = clamp(Math.pow(1 / cam.zoom, 0.6), 0.45, 1.1);
  const astFade = clamp(1.25 / cam.zoom, 0.22, 1);
  ctx.fillStyle = "rgb(200, 194, 182)";
  for (const a of asteroids) {
    const angle = a.phase + a.spd * sim.years;
    const x = Math.cos(angle) * a.a, y = Math.sin(angle) * a.a * tiltCur;
    if (!onScreen(x, y, a.size)) continue;
    ctx.globalAlpha = a.tone * 0.62 * astFade;
    const s = a.size * particleScale;
    ctx.fillRect(x - s / 2, y - s / 2, s, s);
  }
  const kFade = clamp(1.6 / cam.zoom, 0.1, 1);
  ctx.fillStyle = "rgb(170, 178, 200)";
  for (const a of kuiper) {
    const angle = a.phase + a.spd * sim.years;
    const x = Math.cos(angle) * a.a, y = Math.sin(angle) * a.a * tiltCur;
    if (!onScreen(x, y, a.size)) continue;
    ctx.globalAlpha = a.tone * 0.5 * kFade;
    const s = a.size * particleScale;
    ctx.fillRect(x - s / 2, y - s / 2, s, s);
  }
  ctx.globalAlpha = 1;

  /* --- 彗尾粒子(颜色在发射时定好,渲染零拼接;蓝=离子尾 暖=尘埃尾) --- */
  for (const p of cometParts) {
    if (!onScreen(p.x, p.y * tiltCur, p.size)) continue;
    ctx.globalAlpha = p.life * 0.7;
    ctx.fillStyle = p.col;
    ctx.beginPath(); ctx.arc(p.x, p.y * tiltCur, p.size * 0.6, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;

  if (CFG.orbits && sim.moving && !reducedMotion) {
    for (const b of BODIES) {
      const p = bodyPos(b);
      if (!onScreen(p.x, p.y * tiltCur, b.r * 0.3)) continue;
      const angle = orbitalAngle(b, sim.time);
      const length = clamp(0.45 * sim.speed, 0.06, 0.65);
      const count = 12;
      let prev = p;
      for (let i = 1; i <= count; i++) {
        const point = orbitPoint(b, angle - length * i / count);
        ctx.strokeStyle = `rgba(170,195,255,${(1 - i / count) * 0.16})`;
        ctx.lineWidth = b.size * 0.18 * (1 - 0.6 * i / count);
        ctx.beginPath();
        ctx.moveTo(prev.x, prev.y * tiltCur);
        ctx.lineTo(point.x, point.y * tiltCur);
        ctx.stroke();
        prev = point;
      }
    }
  }

  const drawList = bodies.map(body => ({ body, point:bodyPos(body) }));
  drawList.sort((a, b) => a.point.y - b.point.y);
  for (const { body, point } of drawList) {
    const x = point.x, y = point.y * tiltCur;
    const margin = body === sun ? sun.size * 10 : body === comet ? 8 : body.size * 2.5;
    if (!onScreen(x, y, margin)) continue;
    if (body === sun) drawSun(animT, cam.zoom);
    else if (body === comet) drawComet(x, y);
    else drawPlanet(body, x, y, animT, sim.years);
  }

  ctx.restore();

  /* --- 屏幕空间：标签 --- */
  if (CFG.labels) {
    ctx.font = "11px 'Segoe UI', 'Microsoft YaHei', sans-serif";
    ctx.textAlign = "center";
    // 标签防重叠：视角拉远时内行星标签会挤成一团——按屏幕间距去重,当前目标/悬停对象优先显示
    const prio = [focusBody, hb].filter(Boolean);
    const nearbyMoons = moons.filter(moon => moon.parent === focusBody || moon.parent === focusBody?.parent);
    const labeled = [...new Set([...prio, ...BODIES, comet, ...nearbyMoons])];
    const placed = [];
    const closeup = cam.zoom > 2.2;          // 特写模式:非焦点/悬停标签让位,画面干净
    for (const b of labeled) {
      const p = bodyPos(b);
      const s = cam.toScreen(p);
      if (s.x < -40 || s.x > W + 40 || s.y < -20 || s.y > H + 20) continue;
      if (closeup && !prio.includes(b) && !nearbyMoons.includes(b)) continue;
      const ly = s.y - Math.max(b.size * cam.zoom, 8) - 9;
      if (!prio.includes(b) && placed.some(q => Math.abs(q[0] - s.x) < 30 && Math.abs(q[1] - ly) < 12)) continue;
      placed.push([s.x, ly]);
      // 深色描边垫底,亮星空上仍清晰可读
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(8, 10, 24, .75)";
      ctx.strokeText(b.name, s.x, ly);
      ctx.fillStyle = hb === b ? "rgba(255, 225, 160, .95)" : b === focusBody ? "rgba(255, 225, 160, .6)" : "rgba(190, 205, 245, .55)";
      ctx.fillText(b.name, s.x, ly);
    }
  }

  /* --- 悬停光环 --- */
  if (hb) {
    const s = cam.toScreen(bodyPos(hb));
    const rr = Math.max((hb.size || sun.size) * cam.zoom, 9) + 9;
    ctx.strokeStyle = "rgba(255, 220, 150, 0.75)";
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 5]);
    ctx.beginPath(); ctx.arc(s.x, s.y, rr, 0, TAU); ctx.stroke();
    ctx.setLineDash([]);
  }

  /* --- 特效：目标锁定环 / 彗星近日点闪光 --- */
  for (const e of fx) {
    if (e.type === "lock") {
      const s = cam.toScreen(bodyPos(e.body));
      const R = Math.max((e.body.size || 8) * cam.zoom, 10) + 14;
      const ease = 1 - Math.pow(1 - e.t, 3);
      for (const [mul, lw, al] of [[1.9, 1.6, 0.85], [1.42, 1.0, 0.5]]) {
        ctx.globalAlpha = (1 - e.t) * al;
        ctx.strokeStyle = "#ffd68c";
        ctx.lineWidth = lw;
        ctx.beginPath(); ctx.arc(s.x, s.y, R * lerp(mul, 1.05, ease), 0, TAU); ctx.stroke();
      }
      // 旋转收拢的四角括号
      ctx.globalAlpha = (1 - e.t) * 0.9;
      ctx.strokeStyle = "#ffe3a3";
      ctx.lineWidth = 1.8;
      const br = R * 1.3, bl = R * 0.34;
      for (let q = 0; q < 4; q++) {
        const a2 = q * Math.PI / 2 + Math.PI / 4 + ease * 1.3;
        const cx2 = s.x + Math.cos(a2) * br, cy2 = s.y + Math.sin(a2) * br;
        const dx = Math.cos(a2 + Math.PI / 2), dy = Math.sin(a2 + Math.PI / 2);
        ctx.beginPath();
        ctx.moveTo(cx2 - dx * bl, cy2 - dy * bl);
        ctx.lineTo(cx2 + dx * bl, cy2 + dy * bl);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } else if (e.type === "flash") {
      const s = cam.toScreen(bodyPos(comet));
      const ease = 1 - Math.pow(1 - e.t, 2);
      const rr = 16 + ease * 46 * cam.zoom;
      ctx.globalAlpha = (1 - e.t) * 0.8;
      ctx.strokeStyle = "#bef0ff";
      ctx.lineWidth = 2.2 * (1 - e.t) + 0.4;
      ctx.beginPath(); ctx.arc(s.x, s.y, rr, 0, TAU); ctx.stroke();
      ctx.globalAlpha = (1 - e.t) * 0.3;
      ctx.fillStyle = "#bef0ff";
      ctx.beginPath(); ctx.arc(s.x, s.y, rr * 0.45, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  /* --- warp 速度线：镜头长距离飞行时边缘光流 --- */
  if (warpAmount > 0.02) {
    const base = Math.min(W, H);
    ctx.lineCap = "round";
    for (const st of streaks) {
      const r0 = st.r0 * base, r1 = r0 + st.len * base * (0.5 + warpAmount * 1.8);
      ctx.globalAlpha = warpAmount * 0.75 * (0.4 + 0.6 * Math.random());
      ctx.strokeStyle = "rgba(205, 224, 255, 1)";
      ctx.lineWidth = st.w;
      ctx.beginPath();
      ctx.moveTo(cam.cx + Math.cos(st.ang) * r0, cam.cy + Math.sin(st.ang) * r0);
      ctx.lineTo(cam.cx + Math.cos(st.ang) * r1, cam.cy + Math.sin(st.ang) * r1);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.lineCap = "butt";
  }

  /* --- 电影感暗角(预渲染,收拢视线) --- */
  if (vignette) ctx.drawImage(vignette, 0, 0);
}

function update(dt, sim, reducedMotion) {
  const moving = sim.moving;
  const c = sim.point(comet);
  const near = clamp(1 - (Math.hypot(c.x, c.y) - 130) / 300, 0, 1);
  if (moving) {
    for (const p of solarWind) {
      p.r += p.spd * dt * sim.speed * 0.55;
      if (p.r > 486) { p.r = rand(38, 60); p.ang = rand(0, TAU); }
    }
    if (!reducedMotion) {
      emission += near * 180 * dt;
      while (emission >= 1) {
        emission--;
        const angle = Math.atan2(c.y, c.x) + rand(-0.3, 0.3);
        const warm = Math.random() < 0.28;
        const speed = rand(18, 58) * (0.4 + near) * (warm ? 0.7 : 1);
        cometParts.push({
          x:c.x, y:c.y, vx:Math.cos(angle) * speed, vy:Math.sin(angle) * speed,
          life:1, decay:warm ? rand(.26,.5) : rand(.38,.85),
          size:warm ? rand(1.2,2.6) : rand(0.8,2.2),
          col:warm ? "hsl(35 80% 70%)" : "hsl(197 90% 74%)",
        });
      }
      for (let i = cometParts.length - 1; i >= 0; i--) {
        const p = cometParts[i];
        const advance = dt * Math.min(sim.speed, 3);
        p.x += p.vx * advance;
        p.y += p.vy * advance;
        p.life -= p.decay * dt;
        if (p.life <= 0) cometParts.splice(i, 1);
      }
      if (cometParts.length > 600) cometParts.splice(0, cometParts.length - 600);
      if (!meteor.active && sim.animationTime >= meteor.next) spawnMeteor(sim.animationTime);
      if (meteor.active) {
        meteor.x += meteor.vx * dt;
        meteor.y += meteor.vy * dt;
        meteor.t += dt;
        if (meteor.t >= meteor.life || meteor.x < -180 || meteor.x > W + 180 || meteor.y > H + 180) meteor.active = false;
      }
    }
  }

  if (reducedMotion) {
    fx.length = 0;
    cometParts.length = 0;
    meteor.active = false;
  }
  for (let i = fx.length - 1; i >= 0; i--) {
    fx[i].t += dt / (fx[i].type === "flash" ? 1.4 : 0.75);
    if (fx[i].t >= 1) fx.splice(i, 1);
  }
}

return {
  get width() { return W; },
  get height() { return H; },
  get animating() { return fx.length > 0; },
  resize, render, update,
  lock(body) { fx.push({ type:"lock", body, t:0 }); },
  flash() { fx.push({ type:"flash", t:0 }); },
  seek() {
    cometParts.length = 0;
    emission = 0;
    for (let i = fx.length - 1; i >= 0; i--) if (fx[i].type === "flash") fx.splice(i, 1);
  },
};
}

Solaris.createRenderer = createRenderer;
})();

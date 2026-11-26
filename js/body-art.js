(() => {
"use strict";

const { TAU, clamp, rand, catalog } = Solaris;
const { sun } = catalog;

function createBodyArt(ctx) {
/* ---------- 耀斑（日珥） ---------- */
const flares = [];
(function initFlares() {
  for (let i = 0; i < 5; i++) {
    flares.push({
      baseAng: rand(0, TAU),
      spread: rand(0.5, 0.9),
      speed: rand(0.25, 0.5),
      phase: rand(0, 1),
      h: rand(0.5, 1.1),          // 喷发高度（太阳半径倍数）
      hue: rand(15, 45),
    });
  }
})();

/* ---------- 行星绘制 ---------- */
function drawPlanet(b, x, y, animT, simYears) {
  const R = b.size;
  // 指向太阳：x/y 均为投影空间坐标（太阳在原点），直接取反即可；
  // 旧写法对 x 再乘 tiltCur 属双重压缩，2.5D 下明暗分界会偏向水平
  const sunDir = Math.atan2(-y, -x);
  const off = R * 0.45;
  const gx = x + Math.cos(sunDir) * off, gy = y + Math.sin(sunDir) * off;

  // 大气辉光
  if (b.glow) {
    const gg = ctx.createRadialGradient(x, y, R * 0.6, x, y, R * 2.1);
    gg.addColorStop(0, b.glow);
    gg.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = gg;
    ctx.beginPath(); ctx.arc(x, y, R * 2.1, 0, TAU); ctx.fill();
  }

  // 环（后半：远端）
  if (b.ring) drawRing(b, x, y, true);

  // 本体：受光面渐变
  const g = ctx.createRadialGradient(gx, gy, R * 0.1, x, y, R * 1.35);
  g.addColorStop(0, lighten(b.base, 0.35));
  g.addColorStop(0.55, b.base);
  g.addColorStop(1, b.dark);
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.fill();

  // 木星条纹：各自独立相位的缓慢摆动（animT：暂停冻结、不随速度倍增）
  if (b.bands) {
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.clip();
    ctx.globalAlpha = 0.30;
    const bands = [-0.55, -0.2, 0.15, 0.5];
    bands.forEach((t, i) => {
      const f = Math.sin(animT * 0.4 + i * 1.7) * R * 0.05;
      ctx.fillStyle = "#a06a3e";
      ctx.fillRect(x - R, y + t * R + f - R * 0.07, R * 2, R * 0.14);
    });
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // 表面纹理斑块：随自转流动（simT 驱动：暂停即冻结,加速时同步变快）,双份绘制覆盖接缝
  // 大红斑已并入木星 marks,同样随自转绕行
  if (b.marks) drawSpots(b.marks, x, y, R, simYears, 1.76 * (b.id === "venus" ? -0.4 : 1));
  // 地球云层：白色斑块,比地表流转略快
  if (b.clouds) drawSpots(b.clouds, x, y, R, simYears, 2.1);

  // 极冠（地球 / 火星）
  if (b.cap) {
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.clip();
    ctx.fillStyle = "#eef4ff";
    ctx.globalAlpha = 0.75;
    ctx.beginPath(); ctx.ellipse(x, y - R * 0.86, R * 0.62, R * 0.3, 0, 0, TAU); ctx.fill();
    ctx.globalAlpha = 0.55;
    ctx.beginPath(); ctx.ellipse(x, y + R * 0.88, R * 0.5, R * 0.24, 0, 0, TAU); ctx.fill();
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // 地球夜面城市灯光:暗半球微光点,轻微闪烁(animT,暂停冻结)
  if (b.city) {
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.clip();
    const dcx = x - Math.cos(sunDir) * R * 0.5, dcy = y - Math.sin(sunDir) * R * 0.5;
    ctx.fillStyle = "#ffd9a0";
    const CITY = [[0, 0, .9], [.34, -.22, .6], [-.28, .3, .7], [.16, .38, .5], [-.36, -.16, .55], [.42, .16, .5], [-.1, -.42, .6], [.26, -.34, .45]];
    CITY.forEach(([ux, uy, us], i) => {
      ctx.globalAlpha = 0.72 * (0.8 + 0.2 * Math.sin(animT * 3 + i * 1.3));
      ctx.beginPath();
      ctx.arc(dcx + ux * R * 0.5, dcy + uy * R * 0.5, us * R * 0.16, 0, TAU);
      ctx.fill();
    });
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // 边缘细光 + 受光侧大气边缘光（rim light,增强球体感）
  ctx.strokeStyle = "rgba(255,255,255,0.10)";
  ctx.lineWidth = 0.8;
  ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.stroke();
  ctx.strokeStyle = "rgba(255,255,255,0.13)";
  ctx.lineWidth = R * 0.07;
  ctx.beginPath(); ctx.arc(x, y, R * 0.96, sunDir - 1.15, sunDir + 1.15); ctx.stroke();

  // 环（前半）
  if (b.ring) drawRing(b, x, y, false);

}

function drawComet(x, y) {
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, 8);
  gradient.addColorStop(0, "rgba(220,250,255,.95)");
  gradient.addColorStop(0.4, "rgba(150,225,250,.55)");
  gradient.addColorStop(1, "rgba(150,225,250,0)");
  ctx.fillStyle = gradient;
  ctx.beginPath(); ctx.arc(x, y, 8, 0, TAU); ctx.fill();
  ctx.fillStyle = "#eafcff";
  ctx.beginPath(); ctx.arc(x, y, 1.6, 0, TAU); ctx.fill();
}

/* 表面斑块通用绘制：rotRate 单位 rad/模拟年（simT 驱动,暂停冻结、随速度同步） */
function drawSpots(spots, x, y, R, simYears, rotRate) {
  const rot = simYears * rotRate;
  ctx.save();
  ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.clip();
  for (const m of spots) {
    let u = (m[0] + rot / TAU) % 1; if (u < 0) u += 1;
    for (const du of [0, -1]) {
      const mx = x - R + (u + du) * 2 * R;
      ctx.globalAlpha = m[5];
      ctx.fillStyle = m[4];
      ctx.beginPath();
      ctx.ellipse(mx, y + m[1] * R, m[2] * R, m[3] * R, 0, 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}

function drawRing(b, x, y, backHalf) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(b.ring && b.ring.rot !== undefined ? b.ring.rot : -0.45);
  const R = b.size;
  const rings = b.ring && b.ring.thin
    ? [{ rx: R * 1.7, ry: R * 0.5, w: R * 0.12, c: "rgba(180, 235, 230, 0.30)" }]
    : [
        { rx: R * 1.45, ry: R * 0.44, w: R * 0.34, c: "rgba(230, 205, 155, 0.55)" },
        { rx: R * 1.85, ry: R * 0.56, w: R * 0.22, c: "rgba(205, 180, 130, 0.38)" },
        { rx: R * 2.12, ry: R * 0.64, w: R * 0.10, c: "rgba(225, 205, 165, 0.26)" },
      ];
  for (const r of rings) {
    ctx.strokeStyle = r.c;
    ctx.lineWidth = r.w;
    ctx.beginPath();
    ctx.ellipse(0, 0, r.rx, r.ry, 0, backHalf ? Math.PI : 0, backHalf ? TAU : Math.PI);
    ctx.stroke();
  }
  if (backHalf) {
    // 行星投在远侧环上的阴影（近似：远半环整体压暗,与受光方向大致相反,立体感）
    for (const r of rings) {
      ctx.strokeStyle = "rgba(8, 10, 22, 0.42)";
      ctx.lineWidth = r.w;
      ctx.beginPath();
      ctx.ellipse(0, 0, r.rx, r.ry, 0, Math.PI, TAU);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function lighten(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp(((n >> 16) & 255) + 255 * amt, 0, 255) | 0;
  const g = clamp(((n >> 8) & 255) + 255 * amt, 0, 255) | 0;
  const b = clamp((n & 255) + 255 * amt, 0, 255) | 0;
  return `rgb(${r},${g},${b})`;
}

/* ---------- 太阳绘制（呼吸/耀斑用 animT：暂停冻结,不随速度倍增） ---------- */
function drawSun(animT, zoom) {
  const pulse = 1 + Math.sin(animT * 1.1) * 0.045 + Math.sin(animT * 3.1) * 0.02;
  const R = sun.size;

  // 外层日冕（多层）
  for (const [mul, a] of [[9.5, 0.055], [6.2, 0.09], [3.6, 0.16]]) {
    const cr = R * mul * pulse;
    const g = ctx.createRadialGradient(0, 0, R * 0.5, 0, 0, cr);
    g.addColorStop(0, `rgba(255, 190, 100, ${a})`);
    g.addColorStop(0.55, `rgba(255, 140, 60, ${a * 0.45})`);
    g.addColorStop(1, "rgba(255, 120, 40, 0)");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, cr, 0, TAU); ctx.fill();
  }

  // 耀斑日珥：从表面鼓起的抛物弧，随相位循环生灭（zoom 大时收敛，避免成"线圈"）
  const flareFade = clamp(1.6 / zoom, 0.25, 1);
  const flareLW = 0.8 * clamp(zoom, 0.75, 1.6);
  for (const f of flares) {
    const prog = (animT * 0.0072 * f.speed + f.phase) % 1;        // 0→1 循环
    const alpha = Math.sin(prog * Math.PI) * 0.30 * flareFade;
    const a0 = f.baseAng + Math.sin(animT * 0.2 + f.phase * 9) * 0.15;
    ctx.strokeStyle = `hsla(${f.hue}, 100%, 66%, ${alpha})`;
    ctx.lineWidth = flareLW;
    ctx.beginPath();
    const segN = 16;
    const spread = f.spread * 0.6 * (0.5 + 0.5 * flareFade);
    const hMax = R * (1.05 + f.h * 0.42 * Math.sin(prog * Math.PI));
    for (let i = 0; i <= segN; i++) {
      const t = i / segN;
      const ang = a0 - spread / 2 + spread * t;
      const h = R * 1.02 + (hMax - R) * Math.sin(t * Math.PI);     // 表面鼓起的弓形
      const px = Math.cos(ang) * h, py = Math.sin(ang) * h;
      i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
    }
    ctx.stroke();
  }

  // 本体
  const g2 = ctx.createRadialGradient(-R * 0.2, -R * 0.2, R * 0.1, 0, 0, R * 1.05);
  g2.addColorStop(0, "#fff8e8");
  g2.addColorStop(0.5, "#ffdd8f");
  g2.addColorStop(0.92, "#ff9c46");
  g2.addColorStop(1, "rgba(255, 130, 50, 0.6)");
  ctx.fillStyle = g2;
  ctx.beginPath(); ctx.arc(0, 0, R * pulse, 0, TAU); ctx.fill();
}

return { drawPlanet, drawSun, drawComet };
}

Solaris.createBodyArt = createBodyArt;
})();

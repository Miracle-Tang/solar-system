import { TAU } from '../../core/math.js';

function emitDashOrBoost(isBoost, x, y, z, payload, { spawnParticle, spawnRing }) {
  spawnRing(x, y, z, isBoost ? 0xffd288 : 0x6ce5ff, 1.0, 9.5, 0.38, 0.82);
  const angle = payload.angle ?? 0;
  const bx = -Math.cos(angle);
  const bz = -Math.sin(angle);
  for (let i = 0; i < 24; i++) {
    const spread = (Math.random() - 0.5) * 0.9;
    const ca = Math.cos(spread);
    const sa = Math.sin(spread);
    const dx = bx * ca - bz * sa;
    const dz = bx * sa + bz * ca;
    const spd = 14 + Math.random() * 18;
    spawnParticle(
      x, y, z,
      dx * spd, (Math.random() - 0.5) * 3.5, dz * spd,
      isBoost ? 1.0 : 0.48, isBoost ? 0.86 : 0.94, isBoost ? 0.48 : 1.0,
      2.8, 0.42 + Math.random() * 0.2, 2.5
    );
  }
}

/**
 * Registry of pooled VFX burst/ring/shake emitters keyed by event name.
 */
export const VFX_EMITTERS = {
  scan(x, y, z, payload, { spawnParticle, spawnRing }) {
    const radius = payload.radius || 15;
    spawnRing(x, y, z, 0x6ce5ff, 1.4, radius, 0.65, 0.92);
    spawnRing(x, y, z, 0xffd288, 0.8, radius * 0.72, 0.52, 0.55);
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * TAU;
      const spd = 12 + Math.random() * 8;
      spawnParticle(
        x + Math.cos(a) * 1.5, y + 0.1, z + Math.sin(a) * 1.5,
        Math.cos(a) * spd, (Math.random() - 0.5) * 2, Math.sin(a) * spd,
        0.45, 0.92, 1.0, 2.1, 0.55, 2.2
      );
    }
  },
  pickup(x, y, z, _payload, { spawnParticle }) {
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * TAU;
      const spd = 4 + Math.random() * 11;
      const isGold = i % 2 === 0;
      spawnParticle(
        x, y + 0.2, z,
        Math.cos(a) * spd, (Math.random() - 0.3) * 6, Math.sin(a) * spd,
        isGold ? 1.0 : 0.45, isGold ? 0.84 : 0.92, isGold ? 0.45 : 1.0,
        2.4, 0.48 + Math.random() * 0.25, 3.0
      );
    }
  },
  damage(x, y, z, _payload, { spawnParticle, spawnRing, triggerShake }) {
    triggerShake(1.0);
    spawnRing(x, y, z, 0xff6b5c, 1.2, 8.5, 0.42, 0.88);
    for (let i = 0; i < 32; i++) {
      const a = Math.random() * TAU;
      const spd = 8 + Math.random() * 20;
      spawnParticle(
        x, y, z,
        Math.cos(a) * spd, (Math.random() - 0.5) * 10, Math.sin(a) * spd,
        1.0, 0.42 + Math.random() * 0.32, 0.22,
        2.6, 0.45 + Math.random() * 0.35, 2.4
      );
    }
  },
  dash(x, y, z, payload, tools) {
    emitDashOrBoost(false, x, y, z, payload, tools);
  },
  boost(x, y, z, payload, tools) {
    emitDashOrBoost(true, x, y, z, payload, tools);
  },
  phase_complete(x, y, z, _payload, { spawnParticle, spawnRing, triggerShake }) {
    triggerShake(0.45);
    spawnRing(x, y, z, 0xffd288, 1.5, 24, 0.88, 0.95);
    spawnRing(x, y, z, 0x6ce5ff, 1.0, 17, 0.72, 0.72);
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * TAU;
      const spd = 10 + Math.random() * 16;
      spawnParticle(
        x, y + 0.3, z,
        Math.cos(a) * spd, (Math.random() - 0.3) * 8, Math.sin(a) * spd,
        1.0, 0.85, 0.46, 2.8, 0.75 + Math.random() * 0.35, 1.8
      );
    }
  },
  probe_found(x, y, z, _payload, { spawnParticle, spawnRing }) {
    spawnRing(x, y, z, 0xc49bff, 1.2, 18, 0.85, 0.95);
    spawnRing(x, y, z, 0xffd288, 0.8, 13, 0.7, 0.85);
    for (let i = 0; i < 42; i++) {
      const a = Math.random() * TAU;
      const spd = 6 + Math.random() * 15;
      const violet = i % 2 === 0;
      spawnParticle(
        x, y + 0.4, z,
        Math.cos(a) * spd, (Math.random() - 0.2) * 9, Math.sin(a) * spd,
        violet ? 0.78 : 1.0, violet ? 0.56 : 0.86, violet ? 1.0 : 0.52,
        2.7, 0.8 + Math.random() * 0.4, 1.6
      );
    }
  },
  shield_regen(x, y, z, _payload, { spawnParticle, spawnRing }) {
    spawnRing(x, y, z, 0x54f0ff, 1.0, 9.5, 0.58, 0.92);
    spawnRing(x, y, z, 0x86efac, 0.7, 6.8, 0.48, 0.65);
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * TAU;
      const spd = 4.5 + Math.random() * 8;
      spawnParticle(
        x + Math.cos(a) * 1.4, y + (Math.random() - 0.4) * 1.2, z + Math.sin(a) * 1.4,
        Math.cos(a) * spd, 1.5 + Math.random() * 3.5, Math.sin(a) * spd,
        0.38, 0.95, 1.0, 2.2, 0.55 + Math.random() * 0.25, 2.0
      );
    }
  },
  slingshot(x, y, z, payload, { spawnParticle, spawnRing, triggerShake }) {
    triggerShake(0.28);
    spawnRing(x, y, z, 0xffd27a, 1.2, 14.5, 0.55, 0.92);
    spawnRing(x, y, z, 0x6ce5ff, 0.8, 10.5, 0.42, 0.6);
    const angle = payload.angle ?? 0;
    const bx = -Math.cos(angle);
    const bz = -Math.sin(angle);
    for (let i = 0; i < 32; i++) {
      const spread = (Math.random() - 0.5) * 0.75;
      const ca = Math.cos(spread);
      const sa = Math.sin(spread);
      const dx = bx * ca - bz * sa;
      const dz = bx * sa + bz * ca;
      const spd = 16 + Math.random() * 20;
      spawnParticle(
        x, y + 0.1, z,
        dx * spd, (Math.random() - 0.5) * 3.5, dz * spd,
        1.0, 0.86, 0.42, 2.7, 0.48 + Math.random() * 0.22, 1.9
      );
    }
  },
  bounce(x, y, z, _payload, { spawnParticle, spawnRing, triggerShake }) {
    triggerShake(0.22);
    spawnRing(x, y, z, 0x7dd3fc, 1.1, 7.2, 0.42, 0.78);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * TAU;
      const spd = 6 + Math.random() * 7;
      spawnParticle(
        x, y + 0.1, z,
        Math.cos(a) * spd, (Math.random() - 0.5) * 2.5, Math.sin(a) * spd,
        0.48, 0.88, 1.0, 2.1, 0.35 + Math.random() * 0.15, 2.6
      );
    }
  },
  dash_deflect(x, y, z, _payload, { spawnParticle, spawnRing, triggerShake }) {
    triggerShake(0.18);
    spawnRing(x, y, z, 0xffd27a, 0.9, 6.2, 0.32, 0.85);
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * TAU;
      const spd = 10 + Math.random() * 14;
      const gold = i % 2 === 0;
      spawnParticle(
        x, y + 0.15, z,
        Math.cos(a) * spd, (Math.random() - 0.5) * 4, Math.sin(a) * spd,
        gold ? 1.0 : 0.45, gold ? 0.84 : 0.95, gold ? 0.42 : 1.0,
        2.3, 0.36 + Math.random() * 0.18, 2.4
      );
    }
  },
  victory(x, y, z, _payload, { spawnParticle, spawnRing, triggerShake }) {
    triggerShake(0.35);
    spawnRing(x, y, z, 0xffd288, 1.6, 34, 1.15, 0.95);
    spawnRing(x, y, z, 0x6ce5ff, 1.2, 26, 0.95, 0.82);
    for (let i = 0; i < 72; i++) {
      const a = Math.random() * TAU;
      const spd = 8 + Math.random() * 24;
      const mode = i % 3;
      spawnParticle(
        x, y + 0.5, z,
        Math.cos(a) * spd, (Math.random() - 0.25) * 12, Math.sin(a) * spd,
        mode === 0 ? 1.0 : mode === 1 ? 0.48 : 0.86,
        mode === 0 ? 0.86 : mode === 1 ? 0.94 : 0.68,
        mode === 0 ? 0.44 : 1.0,
        3.1, 0.95 + Math.random() * 0.55, 1.4
      );
    }
  },
};

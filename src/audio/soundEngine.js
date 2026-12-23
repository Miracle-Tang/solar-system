import { clamp } from '../core/math.js';

const PENTATONIC = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];

const ATMOSPHERE_SPECS = {
  title: {
    lpFreq: 1050,
    specs: [
      [110, 0, 'triangle'],
      [110.55, 0, 'sine'],
      [164.81, -4, 'sine'],
      [220, 4, 'sine'],
    ],
  },
  chapter1: {
    lpFreq: 1280,
    specs: [
      [130.81, 0, 'triangle'],
      [131.3, 0, 'sine'],
      [196.0, -3, 'sine'],
      [261.63, 4, 'sine'],
    ],
  },
  chapter2: {
    lpFreq: 860,
    specs: [
      [82.41, 0, 'triangle'],
      [82.8, 0, 'sine'],
      [123.47, -5, 'sine'],
      [164.81, 5, 'sine'],
    ],
  },
  chapter3: {
    lpFreq: 1480,
    specs: [
      [146.83, 0, 'sine'],
      [220.0, -4, 'sine'],
      [293.66, 3, 'sine'],
      [440.0, 6, 'sine'],
    ],
  },
  observatory: {
    lpFreq: 980,
    specs: [
      [98.0, 0, 'sine'],
      [146.83, -3, 'sine'],
      [196.0, 4, 'sine'],
      [293.66, -2, 'sine'],
    ],
  },
};

export function createSoundEngine() {
  let enabled = true;
  let volume = 0.7;
  let atmosphereMode = 'title';
  let ctx = null;
  let master = null;
  let padNodes = null;
  let thrustNodes = null;
  let noiseBuffer = null;

  function isHidden() {
    return typeof document !== 'undefined' && Boolean(document.hidden);
  }

  function createNoiseBuffer(ac, seconds = 2.0) {
    const len = Math.max(1, Math.floor(ac.sampleRate * seconds));
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      ch[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  function ensureContext() {
    if (!enabled) return null;
    if (typeof window === 'undefined') return null;

    if (ctx) {
      if (ctx.state === 'suspended' && !isHidden()) {
        ctx.resume().catch(() => {});
      }
      return ctx;
    }

    if (isHidden()) return null;

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;

    try {
      ctx = new AudioCtx();
      master = ctx.createGain();
      master.gain.value = volume * 0.55;
      if (typeof ctx.createDynamicsCompressor === 'function') {
        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -14;
        compressor.knee.value = 18;
        compressor.ratio.value = 4;
        compressor.attack.value = 0.005;
        compressor.release.value = 0.12;
        master.connect(compressor);
        compressor.connect(ctx.destination);
      } else {
        master.connect(ctx.destination);
      }
      noiseBuffer = createNoiseBuffer(ctx, 2.0);
      if (ctx.state === 'suspended' && !isHidden()) {
        ctx.resume().catch(() => {});
      }
      startPad();
      ensureThrustChain();
      return ctx;
    } catch {
      ctx = null;
      master = null;
      return null;
    }
  }

  function startPad() {
    if (!ctx || !master || padNodes) return;
    const t = ctx.currentTime;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.068, t + 2.2);

    const preset = ATMOSPHERE_SPECS[atmosphereMode] || ATMOSPHERE_SPECS.title;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = preset.lpFreq;
    lp.Q.value = 0.5;

    const oscs = preset.specs.map(([freq, detune, type]) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      o.detune.value = detune;
      o.connect(lp);
      o.start(t);
      return o;
    });

    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.065;
    const lfoG = ctx.createGain();
    lfoG.gain.value = 0.024;
    lfo.connect(lfoG);
    lfoG.connect(g.gain);
    lfo.start(t);

    lp.connect(g);
    g.connect(master);
    padNodes = { oscs, lfo, g, lp, lfoG };
  }

  function stopPad(immediate = false) {
    if (!ctx || !padNodes) return;
    const nodes = padNodes;
    padNodes = null;
    const t = ctx.currentTime;
    const fadeSec = immediate ? 0.02 : 0.42;
    try {
      nodes.lfoG.gain.cancelScheduledValues(t);
      nodes.lfoG.gain.setValueAtTime(nodes.lfoG.gain.value, t);
      nodes.lfoG.gain.linearRampToValueAtTime(0, t + fadeSec * 0.7);
      nodes.g.gain.cancelScheduledValues(t);
      nodes.g.gain.setValueAtTime(Math.max(0.0001, nodes.g.gain.value), t);
      nodes.g.gain.linearRampToValueAtTime(0.0001, t + fadeSec);
      const stopAt = t + fadeSec + 0.04;
      for (const osc of [...nodes.oscs, nodes.lfo]) {
        osc.stop(stopAt);
      }
      nodes.lfo.onended = () => {
        for (const n of [...nodes.oscs, nodes.lfo, nodes.g, nodes.lp, nodes.lfoG]) {
          try {
            n.disconnect();
          } catch {
            // ignore
          }
        }
      };
    } catch {
      // ignore
    }
  }

  function ensureThrustChain() {
    if (!ctx || !master || !noiseBuffer || thrustNodes) return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    src.loop = true;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 260;
    bp.Q.value = 1.4;

    const g = ctx.createGain();
    g.gain.value = 0.0001;

    src.connect(bp);
    bp.connect(g);
    g.connect(master);
    src.start();
    thrustNodes = { src, bp, g };
  }

  function tone(freqStart, freqEnd, dur, vol, type = 'triangle', delay = 0, pan = 0) {
    if (!ctx || !master || !enabled || ctx.state !== 'running') return;
    const t = ctx.currentTime + delay;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + Math.min(0.018, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freqStart, t);
    if (freqEnd !== freqStart) {
      o.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + dur * 0.9);
    }

    let panner = null;
    o.connect(g);
    if (pan !== 0 && typeof ctx.createStereoPanner === 'function') {
      panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(clamp(pan, -0.8, 0.8), t);
      g.connect(panner);
      panner.connect(master);
    } else {
      g.connect(master);
    }
    o.onended = () => {
      try {
        o.disconnect();
        g.disconnect();
        panner?.disconnect();
      } catch {
        // ignore
      }
    };
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  function setAtmosphere(mode = 'title') {
    const nextMode = ATMOSPHERE_SPECS[mode] ? mode : 'title';
    if (nextMode === atmosphereMode) return;
    atmosphereMode = nextMode;
    if (!ctx || !padNodes) return;
    const preset = ATMOSPHERE_SPECS[atmosphereMode];
    const t = ctx.currentTime;
    padNodes.lp.frequency.setTargetAtTime(preset.lpFreq, t, 0.9);
    padNodes.oscs.forEach((osc, i) => {
      const spec = preset.specs[i] || preset.specs[0];
      osc.type = spec[2] || 'sine';
      osc.frequency.setTargetAtTime(spec[0], t, 1.1);
      osc.detune.setTargetAtTime(spec[1], t, 1.1);
    });
  }

  function activate() {
    if (!enabled) return false;
    const ac = ensureContext();
    if (ac && !padNodes) startPad();
    return Boolean(ac && ac.state === 'running');
  }

  function setEnabled(next) {
    enabled = Boolean(next);
    if (!enabled) {
      setThrust(0);
      stopPad(true);
      if (ctx && ctx.state === 'running') {
        ctx.suspend().catch(() => {});
      }
    } else if (ctx) {
      if (!isHidden()) ctx.resume().catch(() => {});
      if (!padNodes) startPad();
    }
  }

  function setVolume(v) {
    volume = clamp(Number.isFinite(v) ? v : 0.7, 0, 1);
    if (ctx && master) {
      master.gain.setTargetAtTime(volume * 0.55, ctx.currentTime, 0.04);
    }
  }

  function setThrust(level01) {
    if (!ctx || !thrustNodes) return;
    const lvl = enabled && !isHidden() ? clamp(level01 || 0, 0, 1) : 0;
    const t = ctx.currentTime;
    const targetGain = lvl > 0.01 ? 0.015 + lvl * 0.095 : 0.0001;
    const targetFreq = 220 + lvl * 980;
    thrustNodes.g.gain.setTargetAtTime(targetGain, t, 0.06);
    thrustNodes.bp.frequency.setTargetAtTime(targetFreq, t, 0.08);
  }

  function playDash() {
    if (!enabled) return;
    const ac = ensureContext();
    if (!ac || !master || !noiseBuffer || ac.state !== 'running') return;
    const t = ac.currentTime;
    const dur = 0.52;

    const src = ac.createBufferSource();
    src.buffer = noiseBuffer;

    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.2;
    bp.frequency.setValueAtTime(220, t);
    bp.frequency.exponentialRampToValueAtTime(1600, t + 0.2);
    bp.frequency.exponentialRampToValueAtTime(280, t + dur);

    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.18, t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    src.connect(bp);
    bp.connect(g);
    g.connect(master);
    src.onended = () => {
      try {
        src.disconnect();
        bp.disconnect();
        g.disconnect();
      } catch {
        // ignore
      }
    };
    src.start(t);
    src.stop(t + dur + 0.05);

    tone(160, 58, 0.34, 0.14, 'sine', 0);
  }

  function playScan(foundEgg = false) {
    if (!enabled) return;
    const ac = ensureContext();
    if (!ac) return;
    tone(540, 810, 0.24, 0.1, 'triangle', 0);
    tone(1080, 1620, 0.28, 0.045, 'sine', 0.02);
    if (foundEgg) {
      tone(659.25, 987.77, 0.38, 0.11, 'triangle', 0.08);
      tone(1318.51, 1760, 0.52, 0.08, 'sine', 0.16);
      tone(1975.53, 1975.53, 0.55, 0.05, 'sine', 0.24);
    }
  }

  function playPickup(combo = 1) {
    if (!enabled) return;
    const ac = ensureContext();
    if (!ac) return;
    const idx = clamp(Math.floor(combo) - 1, 0, PENTATONIC.length - 1);
    const freq = PENTATONIC[idx];
    tone(freq * 0.96, freq * 1.04, 0.17, 0.095, 'triangle', 0);
    tone(freq * 2, freq * 2.02, 0.18, 0.035, 'sine', 0.015);
  }

  function playPhaseComplete() {
    if (!enabled) return;
    const ac = ensureContext();
    if (!ac) return;
    tone(440, 440, 0.22, 0.09, 'triangle', 0);
    tone(554.37, 554.37, 0.24, 0.09, 'triangle', 0.08);
    tone(659.25, 659.25, 0.32, 0.1, 'triangle', 0.16);
    tone(880, 880, 0.45, 0.075, 'sine', 0.24);
  }

  function playDamage() {
    if (!enabled) return;
    const ac = ensureContext();
    if (!ac || !master || !noiseBuffer || ac.state !== 'running') return;
    tone(150, 46, 0.28, 0.18, 'sawtooth', 0);
    tone(95, 38, 0.3, 0.14, 'triangle', 0.02);

    const t = ac.currentTime;
    const src = ac.createBufferSource();
    src.buffer = noiseBuffer;
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(900, t);
    lp.frequency.exponentialRampToValueAtTime(140, t + 0.22);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.16, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    src.connect(lp);
    lp.connect(g);
    g.connect(master);
    src.onended = () => {
      try {
        src.disconnect();
        lp.disconnect();
        g.disconnect();
      } catch {
        // ignore
      }
    };
    src.start(t);
    src.stop(t + 0.25);
  }

  function playVictory() {
    if (!enabled) return;
    const ac = ensureContext();
    if (!ac) return;
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((n, i) => {
      tone(n, n, 0.42, 0.095, 'triangle', i * 0.09);
      tone(n * 2, n * 2, 0.38, 0.03, 'sine', i * 0.09 + 0.02);
    });
  }

  function playFail() {
    if (!enabled) return;
    const ac = ensureContext();
    if (!ac) return;
    const notes = [392, 349.23, 311.13, 261.63];
    notes.forEach((n, i) => {
      tone(n, n * 0.96, 0.34, 0.095, 'triangle', i * 0.12);
    });
  }

  function playClick() {
    if (!enabled) return;
    const ac = ensureContext();
    if (!ac) return;
    tone(620, 860, 0.08, 0.06, 'triangle', 0);
  }

  function playHover() {
    if (!enabled || !ctx || ctx.state !== 'running') return;
    tone(760, 920, 0.036, 0.024, 'sine', 0);
  }

  function playLockTick() {
    if (!enabled) return;
    const ac = ensureContext();
    if (!ac) return;
    tone(1180, 1520, 0.068, 0.048, 'sine', 0);
    tone(1760, 1760, 0.055, 0.022, 'triangle', 0.02);
  }

  function playDockTick(progress01 = 0) {
    if (!enabled) return;
    const ac = ensureContext();
    if (!ac) return;
    const p = clamp(Number.isFinite(progress01) ? progress01 : 0, 0, 1);
    const freq = 420 + p * 360;
    tone(freq, freq * 1.06, 0.095, 0.055, 'triangle', 0);
    tone(freq * 2, freq * 2.04, 0.08, 0.022, 'sine', 0.015);
  }

  function playShieldRegen() {
    if (!enabled) return;
    const ac = ensureContext();
    if (!ac) return;
    tone(659.25, 659.25, 0.2, 0.065, 'sine', 0);
    tone(880, 880, 0.24, 0.065, 'triangle', 0.06);
    tone(1318.51, 1318.51, 0.34, 0.05, 'sine', 0.13);
  }

  function playSlingshot() {
    if (!enabled) return;
    const ac = ensureContext();
    if (!ac || !master || !noiseBuffer || ac.state !== 'running') return;
    tone(320, 740, 0.34, 0.085, 'triangle', 0);
    tone(640, 1280, 0.38, 0.05, 'sine', 0.04);

    const t = ac.currentTime;
    const dur = 0.4;
    const src = ac.createBufferSource();
    src.buffer = noiseBuffer;
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.6;
    bp.frequency.setValueAtTime(320, t);
    bp.frequency.exponentialRampToValueAtTime(1900, t + 0.22);
    bp.frequency.exponentialRampToValueAtTime(520, t + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.11, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(bp);
    bp.connect(g);
    g.connect(master);
    src.onended = () => {
      try {
        src.disconnect();
        bp.disconnect();
        g.disconnect();
      } catch {
        // ignore
      }
    };
    src.start(t);
    src.stop(t + dur + 0.04);
  }

  function playObjectiveComplete() {
    if (!enabled) return;
    const ac = ensureContext();
    if (!ac) return;
    tone(659.25, 659.25, 0.16, 0.065, 'triangle', 0);
    tone(987.77, 987.77, 0.24, 0.06, 'sine', 0.055);
  }

  function playBounce() {
    if (!enabled) return;
    const ac = ensureContext();
    if (!ac) return;
    tone(140, 82, 0.22, 0.085, 'sine', 0);
    tone(210, 290, 0.16, 0.04, 'triangle', 0.02);
  }

  function playDeflect() {
    if (!enabled) return;
    const ac = ensureContext();
    if (!ac) return;
    tone(920, 1480, 0.12, 0.055, 'triangle', 0);
    tone(1840, 1200, 0.14, 0.032, 'sine', 0.02);
  }

  function playDenied() {
    if (!enabled) return;
    const ac = ensureContext();
    if (!ac) return;
    tone(240, 190, 0.09, 0.06, 'triangle', 0);
    tone(200, 160, 0.11, 0.05, 'triangle', 0.08);
  }

  function playWarning() {
    if (!enabled || !ensureContext()) return;
    tone(330, 380, 0.13, 0.055, 'triangle', 0);
    tone(330, 440, 0.17, 0.055, 'triangle', 0.18);
  }

  function playShutter() {
    if (!enabled) return;
    const ac = ensureContext();
    if (!ac) return;
    tone(1480, 740, 0.045, 0.06, 'triangle', 0);
    tone(980, 1720, 0.075, 0.04, 'sine', 0.045);
  }

  function playThermalWarn() {
    if (!enabled || !ensureContext()) return;
    tone(520, 410, 0.12, 0.05, 'sawtooth', 0);
    tone(660, 520, 0.14, 0.04, 'triangle', 0.12);
  }

  function playDockComplete() {
    if (!enabled || !ensureContext()) return;
    tone(523.25, 523.25, 0.16, 0.09, 'sine', 0, -0.18);
    tone(659.25, 659.25, 0.18, 0.09, 'triangle', 0.07, 0.18);
    tone(1046.5, 1046.5, 0.34, 0.1, 'sine', 0.15, 0);
  }

  function playSonarPing() {
    if (!enabled || !ensureContext()) return;
    tone(987.77, 880, 0.42, 0.075, 'sine', 0, -0.2);
    tone(1479.98, 1318.51, 0.48, 0.045, 'sine', 0.08, 0.25);
  }

  function playSlipstreamChime(step = 0) {
    if (!enabled) return;
    const ac = ensureContext();
    if (!ac) return;
    const idx = clamp(Math.floor(step), 0, PENTATONIC.length - 1);
    const freq = PENTATONIC[idx] * 0.5;
    tone(freq, freq * 1.03, 0.24, 0.045, 'sine', 0);
    tone(freq * 1.5, freq * 1.52, 0.22, 0.02, 'triangle', 0.02);
  }

  function suspend() {
    setThrust(0);
    if (ctx && ctx.state === 'running') {
      ctx.suspend().catch(() => {});
    }
  }

  function resume() {
    if (enabled && ctx && ctx.state === 'suspended' && !isHidden()) {
      ctx.resume().catch(() => {});
    }
  }

  function dispose() {
    setThrust(0);
    stopPad(true);
    if (thrustNodes) {
      try {
        thrustNodes.src.stop();
        thrustNodes.src.disconnect();
        thrustNodes.bp.disconnect();
        thrustNodes.g.disconnect();
      } catch {
        // ignore
      }
      thrustNodes = null;
    }
    if (ctx) {
      ctx.close().catch(() => {});
      ctx = null;
      master = null;
    }
  }

  return {
    activate,
    setEnabled,
    setVolume,
    setAtmosphere,
    setThrust,
    playDash,
    playScan,
    playPickup,
    playPhaseComplete,
    playDamage,
    playVictory,
    playFail,
    playClick,
    playHover,
    playLockTick,
    playDockTick,
    playShieldRegen,
    playSlingshot,
    playObjectiveComplete,
    playBounce,
    playDeflect,
    playDenied,
    playWarning,
    playShutter,
    playThermalWarn,
    playDockComplete,
    playSonarPing,
    playSlipstreamChime,
    suspend,
    resume,
    dispose,
    isEnabled: () => enabled,
  };
}

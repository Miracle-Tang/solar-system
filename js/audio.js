(() => {
"use strict";

let enabled = false;
let AC = null, master = null, padOn = false, padNodes = null;
function ensureAudio() {
  if (!enabled) return;
  if (AC) {
    if (AC.state === "suspended" && !document.hidden) AC.resume().catch(() => {});
    return;
  }
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    master = AC.createGain(); master.gain.value = 0.5; master.connect(AC.destination);
    // 首次交互时若上次的音效设置为开，自动接上氛围垫
    if (AC.state === "suspended") AC.resume().catch(() => {});
    startPad();
  } catch (e) { AC = null; }
}
function startPad() {
  if (!AC || padOn) return;
  padOn = true;
  const t = AC.currentTime;
  const g = AC.createGain(); g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.075, t + 2.5);
  const lp = AC.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 1100; lp.Q.value = 0.5;
  // 基音 A2 + 纯五度 + 高八度:triangle 带泛音,通透空灵;55Hz 纯正弦只会低沉发闷
  const oscs = [
    [110,   0, "triangle"],
    [110.6, 0, "sine"],      // 微失谐 → 缓慢拍频,呼吸感
    [165,  -4, "sine"],      // 纯五度 E3
    [220,   4, "sine"],      // 高八度 A3 提亮
  ].map(([f, det, type]) => {
    const o = AC.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = det;
    o.connect(lp); o.start(); return o;
  });
  // 缓慢 LFO 呼吸
  const lfo = AC.createOscillator(); lfo.frequency.value = 0.07;
  const lfoG = AC.createGain(); lfoG.gain.value = 0.028;
  lfo.connect(lfoG); lfoG.connect(g.gain); lfo.start();
  lp.connect(g); g.connect(master);
  padNodes = { oscs, lfo, g, lp, lfoG };
}
function stopPad() {
  if (!AC || !padOn) return;
  const t = AC.currentTime;
  padNodes.g.gain.cancelScheduledValues(t);
  padNodes.g.gain.setValueAtTime(padNodes.g.gain.value, t);
  padNodes.g.gain.linearRampToValueAtTime(0.0001, t + 0.8);
  const nodes = padNodes;
  for (const oscillator of [...nodes.oscs, nodes.lfo]) oscillator.stop(t + 0.85);
  nodes.lfo.onended = () => {
    for (const node of [...nodes.oscs, nodes.lfo, nodes.g, nodes.lp, nodes.lfoG]) node.disconnect();
  };
  padNodes = null; padOn = false;
}
function sfxBlip(f = 520, dur = 0.16, vol = 0.09) {
  if (!AC || !enabled) return;
  const t = AC.currentTime;
  const g = AC.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.012);          // 极短起音,去掉硬启动的「噗」头
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  // 主体 triangle（自带泛音）+ 高八度 sine 薄层提亮,清脆不闷
  const o = AC.createOscillator(); o.type = "triangle";
  o.frequency.setValueAtTime(f * 0.92, t);
  o.frequency.exponentialRampToValueAtTime(f * 1.4, t + dur * 0.8);
  const o2 = AC.createOscillator(); o2.type = "sine";
  o2.frequency.setValueAtTime(f * 1.86, t);
  o2.frequency.exponentialRampToValueAtTime(f * 2.8, t + dur * 0.8);
  const g2 = AC.createGain(); g2.gain.value = 0.32;        // 薄层只管亮度,不抬音量
  o.connect(g); o2.connect(g2); g2.connect(g); g.connect(master);
  o.start(t); o2.start(t); o.stop(t + dur + 0.02); o2.stop(t + dur + 0.02);
}
function sfxWhoosh() {
  if (!AC || !enabled) return;
  const t = AC.currentTime, dur = 1.4;
  const n = Math.floor(AC.sampleRate * dur);
  const buf = AC.createBuffer(1, n, AC.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const src = AC.createBufferSource(); src.buffer = buf;
  const bp = AC.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = 1.1;
  bp.frequency.setValueAtTime(180, t);
  bp.frequency.exponentialRampToValueAtTime(1400, t + dur * 0.7);
  bp.frequency.exponentialRampToValueAtTime(300, t + dur);
  const g = AC.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.16, t + 0.12);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(bp); bp.connect(g); g.connect(master); src.start(t);
}

function setEnabled(value, activate = false) {
  enabled = value;
  if (enabled && activate) { ensureAudio(); startPad(); sfxBlip(700); }
  if (!enabled) stopPad();
}

document.addEventListener("visibilitychange", () => {
  if (!AC) return;
  const operation = document.hidden ? AC.suspend() : enabled && AC.resume();
  if (operation) operation.catch(() => {});
});

Solaris.audio = { activate: ensureAudio, setEnabled, blip: sfxBlip, whoosh: sfxWhoosh };
})();

import { CODEX_BY_ID } from '../core/codexData.js';
import { computeStardustPoints } from '../core/format.js';
import { getLevelRecord, writeSave, recordLevelResult, unlockCodexIds } from '../core/save.js';
import { LEVELS } from '../game/levels.js';

const HAZARD_WARNINGS = {
  heatwave: '热浪即将扩张 · 留出穿越空间',
  plume: '冰泉即将喷发 · 先绕开预警环',
  plume_io: '硫磺火山即将喷发 · 先绕开预警环',
  solar_flare: '太阳喷发预警 · 离开亮起的扇区',
};

/**
 * Routes all runtime gameSession events to sound, 3D VFX, HUD callouts/toasts, save persistence, and result screens.
 */
export function createSessionFeedback({
  canvas,
  sound,
  scene,
  hud,
  menus,
  modals,
  playtest,
  reducedMotionEnabled,
  clearFlightInput,
  syncAtmosphereForState,
  getContext,
  onVictoryResult,
  onFailedResult,
}) {
  let lastBounceFeedbackMs = 0;
  let lastDeflectFeedbackMs = 0;
  let lastDustCalloutMs = -Infinity;
  let lastScanMissMs = -Infinity;
  let lastDashDeniedMs = -Infinity;

  function resetThrottle() {
    lastBounceFeedbackMs = 0;
    lastDeflectFeedbackMs = 0;
    lastDustCalloutMs = -Infinity;
    lastScanMissMs = -Infinity;
    lastDashDeniedMs = -Infinity;
  }

  function spawnWorldCallout(x, z, text, tone = 'cyan') {
    if (typeof hud.spawnCallout !== 'function' || !text) return;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    const proj = scene.projectToScreen(x, 1.8, z);
    if (!proj || proj.inFront === false) return;
    hud.spawnCallout(proj.x, proj.y, text, tone);
  }

  const HANDLERS = {
    phase_start(payload) {
      const label = `阶段 ${(payload.phaseIndex ?? 0) + 1} / ${payload.totalPhases ?? 1}`;
      hud.showPhaseBanner(payload.title || '', label);
    },
    phase_complete(payload) {
      sound.playPhaseComplete();
      scene.emitVfx('phase_complete', payload);
      spawnWorldCallout(payload.x, payload.z, `阶段完成 +${payload.bonus || 500}`, 'emerald');
      hud.showToast(`阶段达成 · +${payload.bonus || 500} 分`);
    },
    lock_ready(payload) {
      sound.playLockTick();
      if (payload.isProbe) {
        spawnWorldCallout(payload.x, payload.z, '◆ 信号锁定', 'violet');
      }
    },
    dock_tick(payload) {
      sound.playDockTick(payload.progress || 0);
    },
    scan(payload, { session, currentLevel }) {
      if (currentLevel?.amberHaze) {
        sound.playSonarPing();
      } else {
        sound.playScan(Boolean(payload.foundEgg));
      }
      scene.emitVfx('scan', payload);
      if (payload.hits || !session?.ship) return;

      const now = performance.now();
      if (now - lastScanMissMs < 950) return;
      lastScanMissMs = now;
      if (payload.missedTarget) {
        const { label, gap } = payload.missedTarget;
        hud.showToast(`${label} · 再靠近 ${Math.ceil(gap)} 进入扫描范围`);
      } else if (session.probe?.visible && !session.probe.found &&
          Math.hypot(session.probe.x - session.ship.x, session.probe.z - session.ship.z) <=
            (session.probe.scanRadius || 15) * 2.2) {
        spawnWorldCallout(session.ship.x, session.ship.z, '再靠近一些', 'cyan');
      }
    },
    pickup(payload, { currentLevel, session }) {
      sound.playPickup(payload.combo || 1);
      scene.emitVfx('pickup', payload);
      if (payload.kind === 'stardust') {
        if (currentLevel?.flightTutorial && session.phaseIndex === 0) return;
        const now = performance.now();
        if (now - lastDustCalloutMs < 360) return;
        lastDustCalloutMs = now;
      }
      const pts = payload.kind === 'stardust' ? computeStardustPoints(payload.combo || 1) : 300;
      const tag =
        payload.kind === 'cell'
          ? '⚡ 能量充能'
          : payload.combo > 1
            ? `+${pts} ×${payload.combo}`
            : `+${pts}`;
      spawnWorldCallout(payload.x, payload.z, tag, payload.kind === 'cell' ? 'emerald' : 'gold');
    },
    dash(payload) {
      sound.playDash();
      scene.emitVfx('dash', payload);
    },
    dash_denied({ needed }) {
      sound.playDenied();
      hud.flashEnergyDenied();
      const now = performance.now();
      if (now - lastDashDeniedMs >= 950) {
        lastDashDeniedMs = now;
        hud.showToast(`能量不足 · 冲刺需要 ${needed}%`);
      }
    },
    dash_deflect(payload) {
      const now = performance.now();
      if (now - lastDeflectFeedbackMs >= 220) {
        lastDeflectFeedbackMs = now;
        sound.playDeflect();
        scene.emitVfx('dash_deflect', payload);
        spawnWorldCallout(payload.x, payload.z, '⚡ 冲刺破障', 'gold');
      }
    },
    bounce(payload) {
      const now = performance.now();
      if (now - lastBounceFeedbackMs >= 450) {
        lastBounceFeedbackMs = now;
        sound.playBounce();
        scene.emitVfx('bounce', payload);
        spawnWorldCallout(payload.x, payload.z, '大气斥力偏转', 'cyan');
      }
    },
    boost(payload) {
      if (payload.precision) sound.playSlingshot();
      else sound.playDash();
      scene.emitVfx('boost', payload);
      spawnWorldCallout(payload.x, payload.z, payload.precision ? '精准弹射' : '标准弹射', 'gold');
      hud.showToast(payload.precision ? '精准切入 · 精通条件达成'
        : payload.approach === 'too-slow' ? '标准弹射 · 入环前再提速'
        : '标准弹射 · 下次沿出口方向切入');
    },
    slingshot(payload) {
      sound.playSlingshot();
      scene.emitVfx('slingshot', payload);
      spawnWorldCallout(payload.x, payload.z, '⚡ 引力弹弓!', 'gold');
      hud.showToast(`⚡ 借助${payload.bodyName || '行星'}引力弹弓加速！`);
    },
    galilean_boost(payload) {
      sound.playSlingshot();
      scene.emitVfx('slingshot', payload);
      spawnWorldCallout(payload.x, payload.z, '⚡ 卫星引力链加速!', 'gold');
    },
    slipstream_tick(payload) {
      sound.playSlipstreamChime(payload.step || 0);
    },
    thermal_warn() {
      sound.playThermalWarn();
      hud.showToast('⚠ 向日面过热 · 切入水星背日影廊降温');
    },
    thermal_overload() {
      hud.showToast('日照过热 · 护盾受损');
    },
    hazard_warning(payload) {
      sound.playWarning();
      const warnKey = payload.type === 'plume' && payload.anchorBodyId === 'io' ? 'plume_io' : payload.type;
      hud.showToast(HAZARD_WARNINGS[warnKey] || HAZARD_WARNINGS[payload.type]);
    },
    damage(payload) {
      sound.playDamage();
      scene.emitVfx('damage', payload);
      hud.flashDamage();
      spawnWorldCallout(payload.x, payload.z, '护盾受损!', 'coral');
    },
    shield_regen(payload) {
      sound.playShieldRegen();
      scene.emitVfx('shield_regen', payload);
      spawnWorldCallout(payload.x, payload.z, '✦ 护盾回充', 'cyan');
      hud.showToast('离子护盾已充能恢复');
    },
    objective_complete(payload) {
      if (payload.kind === 'dock') sound.playDockComplete();
      else if (payload.kind === 'gate') sound.playObjectiveComplete();
      scene.emitVfx('pickup', payload);
      if (payload.label) {
        spawnWorldCallout(payload.x, payload.z, `✓ ${payload.label}`, 'cyan');
        hud.showToast(`✓ ${payload.label}`);
      }
    },
    probe_found(payload, { save, newlyUnlockedInRun }) {
      scene.emitVfx('probe_found', payload);
      spawnWorldCallout(payload.x, payload.z, `◆ ${payload.name || '历史探测器'} +800`, 'violet');
      if (payload.probeId) {
        const added = unlockCodexIds(save, [payload.probeId]);
        for (const id of added) newlyUnlockedInRun.add(id);
        writeSave(save);
        menus.updateSave(save);
        modals.updateCodex(save.unlockedCodex);
      }
      hud.showToast(`◆ 解密彩蛋：${payload.name || '未知信号'}`);
    },
    victory(payload, { session, currentLevel, save, newlyUnlockedInRun }) {
      sound.setThrust(0);
      sound.playVictory();
      scene.emitVfx('victory', { x: session.ship.x, z: session.ship.z });
      clearFlightInput();

      if (session.isPractice) {
        onVictoryResult(0);
        syncAtmosphereForState();
        hud.clearToast();
        hud.setVisible(false);
        menus.showResult({ ...payload, level: currentLevel, practice: true }, []);
        return;
      }

      const campaignWasComplete = LEVELS.every((level) => getLevelRecord(save, level)?.completed);
      const res = recordLevelResult(save, currentLevel.id, {
        stars: payload.stars,
        timeSec: payload.elapsedSec,
        score: payload.score,
        unlockIds: payload.unlockIds || [],
        levelOverride: currentLevel,
        ghostPoints: payload.ghostPoints || null,
        routeId: payload.selectedRouteId,
      });
      for (const id of res.newlyUnlocked) newlyUnlockedInRun.add(id);
      writeSave(save);
      menus.updateSave(save);
      modals.updateCodex(save.unlockedCodex);

      const unlockedItems = Array.from(newlyUnlockedInRun)
        .map((id) => CODEX_BY_ID.get(id))
        .filter(Boolean);

      onVictoryResult(reducedMotionEnabled() ? 0 : 0.72);
      syncAtmosphereForState();
      hud.clearToast();
      hud.setVisible(false);
      const campaignCompletedNow = !campaignWasComplete &&
        LEVELS.every((level) => getLevelRecord(save, level)?.completed);
      menus.showResult({ ...payload, level: currentLevel, campaignCompletedNow }, unlockedItems);
    },
    failed(payload, { session, currentLevel, newlyUnlockedInRun }) {
      sound.setThrust(0);
      sound.playFail();
      clearFlightInput();

      const unlockedItems = Array.from(newlyUnlockedInRun)
        .map((id) => CODEX_BY_ID.get(id))
        .filter(Boolean);

      onFailedResult();
      syncAtmosphereForState();
      hud.clearToast();
      hud.setVisible(false);
      menus.showResult({ ...payload, level: currentLevel, practice: session.isPractice }, unlockedItems);
    },
  };

  function handleSessionEvent(type, payload = {}) {
    const ctx = getContext();
    const { session, currentLevel } = ctx;
    if (!session) return;
    if (!session.isPractice && playtest.enabled && type === 'phase_start' && payload.phaseIndex === 0 && !session.isFreeRoam) {
      playtest.start(currentLevel.id, performance.now(), {
        width: canvas.clientWidth,
        height: canvas.clientHeight,
        pixelRatio: window.devicePixelRatio,
        reducedMotion: reducedMotionEnabled(),
      });
    }
    if (!session.isFreeRoam && !session.isPractice) {
      playtest.event(type, payload, session);
    }
    HANDLERS[type]?.(payload, ctx);
  }

  return {
    handleSessionEvent,
    resetThrottle,
  };
}

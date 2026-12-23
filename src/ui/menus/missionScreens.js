import { ALL_CODEX, CODEX_BY_ID } from '../../core/codexData.js';
import { LEVELS, getLevelById } from '../../game/levels.js';
import { getMasteryRule } from '../../game/constants.js';
import { getFlightRuleset, getLevelRecord } from '../../core/save.js';
import { formatTime, formatScore, getOrbModifierClass } from '../../core/format.js';
import {
  getBodyColors,
  renderDifficultyStars,
  getStageNumStr,
  getLevelRegion,
  getFocusBodyId,
} from './helpers.js';

const FLIGHT_FAILURES = {
  heatwave: ['热浪', '等热浪通过，再沿亮边后方穿过。'],
  plume: ['冰泉喷流', '看到预警环时先绕开，等喷流消退后接近。'],
  plume_io: ['硫磺火山喷发', '看到预警环时先绕开，等火山喷发平息后再通过。'],
  solar_flare: ['太阳喷发', '看到扇形预警后，先向扇区外侧撤离。'],
  rock: ['漂移碎石', '减速看清碎石方向，从其移动路线后方通过。'],
  asteroid: ['小行星', '提前绕开小行星，留出滑行和制动距离。'],
  ice_shard: ['漂移冰岩', '在进入冰岩密集区前减速，绕开有轮廓的冰岩。'],
  thermal_overload: ['日照过热', '注意水星背日影廊，及时切入阴影降温。'],
  atmosphere: ['天体碰撞', '提前制动，沿天体外缘绕飞。'],
};

export function createMissionScreens(callbacks = {}) {
  const briefingPracticeBtn = document.getElementById('briefingPracticeBtn');
  const briefingStageNum = document.getElementById('briefingStageNum');
  const briefingRegion = document.getElementById('briefingRegion');
  const briefingDifficulty = document.getElementById('briefingDifficulty');
  const briefingOrb = document.getElementById('briefingOrb');
  const briefingTitle = document.getElementById('briefingTitle');
  const briefingEn = document.getElementById('briefingEn');
  const briefingDesc = document.getElementById('briefingDesc');
  const briefingPhases = document.getElementById('briefingPhases');
  const briefingTipBox = document.getElementById('briefingTipBox');
  const briefingTip = document.getElementById('briefingTip');
  const briefingRecTime = document.getElementById('briefingRecTime');
  const briefingBestRecord = document.getElementById('briefingBestRecord');
  const briefingRelicStatus = document.getElementById('briefingRelicStatus');

  const pauseSubtitle = document.getElementById('pauseSubtitle');

  const resultCard = document.getElementById('resultCard');
  const resultEyebrow = document.getElementById('resultEyebrow');
  const resultTitle = document.getElementById('resultTitle');
  const resultStageSub = document.getElementById('resultStageSub');
  const resultStarsWrap = document.getElementById('resultStars');
  const resultStarHint = document.getElementById('resultStarHint');
  const resultRoute = document.getElementById('resultRoute');
  const resultSplits = document.getElementById('resultSplits');
  const resultTime = document.getElementById('resultTime');
  const resultRecTime = document.getElementById('resultRecTime');
  const resultScore = document.getElementById('resultScore');
  const resultShieldStatus = document.getElementById('resultShieldStatus');
  const resultStardust = document.getElementById('resultStardust');
  const resultRelicStatus = document.getElementById('resultRelicStatus');
  const resultUnlockStrip = document.getElementById('resultUnlockStrip');
  const resultUnlockChips = document.getElementById('resultUnlockChips');
  const resultMilestone = document.getElementById('resultMilestone');
  const resultNextBtn = document.getElementById('resultNextBtn');
  const resultNextLabel = document.getElementById('resultNextLabel');

  const clickSfx = () => callbacks.onClickSfx?.();

  function renderBriefing(level, currentSave) {
    if (!level) return;
    briefingPracticeBtn.hidden = !level.phases.some((phase) => phase.practiceSpawn);
    const content = briefingTitle?.closest('.briefing-content');
    if (content) content.scrollTop = 0;
    const rec = getLevelRecord(currentSave, level);
    const idx = Math.max(0, LEVELS.findIndex((l) => l.id === level.id));
    const numStr = getStageNumStr(level, idx);
    const focusId = getFocusBodyId(level);
    const { color, darkColor } = getBodyColors(focusId, level.accentColor || '#67e8f9');

    if (briefingStageNum) briefingStageNum.textContent = `STAGE ${numStr}`;
    if (briefingRegion) briefingRegion.textContent = getLevelRegion(level);
    if (briefingDifficulty) {
      briefingDifficulty.textContent = renderDifficultyStars(
        level.difficulty || Math.min(5, Math.ceil((idx + 1) / 2.4))
      );
    }

    if (briefingOrb) {
      briefingOrb.className = `briefing-orb ${getOrbModifierClass(focusId)}`.trim();
      briefingOrb.style.setProperty('--orb-color', color);
      briefingOrb.style.setProperty('--orb-dark', darkColor);
    }

    if (briefingTitle) briefingTitle.textContent = level.title || level.name || `星域 ${numStr}`;
    if (briefingEn) briefingEn.textContent = level.en || level.subtitle || '';
    if (briefingDesc) briefingDesc.textContent = level.briefing || level.description || '';

    if (briefingPhases) {
      briefingPhases.innerHTML = '';
      const phases = Array.isArray(level.phases) ? level.phases : [];
      phases.forEach((ph, i) => {
        const li = document.createElement('li');
        const dot = document.createElement('span');
        dot.className = 'phase-index-dot';
        dot.textContent = `P${i + 1}`;

        const textWrap = document.createElement('div');
        const titleEl = document.createElement('strong');
        titleEl.textContent = ph.title || ph.name || `阶段 ${i + 1}`;
        textWrap.appendChild(titleEl);

        const descText = ph.subtitle || ph.description || ph.summary || ph.hint || '';
        if (descText) {
          const span = document.createElement('span');
          span.textContent = descText;
          textWrap.appendChild(span);
        }

        li.append(dot, textWrap);
        briefingPhases.appendChild(li);
      });
    }

    if (briefingTipBox && briefingTip) {
      const masteryLabel = getMasteryRule(level)?.label;
      const tipParts = [level.tip, masteryLabel ? `三星条件：${masteryLabel}` : ''].filter(Boolean);
      if (tipParts.length > 0) {
        briefingTipBox.hidden = false;
        briefingTip.textContent = tipParts.join(' · ');
      } else {
        briefingTipBox.hidden = true;
      }
    }

    if (briefingRecTime) briefingRecTime.textContent = formatTime(level.recommendedTimeSec);

    if (briefingBestRecord) {
      if (rec?.completed) {
        const st = '★'.repeat(rec.stars || 0) + '☆'.repeat(3 - (rec.stars || 0));
        const versionNote = rec.ruleset !== getFlightRuleset(level) ? ' · 旧航迹' : '';
        briefingBestRecord.textContent = `${st} ${formatTime(rec.bestTimeSec)}${versionNote}`;
      } else {
        briefingBestRecord.textContent = '尚未通关';
      }
    }

    if (briefingRelicStatus) {
      if (!level.hiddenProbeId) {
        briefingRelicStatus.textContent = '无隐藏信号';
        briefingRelicStatus.style.color = '';
      } else if (currentSave.unlockedCodex.includes(level.hiddenProbeId)) {
        briefingRelicStatus.textContent = '◆ 已解锁';
        briefingRelicStatus.style.color = 'var(--violet)';
      } else {
        briefingRelicStatus.textContent = '未发现';
        briefingRelicStatus.style.color = '';
      }
    }

    if (pauseSubtitle) {
      pauseSubtitle.textContent = `${numStr} · ${level.title || level.name || ''}`;
    }
  }

  function renderResult(result = {}, newlyUnlockedItems = [], currentSave = {}) {
    const victory =
      typeof result.victory === 'boolean'
        ? result.victory
        : result.state
          ? result.state === 'victory'
          : (result.stars || 0) > 0;

    const level =
      result.level ||
      (result.levelId != null ? getLevelById(result.levelId) : null) ||
      LEVELS[0];

    const rawIdx = LEVELS.findIndex((l) => l.id === level?.id);
    const idx = Math.max(0, rawIdx);
    const numStr = getStageNumStr(level, idx);
    const stars = victory ? Math.max(1, Math.min(3, Number(result.stars) || 1)) : 0;
    const failure = FLIGHT_FAILURES[result.failureSource?.split(':')[0]];

    if (resultCard) resultCard.classList.toggle('is-failed', !victory);
    if (resultEyebrow) resultEyebrow.textContent = victory ? 'MISSION COMPLETE' : 'HULL SHIELD DEPLETED';
    if (resultTitle) resultTitle.textContent = result.practice && victory ? '分段练习完成' : victory ? '星域测绘完成' : '护盾耗尽 · 紧急返航';
    if (resultStageSub) {
      const phase = !victory && result.failurePhase ? ` · ${result.failurePhase}` : '';
      resultStageSub.textContent = `${numStr} · ${level?.title || level?.name || ''}${phase}`;
    }

    if (resultStarsWrap) {
      resultStarsWrap.hidden = Boolean(result.practice);
      resultStarsWrap.setAttribute('aria-label', victory ? `获得 ${stars} / 3 星` : '未获得星级');
      const starEls = resultStarsWrap.querySelectorAll('.result-star');
      starEls.forEach((el, i) => {
        el.classList.remove('is-earned');
        el.style.setProperty('--star-delay', `${120 + i * 170}ms`);
        void el.offsetWidth;
        if (victory && i < stars) {
          el.classList.add('is-earned');
        }
      });
    }

    resultRoute.hidden = !result.selectedRoute;
    const bestRouteTime = getLevelRecord(currentSave, level)?.routeTimes?.[result.selectedRouteId];
    const bestRouteLabel = victory && Number.isFinite(bestRouteTime) ? ` · 本航线最佳 ${formatTime(bestRouteTime, true)}` : '';
    resultRoute.textContent = result.selectedRoute ? `本次航线 · ${result.selectedRoute}${bestRouteLabel}` : '';

    const splits = result.phaseSplits ?? [];
    resultSplits.hidden = splits.length === 0;
    resultSplits.replaceChildren(...splits.map(({ title, durationSec }) => {
      const entry = document.createElement('li');
      const time = document.createElement('span');
      entry.textContent = title;
      time.className = 'num';
      time.textContent = formatTime(durationSec, true);
      entry.append(time);
      return entry;
    }));

    if (resultStarHint) {
      if (result.practice && victory) {
        resultStarHint.textContent = '分段练习 · 成绩仅供本次复盘';
      } else if (!victory) {
        resultStarHint.textContent = failure
          ? `${failure[0]}击穿了护盾。${failure[1]}`
          : '重飞时留意危险边界，接近障碍前先制动。';
      } else if (stars >= 3) {
        resultStarHint.textContent = `三星 · 完成任务、达到航行目标、${result.mastery?.label || '达成精通'}`;
      } else {
        const goals = [];
        if (!result.efficiency) goals.push(`在 ${formatTime(level?.recommendedTimeSec)} 内完赛`);
        if (result.mastery && !result.mastery.earned) {
          const { label, detail } = result.mastery;
          goals.push(detail ? `${label}（${detail}）` : label);
        }
        resultStarHint.textContent = goals.length ? `下一颗星 · ${goals.join('／')}` : '继续挑战航行表现';
      }
    }

    const elapsed = result.elapsedSec ?? result.timeSec ?? 0;
    const recTime = result.recommendedTimeSec ?? level?.recommendedTimeSec;
    if (resultTime) resultTime.textContent = formatTime(elapsed, true);
    if (resultRecTime) resultRecTime.textContent = `推荐 ${formatTime(recTime)}`;
    if (resultScore) resultScore.textContent = formatScore(result.score);

    if (resultShieldStatus) {
      const damageTaken = Number(result.damageTaken ?? 0);
      if (!victory) {
        resultShieldStatus.textContent = '护盾归零';
      } else if (damageTaken === 0) {
        resultShieldStatus.textContent = '✦ 护盾无伤完好';
      } else {
        resultShieldStatus.textContent = `受击 ${damageTaken} 次`;
      }
    }

    const dustCol = result.stardustCollected ?? 0;
    const dustTot = result.stardustTotal ?? 0;
    if (resultStardust) resultStardust.textContent = `${dustCol} / ${dustTot}`;
    if (resultRelicStatus) {
      if (!level?.hiddenProbeId) {
        resultRelicStatus.textContent = '无隐藏探测器';
        resultRelicStatus.style.color = '';
      } else {
        resultRelicStatus.textContent = result.probeFound ? '◆ 已发现隐藏探测器' : '隐藏信号未扫描';
        resultRelicStatus.style.color = result.probeFound ? 'var(--violet)' : '';
      }
    }

    const resolvedItems = (Array.isArray(newlyUnlockedItems) ? newlyUnlockedItems : [])
      .map((entry) => (typeof entry === 'string' ? CODEX_BY_ID.get(entry) : entry))
      .filter(Boolean);

    if (resultUnlockStrip && resultUnlockChips) {
      resultUnlockChips.innerHTML = '';
      if (resolvedItems.length > 0) {
        resultUnlockStrip.hidden = false;
        resolvedItems.forEach((item) => {
          const isProbe = item.category === 'probe';
          const chip = document.createElement('button');
          chip.type = 'button';
          chip.className = `unlock-chip${isProbe ? ' is-probe' : ''}`;

          const dot = document.createElement('span');
          dot.className = 'unlock-chip-dot';
          dot.style.background = item.color || (isProbe ? '#c4b5fd' : '#ffd48a');

          const label = document.createElement('span');
          label.textContent = isProbe ? `彩蛋 · ${item.name}` : item.name;

          const arrow = document.createElement('span');
          arrow.textContent = '↗';
          arrow.style.opacity = '0.7';

          chip.append(dot, label, arrow);
          chip.addEventListener('click', () => {
            clickSfx();
            callbacks.onOpenCodex?.(item.id);
          });
          resultUnlockChips.appendChild(chip);
        });
      } else {
        resultUnlockStrip.hidden = true;
      }
    }

    if (result.practice && resultMilestone) {
      resultMilestone.hidden = true;
    } else if (resultMilestone) {
      const unlockedSet = new Set(currentSave?.unlockedCodex || []);
      const totalStars = LEVELS.reduce(
        (acc, lv) =>
          acc + Math.max(lv.id === level?.id ? stars : 0, Number(getLevelRecord(currentSave, lv)?.stars) || 0),
        0
      );
      const allStars = victory && totalStars >= LEVELS.length * 3;
      const allCodex = victory && ALL_CODEX.length > 0 && ALL_CODEX.every((it) => unlockedSet.has(it.id));

      if (allStars && allCodex) {
        resultMilestone.hidden = false;
        resultMilestone.textContent = `★ 传奇领航员达成！全 ${LEVELS.length} 关 ${LEVELS.length * 3} 星 + ${ALL_CODEX.length}/${ALL_CODEX.length} 深空档案 100% 完满收集！`;
      } else if (allCodex) {
        resultMilestone.hidden = false;
        resultMilestone.textContent = `✦ 恭喜！全部 ${ALL_CODEX.length} 项太阳系天体与历史探测器深空档案已 100% 解锁！`;
      } else if (allStars) {
        resultMilestone.hidden = false;
        resultMilestone.textContent = `★ 辉煌成就！全 ${LEVELS.length} 大星域 ${LEVELS.length * 3} 星满星通关！`;
      } else if (victory && result.campaignCompletedNow) {
        resultMilestone.hidden = false;
        resultMilestone.textContent = `✦ 全太阳系 ${LEVELS.length} 大星域征程达成！继续收集隐藏探测器解锁完整图鉴吧`;
      } else {
        resultMilestone.hidden = true;
      }
    }

    if (resultNextBtn) {
      const hasNext = !result.practice && victory && rawIdx >= 0 && rawIdx < LEVELS.length - 1;
      resultNextBtn.hidden = !hasNext;
      if (hasNext) {
        const nextLv = LEVELS[rawIdx + 1];
        const nextText = `下一星域 · ${nextLv.title || nextLv.name} →`;
        if (resultNextLabel) {
          resultNextLabel.textContent = nextText;
        } else {
          resultNextBtn.textContent = nextText;
        }
      }
    }
  }

  return { renderBriefing, renderResult };
}

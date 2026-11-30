export function createPlaytestRecorder() {
  let enabled = false;
  let current = null;
  let previousFrame = null;
  let pageFirstRenderMs = null;
  const attempts = [];

  function summarize(attempt, outcome, elapsedSec, result) {
    const { startedAt, intervals, ...data } = attempt;
    const frames = Array.from(intervals, ([quality, counts]) => {
      const samples = Array.from(counts.values()).reduce((total, count) => total + count, 0);
      let cumulative = 0;
      let p95Ms = null;
      for (const [ms, count] of [...counts].sort(([a], [b]) => a - b)) {
        cumulative += count;
        if (cumulative >= Math.ceil(samples * 0.95)) {
          p95Ms = ms;
          break;
        }
      }
      return { quality, samples, p95Ms };
    });
    return {
      ...data, outcome, elapsedSec, frames,
      ...(result ? {
        stars: result.stars,
        failureSource: result.failureSource ?? null,
        selectedRoute: result.selectedRoute ?? null,
        masteryEarned: result.mastery?.earned ?? null,
      } : {}),
    };
  }

  function finish(outcome, elapsedSec, result) {
    if (!current) return;
    attempts.push(summarize(current, outcome, elapsedSec, result));
    current = null;
    previousFrame = null;
  }

  return {
    get enabled() { return enabled; },
    setEnabled(value, elapsedSec) {
      enabled = value;
      if (!enabled) finish('recording-stopped', elapsedSec);
    },
    start(levelId, now, device) {
      if (!enabled) return;
      current = {
        levelId, device, startedAt: now, firstFlightRenderMs: null,
        phases: [], damage: [], probeFound: false, intervals: new Map(),
      };
      previousFrame = null;
    },
    sampleFrame(now, renderedAt, flightActive, quality) {
      pageFirstRenderMs ??= Math.round(renderedAt);
      if (!current || !flightActive) {
        previousFrame = null;
        return;
      }
      current.firstFlightRenderMs ??= Math.round(renderedAt - current.startedAt);
      if (previousFrame?.quality === quality && now > previousFrame.now) {
        let counts = current.intervals.get(quality);
        if (!counts) current.intervals.set(quality, counts = new Map());
        const ms = Math.ceil(now - previousFrame.now);
        counts.set(ms, (counts.get(ms) ?? 0) + 1);
      }
      previousFrame = { quality, now };
    },
    resetFrameClock() {
      previousFrame = null;
    },
    event(type, payload, session) {
      if (!current) return;
      if (type === 'phase_complete') {
        current.phases.push({ phase: payload.phaseIndex + 1, elapsedSec: session.elapsedSec });
      } else if (type === 'damage') {
        current.damage.push({ phase: session.phaseIndex + 1, elapsedSec: session.elapsedSec, source: payload.source });
      } else if (type === 'probe_found') {
        current.probeFound = true;
      } else if (type === 'victory' || type === 'failed') {
        finish(type, session.elapsedSec, payload);
      }
    },
    finish,
    report(elapsedSec) {
      const runs = [...attempts];
      if (current) runs.push(summarize(current, 'in-progress', elapsedSec));
      return { version: 1, pageFirstRenderMs, attempts: runs };
    },
  };
}

import type { CommitStage } from '../engineering/layout4/client';

type Stage = CommitStage | 'intent' | 'render' | 'session' | 'discovery' | 'journal' | 'history';
type Metric = `save.${Stage | 'feedback' | 'total' | 'interrupted'}` |
  `open.${Stage | 'total' | 'interrupted'}` |
  `request.${'about' | 'list' | 'permissions' | 'file' | 'reads' | 'writes'}`;

// Local User Timing only. Keep a bounded sample per fixed name, even on long replays.
export function nowMs() {
  try { return performance.now(); } catch { return 0; }
}

export function measure(metric: Metric, start: number, end = nowMs()) {
  try {
    const name = 'gt2.' + metric;
    if (performance.getEntriesByName(name, 'measure').length >= 60) performance.clearMeasures(name);
    performance.measure(name, { start, end });
  } catch { /* Timing support must never decide the outcome of an operation. */ }
}

export function timeline(flow: 'save' | 'open', initial: Stage) {
  const start = nowMs();
  let since = start, stage = initial, done = false;
  function next(value: Stage) {
    if (done) return;
    const end = nowMs();
    measure(`${flow}.${stage}`, since, end);
    since = end;
    stage = value;
  }
  return {
    next,
    feedback() { if (!done) measure('save.feedback', start); },
    finish(success: boolean) {
      if (done) return;
      const end = nowMs();
      measure(`${flow}.${stage}`, since, end);
      measure(`${flow}.${success ? 'total' : 'interrupted'}`, start, end);
      done = true;
    },
  };
}

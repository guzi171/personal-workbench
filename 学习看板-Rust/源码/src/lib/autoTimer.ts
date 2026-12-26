import type { AutoTimerState, TimerState, TimerStatus } from '../types';

export const AUTO_IDLE_THRESHOLD_MS = 5 * 60_000;
export const AUTO_ACTIVE_WINDOW_MS = 10_000;
export const AUTO_RESTART_COOLDOWN_MS = 5_000;

export function resolveAutoTimerState(
  autoTimer: boolean,
  timerStatus: TimerStatus,
  manualPaused: boolean,
): AutoTimerState {
  if (!autoTimer) return 'off';
  if (timerStatus === 'running') return 'tracking';
  if (timerStatus === 'paused') {
    return manualPaused ? 'manual_paused' : 'idle_paused';
  }
  return manualPaused ? 'manual_paused' : 'waiting';
}

export function autoTimerStatusLabel(state: AutoTimerState): string {
  switch (state) {
    case 'tracking':
      return '自动计时中';
    case 'idle_paused':
      return '已自动暂停';
    case 'manual_paused':
      return '已手动暂停';
    case 'waiting':
      return '自动待机';
    default:
      return '自动计时';
  }
}

export function autoTimerHint(state: AutoTimerState, hasSubjects = true): string {
  if (!hasSubjects) return '请先添加学习内容，添加后即可自动计时';
  switch (state) {
    case 'tracking':
      return '自动计时中 · 5 分钟无操作暂停 · 每天 24:00 自动保存';
    case 'idle_paused':
      return '已自动暂停 · 操作电脑后自动继续 · 24:00 自动保存';
    case 'manual_paused':
      return '已手动暂停 · 点击「继续」恢复 · 24:00 自动保存';
    default:
      return '自动待机 · 操作电脑自动开始，5 分钟无操作暂停 · 24:00 自动保存';
  }
}

export function shouldAutoPauseForIdle(
  status: TimerStatus,
  idleMs: number,
  idleThresholdMs = AUTO_IDLE_THRESHOLD_MS,
): boolean {
  return status === 'running' && idleMs >= idleThresholdMs;
}

export function computeAutoIdlePause(
  timer: Pick<TimerState, 'status' | 'startedAt' | 'activeSpans'>,
  now: number,
  idleMs: number,
  idleThresholdMs = AUTO_IDLE_THRESHOLD_MS,
): { changed: boolean; activeSpans: NonNullable<TimerState['activeSpans']>; endAt: number; accumulatedMs: number } {
  if (!shouldAutoPauseForIdle(timer.status, idleMs, idleThresholdMs)) {
    return {
      changed: false,
      activeSpans: timer.activeSpans ?? [],
      endAt: now,
      accumulatedMs: 0,
    };
  }
  const endAt = Math.max(timer.startedAt ?? now, now - Math.max(0, idleMs));
  const spans = [...(timer.activeSpans ?? [])];
  if (timer.startedAt !== null && timer.startedAt !== undefined && timer.startedAt < endAt) {
    const lastEnd = spans[spans.length - 1]?.endTs ?? 0;
    const startTs = Math.max(timer.startedAt, lastEnd);
    if (startTs < endAt) spans.push({ startTs, endTs: endAt });
  }
  const accumulatedMs = spans.reduce((total, span) => total + Math.max(0, span.endTs - span.startTs), 0);
  return { changed: true, activeSpans: spans, endAt, accumulatedMs };
}

export function localDayStartMs(now: number): number {
  const date = new Date(now);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

export function computeMidnightAutoEnd(
  timer: Pick<TimerState, 'status' | 'startedAt' | 'activeSpans'>,
  now: number,
  idleMs = 0,
  idleThresholdMs = AUTO_IDLE_THRESHOLD_MS,
): {
  triggered: boolean;
  saved: boolean;
  durationMs: number;
  activeSpans: Array<{ startTs: number; endTs: number }>;
} {
  const spans = timer.activeSpans ?? [];
  if (timer.status === 'idle') {
    return { triggered: false, saved: false, durationMs: 0, activeSpans: spans };
  }
  const todayStart = localDayStartMs(now);
  const firstStart = spans[0]?.startTs ?? timer.startedAt;
  if (firstStart === null || firstStart === undefined || firstStart >= todayStart) {
    return { triggered: false, saved: false, durationMs: 0, activeSpans: spans };
  }

  const effectiveEnd =
    timer.status === 'running'
      ? idleMs >= idleThresholdMs
        ? Math.max(timer.startedAt ?? now, now - idleMs)
        : now
      : now;

  const rawSpans = spans.map((span) => ({ ...span }));
  if (timer.status === 'running' && timer.startedAt !== null) {
    const lastEnd = rawSpans[rawSpans.length - 1]?.endTs ?? 0;
    const startTs = Math.max(timer.startedAt, lastEnd);
    if (startTs < effectiveEnd) rawSpans.push({ startTs, endTs: effectiveEnd });
  }
  const kept = rawSpans
    .filter((span) => span.startTs < todayStart)
    .map((span) => ({
      startTs: span.startTs,
      endTs: Math.min(span.endTs, todayStart),
    }))
    .filter((span) => span.startTs > 0 && span.startTs < span.endTs);
  const totalMs = kept.reduce((sum, span) => sum + (span.endTs - span.startTs), 0);
  const saved = totalMs >= 1_000;
  return {
    triggered: true,
    saved,
    durationMs: saved ? totalMs : 0,
    activeSpans: kept,
  };
}

export function canAutoResumeOnInput(options: {
  now: number;
  idleMs: number;
  suspendGapMs?: number;
  manualPaused: boolean;
  cooldownUntilMs: number;
  lastPauseInputTick?: number | null;
  inputTick?: number | null;
  activeWindowMs?: number;
}): boolean {
  const {
    now,
    idleMs,
    suspendGapMs = 0,
    manualPaused,
    cooldownUntilMs,
    lastPauseInputTick = null,
    inputTick = null,
    activeWindowMs = AUTO_ACTIVE_WINDOW_MS,
  } = options;
  if (manualPaused || now < cooldownUntilMs || suspendGapMs > 0) return false;
  if (idleMs < 0 || idleMs >= activeWindowMs) return false;
  if (lastPauseInputTick !== null && inputTick !== null) {
    return inputTick !== lastPauseInputTick;
  }
  return idleMs < 2_000;
}

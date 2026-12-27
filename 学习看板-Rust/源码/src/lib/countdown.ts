import { formatMinutesCN } from './format.ts';

export const COUNTDOWN_KEY = 'study-board:countdown-minutes';

export const MAX_COUNTDOWN_MINUTES = 24 * 60;

export interface CountdownPreset {
  minutes: number;
  label: string;
  shortLabel: string;
}

export const COUNTDOWN_DURATION_PRESETS: CountdownPreset[] = [
  { minutes: 15, label: '15 分钟', shortLabel: '15m' },
  { minutes: 25, label: '25 分钟', shortLabel: '25m' },
  { minutes: 45, label: '45 分钟', shortLabel: '45m' },
  { minutes: 60, label: '60 分钟', shortLabel: '1h' },
];

export const COUNTDOWN_PRESETS: CountdownPreset[] = [
  { minutes: 0, label: '正计时', shortLabel: '' },
  ...COUNTDOWN_DURATION_PRESETS,
];

export type CustomCountdownResult =
  | { ok: true; minutes: number }
  | { ok: false; reason: string };

export function isPresetCountdown(minutes: number): boolean {
  const value = normalizeCountdownMinutes(minutes);
  return COUNTDOWN_PRESETS.some((preset) => preset.minutes === value);
}

export function parseCustomCountdownInput(raw: string): CustomCountdownResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, reason: '请输入 1–1440 的分钟数' };
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value) || !Number.isInteger(value) || value < 1) {
    return { ok: false, reason: '请输入正整数分钟（至少 1 分钟）' };
  }
  if (value > MAX_COUNTDOWN_MINUTES) {
    return { ok: false, reason: `最多支持 ${MAX_COUNTDOWN_MINUTES} 分钟（24 小时）` };
  }
  return { ok: true, minutes: value };
}

export function normalizeCountdownMinutes(value: unknown): number {
  const minutes =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : NaN;
  if (!Number.isFinite(minutes) || minutes <= 0) return 0;
  return Math.min(MAX_COUNTDOWN_MINUTES, Math.round(minutes));
}

export function parseCountdownMinutes(raw: string | null): number {
  if (raw === null || raw === '') return 0;
  return normalizeCountdownMinutes(raw);
}

export function countdownTargetMs(minutes: number): number {
  return normalizeCountdownMinutes(minutes) * 60_000;
}

export function countdownRemainingMs(
  targetMs: number,
  elapsedMs: number,
): number {
  if (!Number.isFinite(targetMs) || targetMs <= 0) return 0;
  const elapsed = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  return Math.max(0, targetMs - elapsed);
}

export function isCountdownReached(
  targetMs: number,
  elapsedMs: number,
): boolean {
  return targetMs > 0 && elapsedMs >= targetMs;
}

export function countdownProgressRatio(
  targetMs: number,
  elapsedMs: number,
): number {
  if (!Number.isFinite(targetMs) || targetMs <= 0) return 0;
  const elapsed = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  return Math.min(1, elapsed / targetMs);
}

export function miniModeLabel(
  countingDown: boolean,
  showElapsed: boolean,
  autoTimer = false,
): '正计时' | '自动计时' | '倒计时' | '已专注' {
  if (autoTimer) return '自动计时';
  if (!countingDown) return '正计时';
  return showElapsed ? '已专注' : '倒计时';
}

export function formatMiniTimerTooltip(input: {
  actionLabel: string;
  subjectName: string;
  countdownMinutes: number;
  showElapsed: boolean;
  autoTimer?: boolean;
  autoTimerState?: string;
  todayMinutes?: number;
}): string {
  const { actionLabel, subjectName, countdownMinutes, showElapsed, autoTimer = false } = input;
  const todayText =
    typeof input.todayMinutes === 'number' && Number.isFinite(input.todayMinutes)
      ? ` · 今日 ${formatMinutesCN(input.todayMinutes)}`
      : '';
  if (autoTimer) {
    const stateText =
      input.autoTimerState === 'idle_paused'
        ? '已自动暂停，操作电脑自动继续'
        : input.autoTimerState === 'manual_paused'
          ? '已手动暂停'
          : input.autoTimerState === 'waiting'
            ? '自动待机，操作电脑自动开始'
            : '自动计时中，5 分钟无操作自动暂停';
    return `${actionLabel} · ${subjectName}${todayText} · ${stateText}（右键切换）`;
  }
  if (countdownMinutes <= 0) {
    return `${actionLabel} · ${subjectName}${todayText} · 正计时（右键切换模式）`;
  }
  const viewText = showElapsed ? '当前显示已专注' : '当前显示剩余';
  return `${actionLabel} · ${subjectName}${todayText} · 倒计时 ${formatCountdownLabel(countdownMinutes)}（${viewText}，右键切换）`;
}

export function formatCountdownLabel(minutes: number): string {
  const value = normalizeCountdownMinutes(minutes);
  if (value === 0) return '正计时';
  if (value < 60) return `${value} 分钟`;
  const hours = Math.floor(value / 60);
  const rest = value % 60;
  return rest === 0 ? `${hours} 小时` : `${hours} 小时 ${rest} 分`;
}

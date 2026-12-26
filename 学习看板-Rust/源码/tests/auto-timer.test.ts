import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_ACTIVE_WINDOW_MS,
  AUTO_IDLE_THRESHOLD_MS,
  autoTimerHint,
  autoTimerStatusLabel,
  canAutoResumeOnInput,
  computeAutoIdlePause,
  computeMidnightAutoEnd,
  localDayStartMs,
  resolveAutoTimerState,
  shouldAutoPauseForIdle,
} from '../src/lib/autoTimer.ts';

test('自动计时状态映射与文案覆盖待机、计时、自动暂停和手动暂停', () => {
  assert.equal(resolveAutoTimerState(false, 'running', false), 'off');
  assert.equal(resolveAutoTimerState(true, 'idle', false), 'waiting');
  assert.equal(resolveAutoTimerState(true, 'running', false), 'tracking');
  assert.equal(resolveAutoTimerState(true, 'paused', false), 'idle_paused');
  assert.equal(resolveAutoTimerState(true, 'paused', true), 'manual_paused');
  assert.equal(resolveAutoTimerState(true, 'idle', true), 'manual_paused');

  assert.equal(autoTimerStatusLabel('waiting'), '自动待机');
  assert.equal(autoTimerStatusLabel('tracking'), '自动计时中');
  assert.equal(autoTimerStatusLabel('idle_paused'), '已自动暂停');
  assert.equal(autoTimerStatusLabel('manual_paused'), '已手动暂停');
  assert.match(autoTimerHint('idle_paused'), /操作电脑后自动继续/);
  assert.match(autoTimerHint('manual_paused'), /手动暂停/);
});

test('连续 5 分钟无操作才触发自动暂停，不足 5 分钟保持计时', () => {
  assert.equal(shouldAutoPauseForIdle('running', AUTO_IDLE_THRESHOLD_MS - 1), false);
  assert.equal(shouldAutoPauseForIdle('running', AUTO_IDLE_THRESHOLD_MS), true);
  assert.equal(shouldAutoPauseForIdle('paused', AUTO_IDLE_THRESHOLD_MS + 60_000), false);
});

test('自动暂停精确扣除 5 分钟空闲时长并保留活跃区间', () => {
  const base = 1_700_000_000_000;
  const lastActiveAt = base + 20 * 60_000;
  const now = lastActiveAt + AUTO_IDLE_THRESHOLD_MS;
  const result = computeAutoIdlePause(
    {
      status: 'running',
      startedAt: base + 5 * 60_000,
      activeSpans: [{ startTs: base, endTs: base + 5 * 60_000 }],
    },
    now,
    now - lastActiveAt,
  );
  assert.equal(result.changed, true);
  assert.equal(result.accumulatedMs, 20 * 60_000);
  assert.equal(result.activeSpans.at(-1)?.endTs, lastActiveAt);
  const overlapIdle = result.activeSpans.reduce(
    (sum, span) =>
      sum + Math.max(0, Math.min(span.endTs, now) - Math.max(span.startTs, lastActiveAt)),
    0,
  );
  assert.equal(overlapIdle, 0);
});

test('自动恢复需要新输入、非休眠间隔且不在冷却期内', () => {
  const base = 1_000_000;
  const common = {
    now: base + 400_000,
    idleMs: 2_000,
    cooldownUntilMs: base + 300_000,
    lastPauseInputTick: 100,
    inputTick: 101,
    manualPaused: false,
  };
  assert.equal(canAutoResumeOnInput(common), true);
  assert.equal(canAutoResumeOnInput({ ...common, inputTick: 100 }), false);
  assert.equal(canAutoResumeOnInput({ ...common, manualPaused: true }), false);
  assert.equal(
    canAutoResumeOnInput({ ...common, now: base + 250_000, cooldownUntilMs: base + 300_000 }),
    false,
  );
  assert.equal(canAutoResumeOnInput({ ...common, suspendGapMs: 60_000 }), false);
  assert.equal(
    canAutoResumeOnInput({ ...common, idleMs: AUTO_ACTIVE_WINDOW_MS + 1 }),
    false,
  );
});

test('跨日自动结束将运行区间截断到今天零点之前', () => {
  const todayStart = localDayStartMs(Date.now());
  const now = todayStart + 10 * 60_000;
  const result = computeMidnightAutoEnd(
    {
      status: 'running',
      startedAt: todayStart - 5 * 60_000,
      activeSpans: [],
    },
    now,
  );
  assert.equal(result.triggered, true);
  assert.equal(result.saved, true);
  assert.equal(result.durationMs, 5 * 60_000);
  assert.deepEqual(result.activeSpans, [
    { startTs: todayStart - 5 * 60_000, endTs: todayStart },
  ]);

  const paused = computeMidnightAutoEnd(
    {
      status: 'paused',
      startedAt: null,
      activeSpans: [{ startTs: todayStart - 120_000, endTs: todayStart + 60_000 }],
    },
    now,
  );
  assert.equal(paused.triggered, true);
  assert.equal(paused.durationMs, 120_000);
  assert.deepEqual(paused.activeSpans, [
    { startTs: todayStart - 120_000, endTs: todayStart },
  ]);
});

test('跨日自动结束扣除跨夜无操作/休眠空闲', () => {
  const todayStart = localDayStartMs(Date.now());
  const now = todayStart + 7 * 3_600_000;
  const lastActive = todayStart - 10 * 60_000;
  const result = computeMidnightAutoEnd(
    {
      status: 'running',
      startedAt: todayStart - 60 * 60_000,
      activeSpans: [],
    },
    now,
    now - lastActive,
  );
  assert.equal(result.triggered, true);
  assert.equal(result.saved, true);
  assert.equal(result.durationMs, 50 * 60_000);
  assert.equal(result.activeSpans.at(-1)?.endTs, lastActive);
});

test('未跨日的计时与空闲状态不触发跨日自动结束', () => {
  const todayStart = localDayStartMs(Date.now());
  const now = todayStart + 60 * 60_000;
  const runningToday = computeMidnightAutoEnd(
    { status: 'running', startedAt: todayStart + 10_000, activeSpans: [] },
    now,
  );
  assert.equal(runningToday.triggered, false);
  const idle = computeMidnightAutoEnd(
    { status: 'idle', startedAt: null, activeSpans: [] },
    now,
  );
  assert.equal(idle.triggered, false);
});

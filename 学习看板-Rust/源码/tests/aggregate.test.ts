import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { buildDailyAggregates, buildHeatmap, getRangeBounds, getRangeStats, getStreak, getTodayMinutes, getWeekMinutes, overlapMs, sessionsInBounds, withLiveTimerSession } from '../src/lib/aggregate.ts';
import type { StudySession, TimerState } from '../src/types.ts';

test('暂停时间不计入跨日学习统计，旧记录仍按原有区间分配', () => {
  const midnight = new Date(2026, 10, 28).getTime();
  const record: StudySession = {
    id: 'test',
    subjectId: 'stm32',
    startTs: midnight - 60_000,
    endTs: midnight + 120_000,
    ms: 50_000,
    source: 'timer',
    activeSpans: [
      { startTs: midnight - 60_000, endTs: midnight - 30_000 },
      { startTs: midnight + 100_000, endTs: midnight + 120_000 },
    ],
  };
  assert.equal(overlapMs(record, record.startTs, midnight), 30_000);
  assert.equal(overlapMs(record, midnight, record.endTs), 20_000);
  assert.equal(overlapMs(record, midnight - 30_000, midnight + 100_000), 0);
  assert.equal(overlapMs({ ...record, activeSpans: undefined }, midnight, record.endTs), 33_333);
});

test('两段短记录先累计再展示，学习日与热力图不丢短记录', () => {
  const now = new Date(2026, 10, 28, 12).getTime();
  const records: StudySession[] = [0, 60_000].map((offset) => ({
    id: `short-${offset}`, subjectId: 'stm32', source: 'timer',
    startTs: now + offset, endTs: now + offset + 20_000, ms: 20_000,
  }));
  const bounds = getRangeBounds('today', '', '', records, now);
  const days = buildDailyAggregates(records, bounds, []);
  assert.equal(days.length, 1);
  assert.equal(days[0].totalMin, 40_000 / 60_000);
  assert.equal(days[0].bySubject.stm32, days[0].totalMin);
  assert.equal(getRangeStats(records, bounds).totalMin, days[0].totalMin);
  assert.equal(getRangeStats(records.slice(0, 1), bounds).studyDays, 1);
  assert.equal(getStreak(records.slice(0, 1), now), 1);
  assert.equal(buildHeatmap(records.slice(0, 1), now).find((cell) => cell.key === days[0].key)?.level, 1);
});

test('午夜不漏算且不会将次日记录并入当日', () => {
  const midnight = new Date(2026, 10, 29).getTime();
  const before: StudySession = {
    id: 'before', subjectId: 'stm32', source: 'timer',
    startTs: midnight - 1000, endTs: midnight, ms: 1000,
    activeSpans: [{ startTs: midnight - 1000, endTs: midnight }],
  };
  const after: StudySession = {
    id: 'after', subjectId: 'stm32', source: 'manual',
    startTs: midnight, endTs: midnight + 1000, ms: 1000,
  };
  const bounds = getRangeBounds('custom', '2026-11-28', '2026-11-28', [], midnight);
  assert.equal(bounds.endTs, midnight);
  assert.deepEqual(sessionsInBounds([before, after], bounds), [before]);
  assert.equal(buildDailyAggregates([before, after], bounds, [])[0].totalMin, 1000 / 60_000);
});

test('实时计时时长计入今日、本周与连续天数统计且不计入暂停空白', () => {
  const dayStart = new Date(2026, 11, 26, 0, 0, 0).getTime();
  const now = dayStart + 15 * 3_600_000;
  const saved: StudySession[] = [
    {
      id: 'saved-1',
      subjectId: 'embedded',
      startTs: dayStart + 9 * 3_600_000,
      endTs: dayStart + 9.5 * 3_600_000,
      ms: 30 * 60_000,
      source: 'timer',
    },
  ];
  const idleTimer: TimerState = {
    status: 'idle',
    subjectId: 'embedded',
    taskId: null,
    accumulatedMs: 0,
    startedAt: null,
  };
  assert.strictEqual(withLiveTimerSession(saved, idleTimer, now), saved);

  const runningTimer: TimerState = {
    status: 'running',
    subjectId: 'embedded',
    taskId: null,
    accumulatedMs: 60 * 60_000,
    startedAt: now - 30 * 60_000,
    activeSpans: [
      { startTs: dayStart + 10 * 3_600_000, endTs: dayStart + 11 * 3_600_000 },
    ],
  };
  const live = withLiveTimerSession(saved, runningTimer, now);
  assert.equal(live.length, 2);
  assert.equal(getTodayMinutes(live, now), 120);
  assert.equal(getWeekMinutes(live, now), 120);
  assert.equal(getStreak(live, now), 1);

  const pausedTimer: TimerState = {
    status: 'paused',
    subjectId: 'embedded',
    taskId: null,
    accumulatedMs: 45 * 60_000,
    startedAt: null,
    activeSpans: [
      { startTs: dayStart + 12 * 3_600_000, endTs: dayStart + 12.75 * 3_600_000 },
    ],
  };
  const livePaused = withLiveTimerSession(saved, pausedTimer, now);
  assert.equal(getTodayMinutes(livePaused, now), 75);

  const crossMidnightTimer: TimerState = {
    status: 'running',
    subjectId: 'embedded',
    taskId: null,
    accumulatedMs: 0,
    startedAt: dayStart - 20 * 60_000,
    activeSpans: [],
  };
  const crossNow = dayStart + 10 * 60_000;
  const liveCross = withLiveTimerSession([], crossMidnightTimer, crossNow);
  assert.equal(getTodayMinutes(liveCross, crossNow), 10);
  assert.equal(getWeekMinutes(liveCross, crossNow), 30);

  const legacyRunningTimer: TimerState = {
    status: 'running',
    subjectId: 'embedded',
    taskId: null,
    accumulatedMs: 5 * 3_600_000,
    startedAt: now - 30 * 60_000,
  };
  const liveLegacy = withLiveTimerSession([], legacyRunningTimer, now);
  assert.equal(getTodayMinutes(liveLegacy, now), 330);
});

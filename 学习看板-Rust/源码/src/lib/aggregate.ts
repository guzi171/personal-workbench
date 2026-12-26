import type {
  ActiveSpan,
  DateBounds,
  DayAggregate,
  HeatCell,
  RangePreset,
  StudySession,
  Subject,
  TimerState,
} from '../types';
import {
  addDays,
  dateKey,
  formatMonthDayShort,
  nextDayStart,
  parseDateKey,
  startOfDay,
  startOfWeekMonday,
} from './format.ts';

export function overlapMs(
  session: StudySession,
  startTs: number,
  endTs: number,
): number {
  if (session.activeSpans?.length) {
    return session.activeSpans.reduce(
      (total, span) => total + Math.max(0, Math.min(endTs, span.endTs) - Math.max(startTs, span.startTs)),
      0,
    );
  }
  const from = Math.max(session.startTs, startTs);
  const to = Math.min(session.endTs, endTs);
  if (to <= from || session.endTs <= session.startTs) return 0;
  return Math.round(
    (session.ms * (to - from)) / (session.endTs - session.startTs),
  );
}

export function withLiveTimerSession(
  sessions: StudySession[],
  timer: TimerState,
  now = Date.now(),
): StudySession[] {
  if (timer.status === 'idle' || !timer.subjectId) {
    return sessions;
  }

  const storedSpans: ActiveSpan[] = (timer.activeSpans ?? [])
    .filter((span) => span.startTs > 0 && span.endTs > span.startTs)
    .map((span) => ({ startTs: span.startTs, endTs: span.endTs }));
  const runningDeltaMs =
    timer.status === 'running' && timer.startedAt !== null && timer.startedAt > 0
      ? Math.max(0, now - timer.startedAt)
      : 0;

  let spans: ActiveSpan[] = [];
  if (storedSpans.length > 0 || timer.accumulatedMs <= 0) {
    spans = [...storedSpans];
    if (timer.status === 'running' && timer.startedAt !== null && timer.startedAt > 0) {
      const lastEnd = spans.length > 0 ? spans[spans.length - 1].endTs : 0;
      const startTs = Math.max(timer.startedAt, lastEnd);
      if (now > startTs) {
        spans.push({ startTs, endTs: now });
      }
    }
  }

  const liveMs =
    spans.length > 0
      ? spans.reduce((total, span) => total + (span.endTs - span.startTs), 0)
      : Math.max(0, timer.accumulatedMs) + runningDeltaMs;

  if (liveMs <= 0) {
    return sessions;
  }

  const startTs = spans.length > 0 ? spans[0].startTs : Math.max(0, now - liveMs);
  const endTs = spans.length > 0 ? spans[spans.length - 1].endTs : now;

  return [
    ...sessions,
    {
      id: '__live_timer__',
      subjectId: timer.subjectId,
      startTs,
      endTs,
      ms: liveMs,
      activeSpans: spans.length > 0 ? spans : undefined,
      source: 'timer',
    },
  ];
}

export function getRangeBounds(
  preset: RangePreset,
  customStart: string,
  customEnd: string,
  sessions: StudySession[],
  now = Date.now(),
): DateBounds {
  const today = startOfDay(now);

  if (preset === 'today') {
    return { startTs: today, endTs: nextDayStart(now) };
  }
  if (preset === '7d' || preset === '30d' || preset === '90d' || preset === '365d') {
    const days =
      preset === '7d' ? 7 : preset === '30d' ? 30 : preset === '90d' ? 90 : 365;
    return { startTs: addDays(today, -(days - 1)), endTs: nextDayStart(now) };
  }
  if (preset === 'custom') {
    const parsedStart = parseDateKey(customStart);
    const parsedEnd = parseDateKey(customEnd);
    const start = parsedStart ?? addDays(today, -6);
    const end = parsedEnd ?? today;
    return start <= end
      ? { startTs: startOfDay(start), endTs: nextDayStart(end) }
      : { startTs: startOfDay(end), endTs: nextDayStart(start) };
  }

  const earliest = sessions.reduce(
    (min, session) => Math.min(min, session.startTs),
    Number.POSITIVE_INFINITY,
  );
  const start = Number.isFinite(earliest)
    ? startOfDay(earliest)
    : addDays(today, -29);
  return { startTs: start, endTs: nextDayStart(now) };
}

export function sessionsInBounds(
  sessions: StudySession[],
  bounds: DateBounds,
): StudySession[] {
  return sessions.filter((session) => overlapMs(session, bounds.startTs, bounds.endTs) > 0);
}

export function filterBySubject(
  sessions: StudySession[],
  subjectId: string | null,
): StudySession[] {
  return subjectId
    ? sessions.filter((session) => session.subjectId === subjectId)
    : sessions;
}

export function sumMinutes(sessions: StudySession[]): number {
  return Math.round(
    sessions.reduce((sum, session) => sum + session.ms, 0) / 60_000,
  );
}

export function sumOverlapMinutes(
  sessions: StudySession[],
  startTs: number,
  endTs: number,
): number {
  return sessions.reduce(
    (sum, session) => sum + overlapMs(session, startTs, endTs),
    0,
  ) / 60_000;
}

export function getTodayMinutes(
  sessions: StudySession[],
  now = Date.now(),
): number {
  return sumOverlapMinutes(sessions, startOfDay(now), nextDayStart(now));
}

export function getWeekMinutes(
  sessions: StudySession[],
  now = Date.now(),
): number {
  return sumOverlapMinutes(
    sessions,
    startOfWeekMonday(now),
    nextDayStart(now),
  );
}

export function getRangeStats(
  sessions: StudySession[],
  bounds: DateBounds,
): { totalMin: number; studyDays: number; averageMin: number } {
  const inRange = sessionsInBounds(sessions, bounds);
  const totalMin = sumOverlapMinutes(
    inRange,
    bounds.startTs,
    bounds.endTs,
  );
  let studyDays = 0;
  let cursor = startOfDay(bounds.startTs);
  while (cursor < bounds.endTs) {
    const dayStart = Math.max(cursor, bounds.startTs);
    const dayEnd = Math.min(nextDayStart(cursor), bounds.endTs);
    if (inRange.some((session) => overlapMs(session, dayStart, dayEnd) > 0)) {
      studyDays += 1;
    }
    cursor = addDays(cursor, 1);
  }
  return {
    totalMin,
    studyDays,
    averageMin: studyDays > 0 ? totalMin / studyDays : 0,
  };
}

export function getStreak(
  sessions: StudySession[],
  now = Date.now(),
  restWeekdays: number[] = [],
): number {
  if (sessions.length === 0) return 0;
  const days = new Set<string>();
  for (const session of sessions) {
    let cursor = startOfDay(session.startTs);
    const last = startOfDay(Math.max(session.startTs, session.endTs));
    let guard = 0;
    while (cursor <= last && guard < 370) {
      if (overlapMs(session, cursor, nextDayStart(cursor)) > 0) {
        days.add(dateKey(cursor));
      }
      cursor = addDays(cursor, 1);
      guard += 1;
    }
  }
  if (days.size === 0) return 0;
  let cursor = startOfDay(now);
  if (!days.has(dateKey(cursor))) {
    cursor = addDays(cursor, -1);
  }
  let streak = 0;
  let guard = 0;
  while (guard < 3650) {
    const key = dateKey(cursor);
    if (days.has(key)) {
      streak += 1;
      cursor = addDays(cursor, -1);
      guard += 1;
      continue;
    }
    if (restWeekdays.includes(new Date(cursor).getDay())) {
      cursor = addDays(cursor, -1);
      guard += 1;
      continue;
    }
    break;
  }
  return streak;
}

export function buildDailyAggregates(
  sessions: StudySession[],
  bounds: DateBounds,
  subjects: Subject[],
): DayAggregate[] {
  const inRange = sessionsInBounds(sessions, bounds);
  const days: DayAggregate[] = [];
  let cursor = startOfDay(bounds.startTs);
  while (cursor < bounds.endTs) {
    const key = dateKey(cursor);
    const dayStart = Math.max(cursor, bounds.startTs);
    const dayEnd = Math.min(nextDayStart(cursor), bounds.endTs);
    const subjectMs: Record<string, number> = {};
    for (const subject of subjects) {
      subjectMs[subject.id] = 0;
    }
    let totalMs = 0;
    for (const session of inRange) {
      const duration = overlapMs(session, dayStart, dayEnd);
      if (duration <= 0) continue;
      subjectMs[session.subjectId] = (subjectMs[session.subjectId] ?? 0) + duration;
      totalMs += duration;
    }
    const bySubject = Object.fromEntries(Object.entries(subjectMs).map(([id, ms]) => [id, ms / 60_000]));
    days.push({ key, ts: cursor, totalMin: totalMs / 60_000, bySubject });
    cursor = addDays(cursor, 1);
  }

  return days;
}

export function getSubjectTotals(
  days: DayAggregate[],
  subjects: Subject[],
): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const subject of subjects) {
    totals[subject.id] = days.reduce(
      (sum, day) => sum + (day.bySubject[subject.id] ?? 0),
      0,
    );
  }
  return totals;
}

export function getXAxisLabels(days: DayAggregate[]): string[] {
  const interval = Math.max(1, Math.ceil(days.length / 10));
  return days.map((day, index) => {
    if (index === 0 || index === days.length - 1 || index % interval === 0) {
      return formatMonthDayShort(day.ts);
    }
    return '';
  });
}

function heatLevel(minutes: number): HeatCell['level'] {
  if (minutes <= 0) return 0;
  if (minutes <= 30) return 1;
  if (minutes <= 60) return 2;
  if (minutes <= 120) return 3;
  if (minutes <= 180) return 4;
  return 5;
}

export function buildHeatmap(
  sessions: StudySession[],
  now = Date.now(),
): HeatCell[] {
  const today = startOfDay(now);
  const currentWeekStart = startOfWeekMonday(now);
  const weeks = 53;
  const gridStart = addDays(currentWeekStart, -(weeks - 1) * 7);
  const gridEnd = addDays(currentWeekStart, 6);
  const msByDay = new Map<string, number>();

  for (const session of sessions) {
    let cursor = Math.max(startOfDay(session.startTs), gridStart);
    const last = Math.min(
      startOfDay(Math.max(session.startTs, session.endTs)),
      gridEnd,
    );
    let guard = 0;
    while (cursor <= last && guard < 370) {
      const key = dateKey(cursor);
      const duration = overlapMs(session, cursor, nextDayStart(cursor));
      if (duration > 0) {
        msByDay.set(key, (msByDay.get(key) ?? 0) + duration);
      }
      cursor = addDays(cursor, 1);
      guard += 1;
    }
  }

  return Array.from({ length: weeks * 7 }, (_, index) => {
    const ts = addDays(gridStart, index);
    const key = dateKey(ts);
    const minutes = (msByDay.get(key) ?? 0) / 60_000;
    return {
      key,
      ts,
      minutes,
      future: startOfDay(ts) > today,
      level: heatLevel(minutes),
      dayOfWeek: (new Date(ts).getDay() + 6) % 7,
    };
  });
}

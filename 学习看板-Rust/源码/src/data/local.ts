import { useCallback, useEffect, useRef, useState } from 'react';
import type { StudyDataApi } from './store';
import {
  AUTO_IDLE_THRESHOLD_MS,
  AUTO_RESTART_COOLDOWN_MS,
  computeAutoIdlePause,
  computeMidnightAutoEnd,
  resolveAutoTimerState,
} from '../lib/autoTimer';
import {
  DEFAULT_META,
  DEFAULT_SETTINGS,
  DEFAULT_TIMER,
  type AppView,
  type AutoTimerState,
  type ImportMode,
  type ImportPayload,
  type ImportResult,
  type StudyNote,
  type StudySession,
  type StudySettings,
  type StudyTask,
  type Subject,
  type TimerState,
} from '../types';

const STORAGE_KEY = 'study-board:v5-local';

type LocalState = Omit<AppView, 'elapsedMs' | 'autoTimer' | 'autoTimerState'>;

function timerSpans(timer: TimerState, now: number, limit = Infinity) {
  const spans = [...(timer.activeSpans ?? [])];
  if (timer.status === 'running' && timer.startedAt !== null) {
    const startTs = Math.max(timer.startedAt, spans[spans.length - 1]?.endTs ?? timer.startedAt);
    if (startTs < now) spans.push({ startTs, endTs: now });
  }
  const kept = [];
  let duration = 0;
  for (const span of spans) {
    const slice = Math.min(span.endTs - span.startTs, limit - duration);
    if (slice <= 0) break;
    kept.push({ startTs: span.startTs, endTs: span.startTs + slice });
    duration += slice;
  }
  return { activeSpans: kept, duration };
}

function timerSession(timer: TimerState, now: number, limit: number, note?: string): StudySession | null {
  const { activeSpans, duration } = timerSpans(timer, now, Math.min(limit, 86_400_000));
  if (duration < 1000) return null;
  return {
    id: `session-local-${now}`,
    subjectId: timer.subjectId,
    startTs: activeSpans[0].startTs,
    endTs: activeSpans[activeSpans.length - 1].endTs,
    ms: duration,
    activeSpans,
    source: 'timer',
    createdAt: now,
    taskId: timer.taskId ?? undefined,
    note: note?.trim() || undefined,
  };
}

const COLORS = [
  '#3b82f6',
  '#22c55e',
  '#f59e0b',
  '#14b8a6',
  '#ec4899',
  '#8b5cf6',
  '#f97316',
  '#64748b',
];

const PRESETS = [
  { id: 'stm32', name: 'STM32', color: '#3b82f6' },
  { id: 'lvgl', name: 'LVGL', color: '#22c55e' },
  { id: 'freertos', name: 'FreeRTOS', color: '#f59e0b' },
];

function defaultSubjects(): Subject[] {
  return PRESETS.map((subject) => ({ ...subject }));
}

function demoMode(): boolean {
  try {
    return new URLSearchParams(window.location.search).get('demo') === '1';
  } catch {
    return false;
  }
}

function demoSessions(subjects: Subject[]): StudySession[] {
  const now = Date.now();
  const day = 86_400_000;
  const sessions: StudySession[] = [];

  for (let offset = 75; offset >= 1; offset -= 1) {
    if ((offset * 5) % 7 === 0) continue;
    const count = offset % 4 === 0 ? 2 : 1;
    for (let index = 0; index < count; index += 1) {
      const start = new Date(now - offset * day);
      start.setHours(9 + index * 5, (offset * 7 + index * 11) % 50, 0, 0);
      const startTs = start.getTime();
      const minutes = 25 + ((offset * 17 + index * 23) % 95);
      const endTs = Math.min(now - 60_000, startTs + minutes * 60_000);
      if (endTs - startTs < 5 * 60_000) continue;
      sessions.push({
        id: `demo-${offset}-${index}`,
        subjectId: subjects[(offset + index) % subjects.length].id,
        startTs,
        endTs,
        ms: endTs - startTs,
        source: 'demo',
        note:
          offset % 9 === 0 && index === 0 ? '把这一节拆成能跑的例子' : undefined,
      });
    }
  }

  const todayStart = Math.max(now - 3 * 3_600_000, now - 2 * 3_600_000);
  const todayEnd = Math.min(now - 15 * 60_000, todayStart + 42 * 60_000);
  if (todayEnd - todayStart >= 5 * 60_000) {
    sessions.push({
      id: 'demo-today',
      subjectId: subjects[0].id,
      startTs: todayStart,
      endTs: todayEnd,
      ms: todayEnd - todayStart,
      source: 'demo',
    });
  }

  return sessions;
}

function makeState(): LocalState {
  const subjects = defaultSubjects();
  return {
    version: 5,
    savedAt: Date.now(),
    subjects,
    sessions: demoMode() ? demoSessions(subjects) : [],
    tasks: [],
    notes: [],
    currentTaskId: null,
    settings: { ...DEFAULT_SETTINGS },
    timer: {
      status: 'idle',
      subjectId: 'stm32',
      taskId: null,
      accumulatedMs: 0,
      startedAt: null,
    },
    restoredTimer: false,
    dataDir: 'localStorage（浏览器预览）',
    meta: { ...DEFAULT_META, onboardingDone: true },
    saveError: null,
  };
}

function readState(): LocalState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return makeState();
    const parsed = JSON.parse(raw) as Partial<LocalState>;
    if (!parsed || parsed.version !== 5 || !Array.isArray(parsed.subjects)) {
      return makeState();
    }
    const subjects = parsed.subjects.filter(
      (subject): subject is Subject =>
        Boolean(subject) &&
        typeof subject.id === 'string' &&
        typeof subject.name === 'string' &&
        typeof subject.color === 'string',
    );
    if (subjects.length === 0) return makeState();
    const ids = new Set(subjects.map((subject) => subject.id));
    const sessions = Array.isArray(parsed.sessions)
      ? parsed.sessions.filter(
          (session): session is StudySession =>
            Boolean(session) &&
            typeof session.id === 'string' &&
            ids.has(session.subjectId) &&
            Number.isFinite(session.startTs) &&
            Number.isFinite(session.endTs) &&
            Number.isFinite(session.ms) &&
            session.ms > 0,
        )
      : [];
    const tasks = Array.isArray(parsed.tasks)
      ? parsed.tasks.filter(
          (task): task is StudyTask =>
            Boolean(task) &&
            typeof task.id === 'string' &&
            typeof task.subjectId === 'string' &&
            ids.has(task.subjectId) &&
            typeof task.title === 'string' &&
            task.title.length > 0,
        )
      : [];
    const notes = Array.isArray(parsed.notes)
      ? parsed.notes.filter(
          (note): note is StudyNote =>
            Boolean(note) &&
            typeof note.id === 'string' &&
            typeof note.content === 'string' &&
            note.content.trim().length > 0,
        )
      : [];
    const taskIds = new Set(tasks.map((task) => task.id));
    const currentTaskId =
      parsed.currentTaskId && taskIds.has(parsed.currentTaskId)
        ? parsed.currentTaskId
        : null;
    const rawTimer = parsed.timer ?? DEFAULT_TIMER;
    const now = Date.now();
    const midnight = computeMidnightAutoEnd(rawTimer, now);
    const elapsed = Math.max(0, rawTimer.accumulatedMs ?? 0);
    const timer: TimerState = midnight.triggered
      ? {
          status: 'idle',
          subjectId: ids.has(rawTimer.subjectId)
            ? rawTimer.subjectId
            : subjects[0].id,
          taskId: null,
          accumulatedMs: 0,
          startedAt: null,
          activeSpans: [],
        }
      : elapsed > 1000
        ? {
            status: 'paused',
            subjectId: ids.has(rawTimer.subjectId)
              ? rawTimer.subjectId
              : subjects[0].id,
            taskId: rawTimer.taskId ?? null,
            accumulatedMs: elapsed,
            startedAt: null,
            activeSpans: rawTimer.activeSpans ?? [{
              startTs: (parsed.savedAt ?? Date.now()) - elapsed,
              endTs: parsed.savedAt ?? Date.now(),
            }],
          }
        : {
            status: 'idle',
            subjectId: ids.has(rawTimer.subjectId)
              ? rawTimer.subjectId
              : subjects[0].id,
            taskId: rawTimer.taskId ?? null,
            accumulatedMs: 0,
            startedAt: null,
          };
    let nextSessions = sessions;
    if (midnight.triggered && midnight.saved) {
      nextSessions = [
        ...sessions,
        {
          id: `session-local-midnight-${now}`,
          subjectId: timer.subjectId,
          startTs: midnight.activeSpans[0].startTs,
          endTs: midnight.activeSpans[midnight.activeSpans.length - 1].endTs,
          ms: midnight.durationMs,
          activeSpans: midnight.activeSpans,
          source: 'timer',
          createdAt: now,
          taskId: rawTimer.taskId ?? undefined,
        },
      ];
    }
    return {
      version: 5,
      savedAt: parsed.savedAt ?? Date.now(),
      subjects,
      sessions: nextSessions,
      tasks,
      notes,
      currentTaskId,
      settings: {
        goalMode:
          parsed.settings?.goalMode === 'daily' ? 'daily' : 'weekly',
        dailyGoalMin:
          typeof parsed.settings?.dailyGoalMin === 'number'
            ? parsed.settings.dailyGoalMin
            : DEFAULT_SETTINGS.dailyGoalMin,
        weeklyGoalMin:
          typeof parsed.settings?.weeklyGoalMin === 'number'
            ? parsed.settings.weeklyGoalMin
            : DEFAULT_SETTINGS.weeklyGoalMin,
        restWeekdays: Array.isArray(parsed.settings?.restWeekdays)
          ? parsed.settings.restWeekdays.filter(
              (day) => Number.isInteger(day) && day >= 0 && day <= 6,
            )
          : [],
      },
      timer,
      restoredTimer: !midnight.triggered && timer.status === 'paused',
      dataDir: parsed.dataDir ?? 'localStorage（浏览器预览）',
      meta: { ...DEFAULT_META, ...(parsed.meta ?? {}) },
      saveError: null,
    };
  } catch {
    return makeState();
  }
}

function subjectColor(index: number): string {
  return COLORS[index % COLORS.length];
}

export function useLocalStudyData(): StudyDataApi {
  const [state, setState] = useState<LocalState>(readState);
  const [actionError, setActionError] = useState<string | null>(null);
  const [tick, setTick] = useState(() => Date.now());
  const lastInputRef = useRef(Date.now());
  const cooldownUntilRef = useRef(0);
  const autoTimer = Boolean(state.meta.autoTimer);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ ...state, savedAt: Date.now() }),
      );
    } catch {
      setActionError('浏览器本地存储不可用，数据不会被保存。');
    }
  }, [state]);

  useEffect(() => {
    if (state.timer.status !== 'running') return;
    const interval = window.setInterval(() => setTick(Date.now()), 500);
    return () => window.clearInterval(interval);
  }, [state.timer.status]);

  useEffect(() => {
    const markActivity = () => {
      lastInputRef.current = Date.now();
    };
    const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'wheel'];
    for (const event of events) {
      window.addEventListener(event, markActivity, { passive: true });
    }
    const interval = window.setInterval(() => {
      const now = Date.now();
      autoRuntimeCommitRef.current((previous) => {
        const idleMs = Math.max(0, now - lastInputRef.current);
        const result = computeMidnightAutoEnd(previous.timer, now, idleMs);
        if (!result.triggered) return previous;
        cooldownUntilRef.current = now + 3_000;
        const subjectId =
          previous.subjects.find((subject) => subject.id === previous.timer.subjectId)
            ?.id ?? previous.subjects[0]?.id ?? previous.timer.subjectId;
        const sessions = result.saved
          ? [
              ...previous.sessions,
              {
                id: `session-local-midnight-${now}`,
                subjectId,
                startTs: result.activeSpans[0].startTs,
                endTs: result.activeSpans[result.activeSpans.length - 1].endTs,
                ms: result.durationMs,
                activeSpans: result.activeSpans,
                source: 'timer' as const,
                createdAt: now,
                taskId: previous.timer.taskId ?? undefined,
              },
            ]
          : previous.sessions;
        return {
          ...previous,
          sessions,
          meta: { ...previous.meta, autoTimerManualPaused: false },
          timer: {
            status: 'idle',
            subjectId,
            taskId: null,
            accumulatedMs: 0,
            startedAt: null,
            activeSpans: [],
          },
        };
      });
    }, 2_000);
    return () => {
      for (const event of events) window.removeEventListener(event, markActivity);
      window.clearInterval(interval);
    };
  }, []);

  const autoRuntimeCommitRef = useRef<(producer: (previous: LocalState) => LocalState) => void>(
    () => undefined,
  );

  useEffect(() => {
    if (!autoTimer) return;
    const markActivity = (event: Event) => {
      const now = Date.now();
      lastInputRef.current = now;
      if (now < cooldownUntilRef.current) return;
      if (event.target instanceof HTMLElement && event.target.closest('dialog[open]')) {
        return;
      }
      autoRuntimeCommitRef.current((previous) => {
        if (
          !previous.meta.autoTimer ||
          previous.meta.autoTimerManualPaused ||
          previous.subjects.length === 0 ||
          previous.timer.status === 'running'
        ) {
          return previous;
        }
        const spans = previous.timer.activeSpans ?? [];
        const lastSpanEnd = spans.length ? spans[spans.length - 1].endTs : 0;
        const startAt = Math.max(now, lastSpanEnd);
        if (previous.timer.status === 'paused') {
          return {
            ...previous,
            timer: {
              ...previous.timer,
              status: 'running',
              startedAt: startAt,
            },
          };
        }
        const currentTask = previous.tasks.find(
          (task) => task.id === previous.currentTaskId,
        );
        return {
          ...previous,
          timer: {
            status: 'running',
            subjectId:
              currentTask?.subjectId ??
              previous.subjects.find((s) => s.id === previous.timer.subjectId)?.id ??
              previous.subjects[0].id,
            taskId: currentTask?.id ?? null,
            accumulatedMs: 0,
            startedAt: startAt,
          },
        };
      });
    };
    const events: Array<keyof WindowEventMap> = [
      'pointerdown',
      'keydown',
      'wheel',
    ];
    for (const event of events) {
      window.addEventListener(event, markActivity, { passive: true });
    }
    const interval = window.setInterval(() => {
      const now = Date.now();
      const idleMs = now - lastInputRef.current;
      if (idleMs < AUTO_IDLE_THRESHOLD_MS) return;
      autoRuntimeCommitRef.current((previous) => {
        if (!previous.meta.autoTimer || previous.timer.status !== 'running') return previous;
        const paused = computeAutoIdlePause(previous.timer, now, idleMs);
        cooldownUntilRef.current = now + AUTO_RESTART_COOLDOWN_MS;
        if (paused.accumulatedMs < 1_000) {
          return {
            ...previous,
            timer: {
              status: 'idle',
              subjectId: previous.timer.subjectId,
              taskId: null,
              accumulatedMs: 0,
              startedAt: null,
              activeSpans: [],
            },
          };
        }
        return {
          ...previous,
          timer: {
            ...previous.timer,
            status: 'paused',
            accumulatedMs: paused.accumulatedMs,
            activeSpans: paused.activeSpans,
            startedAt: null,
          },
        };
      });
    }, 2_000);
    return () => {
      for (const event of events) {
        window.removeEventListener(event, markActivity);
      }
      window.clearInterval(interval);
    };
  }, [autoTimer]);

  const elapsedMs =
    state.timer.status === 'running'
      ? state.timer.accumulatedMs +
        Math.max(0, tick - (state.timer.startedAt ?? tick))
      : state.timer.accumulatedMs;

  const update = useCallback(
    (producer: (previous: LocalState) => LocalState) => {
      setState((previous) => producer(previous));
      setActionError(null);
    },
    [],
  );

  const commit = (producer: (previous: LocalState) => LocalState) => {
    const next = producer(state);
    if (next === state) return state;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...next, savedAt: Date.now() }));
    } catch {
      setActionError('无法写入浏览器本地存储，本次操作未保存。');
      return null;
    }
    setState(next);
    setActionError(null);
    return next;
  };
  const autoRuntimeCommitRefUpdate = useCallback(
    (producer: (previous: LocalState) => LocalState) => {
      setState((previous) => {
        const next = producer(previous);
        if (next === previous) return previous;
        try {
          window.localStorage.setItem(
            STORAGE_KEY,
            JSON.stringify({ ...next, savedAt: Date.now() }),
          );
          setActionError(null);
          return next;
        } catch {
          setActionError('无法写入浏览器本地存储，本次操作未保存。');
          return previous;
        }
      });
    },
    [],
  );
  autoRuntimeCommitRef.current = autoRuntimeCommitRefUpdate;

  const startTimer = async () => {
    cooldownUntilRef.current = 0;
    lastInputRef.current = Date.now();
    commit((previous) => {
      if (previous.subjects.length === 0) return previous;
      if (previous.timer.status === 'running') return previous;
      const meta = { ...previous.meta, autoTimerManualPaused: false };
      if (previous.timer.status === 'paused') {
        return {
          ...previous,
          meta,
          timer: {
            ...previous.timer,
            status: 'running',
            startedAt: Date.now(),
          },
        };
      }
      const currentTask = previous.tasks.find(
        (task) => task.id === previous.currentTaskId,
      );
      return {
        ...previous,
        meta,
        timer: {
          status: 'running',
          subjectId:
            currentTask?.subjectId ??
            previous.subjects.find(
              (subject) => subject.id === previous.timer.subjectId,
            )?.id ??
            previous.subjects[0].id,
          taskId: currentTask?.id ?? null,
          accumulatedMs: 0,
          startedAt: Date.now(),
        },
      };
    });
  };

  const pauseTimer = async () => {
    return (
      commit((previous) => {
        if (previous.timer.status !== 'running') {
          if (!previous.meta.autoTimer || previous.meta.autoTimerManualPaused) return previous;
          return { ...previous, meta: { ...previous.meta, autoTimerManualPaused: true } };
        }
        const { activeSpans, duration } = timerSpans(previous.timer, Date.now());
        return {
          ...previous,
          meta: previous.meta.autoTimer
            ? { ...previous.meta, autoTimerManualPaused: true }
            : previous.meta,
          timer: {
            ...previous.timer,
            status: 'paused',
            accumulatedMs: duration,
            activeSpans,
            startedAt: null,
          },
        };
      })?.timer ?? null
    );
  };

  const toggleTimer = async () => {
    if (state.timer.status === 'running') await pauseTimer();
    else await startTimer();
  };

  const resumeTimer = async (deductMs = 0) => {
    if (state.timer.status !== 'paused') {
      setActionError('当前没有暂停的计时。');
      return false;
    }
    cooldownUntilRef.current = 0;
    lastInputRef.current = Date.now();
    return Boolean(commit((previous) => {
      const now = Date.now();
      const duration = previous.timer.accumulatedMs - Math.max(0, deductMs);
      const spans = deductMs > 0 ? timerSpans(previous.timer, now, duration) : null;
      return {
        ...previous,
        meta: { ...previous.meta, autoTimerManualPaused: false },
        timer: {
          ...previous.timer,
          status: 'running',
          startedAt: now,
          accumulatedMs: spans?.duration ?? previous.timer.accumulatedMs,
          activeSpans: spans?.activeSpans ?? previous.timer.activeSpans,
        },
      };
    }));
  };

  const resetTimer = async () => {
    cooldownUntilRef.current = Date.now() + AUTO_RESTART_COOLDOWN_MS;
    return Boolean(commit((previous) => ({
      ...previous,
      meta: { ...previous.meta, autoTimerManualPaused: false },
      timer: {
        status: 'idle',
        subjectId:
          previous.subjects.find(
            (subject) => subject.id === previous.timer.subjectId,
          )?.id ??
          previous.subjects[0]?.id ??
          '',
        taskId: null,
        accumulatedMs: 0,
        startedAt: null,
        activeSpans: [],
      },
    })));
  };

  const setAutoTimer = async (enabled: boolean) => {
    lastInputRef.current = Date.now();
    return Boolean(commit((previous) => {
      const nextMeta = { ...previous.meta, autoTimer: enabled, autoTimerManualPaused: false };
      cooldownUntilRef.current =
        enabled && previous.timer.status !== 'running'
          ? Date.now() + AUTO_RESTART_COOLDOWN_MS * 0.6
          : 0;
      return {
        ...previous,
        meta: nextMeta,
      };
    }));
  };

  const setActiveSubject = async (subjectId: string) => {
    if (state.timer.status !== 'idle') {
      setActionError('计时进行中不能切换学习内容，请先结束本次计时。');
      return;
    }
    update((previous) => {
      const mismatch =
        previous.tasks.find((task) => task.id === previous.currentTaskId)
          ?.subjectId !== subjectId;
      return {
        ...previous,
        currentTaskId: mismatch ? null : previous.currentTaskId,
        timer: {
          ...previous.timer,
          subjectId,
          taskId: mismatch ? null : previous.timer.taskId,
        },
      };
    });
  };

  const endTimer = async (durationMs: number, note?: string) => {
    if (state.timer.status === 'idle') return null;
    const subjectId =
      state.subjects.find((subject) => subject.id === state.timer.subjectId)
        ?.id ?? state.subjects[0]?.id;
    if (!subjectId) return null;
    const session = timerSession({ ...state.timer, subjectId }, Date.now(), durationMs, note);
    cooldownUntilRef.current = Date.now() + AUTO_RESTART_COOLDOWN_MS;
    const saved = commit((previous) => ({
      ...previous,
      meta: { ...previous.meta, autoTimerManualPaused: false },
      sessions: session ? [...previous.sessions, session] : previous.sessions,
      timer: {
        status: 'idle',
        subjectId,
        taskId: null,
        accumulatedMs: 0,
        startedAt: null,
      },
    }));
    return saved ? session?.ms ?? 0 : null;
  };

  const switchSubject = async (subjectId: string, split: boolean) => {
    if (
      !state.subjects.some(
        (subject) => subject.id === subjectId && !subject.archivedAt,
      )
    ) {
      setActionError('学习内容不存在或已归档。');
      return false;
    }
    if (state.timer.status === 'idle') {
      update((previous) => ({
        ...previous,
        currentTaskId: null,
        timer: { ...previous.timer, subjectId, taskId: null },
      }));
      return true;
    }
    const endTs = Date.now();
    update((previous) => {
      const session = split ? timerSession(previous.timer, endTs, Infinity) : null;
      return {
        ...previous,
        sessions: session ? [...previous.sessions, session] : previous.sessions,
        currentTaskId: null,
        timer: {
          ...previous.timer,
          subjectId,
          taskId: null,
          accumulatedMs: split ? 0 : previous.timer.accumulatedMs,
          activeSpans: split ? [] : previous.timer.activeSpans,
          startedAt: split
            ? previous.timer.status === 'running'
              ? endTs
              : null
            : previous.timer.startedAt,
        },
      };
    });
    return true;
  };

  const addManualSession = async (input: {
    subjectId: string;
    startTs: number;
    endTs: number;
    note?: string;
  }) => {
    if (input.endTs <= input.startTs) {
      setActionError('结束时间必须晚于开始时间。');
      return false;
    }
    if (!state.subjects.some((subject) => subject.id === input.subjectId)) {
      setActionError('学习内容不存在。');
      return false;
    }
    const session: StudySession = {
      id: `session-manual-${Date.now()}`,
      subjectId: input.subjectId,
      startTs: input.startTs,
      endTs: input.endTs,
      ms: input.endTs - input.startTs,
      note: input.note?.trim() || '手动补录',
      source: 'manual',
      createdAt: Date.now(),
    };
    setState((previous) => ({
      ...previous,
      sessions: [...previous.sessions, session],
    }));
    setActionError(null);
    return true;
  };

  const updateSession = async (input: {
    id: string;
    subjectId: string;
    startTs: number;
    endTs: number;
    note?: string;
  }) => {
    if (input.endTs <= input.startTs) {
      setActionError('结束时间必须晚于开始时间。');
      return false;
    }
    if (!state.sessions.some((session) => session.id === input.id)) {
      setActionError('学习记录不存在。');
      return false;
    }
    const sessions = state.sessions.map((session) =>
      session.id === input.id
        ? {
            ...session,
            subjectId: input.subjectId,
            startTs: input.startTs,
            endTs: input.endTs,
            ...(session.startTs !== input.startTs || session.endTs !== input.endTs
              ? { ms: input.endTs - input.startTs, activeSpans: undefined }
              : {}),
            note: input.note?.trim() || undefined,
            updatedAt: Date.now(),
          }
        : session,
    );
    setState((previous) => ({ ...previous, sessions }));
    setActionError(null);
    return true;
  };

  const deleteSession = async (sessionId: string) => {
    update((previous) => ({
      ...previous,
      sessions: previous.sessions.filter((session) => session.id !== sessionId),
    }));
    return true;
  };

  const restoreSession = async (session: StudySession) => {
    update((previous) => ({
      ...previous,
      sessions: previous.sessions.some((item) => item.id === session.id)
        ? previous.sessions
        : [...previous.sessions, session],
    }));
    return true;
  };

  const addSubject = async (name: string, color: string) => {
    const safe = name.trim();
    if (!safe) return null;
    if (
      state.subjects.some(
        (subject) => subject.name.toLowerCase() === safe.toLowerCase(),
      )
    ) {
      setActionError('已有同名学习内容，请换一个名称。');
      return null;
    }
    const subject: Subject = {
      id: `subject-local-${Date.now().toString(36)}`,
      name: safe,
      color,
      createdAt: Date.now(),
    };
    update((previous) => ({
      ...previous,
      subjects: [...previous.subjects, subject],
    }));
    return subject;
  };

  const updateSubject = async (id: string, name: string, color: string) => {
    if (
      state.subjects.some(
        (subject) =>
          subject.id !== id &&
          subject.name.toLowerCase() === name.trim().toLowerCase(),
      )
    ) {
      setActionError('已有同名学习内容，请换一个名称。');
      return false;
    }
    if (!state.subjects.some((subject) => subject.id === id)) {
      setActionError('学习内容不存在。');
      return false;
    }
    const subjects = state.subjects.map((subject) =>
      subject.id === id ? { ...subject, name: name.trim(), color } : subject,
    );
    setState((previous) => ({ ...previous, subjects }));
    setActionError(null);
    return true;
  };

  const setSubjectArchived = async (id: string, archived: boolean) => {
    if (archived && state.timer.status !== 'idle' && state.timer.subjectId === id) {
      setActionError('请先结束当前项目的计时，再归档。');
      return false;
    }
    if (archived && state.subjects.filter((subject) => !subject.archivedAt).length <= 1) {
      setActionError('至少需要保留一个未归档的学习内容。');
      return false;
    }
    update((previous) => {
      const subjects = previous.subjects.map((subject) =>
        subject.id === id ? { ...subject, archivedAt: archived ? Date.now() : undefined } : subject,
      );
      const currentTask = previous.tasks.find((task) => task.id === previous.currentTaskId);
      return {
        ...previous,
        subjects,
        currentTaskId: archived && currentTask?.subjectId === id ? null : previous.currentTaskId,
        timer: archived && previous.timer.subjectId === id
          ? { ...previous.timer, subjectId: subjects.find((subject) => !subject.archivedAt)?.id ?? '', taskId: null }
          : previous.timer,
      };
    });
    return true;
  };

  const deleteSubject = async (
    id: string,
    mode: 'delete' | 'reassign',
    targetId?: string,
  ) => {
    if (state.subjects.length <= 1) {
      setActionError('至少需要保留一个学习内容。');
      return false;
    }
    if (state.timer.status !== 'idle' && state.timer.subjectId === id) {
      setActionError('计时中的学习内容不能删除。');
      return false;
    }
    if (!state.subjects.some((subject) => subject.id === id)) return false;
    update((previous) => {
      const subjects = previous.subjects.filter((subject) => subject.id !== id);
      const sessions =
        mode === 'reassign' && targetId
          ? previous.sessions.map((session) =>
              session.subjectId === id
                ? { ...session, subjectId: targetId }
                : session,
            )
          : previous.sessions.filter((session) => session.subjectId !== id);
      const removedTasks = new Set(
        previous.tasks
          .filter((task) => task.subjectId === id)
          .map((task) => task.id),
      );
      return {
        ...previous,
        subjects,
        sessions: sessions.map((session) =>
          session.taskId && removedTasks.has(session.taskId)
            ? { ...session, taskId: undefined }
            : session,
        ),
        tasks: previous.tasks.filter((task) => task.subjectId !== id),
        currentTaskId:
          previous.currentTaskId && removedTasks.has(previous.currentTaskId)
            ? null
            : previous.currentTaskId,
        timer:
          previous.timer.subjectId === id
            ? {
                ...previous.timer,
                subjectId: subjects[0]?.id ?? '',
                taskId: null,
              }
            : previous.timer,
      };
    });
    return true;
  };

  const setGoalSettings = async (goal: StudySettings) => {
    update((previous) => ({
      ...previous,
      settings: {
        goalMode: goal.goalMode,
        dailyGoalMin: Math.max(15, Math.min(720, goal.dailyGoalMin)),
        weeklyGoalMin: Math.max(30, Math.min(5040, goal.weeklyGoalMin)),
        restWeekdays: goal.restWeekdays,
      },
    }));
    return true;
  };

  const completeOnboarding = async (
    names: string[],
    goal: StudySettings,
  ) => {
    if (state.meta.onboardingDone) return false;
    const cleaned = Array.from(
      new Set(names.map((name) => name.trim()).filter(Boolean)),
    );
    const finalNames = cleaned.length > 0 ? cleaned : PRESETS.map((item) => item.name);
    const subjects: Subject[] = finalNames.map((name, index) => ({
      id: `subject-${Date.now().toString(36)}-${index}`,
      name,
      color: subjectColor(index),
      createdAt: Date.now(),
    }));
    return Boolean(commit(() => ({
      ...makeState(),
      subjects,
      settings: {
        goalMode: goal.goalMode,
        dailyGoalMin: Math.max(15, Math.min(720, goal.dailyGoalMin)),
        weeklyGoalMin: Math.max(30, Math.min(5040, goal.weeklyGoalMin)),
        restWeekdays: goal.restWeekdays,
      },
      timer: {
        status: 'idle',
        subjectId: subjects[0].id,
        taskId: null,
        accumulatedMs: 0,
        startedAt: null,
      },
      meta: { ...DEFAULT_META, autoTimer: Boolean(state.meta.autoTimer), onboardingDone: true },
    })));
  };

  const importData = async (
    payload: ImportPayload,
    mode: ImportMode,
  ): Promise<ImportResult | null> => {
    const subjects = payload.subjects.filter(
      (subject) => subject && subject.id && subject.name,
    );
    if (subjects.length === 0) {
      setActionError('导入文件里没有可用学习内容。');
      return null;
    }
    const ids = new Set(subjects.map((subject) => subject.id));
    const incoming = payload.sessions.filter(
      (session) =>
        session &&
        ids.has(session.subjectId) &&
        Number.isFinite(session.startTs) &&
        Number.isFinite(session.endTs) &&
        session.endTs > session.startTs,
    );
    if (mode === 'replace') {
      setState((previous) => ({
        ...previous,
        subjects: subjects.map((subject) => ({ ...subject })),
        sessions: incoming.map((session) => ({
          ...session,
          taskId: undefined,
          source: session.source ?? 'manual',
        })),
        tasks: [],
        currentTaskId: null,
            settings: payload.settings
          ? { ...DEFAULT_SETTINGS, ...payload.settings }
          : previous.settings,
        timer: { ...DEFAULT_TIMER, subjectId: subjects[0].id },
        meta: { ...previous.meta, onboardingDone: true },
      }));
      setActionError(null);
      return {
        subjectsAdded: subjects.length,
        sessionsAdded: incoming.length,
        sessionsSkipped: 0,
        mode,
      };
    }

    const nextSubjects = [...state.subjects];
    const map = new Map<string, string>();
    for (const subject of subjects) {
      const existing = nextSubjects.find(
        (item) =>
          item.id === subject.id ||
          item.name.toLowerCase() === subject.name.toLowerCase(),
      );
      if (existing) {
        map.set(subject.id, existing.id);
      } else {
        nextSubjects.push(subject);
        map.set(subject.id, subject.id);
      }
    }
    const existingIds = new Set(state.sessions.map((session) => session.id));
    const nextSessions = [...state.sessions];
    let added = 0;
    let skipped = 0;
    for (const session of incoming) {
      const subjectId = map.get(session.subjectId);
      if (!subjectId || existingIds.has(session.id)) {
        skipped += 1;
        continue;
      }
      existingIds.add(session.id);
      nextSessions.push({ ...session, subjectId });
      added += 1;
    }
    setState((previous) => ({
      ...previous,
      subjects: nextSubjects,
      sessions: nextSessions,
      meta: { ...previous.meta, onboardingDone: true },
    }));
    setActionError(null);
    return {
      subjectsAdded: subjects.length,
      sessionsAdded: added,
      sessionsSkipped: skipped,
      mode,
    };
  };

  const clearData = async (scope: 'sessions' | 'all') => {
    update((previous) => {
      if (scope === 'sessions') {
        return {
          ...previous,
          sessions: [],
          timer: { ...DEFAULT_TIMER, subjectId: previous.subjects[0]?.id ?? '' },
        };
      }
      const subjects = defaultSubjects();
      return {
        ...previous,
        subjects,
        sessions: [],
        tasks: [],
        notes: [],
        currentTaskId: null,
            settings: { ...DEFAULT_SETTINGS },
        timer: { ...DEFAULT_TIMER, subjectId: subjects[0].id },
        meta: { ...previous.meta, onboardingDone: true },
      };
    });
    return true;
  };

  const addNote = async (content: string) => {
    const text = content.trim();
    if (!text) return false;
    const now = Date.now();
    return Boolean(commit((previous) => ({
      ...previous,
      notes: [
        ...previous.notes,
        {
          id: `note-local-${now.toString(36)}`,
          content: text,
          createdAt: now,
          updatedAt: now,
        },
      ],
    })));
  };

  const updateNote = async (id: string, content: string) => {
    const text = content.trim();
    if (!text) return false;
    return Boolean(commit((previous) => ({
      ...previous,
      notes: previous.notes.map((note) =>
        note.id === id
          ? { ...note, content: text, updatedAt: Date.now() }
          : note,
      ),
    })));
  };

  const deleteNote = async (id: string) => {
    return Boolean(commit((previous) => ({
      ...previous,
      notes: previous.notes.filter((note) => note.id !== id),
    })));
  };

  const setNotePinned = async (id: string, pinned: boolean) => {
    return Boolean(commit((previous) => ({
      ...previous,
      notes: previous.notes.map((note) =>
        note.id === id ? { ...note, pinned } : note,
      ),
    })));
  };

  const autoTimerState: AutoTimerState = resolveAutoTimerState(
    autoTimer,
    state.timer.status,
    Boolean(state.meta.autoTimerManualPaused),
  );

  return {
    subjects: state.subjects,
    sessions: state.sessions,
    notes: state.notes,
    settings: state.settings,
    timer: state.timer,
    elapsedMs,
    autoTimer,
    autoTimerState,
    isLoading: false,
    restoredTimer: state.restoredTimer,
    dataDir: state.dataDir,
    meta: state.meta,
    saveError: null,
    actionError,
    idleNotice: null,
    trayHint: 0,
    clearActionError: () => setActionError(null),
    clearIdleNotice: () => undefined,
    startTimer,
    pauseTimer,
    toggleTimer,
    resumeTimer,
    resetTimer,
    setAutoTimer,
    setActiveSubject,
    switchSubject,
    endTimer,
    addManualSession,
    updateSession,
    deleteSession,
    restoreSession,
    addSubject,
    updateSubject,
    setSubjectArchived,
    deleteSubject,
    setGoalSettings,
    addNote,
    updateNote,
    deleteNote,
    setNotePinned,
    importData,
    clearData,
    completeOnboarding,
    retrySave: async () => undefined,
  };
}

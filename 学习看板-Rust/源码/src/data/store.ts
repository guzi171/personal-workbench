import { useCallback, useEffect, useState } from 'react';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { isTauri } from '../lib/desktop';
import * as commands from '../lib/commands';
import {
  DEFAULT_META,
  DEFAULT_SETTINGS,
  DEFAULT_TIMER,
  type AppMeta,
  type AppView,
  type IdleNotice,
  type ImportMode,
  type ImportPayload,
  type ImportResult,
  type StudyNote,
  type StudySession,
  type StudySettings,
  type StudyTask,
  type Subject,
  type TaskStatus,
  type TimerState,
} from '../types';
import { useLocalStudyData } from './local';

export interface StudyDataApi {
  subjects: Subject[];
  sessions: StudySession[];
  tasks: StudyTask[];
  notes: StudyNote[];
  currentTaskId: string | null;
  settings: StudySettings;
  timer: TimerState;
  elapsedMs: number;
  isLoading: boolean;
  restoredTimer: boolean;
  dataDir: string;
  meta: AppMeta;
  saveError: string | null;
  actionError: string | null;
  idleNotice: IdleNotice | null;
  trayHint: number;
  clearActionError: () => void;
  clearIdleNotice: () => void;
  startTimer: () => Promise<void>;
  pauseTimer: () => Promise<TimerState | null>;
  toggleTimer: () => Promise<void>;
  resumeTimer: (deductMs?: number) => Promise<boolean>;
  resetTimer: () => Promise<boolean>;
  setActiveSubject: (subjectId: string) => Promise<void>;
  switchSubject: (subjectId: string, split: boolean) => Promise<boolean>;
  endTimer: (durationMs: number, note?: string) => Promise<number | null>;
  addManualSession: (input: {
    subjectId: string;
    startTs: number;
    endTs: number;
    note?: string;
  }) => Promise<boolean>;
  updateSession: (input: {
    id: string;
    subjectId: string;
    startTs: number;
    endTs: number;
    note?: string;
  }) => Promise<boolean>;
  deleteSession: (sessionId: string) => Promise<boolean>;
  restoreSession: (session: StudySession) => Promise<boolean>;
  addSubject: (name: string, color: string) => Promise<Subject | null>;
  updateSubject: (id: string, name: string, color: string) => Promise<boolean>;
  setSubjectArchived: (id: string, archived: boolean) => Promise<boolean>;
  deleteSubject: (
    id: string,
    mode: 'delete' | 'reassign',
    targetId?: string,
  ) => Promise<boolean>;
  setGoalSettings: (goal: StudySettings) => Promise<boolean>;
  addNote: (content: string) => Promise<boolean>;
  updateNote: (id: string, content: string) => Promise<boolean>;
  deleteNote: (id: string) => Promise<boolean>;
  setNotePinned: (id: string, pinned: boolean) => Promise<boolean>;
  importData: (
    payload: ImportPayload,
    mode: ImportMode,
  ) => Promise<ImportResult | null>;
  clearData: (scope: 'sessions' | 'all') => Promise<boolean>;
  completeOnboarding: (names: string[], goal: StudySettings) => Promise<boolean>;
  addTask: (
    subjectId: string,
    parentId: string | null,
    title: string,
  ) => Promise<StudyTask | null>;
  updateTask: (
    id: string,
    title: string,
    note: string | undefined,
    status: TaskStatus,
  ) => Promise<boolean>;
  deleteTask: (id: string) => Promise<boolean>;
  moveTask: (
    id: string,
    action: 'up' | 'down' | 'indent' | 'outdent',
  ) => Promise<boolean>;
  setCurrentTask: (id: string | null) => Promise<boolean>;
  startTaskTimer: (id: string) => Promise<boolean>;
  retrySave: () => Promise<void>;
}

function errorMessage(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message;
  return '操作失败，请重试。';
}

function useDesktopStudyData(): StudyDataApi {
  const [view, setView] = useState<AppView | null>(null);
  const [minDelayDone, setMinDelayDone] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [idleNotice, setIdleNotice] = useState<IdleNotice | null>(null);
  const [trayHint, setTrayHint] = useState(0);

  useEffect(() => {
    const timeout = window.setTimeout(() => setMinDelayDone(true), 360);
    return () => window.clearTimeout(timeout);
  }, []);

  useEffect(() => {
    let disposed = false;
    const unlisteners: UnlistenFn[] = [];
    const register = (unlisten: UnlistenFn) => {
      if (disposed) unlisten();
      else unlisteners.push(unlisten);
    };

    void (async () => {
      try {
        const state = await commands.getAppState();
        if (!disposed) setView(state);
      } catch (error) {
        if (!disposed) setActionError(errorMessage(error));
      }
    })();

    void listen<AppView>('study://state', (event) => setView(event.payload)).then(
      register,
    );
    void listen<IdleNotice>('study://idle', (event) =>
      setIdleNotice(event.payload),
    ).then(register);
    void listen<{ error: string | null }>('study://save-status', (event) => {
      if (event.payload.error) setActionError(event.payload.error);
      void commands
        .getAppState()
        .then((state) => setView(state))
        .catch(() => undefined);
    }).then(register);
    void listen('study://tray-hint', () => setTrayHint((value) => value + 1)).then(
      register,
    );

    return () => {
      disposed = true;
      for (const unlisten of unlisteners) unlisten();
    };
  }, []);

  const apply = useCallback(async (promise: Promise<AppView>) => {
    try {
      const next = await promise;
      setView(next);
      setActionError(null);
      return next;
    } catch (error) {
      setActionError(errorMessage(error));
      return null;
    }
  }, []);

  const run = useCallback(
    async (promise: Promise<AppView>) => {
      await apply(promise);
    },
    [apply],
  );

  const timer = view?.timer ?? DEFAULT_TIMER;
  const elapsedMs = timer.accumulatedMs;

  return {
    subjects: view?.subjects ?? [],
    sessions: view?.sessions ?? [],
    tasks: view?.tasks ?? [],
    notes: view?.notes ?? [],
    currentTaskId: view?.currentTaskId ?? null,
    settings: view?.settings ?? DEFAULT_SETTINGS,
    timer,
    elapsedMs,
    isLoading: !view || !minDelayDone,
    restoredTimer: view?.restoredTimer ?? false,
    dataDir: view?.dataDir ?? '',
    meta: view?.meta ?? DEFAULT_META,
    saveError: view?.saveError ?? null,
    actionError,
    idleNotice,
    trayHint,
    clearActionError: () => setActionError(null),
    clearIdleNotice: () => setIdleNotice(null),
    startTimer: async () => run(commands.startTimer()),
    pauseTimer: async () => (await apply(commands.pauseTimer()))?.timer ?? null,
    toggleTimer: async () => run(commands.toggleTimer()),
    resumeTimer: async (deductMs) => Boolean(await apply(commands.resumeTimer(deductMs))),
    resetTimer: async () => Boolean(await apply(commands.resetTimer())),
    setActiveSubject: async (subjectId) => {
      await run(commands.setActiveSubject(subjectId));
    },
    switchSubject: async (subjectId, split) => {
      return Boolean(await apply(commands.switchTimerSubject(subjectId, split)));
    },
    endTimer: async (durationMs, note) => {
      try {
        const result = await commands.endTimer(durationMs, note);
        setView(result.view);
        setActionError(null);
        return result.session?.ms ?? 0;
      } catch (error) {
        setActionError(errorMessage(error));
        return null;
      }
    },
    addManualSession: async (input) => {
      return Boolean(await apply(commands.addManualSession(input)));
    },
    updateSession: async (input) => {
      return Boolean(await apply(commands.updateSession(input)));
    },
    deleteSession: async (sessionId) => {
      return Boolean(await apply(commands.deleteSession(sessionId)));
    },
    restoreSession: async (session) => {
      return Boolean(await apply(commands.restoreSession(session)));
    },
    addSubject: async (name, color) => {
      const next = await apply(commands.addSubject(name, color));
      if (!next) return null;
      return (
        next.subjects.find(
          (subject) => subject.name.toLowerCase() === name.trim().toLowerCase(),
        ) ?? next.subjects[next.subjects.length - 1] ?? null
      );
    },
    updateSubject: async (id, name, color) => {
      return Boolean(await apply(commands.updateSubject(id, name, color)));
    },
    setSubjectArchived: async (id, archived) => {
      return Boolean(await apply(commands.setSubjectArchived(id, archived)));
    },
    deleteSubject: async (id, mode, targetId) => {
      return Boolean(await apply(commands.deleteSubject(id, mode, targetId)));
    },
    setGoalSettings: async (goal) => {
      return Boolean(await apply(commands.setGoalSettings(goal)));
    },
    addNote: async (content) => {
      return Boolean(await apply(commands.addNote(content)));
    },
    updateNote: async (id, content) => {
      return Boolean(await apply(commands.updateNote(id, content)));
    },
    deleteNote: async (id) => {
      return Boolean(await apply(commands.deleteNote(id)));
    },
    setNotePinned: async (id, pinned) => {
      return Boolean(await apply(commands.setNotePinned(id, pinned)));
    },
    importData: async (payload, mode) => {
      try {
        const response = await commands.importData(payload, mode);
        setView(response.view);
        setActionError(null);
        return response.result;
      } catch (error) {
        setActionError(errorMessage(error));
        return null;
      }
    },
    clearData: async (scope) => {
      return Boolean(await apply(commands.clearData(scope)));
    },
    completeOnboarding: async (names, goal) => Boolean(await apply(commands.completeOnboarding(names, goal))),
    addTask: async (subjectId, parentId, title) => {
      try {
        const result = await commands.addTask(subjectId, parentId, title);
        setView(result.view);
        setActionError(null);
        return result.task;
      } catch (error) {
        setActionError(errorMessage(error));
        return null;
      }
    },
    updateTask: async (id, title, note, status) => {
      return Boolean(await apply(commands.updateTask(id, title, note, status)));
    },
    deleteTask: async (id) => {
      return Boolean(await apply(commands.deleteTask(id)));
    },
    moveTask: async (id, action) => {
      return Boolean(await apply(commands.moveTask(id, action)));
    },
    setCurrentTask: async (id) => {
      return Boolean(await apply(commands.setCurrentTask(id)));
    },
    startTaskTimer: async (id) => {
      return Boolean(await apply(commands.startTaskTimer(id)));
    },
    retrySave: async () => {
      await run(commands.retrySave());
    },
  };
}

export const useStudyData: () => StudyDataApi = isTauri()
  ? useDesktopStudyData
  : useLocalStudyData;

export type SessionSource = 'timer' | 'manual' | 'device' | 'demo';

export interface Subject {
  id: string;
  name: string;
  color: string;
  createdAt?: number;
  archivedAt?: number;
}

export interface ActiveSpan {
  startTs: number;
  endTs: number;
}

export interface StudySession {
  id: string;
  subjectId: string;
  startTs: number;
  endTs: number;
  ms: number;
  activeSpans?: ActiveSpan[];
  note?: string;
  source: SessionSource;
  createdAt?: number;
  updatedAt?: number;
  clientId?: string;
  clientSeq?: number;
  taskId?: string | null;
}

export interface StudyNote {
  id: string;
  content: string;
  createdAt?: number;
  updatedAt?: number;
  pinned?: boolean;
}

export type TaskStatus = 'todo' | 'doing' | 'done';

export interface StudyTask {
  id: string;
  subjectId: string;
  parentId?: string | null;
  title: string;
  note?: string;
  status: TaskStatus;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
  completedAt?: number | null;
}

export type GoalMode = 'weekly' | 'daily';

export interface StudySettings {
  goalMode: GoalMode;
  dailyGoalMin: number;
  weeklyGoalMin: number;
  restWeekdays: number[];
}

export interface AppMeta {
  onboardingDone: boolean;
  trayHintShown: boolean;
  lastGoalNotifiedDay?: string;
  autoTimer?: boolean;
  autoTimerManualPaused?: boolean;
}

export type TimerStatus = 'idle' | 'running' | 'paused';

export type AutoTimerState =
  | 'off'
  | 'waiting'
  | 'tracking'
  | 'idle_paused'
  | 'manual_paused';

export interface TimerState {
  activeSpans?: ActiveSpan[];
  status: TimerStatus;
  subjectId: string;
  taskId: string | null;
  accumulatedMs: number;
  startedAt: number | null;
}

export type RangePreset = 'today' | '7d' | '30d' | '90d' | '365d' | 'all' | 'custom';

export interface DayAggregate {
  key: string;
  ts: number;
  totalMin: number;
  bySubject: Record<string, number>;
}

export interface HeatCell {
  key: string;
  ts: number;
  minutes: number;
  future: boolean;
  level: 0 | 1 | 2 | 3 | 4 | 5;
  dayOfWeek: number;
}

export interface DateBounds {
  startTs: number;
  endTs: number;
}

export interface ImportPayload {
  subjects: Subject[];
  sessions: StudySession[];
  settings?: StudySettings;
}

export type ImportMode = 'merge' | 'replace';

export interface ImportResult {
  subjectsAdded: number;
  sessionsAdded: number;
  sessionsSkipped: number;
  mode: ImportMode | string;
}

export interface IdleNotice {
  awayMs: number;
  awayStartTs: number;
  minutes: number;
  subjectId: string;
  subjectName: string;
}

export interface MidnightEndedNotice {
  durationMs: number;
  subjectId: string;
  subjectName: string;
  saved: boolean;
}

export interface AppView {
  version: number;
  savedAt: number;
  subjects: Subject[];
  sessions: StudySession[];
  tasks: StudyTask[];
  notes: StudyNote[];
  currentTaskId: string | null;
  settings: StudySettings;
  timer: TimerState;
  elapsedMs: number;
  autoTimer: boolean;
  autoTimerState: AutoTimerState;
  restoredTimer: boolean;
  dataDir: string;
  meta: AppMeta;
  saveError: string | null;
}

export interface EndTimerResult {
  view: AppView;
  saved: boolean;
  session: StudySession | null;
}

export interface TaskResult {
  view: AppView;
  task: StudyTask;
}

export interface ImportResponse {
  view: AppView;
  result: ImportResult;
}

export type ToastTone = 'success' | 'error' | 'info';

export interface ToastMessage {
  id: number;
  message: string;
  tone: ToastTone;
  actionLabel?: string;
  onAction?: () => void;
}

export const DEFAULT_SETTINGS: StudySettings = {
  goalMode: 'weekly',
  dailyGoalMin: 60,
  weeklyGoalMin: 600,
  restWeekdays: [],
};

export const DEFAULT_META: AppMeta = {
  onboardingDone: true,
  trayHintShown: false,
};

export const DEFAULT_TIMER: TimerState = {
  status: 'idle',
  subjectId: '',
  taskId: null,
  accumulatedMs: 0,
  startedAt: null,
};

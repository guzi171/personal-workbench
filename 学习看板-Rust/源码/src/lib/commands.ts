import { invoke } from '@tauri-apps/api/core';
import type {
  AppView,
  EndTimerResult,
  ImportMode,
  ImportPayload,
  ImportResponse,
  StudySession,
  StudySettings,
  TaskResult,
  TaskStatus,
} from '../types';

export const getAppState = () => invoke<AppView>('get_app_state');

export const completeOnboarding = (names: string[], goal: StudySettings) =>
  invoke<AppView>('complete_onboarding', {
    names,
    goalMode: goal.goalMode,
    dailyGoalMin: goal.dailyGoalMin,
    weeklyGoalMin: goal.weeklyGoalMin,
    restWeekdays: goal.restWeekdays,
  });

export const startTimer = () => invoke<AppView>('start_timer');
export const pauseTimer = () => invoke<AppView>('pause_timer');
export const toggleTimer = () => invoke<AppView>('toggle_timer');
export const resumeTimer = (deductMs = 0) => invoke<AppView>('resume_timer', { deductMs });
export const resetTimer = () => invoke<AppView>('reset_timer');

export const setActiveSubject = (subjectId: string) =>
  invoke<AppView>('set_active_subject', { subjectId });

export const switchTimerSubject = (subjectId: string, split: boolean) =>
  invoke<AppView>('switch_timer_subject', { subjectId, split });


export const endTimer = (durationMs: number, note?: string) =>
  invoke<EndTimerResult>('end_timer', { durationMs, note });

export const addManualSession = (input: {
  subjectId: string;
  startTs: number;
  endTs: number;
  note?: string;
}) => invoke<AppView>('add_manual_session', input);

export const updateSession = (input: {
  id: string;
  subjectId: string;
  startTs: number;
  endTs: number;
  note?: string;
}) => invoke<AppView>('update_session', input);

export const deleteSession = (id: string) =>
  invoke<AppView>('delete_session', { id });

export const restoreSession = (session: StudySession) =>
  invoke<AppView>('restore_session', { session });

export const addSubject = (name: string, color: string) =>
  invoke<AppView>('add_subject', { name, color });

export const updateSubject = (id: string, name: string, color: string) =>
  invoke<AppView>('update_subject', { id, name, color });

export const setSubjectArchived = (id: string, archived: boolean) =>
  invoke<AppView>('set_subject_archived', { id, archived });

export const deleteSubject = (
  id: string,
  mode: 'delete' | 'reassign',
  targetId?: string,
) => invoke<AppView>('delete_subject', { id, mode, targetId });

export const addTask = (
  subjectId: string,
  parentId: string | null,
  title: string,
) => invoke<TaskResult>('add_task', { subjectId, parentId, title });

export const updateTask = (
  id: string,
  title: string,
  note: string | undefined,
  status: TaskStatus,
) => invoke<AppView>('update_task', { id, title, note, status });

export const deleteTask = (id: string) =>
  invoke<AppView>('delete_task', { id });

export const moveTask = (id: string, action: 'up' | 'down' | 'indent' | 'outdent') =>
  invoke<AppView>('move_task', { id, action });

export const addNote = (content: string) =>
  invoke<AppView>('add_note', { content });

export const updateNote = (id: string, content: string) =>
  invoke<AppView>('update_note', { id, content });

export const deleteNote = (id: string) =>
  invoke<AppView>('delete_note', { id });

export const setNotePinned = (id: string, pinned: boolean) =>
  invoke<AppView>('set_note_pinned', { id, pinned });

export const setCurrentTask = (id: string | null) =>
  invoke<AppView>('set_current_task', { id });

export const startTaskTimer = (id: string) =>
  invoke<AppView>('start_task_timer', { id });

export const setGoalSettings = (goal: StudySettings) =>
  invoke<AppView>('set_goal_settings', {
    goalMode: goal.goalMode,
    dailyGoalMin: goal.dailyGoalMin,
    weeklyGoalMin: goal.weeklyGoalMin,
    restWeekdays: goal.restWeekdays,
  });

export const importData = (payload: ImportPayload, mode: ImportMode) =>
  invoke<ImportResponse>('import_data', { payload, mode });

export const clearData = (scope: 'sessions' | 'all') =>
  invoke<AppView>('clear_data', { scope });

export const exportToPath = (kind: 'json' | 'csv', path: string) =>
  invoke<void>('export_to_path', { kind, path });

export const exportFullBackup = (path: string) =>
  invoke<void>('export_full_backup', { path });

export const restoreBackup = (path: string) => invoke<AppView>('restore_backup', { path });

export const openDataDir = () => invoke<void>('open_data_dir');

export const setWindowTheme = (dark: boolean) =>
  invoke<void>('set_window_theme', { dark });

export const windowAction = (action: 'minimize' | 'maximize' | 'close') =>
  invoke<void>('window_action', { action });

export const startWindowDrag = () => invoke<void>('start_window_drag');

export const setMiniTimer = (enabled: boolean) =>
  invoke<void>('set_mini_timer', { enabled });

export const showMiniMenu = (input: {
  countdownMinutes: number;
  showElapsed: boolean;
  timerStatus: string;
}) => invoke<void>('show_mini_menu', input);

export const getTaskbarTheme = () => invoke<boolean>('get_taskbar_theme');

export const getAutostart = () => invoke<boolean>('get_autostart');

export const setAutostart = (enabled: boolean) =>
  invoke<boolean>('set_autostart', { enabled });

export const retrySave = () => invoke<AppView>('retry_save');

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  installMode: 'portable' | 'installer' | string;
  notes: string;
  publishedAt: string;
  downloadUrl: string;
  sha256: string;
}

export const checkForUpdates = (manifestUrl?: string) =>
  invoke<UpdateCheckResult>('check_for_updates', {
    manifestUrl: manifestUrl?.trim() ? manifestUrl.trim() : null,
  });

export const installUpdate = (manifestUrl?: string) =>
  invoke<string>('install_update', {
    manifestUrl: manifestUrl?.trim() ? manifestUrl.trim() : null,
  });

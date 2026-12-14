import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  X,
} from 'lucide-react';
import type {
  StudySession,
  StudySettings,
  Subject,
  TimerStatus,
  ToastTone,
} from '../types';
import { ThemeSection } from './settings/ThemeSection';
import { GoalSection } from './settings/GoalSection';
import { SubjectsSection } from './settings/SubjectsSection';
import { StartupSection } from './settings/StartupSection';
import { DataSection } from './settings/DataSection';
import { UpdateSection } from './settings/UpdateSection';
import { getAutostart, setAutostart, type UpdateCheckResult } from '../lib/commands';
import { isTauri } from '../lib/desktop';
import type { ThemeId } from '../hooks/useTheme';

const SUBJECT_COLORS = [
  '#3b82f6',
  '#22c55e',
  '#f59e0b',
  '#14b8a6',
  '#ec4899',
  '#8b5cf6',
  '#f97316',
  '#64748b',
];

interface SettingsDrawerProps {
  open: boolean;
  inline?: boolean;
  onClose: () => void;
  subjects: Subject[];
  sessions: StudySession[];
  settings: StudySettings;
  dataDir: string;
  timerStatus: TimerStatus;
  activeSubjectId: string;
  subjectAction: 'add' | 'manage' | null;
  theme: ThemeId;
  onThemeChange: (theme: ThemeId) => void;
  onGoalChange: (goal: StudySettings) => Promise<boolean>;
  onAddSubject: (name: string, color: string) => Promise<Subject | null>;
  onUpdateSubject: (id: string, name: string, color: string) => Promise<boolean>;
  onArchiveSubject: (id: string, archived: boolean) => Promise<boolean>;
  onDeleteSubject: (
    id: string,
    mode: 'delete' | 'reassign',
    targetId?: string,
  ) => Promise<boolean>;
  onExportJson: () => void;
  onExportFullBackup?: () => void;
  onRestoreBackup?: () => void;
  onClearAll: (scope: 'sessions' | 'all') => Promise<boolean>;
  onOpenDataDir: () => void;
  onNotify: (message: string, tone?: ToastTone) => void;
  miniTimerEnabled: boolean;
  onMiniTimerChange: (enabled: boolean) => Promise<boolean>;
  availableUpdate?: UpdateCheckResult | null;
}


export function SettingsDrawer({
  open,
  inline = false,
  onClose,
  subjects,
  sessions,
  settings,
  dataDir,
  timerStatus,
  activeSubjectId,
  subjectAction,
  theme,
  onThemeChange,
  onGoalChange,
  onAddSubject,
  onUpdateSubject,
  onArchiveSubject,
  onDeleteSubject,
  onExportJson,
  onExportFullBackup,
  onRestoreBackup,
  onClearAll,
  onOpenDataDir,
  onNotify,
  miniTimerEnabled,
  onMiniTimerChange,
  availableUpdate = null,
}: SettingsDrawerProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const subjectsHeadingRef = useRef<HTMLHeadingElement>(null);
  const goalErrorId = useId();
  const subjectErrorId = useId();

  const [goalMode, setGoalMode] = useState(settings.goalMode);
  const [dailyInput, setDailyInput] = useState(String(settings.dailyGoalMin));
  const [weeklyHours, setWeeklyHours] = useState(
    String(Math.round((settings.weeklyGoalMin / 60) * 10) / 10),
  );
  const [restDays, setRestDays] = useState<number[]>(settings.restWeekdays);
  const [goalError, setGoalError] = useState('');
  const [adding, setAdding] = useState(subjectAction === 'add');
  const [subjectName, setSubjectName] = useState('');
  const [subjectColor, setSubjectColor] = useState(SUBJECT_COLORS[3]);
  const [subjectError, setSubjectError] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState(SUBJECT_COLORS[0]);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleteMode, setDeleteMode] = useState<'delete' | 'reassign'>('delete');
  const [deleteTargetId, setDeleteTargetId] = useState('');
  const [clearArmed, setClearArmed] = useState(false);
  const [autostart, setAutostartState] = useState<boolean | null>(null);
  const [autostartBusy, setAutostartBusy] = useState(false);
  const [autostartError, setAutostartError] = useState('');

  const sessionCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const session of sessions) {
      counts[session.subjectId] = (counts[session.subjectId] ?? 0) + 1;
    }
    return counts;
  }, [sessions]);

  const activeSubjects = subjects.filter((subject) => !subject.archivedAt);
  const archivedSubjects = subjects.filter((subject) => subject.archivedAt);

  useEffect(() => {
    if (!open) return;
    setGoalMode(settings.goalMode);
    setDailyInput(String(settings.dailyGoalMin));
    setWeeklyHours(
      String(Math.round((settings.weeklyGoalMin / 60) * 10) / 10),
    );
    setRestDays(settings.restWeekdays);
    setGoalError('');
  }, [open, settings]);

  useEffect(() => {
    if (!open || !isTauri()) return;
    let cancelled = false;
    setAutostartError('');
    getAutostart()
      .then((enabled) => {
        if (!cancelled) setAutostartState(enabled);
      })
      .catch((error) => {
        if (cancelled) return;
        setAutostartState(false);
        setAutostartError(
          typeof error === 'string' ? error : '读取开机启动状态失败',
        );
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      setAdding(false);
      setEditingId(null);
      setDeleteId(null);
      setClearArmed(false);
      return;
    }
  }, [open]);

  useEffect(() => {
    if (!open || !subjectAction) return;
    setAdding(subjectAction === 'add');
    setSubjectError('');
    const frame = window.requestAnimationFrame(() => {
      if (subjectAction === 'add') {
        nameRef.current?.focus();
      } else {
        subjectsHeadingRef.current?.focus({ preventScroll: true });
        subjectsHeadingRef.current?.scrollIntoView({ block: 'start' });
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [subjectAction, open]);

  useEffect(() => {
    if (!open || inline) return;
    const previous = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusTimer = window.setTimeout(() => panelRef.current?.focus(), 60);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !panel) return;
      const focusable = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.getClientRects().length > 0);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', handleKeyDown, true);
      document.body.style.overflow = previousOverflow;
      if (previous?.isConnected) previous.focus();
    };
  }, [inline, onClose, open]);

  const derivedWeeklyMinutes =
    goalMode === 'weekly'
      ? Math.round(Number(weeklyHours) * 60)
      : Math.round(Number(dailyInput)) * Math.max(1, 7 - restDays.length);

  const toggleRestDay = (day: number) => {
    setRestDays((previous) =>
      previous.includes(day)
        ? previous.filter((item) => item !== day)
        : [...previous, day].sort((a, b) => a - b),
    );
    setGoalError('');
  };

  const toggleAutostart = async () => {
    if (autostart === null || autostartBusy) return;
    const next = !autostart;
    setAutostartBusy(true);
    setAutostartError('');
    try {
      const actual = await setAutostart(next);
      setAutostartState(actual);
      onNotify(
        actual ? '已开启开机自动启动' : '已关闭开机自动启动',
        'success',
      );
    } catch (error) {
      setAutostartError(
        typeof error === 'string' ? error : '设置开机启动失败',
      );
    } finally {
      setAutostartBusy(false);
    }
  };

  const commitGoal = async () => {
    const daily = Number(dailyInput);
    const weekly = weeklyHours.trim() === '' ? 0 : Number(weeklyHours) * 60;
    if (!Number.isFinite(daily) || daily < 15 || daily > 720) {
      setGoalError('每日目标请输入 15–720 分钟。');
      return;
    }
    if (!Number.isFinite(weekly) || weekly < 30 || weekly > 5040) {
      setGoalError('每周目标请输入 0.5–84 小时。');
      return;
    }
    if (goalMode === 'daily' && restDays.length >= 7) {
      setGoalError('每周至少需要保留一天学习日。');
      return;
    }
    const weeklyTarget =
      goalMode === 'weekly'
        ? Math.round(weekly)
        : Math.max(30, Math.round(daily) * Math.max(1, 7 - restDays.length));
    setGoalError('');
    const saved = await onGoalChange({
      goalMode,
      dailyGoalMin: Math.round(daily),
      weeklyGoalMin: weeklyTarget,
      restWeekdays: restDays,
    });
    if (saved) onNotify('学习目标已更新', 'success');
    else setGoalError('保存失败，请查看顶部错误提示。');
  };

  const handleAddSubject = async () => {
    const safeName = subjectName.trim();
    if (!safeName) {
      setSubjectError('请输入学习内容名称。');
      return;
    }
    const created = await onAddSubject(safeName, subjectColor);
    if (!created) {
      setSubjectError('已有同名内容，或保存失败。');
      return;
    }
    setSubjectName('');
    setSubjectError('');
    setAdding(false);
    onNotify(`已添加「${created.name}」`, 'success');
  };

  const startEdit = (subject: Subject) => {
    setEditingId(subject.id);
    setEditName(subject.name);
    setEditColor(subject.color);
    setSubjectError('');
    setDeleteId(null);
  };

  const saveEdit = async () => {
    if (!editingId) return;
    const safeName = editName.trim();
    if (!safeName) {
      setSubjectError('请输入学习内容名称。');
      return;
    }
    const ok = await onUpdateSubject(editingId, safeName, editColor);
    if (!ok) {
      setSubjectError('保存失败，请查看顶部错误提示。');
      return;
    }
    setEditingId(null);
    setSubjectError('');
    onNotify('学习内容已更新', 'success');
  };

  const startDelete = (subject: Subject) => {
    const others = subjects.filter((item) => item.id !== subject.id && !item.archivedAt);
    setDeleteId(subject.id);
    setDeleteMode(others.length > 0 ? 'reassign' : 'delete');
    setDeleteTargetId(others[0]?.id ?? '');
    setEditingId(null);
    setSubjectError('');
  };

  const confirmDeleteSubject = async () => {
    if (!deleteId) return;
    const ok = await onDeleteSubject(
      deleteId,
      deleteMode,
      deleteMode === 'reassign' ? deleteTargetId : undefined,
    );
    if (!ok) {
      setSubjectError('删除失败，请查看顶部错误提示。');
      return;
    }
    setDeleteId(null);
    setSubjectError('');
    onNotify('学习内容已删除', 'success');
  };

  const clearNow = async () => {
    const ok = await onClearAll('sessions');
    if (!ok) {
      onNotify('清空失败，请查看错误提示', 'error');
      return;
    }
    setClearArmed(false);
    onNotify('学习记录已清空', 'success');
  };

  return (
    <div
      className={`drawer-layer${open ? ' is-open' : ''}${inline ? ' is-inline' : ''}`}
      aria-hidden={!open}
    >
      {inline ? null : (
        <div className="drawer-scrim" onClick={onClose} aria-hidden="true" />
      )}
      <div
        ref={panelRef}
        className="settings-drawer"
        role={inline ? undefined : 'dialog'}
        aria-modal={!inline && open ? 'true' : undefined}
        aria-labelledby="settings-title"
        tabIndex={-1}
      >
        <header className="drawer-head">
          <div>
            <h2 id="settings-title">设置</h2>
          </div>
          {inline ? null : (
            <button
              ref={closeRef}
              type="button"
              className="icon-button"
              onClick={onClose}
              aria-label="关闭设置"
            >
              <X size={18} aria-hidden="true" />
            </button>
          )}
        </header>

        <div className="drawer-body">
          <ThemeSection theme={theme} onThemeChange={onThemeChange} />
          <GoalSection
            goalMode={goalMode}
            setGoalMode={setGoalMode}
            weeklyHours={weeklyHours}
            setWeeklyHours={setWeeklyHours}
            dailyInput={dailyInput}
            setDailyInput={setDailyInput}
            goalError={goalError}
            setGoalError={setGoalError}
            restDays={restDays}
            toggleRestDay={toggleRestDay}
            goalErrorId={goalErrorId}
            derivedWeeklyMinutes={derivedWeeklyMinutes}
            commitGoal={() => void commitGoal()}
          />

          <SubjectsSection
            SUBJECT_COLORS={SUBJECT_COLORS}
            subjectsHeadingRef={subjectsHeadingRef}
            nameRef={nameRef}
            subjects={subjects}
            activeSubjects={activeSubjects}
            archivedSubjects={archivedSubjects}
            sessionCounts={sessionCounts}
            timerStatus={timerStatus}
            activeSubjectId={activeSubjectId}
            deleteId={deleteId}
            deleteMode={deleteMode}
            setDeleteMode={setDeleteMode}
            deleteTargetId={deleteTargetId}
            setDeleteTargetId={setDeleteTargetId}
            setDeleteId={setDeleteId}
            editingId={editingId}
            editName={editName}
            setEditName={setEditName}
            editColor={editColor}
            setEditColor={setEditColor}
            setEditingId={setEditingId}
            adding={adding}
            subjectName={subjectName}
            setSubjectName={setSubjectName}
            subjectColor={subjectColor}
            setSubjectColor={setSubjectColor}
            setAdding={setAdding}
            subjectError={subjectError}
            setSubjectError={setSubjectError}
            subjectErrorId={subjectErrorId}
            saveEdit={saveEdit}
            startEdit={startEdit}
            startDelete={startDelete}
            confirmDeleteSubject={confirmDeleteSubject}
            handleAddSubject={handleAddSubject}
            onArchiveSubject={onArchiveSubject}
            onNotify={onNotify}
          />

          <StartupSection
            autostart={autostart}
            autostartBusy={autostartBusy}
            autostartError={autostartError}
            miniTimerEnabled={miniTimerEnabled}
            onToggleAutostart={() => void toggleAutostart()}
            onMiniTimerChange={onMiniTimerChange}
          />

          <DataSection
            dataDir={dataDir}
            sessionsCount={sessions.length}
            timerStatus={timerStatus}
            clearArmed={clearArmed}
            onOpenDataDir={onOpenDataDir}
            onExportJson={onExportJson}
            onExportFullBackup={onExportFullBackup}
            onRestoreBackup={onRestoreBackup}
            onArmClear={() => setClearArmed(true)}
            onCancelClear={() => setClearArmed(false)}
            onConfirmClear={() => void clearNow()}
          />

          <UpdateSection
            timerStatus={timerStatus}
            initialUpdate={availableUpdate}
            onNotify={onNotify}
          />
        </div>
      </div>
    </div>
  );
}

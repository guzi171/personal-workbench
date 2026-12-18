import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import { ask, open, save } from '@tauri-apps/plugin-dialog';
import { Sidebar, type WorkbenchView } from './shell/Sidebar';
import { WorkbenchTitleBar } from './shell/WorkbenchTitleBar';
import {
  CommandPalette,
} from './shell/CommandPalette';
import { buildPaletteActions } from './shell/paletteActions';
import { PAGE_META } from './shell/pages';
import { useWorkbenchShortcuts } from './shell/useWorkbenchShortcuts';
import { TodayPage } from './pages/TodayPage';
import { FocusPage } from './pages/FocusPage';
import { NotesPage, useNoteDrafts } from './pages/NotesPage';
import { LaunchPage } from './pages/LaunchPage';
import { ReviewPage } from './pages/ReviewPage';
import { ManualEntryDialog } from './components/ManualEntryDialog';
import { SettingsDrawer } from './components/SettingsDrawer';
import { Welcome } from './components/Welcome';
import { EndDialog, IdleDialog, SessionEditDialog, SubjectSwitchDialog } from './components/Dialogs';
import { Toast } from './components/Toast';
import { logClient } from './lib/logging';
import { useStudyData } from './data/store';
import { useTheme } from './hooks/useTheme';
import { useLauncherData } from './hooks/useLauncherData';
import { useCountdown } from './hooks/useCountdown';
import { useViewportRecovery } from './hooks/useViewportRecovery';
import { countdownTargetMs } from './lib/countdown';
import { isTauri, listenDesktopEvent, listenDesktopPayload } from './lib/desktop';
import {
  launchLauncherItem,
  type LauncherItem,
} from './lib/launcher';
import {
  dateKey,
  formatMsCN,
  toDatetimeLocal,
} from './lib/format';
import { buildExportBundle, downloadFile } from './lib/transfer';
import {
  checkForUpdates,
  exportFullBackup,
  exportToPath,
  openDataDir,
  restoreBackup,
  setMiniTimer,
  type UpdateCheckResult,
} from './lib/commands';
import type {
  StudySession,
  ToastMessage,
  ToastTone,
} from './types';

interface EndDialogState {
  open: boolean;
  wasRunning: boolean;
  durationMs: number;
  reason: 'manual' | 'countdown';
}

interface IdleDialogState {
  open: boolean;
  minutes: number;
  awayMs: number;
}

const VIEW_KEY = 'study-board:view';
const SIDEBAR_KEY = 'study-board:sidebar-collapsed';
const MINI_TIMER_KEY = 'study-board:mini-timer';
const SWITCH_CONFIRM_MIN_MS = 60_000;

function readMiniTimer(): boolean {
  try {
    return window.localStorage.getItem(MINI_TIMER_KEY) === '1';
  } catch {
    return false;
  }
}

function isView(value: string | null): value is WorkbenchView {
  return (
    value === 'today' ||
    value === 'notes' ||
    value === 'focus' ||
    value === 'launch' ||
    value === 'review'
  );
}

function readView(): WorkbenchView {
  try {
    const forced = new URLSearchParams(window.location.search).get('view');
    if (isView(forced)) return forced;
    const stored = window.localStorage.getItem(VIEW_KEY);
    if (isView(stored)) return stored;
  } catch {
    // ignore storage failures
  }
  return 'today';
}

export default function App() {
  const data = useStudyData();
  const noteDrafts = useNoteDrafts();
  const theme = useTheme();
  const { countdownMinutes, setCountdownMinutes } = useCountdown();
  useViewportRecovery();
  const countdownTarget = countdownTargetMs(countdownMinutes);
  const statsNowRef = useRef(Date.now());
  const [statsNow, setStatsNow] = useState(statsNowRef.current);
  const [view, setView] = useState<WorkbenchView>(readView);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [settingsView, setSettingsView] = useState<'overview' | 'add' | 'manage' | null>(() => {
    try {
      return new URLSearchParams(window.location.search).get('settings') === '1' ? 'overview' : null;
    } catch {
      return null;
    }
  });
  const settingsOpen = settingsView !== null;
  const launcher = useLauncherData(!settingsOpen && (view === 'today' || view === 'launch'));
  const [miniTimerEnabled, setMiniTimerEnabled] = useState(readMiniTimer);
  const [manualOpen, setManualOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get('palette') === '1';
    } catch {
      return false;
    }
  });
  const [endDialog, setEndDialog] = useState<EndDialogState | null>(null);
  const [switchRequest, setSwitchRequest] = useState<{
    subjectId: string;
    elapsedMs: number;
  } | null>(null);
  const [idleDialog, setIdleDialog] = useState<IdleDialogState | null>(null);
  const timerDialogBusy = useRef(false);
  const [editingSession, setEditingSession] = useState<StudySession | null>(
    null,
  );
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [availableUpdate, setAvailableUpdate] = useState<UpdateCheckResult | null>(null);
  const toastIdRef = useRef(0);
  const awayStartRef = useRef<number | null>(null);
  const [manualDefault, setManualDefault] = useState(() =>
    toDatetimeLocal(Date.now() - 30 * 60_000),
  );

  useEffect(() => {
    const interval = window.setInterval(() => {
      statsNowRef.current = Date.now();
      setStatsNow(statsNowRef.current);
    }, 60_000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(VIEW_KEY, view);
    } catch {
      // best-effort
    }
  }, [view]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_KEY, collapsed ? '1' : '0');
    } catch {
      // best-effort
    }
  }, [collapsed]);

  useEffect(() => {
    const preventNativeMenu = (event: MouseEvent) => {
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest('input, textarea, [contenteditable="true"]')
      ) {
        return;
      }
      event.preventDefault();
    };
    document.addEventListener('contextmenu', preventNativeMenu);
    return () =>
      document.removeEventListener('contextmenu', preventNativeMenu);
  }, []);

  const showToast = useCallback(
    (
      message: string,
      tone: ToastTone = 'success',
      actionLabel?: string,
      onAction?: () => void,
    ) => {
      if (tone === 'error') logClient('ERROR', 'ui.toast', message);
      toastIdRef.current += 1;
      setToast({
        id: toastIdRef.current,
        message,
        tone,
        actionLabel,
        onAction,
      });
    },
    [],
  );
  const closeToast = useCallback(() => setToast(null), []);
  const closeSettings = useCallback(() => setSettingsView(null), []);
  useEffect(() => {
    if (!isTauri()) return;
    void setMiniTimer(miniTimerEnabled).catch(() => undefined);
  }, [miniTimerEnabled]);

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === MINI_TIMER_KEY) setMiniTimerEnabled(event.newValue === '1');
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  const setMiniTimerEnabledPersisted = useCallback((enabled: boolean) => {
    setMiniTimerEnabled(enabled);
    try {
      window.localStorage.setItem(MINI_TIMER_KEY, enabled ? '1' : '0');
    } catch {
      // best-effort
    }
    return Promise.resolve(true);
  }, []);
  const restoredNoticeRef = useRef(false);

  useEffect(() => {
    if (!isTauri()) return;
    const timer = window.setTimeout(() => {
      void checkForUpdates()
        .then((res) => {
          if (res.hasUpdate) {
            setAvailableUpdate(res);
            showToast(
              `发现新版本 v${res.latestVersion.replace(/\.0$/, '')}`,
              'info',
              '去更新',
              () => setSettingsView('overview'),
            );
          }
        })
        .catch(() => undefined);
    }, 5_000);
    return () => window.clearTimeout(timer);
  }, [showToast]);

  useEffect(() => {
    if (data.isLoading || !data.restoredTimer || restoredNoticeRef.current) {
      return;
    }
    restoredNoticeRef.current = true;
    showToast('已恢复上次未结束的计时，可继续或结束后保存', 'info');
  }, [data.isLoading, data.restoredTimer, showToast]);

  useEffect(() => {
    if (!data.actionError) return;
    showToast(data.actionError, 'error');
    data.clearActionError();
  }, [data.actionError, data.clearActionError, showToast]);

  useEffect(() => {
    if (data.trayHint > 0) {
      showToast('窗口已隐藏到系统托盘，单击托盘图标可重新打开', 'info');
    }
  }, [data.trayHint, showToast]);

  useEffect(() => {
    if (!data.idleNotice) return;
    setIdleDialog({
      open: true,
      minutes: data.idleNotice.minutes,
      awayMs: data.idleNotice.awayMs,
    });
    data.clearIdleNotice();
  }, [data.idleNotice, data.clearIdleNotice]);

  useEffect(() => {
    if (!idleDialog?.open) return;
    if (data.timer.status === 'paused') return;
    setIdleDialog(null);
  }, [data.timer.status, idleDialog?.open]);

  const timerSubject =
    data.subjects.find((subject) => subject.id === data.timer.subjectId) ??
    data.subjects[0];

  const onboardingOpen = !data.isLoading && !data.meta.onboardingDone;

  useEffect(() => {
    if (!endDialog?.open) return;
    if (data.timer.subjectId) return;
    setEndDialog(null);
  }, [data.timer.subjectId, endDialog?.open]);

  const openEndDialog = useCallback(async (reason: EndDialogState['reason']) => {
    if (data.timer.status === 'idle' || endDialog?.open || idleDialog?.open || switchRequest || timerDialogBusy.current) return 'busy';
    timerDialogBusy.current = true;
    const wasRunning = data.timer.status === 'running';
    try {
      const paused = wasRunning ? await data.pauseTimer() : data.timer;
      if (paused?.status !== 'paused') return 'failed';
      const durationMs = reason === 'countdown' ? Math.min(paused.accumulatedMs, countdownTarget) : paused.accumulatedMs;
      setEndDialog({ open: true, wasRunning, durationMs, reason });
      if (reason === 'countdown') showToast('倒计时结束，已暂停并准备保存', 'info');
      return 'opened';
    } finally {
      timerDialogBusy.current = false;
    }
  }, [countdownTarget, data.pauseTimer, data.timer, endDialog?.open, idleDialog?.open, showToast, switchRequest]);

  const requestEnd = useCallback(() => void openEndDialog('manual'), [openEndDialog]);

  const requestSubjectSwitch = useCallback(
    (subjectId: string) => {
      if (subjectId === data.timer.subjectId) return;
      const snapshot =
        data.timer.status === 'running' && data.timer.startedAt !== null
          ? data.timer.accumulatedMs + Date.now() - data.timer.startedAt
          : data.timer.accumulatedMs;
      if (data.timer.status === 'idle' || snapshot < SWITCH_CONFIRM_MIN_MS) {
        void data.switchSubject(subjectId, false);
        return;
      }
      setSwitchRequest({ subjectId, elapsedMs: snapshot });
    },
    [data.switchSubject, data.timer],
  );

  const subjectNameOf = useCallback(
    (subjectId: string) =>
      data.subjects.find((subject) => subject.id === subjectId)?.name ?? '新项目',
    [data.subjects],
  );

  const handleSwitchCarry = useCallback(async () => {
    if (!switchRequest) return;
    const target = switchRequest;
    const ok = await data.switchSubject(target.subjectId, false);
    if (ok) {
      setSwitchRequest(null);
      showToast(`整段计时已改记为「${subjectNameOf(target.subjectId)}」`, 'success');
    }
  }, [data.switchSubject, showToast, subjectNameOf, switchRequest]);

  const handleSwitchSplit = useCallback(async () => {
    if (!switchRequest) return;
    const target = switchRequest;
    const fromName = subjectNameOf(data.timer.subjectId);
    const ok = await data.switchSubject(target.subjectId, true);
    if (ok) {
      setSwitchRequest(null);
      showToast(
        `已拆分：前一段已记入「${fromName}」，新计时从 0 开始`,
        'success',
      );
    }
  }, [data.switchSubject, data.timer.subjectId, showToast, subjectNameOf, switchRequest]);

  const countdownToken = data.timer.status === 'running' && data.timer.startedAt !== null && countdownTarget > 0
    ? `${data.timer.startedAt}:${countdownTarget}` : null;
  const [pauseFailure, setPauseFailure] = useState<{ token: string; retryAt: number } | null>(null);
  const pauseRetry = pauseFailure?.token === countdownToken ? pauseFailure : null;
  const pauseAttempt = useRef<{ token: string; retryAt: number; failed: boolean } | null>(null);
  const pauseAtDeadline = useCallback(async (manual = false) => {
    if (!countdownToken || timerDialogBusy.current) return;
    const previous = pauseAttempt.current?.token === countdownToken ? pauseAttempt.current : null;
    if (!manual && previous && Date.now() < previous.retryAt) return;
    pauseAttempt.current = { token: countdownToken, retryAt: Infinity, failed: false };
    const result = await openEndDialog('countdown');
    if (result === 'failed') {
      const failed = { token: countdownToken, retryAt: previous?.failed ? Infinity : Date.now() + 2000, failed: true };
      pauseAttempt.current = failed;
      setPauseFailure(failed);
    } else if (result === 'opened') {
      setPauseFailure(null);
    } else {
      pauseAttempt.current = previous;
    }
  }, [countdownToken, openEndDialog]);

  useEffect(() => {
    if (countdownTarget <= 0) return;
    const startedAt = data.timer.startedAt;
    if (data.timer.status !== 'running' || startedAt === null) return;
    const accumulated = data.timer.accumulatedMs;

    const check = () => {
      if (timerDialogBusy.current || endDialog?.open || idleDialog?.open || (pauseRetry && Date.now() < pauseRetry.retryAt)) return;
      const elapsed = accumulated + Date.now() - startedAt;
      if (elapsed < countdownTarget) return;
      void pauseAtDeadline();
    };

    check();
    const interval = window.setInterval(check, 500);
    return () => window.clearInterval(interval);
  }, [
    countdownTarget,
    data.timer.accumulatedMs,
    data.timer.startedAt,
    data.timer.status,
    endDialog?.open,
    idleDialog?.open,
    pauseAtDeadline,
    pauseRetry,
  ]);

  const shortcutBlocked =
    settingsOpen ||
    manualOpen ||
    paletteOpen ||
    Boolean(endDialog?.open) ||
    Boolean(switchRequest) ||
    Boolean(idleDialog?.open) ||
    Boolean(editingSession) ||
    onboardingOpen;

  const toggleFromShortcut = useCallback(() => {
    if (shortcutBlocked || timerDialogBusy.current) return;
    void data.toggleTimer();
  }, [data.toggleTimer, shortcutBlocked]);
  const endFromShortcut = useCallback(() => {
    if (shortcutBlocked) return;
    requestEnd();
  }, [requestEnd, shortcutBlocked]);

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    const unlisteners: Array<() => void> = [];
    void listenDesktopEvent('shortcut-start-pause', toggleFromShortcut).then(
      (unlisten) => {
        if (!unlisten) return;
        if (disposed) unlisten();
        else unlisteners.push(unlisten);
      },
    );
    void listenDesktopEvent('shortcut-end', endFromShortcut).then((unlisten) => {
      if (!unlisten) return;
      if (disposed) unlisten();
      else unlisteners.push(unlisten);
    });
    void listenDesktopPayload<string>('launcher://launch-error', (message) => {
      if (message) showToast(message, 'error');
    }).then((unlisten) => {
      if (!unlisten) return;
      if (disposed) unlisten();
      else unlisteners.push(unlisten);
    });
    return () => {
      disposed = true;
      for (const unlisten of unlisteners) unlisten();
    };
  }, [endFromShortcut, showToast, toggleFromShortcut]);

  const handleEndSave = async (note: string, durationMs: number) => {
    if (!endDialog || timerDialogBusy.current) return;
    timerDialogBusy.current = true;
    try {
      const saved = await data.endTimer(durationMs, note);
      if (saved === null) throw new Error('写盘未完成，计时和备注已保留，请查看保存错误后重试。');
      setEndDialog(null);
      showToast(
        saved
          ? `已保存 ${formatMsCN(saved)} 学习记录`
          : '本次计时太短，未保存',
        saved ? 'success' : 'info',
      );
    } finally {
      timerDialogBusy.current = false;
    }
  };

  const handleEndDiscard = async () => {
    if (timerDialogBusy.current) return;
    timerDialogBusy.current = true;
    try {
      if (!(await data.resetTimer())) return;
      setEndDialog(null);
      showToast('已丢弃本次计时', 'info');
    } finally {
      timerDialogBusy.current = false;
    }
  };

  const handleEndCancel = async () => {
    if (!endDialog || timerDialogBusy.current) return;
    timerDialogBusy.current = true;
    try {
      if (endDialog.wasRunning && !(await data.resumeTimer())) return;
      setEndDialog(null);
      if (endDialog.reason === 'countdown') {
        setCountdownMinutes(0);
        showToast('已切换回正计时，可以继续累计', 'info');
      }
    } finally {
      timerDialogBusy.current = false;
    }
  };

  const handleIdleDecision = async (exclude: boolean, message?: string) => {
    if (!idleDialog || timerDialogBusy.current) return;
    if (data.timer.status !== 'paused') {
      setIdleDialog(null);
      return;
    }
    timerDialogBusy.current = true;
    try {
      const resumed = await data.resumeTimer(exclude ? idleDialog.awayMs : 0);
      setIdleDialog(null);
      if (resumed && message) showToast(message, 'info');
    } finally {
      timerDialogBusy.current = false;
    }
  };

  useEffect(() => {
    if (isTauri()) return;
    const handleVisibility = async () => {
      if (document.hidden) {
        if (data.timer.status === 'running') {
          awayStartRef.current = Date.now();
        }
        return;
      }

      const awayStart = awayStartRef.current;
      awayStartRef.current = null;
      if (
        awayStart === null ||
        data.timer.status !== 'running' ||
        endDialog?.open ||
        idleDialog?.open || timerDialogBusy.current
      ) {
        return;
      }
      const awayMs = Date.now() - awayStart;
      if (awayMs < 60_000) return;
      timerDialogBusy.current = true;
      try {
        if ((await data.pauseTimer())?.status !== 'paused') return;
        setIdleDialog({ open: true, minutes: Math.max(1, Math.round(awayMs / 60_000)), awayMs });
      } finally {
        timerDialogBusy.current = false;
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () =>
      document.removeEventListener('visibilitychange', handleVisibility);
  }, [data.pauseTimer, data.timer.status, endDialog?.open, idleDialog?.open]);

  useWorkbenchShortcuts({
    paletteOpen,
    settingsOpen,
    manualOpen,
    onboardingOpen,
    editingSession: Boolean(editingSession),
    endDialogOpen: Boolean(endDialog?.open),
    idleDialogOpen: Boolean(idleDialog?.open),
    switchRequestOpen: Boolean(switchRequest),
    toggleTimer: data.toggleTimer,
    requestEnd,
    setPaletteOpen,
    setSettingsView,
  });

  const openManual = useCallback(() => {
    setManualDefault(toDatetimeLocal(Date.now() - 30 * 60_000));
    setManualOpen(true);
  }, []);

  const handleDeleteSession = async (session: StudySession) => {
    const ok = await data.deleteSession(session.id);
    if (!ok) return;
    showToast('学习记录已删除', 'info', '撤销', () => {
      void data.restoreSession(session).then((restored) => {
        if (restored) showToast('已恢复该学习记录', 'success');
      });
    });
  };

  const handleSaveEditSession = async (input: {
    id: string;
    subjectId: string;
    startTs: number;
    endTs: number;
    note?: string;
  }) => {
    const ok = await data.updateSession(input);
    if (ok) showToast('学习记录已更新', 'success');
    return ok;
  };

  const handleExportJson = async () => {
    if (isTauri()) {
      try {
        const path = await save({
          defaultPath: `学习看板-${dateKey(Date.now())}.json`,
          filters: [{ name: 'JSON', extensions: ['json'] }],
        });
        if (!path) return;
        await exportToPath('json', path);
        showToast('JSON 已导出', 'success');
      } catch (error) {
        showToast(`导出失败：${String(error)}`, 'error');
      }
      return;
    }
    const bundle = buildExportBundle(
      data.subjects,
      data.sessions,
      data.settings,
    );
    downloadFile(
      JSON.stringify(bundle, null, 2),
      `学习看板-${dateKey(Date.now())}.json`,
      'application/json;charset=utf-8',
    );
    showToast('JSON 文件已开始下载', 'success');
  };

  const handleOpenDataDir = () => {
    if (!isTauri()) {
      showToast('浏览器预览模式下数据保存在 localStorage', 'info');
      return;
    }
    void openDataDir().catch((error) =>
      showToast(`打开数据目录失败：${String(error)}`, 'error'),
    );
  };

  const handleExportFullBackup = async () => {
    if (!isTauri()) return;
    try {
      const path = await save({
        defaultPath: `个人工作台-全量备份-${dateKey(Date.now())}.json`,
        filters: [{ name: 'JSON', extensions: ['json'] }],
      });
      if (!path) return;
      await exportFullBackup(path);
      showToast('全量备份（含启动器）已导出', 'success');
    } catch (error) {
      showToast(`导出失败：${String(error)}`, 'error');
    }
  };

  const handleRestoreBackup = async () => {
    try {
      const path = await open({ multiple: false, filters: [{ name: 'JSON', extensions: ['json'] }] });
      if (!path) return;
      const confirmed = await ask(
        '此操作会覆盖当前数据（若为全量备份，会同时恢复启动器分类与条目）。覆盖前会在数据目录的 backups 文件夹自动保存恢复点。',
        { title: '恢复 JSON 备份', kind: 'warning', okLabel: '恢复', cancelLabel: '取消' },
      );
      if (!confirmed) return;
      await restoreBackup(path);
      void launcher.reload().catch(() => undefined);
      noteDrafts.setEditingId(null);
      noteDrafts.setEditDraft('');
      noteDrafts.setError('');
      showToast('备份已恢复，旧数据已另存为恢复点', 'success');
    } catch (error) {
      showToast(`恢复失败：${String(error)}`, 'error');
    }
  };

  const handleOnboarding = async (
    names: string[],
    goal: typeof data.settings,
  ) => {
    if (await data.completeOnboarding(names, goal)) showToast('学习看板已准备好', 'success');
  };

  const handleLaunchItem = useCallback(
    async (item: LauncherItem) => {
      const started = performance.now();
      try {
        await launchLauncherItem(item.id);
        const elapsed = Math.round(performance.now() - started);
        if (elapsed > 250) {
          logClient('WARN', 'launch.client_slow', `name=${item.name} ms=${elapsed}`);
        }
        showToast(`已启动「${item.name}」`, 'success');
        void launcher.refresh();
      } catch (error) {
        showToast(
          typeof error === 'string' ? error : `启动「${item.name}」失败`,
          'error',
        );
      }
    },
    [launcher.refresh, showToast],
  );

  const handleNavigate = useCallback((next: WorkbenchView) => {
    setSettingsView(null);
    setView(next);
  }, []);

  const pageMeta = settingsOpen ? { title: '设置' } : PAGE_META[view];
  const launcherCount = launcher.data?.items.length ?? 0;

  const settingsPanel = (
    <SettingsDrawer
      inline
      open={settingsOpen}
      onClose={closeSettings}
      subjects={data.subjects}
      sessions={data.sessions}
      settings={data.settings}
      dataDir={data.dataDir}
      timerStatus={data.timer.status}
      activeSubjectId={data.timer.subjectId}
      subjectAction={settingsView === 'overview' ? null : settingsView}
      theme={theme.theme}
      onThemeChange={theme.setTheme}
      onGoalChange={data.setGoalSettings}
      onAddSubject={data.addSubject}
      onUpdateSubject={data.updateSubject}
      onArchiveSubject={data.setSubjectArchived}
      onDeleteSubject={data.deleteSubject}
      miniTimerEnabled={miniTimerEnabled}
      onMiniTimerChange={setMiniTimerEnabledPersisted}
      onExportJson={() => void handleExportJson()}
      onExportFullBackup={isTauri() ? () => void handleExportFullBackup() : undefined}
      onRestoreBackup={isTauri() ? () => void handleRestoreBackup() : undefined}
      onClearAll={data.clearData}
      onOpenDataDir={handleOpenDataDir}
      onNotify={showToast}
      availableUpdate={availableUpdate}
    />
  );

  const paletteActions = useMemo(
    () =>
      buildPaletteActions({
        timerStatus: data.timer.status,
        toggleTimer: () => void data.toggleTimer(),
        navigate: handleNavigate,
        requestEnd,
        openManual,
        openSettings: () => setSettingsView('overview'),
      }),
    [data.timer.status, data.toggleTimer, handleNavigate, requestEnd, openManual],
  );

  return (
    <div className="wb" data-collapsed={collapsed}>
      <Sidebar
        view={view}
        collapsed={collapsed}
        launcherCount={launcherCount}
        settingsActive={settingsOpen}
        onNavigate={handleNavigate}
        onOpenSettings={() => setSettingsView('overview')}
        onToggleCollapse={() => setCollapsed((value) => !value)}
        onWindowError={(message) => showToast(message, 'error')}
      />

      <div className="wb-main">
        <WorkbenchTitleBar
          title={collapsed ? `个人工作台 · ${pageMeta.title}` : pageMeta.title}
          dark={theme.preset.mode === 'dark'}
          timer={data.timer}
          subjectName={timerSubject?.name}
          countdownMs={countdownTarget}
          canStart={data.subjects.length > 0}
          onFocus={() => handleNavigate('focus')}
          onToggle={() => void data.toggleTimer()}
          onEnd={requestEnd}
          onOpenPalette={() => setPaletteOpen(true)}
          onOpenSettings={() => setSettingsView('overview')}
          onWindowError={(message) => showToast(message, 'error')}
        />

        <main
          className={`wb-content${view === 'launch' && !settingsOpen ? ' is-launch' : ''}`}
        >
          {pauseRetry ? (
            <div className="save-error-banner" role="alert">
              <AlertCircle size={16} aria-hidden="true" />
              <span>倒计时已到点，但暂停未保存。{Number.isFinite(pauseRetry.retryAt) ? '将自动重试。' : '请检查磁盘空间或写入权限后重试。'}</span>
              <button type="button" className="btn btn-ghost btn-small" onClick={() => void pauseAtDeadline(true)}>重试暂停</button>
            </div>
          ) : data.saveError ? (
            <div className="save-error-banner" role="alert">
              <AlertCircle size={16} aria-hidden="true" />
              <span>数据保存失败：{data.saveError}</span>
              <button
                type="button"
                className="btn btn-ghost btn-small"
                onClick={() => void data.retrySave()}
              >
                <RefreshCw size={13} aria-hidden="true" />
                重试保存
              </button>
            </div>
          ) : null}

          <div key={settingsOpen ? 'settings' : view} className="wb-view-stage">
            {settingsOpen ? (
              settingsPanel
            ) : view === 'today' ? (
              <TodayPage
                data={data}
                now={statsNow}
                countdownMinutes={countdownMinutes}
                onCountdownChange={setCountdownMinutes}
                launcher={launcher.data}
                onNavigate={handleNavigate}
                onToggle={() => void data.toggleTimer()}
                onEnd={requestEnd}
                onAddSubject={() => setSettingsView('add')}
                onManageSubjects={() => setSettingsView('manage')}
                onSwitchSubject={requestSubjectSwitch}
                onLaunchItem={(item) => void handleLaunchItem(item)}
              />
            ) : view === 'notes' ? (
              <NotesPage data={data} drafts={noteDrafts} />
            ) : view === 'focus' ? (
              <FocusPage
                data={data}
                now={statsNow}
                countdownMinutes={countdownMinutes}
                onCountdownChange={setCountdownMinutes}
                onToggle={() => void data.toggleTimer()}
                onEnd={requestEnd}
                onAddSubject={() => setSettingsView('add')}
                onManageSubjects={() => setSettingsView('manage')}
                onSwitchSubject={requestSubjectSwitch}
              />
            ) : view === 'launch' ? (
              <LaunchPage
                state={launcher.data}
                loading={launcher.loading}
                loadError={launcher.loadError}
                onApply={launcher.apply}
                onReload={() => void launcher.reload()}
                onLaunch={handleLaunchItem}
                onNotify={showToast}
              />
            ) : (
              <ReviewPage
                data={data}
                now={statsNow}
                onEdit={setEditingSession}
                onDelete={(session) => void handleDeleteSession(session)}
                onAddManual={openManual}
              />
            )}
          </div>
        </main>
      </div>

      <CommandPalette
        open={paletteOpen}
        actions={paletteActions}
        onClose={() => setPaletteOpen(false)}
      />

      <Welcome open={onboardingOpen} onConfirm={handleOnboarding} />

      <ManualEntryDialog
        open={manualOpen}
        subjects={data.subjects}
        sessions={data.sessions}
        defaultStart={manualDefault}
        onAdd={data.addManualSession}
        onNotify={(message) => showToast(message, 'success')}
        onClose={() => setManualOpen(false)}
      />

      <SessionEditDialog
        open={Boolean(editingSession)}
        session={editingSession}
        subjects={data.subjects}
        onClose={() => setEditingSession(null)}
        onSave={handleSaveEditSession}
      />

      <IdleDialog
        open={Boolean(idleDialog?.open)}
        minutes={idleDialog?.minutes ?? 0}
        subjectName={timerSubject?.name ?? '未选择内容'}
        onInclude={() => void handleIdleDecision(false)}
        onExclude={() => void handleIdleDecision(true, '离开时段已不计入学习')}
        onRest={() => void handleIdleDecision(true, '已将离开时段记为休息')}
        onClose={() => void handleIdleDecision(false)}
      />

      <EndDialog
        open={Boolean(endDialog?.open)}
        durationMs={endDialog?.durationMs ?? 0}
        subjectName={timerSubject?.name ?? '未选择内容'}
        onSave={handleEndSave}
        onDiscard={() => void handleEndDiscard()}
        onCancel={() => void handleEndCancel()}
      />

      <SubjectSwitchDialog
        open={Boolean(switchRequest)}
        elapsedMs={switchRequest?.elapsedMs ?? 0}
        fromName={subjectNameOf(data.timer.subjectId)}
        toName={subjectNameOf(switchRequest?.subjectId ?? '')}
        onCarry={() => void handleSwitchCarry()}
        onSplit={() => void handleSwitchSplit()}
        onCancel={() => setSwitchRequest(null)}
      />

      <Toast toast={toast} onClose={closeToast} />
    </div>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { ask, open, save } from '@tauri-apps/plugin-dialog';
import { Sidebar, type WorkbenchView } from './shell/Sidebar';
import { WorkbenchTitleBar } from './shell/WorkbenchTitleBar';
import { CommandPalette } from './shell/CommandPalette';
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
import { useTimerWorkflow } from './hooks/useTimerWorkflow';
import { useViewportRecovery } from './hooks/useViewportRecovery';
import { countdownTargetMs } from './lib/countdown';
import { isTauri } from './lib/desktop';
import { launchLauncherItem, type LauncherItem } from './lib/launcher';
import { dateKey, toDatetimeLocal } from './lib/format';
import { buildExportBundle, downloadFile } from './lib/transfer';
import {
  checkForUpdates,
  exportFullBackup,
  exportToPath,
  openDataDir,
  restoreBackup,
  setCountdownPreference,
  setMiniTimer,
  type UpdateCheckResult,
} from './lib/commands';
import type { StudySession, ToastMessage, ToastTone } from './types';

const VIEW_KEY = 'study-board:view';
const SIDEBAR_KEY = 'study-board:sidebar-collapsed';
const MINI_TIMER_KEY = 'study-board:mini-timer';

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
  const effectiveCountdownMinutes = data.autoTimer ? 0 : countdownMinutes;
  const countdownTarget = countdownTargetMs(effectiveCountdownMinutes);

  useEffect(() => {
    if (!isTauri()) return;
    void setCountdownPreference(countdownMinutes).catch(() => undefined);
  }, [countdownMinutes]);

  const handleCountdownChange = useCallback(
    (nextMinutes: number) => {
      if (data.autoTimer) {
        void data.setAutoTimer(false).then(() => setCountdownMinutes(nextMinutes));
        return;
      }
      setCountdownMinutes(nextMinutes);
    },
    [data.autoTimer, data.setAutoTimer, setCountdownMinutes],
  );

  const handleAutoTimerChange = useCallback(
    (enabled: boolean) => {
      void data.setAutoTimer(enabled);
    },
    [data.setAutoTimer],
  );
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
  const [editingSession, setEditingSession] = useState<StudySession | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [availableUpdate, setAvailableUpdate] = useState<UpdateCheckResult | null>(null);
  const toastIdRef = useRef(0);
  const [manualDefault, setManualDefault] = useState(() =>
    toDatetimeLocal(Date.now() - 30 * 60_000),
  );

  useEffect(() => {
    const refreshNow = () => {
      statsNowRef.current = Date.now();
      setStatsNow(statsNowRef.current);
    };
    refreshNow();
    const stepMs = data.timer.status === 'running' ? 15_000 : 60_000;
    const interval = window.setInterval(refreshNow, stepMs);
    return () => window.clearInterval(interval);
  }, [
    data.sessions.length,
    data.timer.accumulatedMs,
    data.timer.startedAt,
    data.timer.status,
    data.timer.subjectId,
  ]);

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
    return () => document.removeEventListener('contextmenu', preventNativeMenu);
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

  const timerSubject =
    data.subjects.find((subject) => subject.id === data.timer.subjectId) ??
    data.subjects[0];

  const onboardingOpen = !data.isLoading && !data.meta.onboardingDone;

  const timerFlow = useTimerWorkflow({
    data,
    countdownTarget,
    setCountdownMinutes,
    otherModalOpen:
      settingsOpen ||
      manualOpen ||
      paletteOpen ||
      Boolean(editingSession) ||
      onboardingOpen,
    showToast,
  });

  useWorkbenchShortcuts({
    paletteOpen,
    settingsOpen,
    manualOpen,
    onboardingOpen,
    editingSession: Boolean(editingSession),
    endDialogOpen: Boolean(timerFlow.endDialog?.open),
    idleDialogOpen: Boolean(timerFlow.idleDialog?.open),
    switchRequestOpen: Boolean(timerFlow.switchRequest),
    toggleTimer: data.toggleTimer,
    requestEnd: timerFlow.requestEnd,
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
    const bundle = buildExportBundle(data.subjects, data.sessions, data.settings);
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
  const hasPageHeading =
    settingsOpen || view === 'today' || view === 'notes' || view === 'review';
  const topbarTitle = collapsed
    ? `个人工作台 · ${pageMeta.title}`
    : hasPageHeading
      ? ''
      : pageMeta.title;
  const launcherCount = launcher.data?.items.length ?? 0;
  const showTopbarTimer =
    settingsOpen || (view !== 'today' && view !== 'focus');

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
        requestEnd: timerFlow.requestEnd,
        openManual,
        openSettings: () => setSettingsView('overview'),
      }),
    [data.timer.status, data.toggleTimer, handleNavigate, timerFlow.requestEnd, openManual],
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
          title={topbarTitle}
          dark={theme.preset.mode === 'dark'}
          timer={data.timer}
          autoTimer={data.autoTimer}
          autoTimerState={data.autoTimerState}
          showTimer={showTopbarTimer}
          subjectName={timerSubject?.name}
          subjectColor={timerSubject?.color}
          countdownMs={countdownTarget}
          canStart={data.subjects.length > 0}
          onFocus={() => handleNavigate('focus')}
          onToggle={() => void data.toggleTimer()}
          onEnd={timerFlow.requestEnd}
          onOpenPalette={() => setPaletteOpen(true)}
          onWindowError={(message) => showToast(message, 'error')}
        />

        <main
          className={`wb-content${view === 'launch' && !settingsOpen ? ' is-launch' : ''}`}
        >
          {timerFlow.pauseRetry ? (
            <div className="save-error-banner" role="alert">
              <AlertCircle size={16} aria-hidden="true" />
              <span>
                倒计时已到点，但暂停未保存。
                {Number.isFinite(timerFlow.pauseRetry.retryAt)
                  ? '将自动重试。'
                  : '请检查磁盘空间或写入权限后重试。'}
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-small"
                onClick={() => void timerFlow.pauseAtDeadline(true)}
              >
                重试暂停
              </button>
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
                countdownMinutes={effectiveCountdownMinutes}
                onCountdownChange={handleCountdownChange}
                onAutoTimerChange={handleAutoTimerChange}
                launcher={launcher.data}
                onNavigate={handleNavigate}
                onToggle={() => void data.toggleTimer()}
                onEnd={timerFlow.requestEnd}
                onAddSubject={() => setSettingsView('add')}
                onManageSubjects={() => setSettingsView('manage')}
                onSwitchSubject={timerFlow.requestSubjectSwitch}
                onLaunchItem={(item) => void handleLaunchItem(item)}
              />
            ) : view === 'notes' ? (
              <NotesPage data={data} drafts={noteDrafts} />
            ) : view === 'focus' ? (
              <FocusPage
                data={data}
                now={statsNow}
                countdownMinutes={effectiveCountdownMinutes}
                onCountdownChange={handleCountdownChange}
                onAutoTimerChange={handleAutoTimerChange}
                onToggle={() => void data.toggleTimer()}
                onEnd={timerFlow.requestEnd}
                onAddSubject={() => setSettingsView('add')}
                onManageSubjects={() => setSettingsView('manage')}
                onSwitchSubject={timerFlow.requestSubjectSwitch}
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
        open={Boolean(timerFlow.idleDialog?.open)}
        minutes={timerFlow.idleDialog?.minutes ?? 0}
        subjectName={timerSubject?.name ?? '未选择内容'}
        onInclude={() => void timerFlow.handleIdleDecision(false)}
        onExclude={() => void timerFlow.handleIdleDecision(true, '离开时段已不计入学习')}
        onRest={() => void timerFlow.handleIdleDecision(true, '已将离开时段记为休息')}
        onClose={() => void timerFlow.handleIdleDecision(false)}
      />

      <EndDialog
        open={Boolean(timerFlow.endDialog?.open)}
        durationMs={timerFlow.endDialog?.durationMs ?? 0}
        subjectName={timerSubject?.name ?? '未选择内容'}
        onSave={timerFlow.handleEndSave}
        onDiscard={() => void timerFlow.handleEndDiscard()}
        onCancel={() => void timerFlow.handleEndCancel()}
      />

      <SubjectSwitchDialog
        open={Boolean(timerFlow.switchRequest)}
        elapsedMs={timerFlow.switchRequest?.elapsedMs ?? 0}
        fromName={timerFlow.subjectNameOf(data.timer.subjectId)}
        toName={timerFlow.subjectNameOf(timerFlow.switchRequest?.subjectId ?? '')}
        onCarry={() => void timerFlow.handleSwitchCarry()}
        onSplit={() => void timerFlow.handleSwitchSplit()}
        onCancel={() => timerFlow.setSwitchRequest(null)}
      />

      <Toast toast={toast} onClose={closeToast} />
    </div>
  );
}

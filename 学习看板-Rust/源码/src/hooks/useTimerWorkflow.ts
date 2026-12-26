import { useCallback, useEffect, useRef, useState } from 'react';
import type { StudyDataApi } from '../data/store';
import { isTauri, listenDesktopEvent, listenDesktopPayload } from '../lib/desktop';
import { formatMsCN } from '../lib/format';
import type { ToastTone } from '../types';

export interface EndDialogState {
  open: boolean;
  wasRunning: boolean;
  autoStandbyPausedBefore?: boolean;
  durationMs: number;
  reason: 'manual' | 'countdown';
}

export interface IdleDialogState {
  open: boolean;
  minutes: number;
  awayMs: number;
}

export interface SwitchRequestState {
  subjectId: string;
  elapsedMs: number;
}

const SWITCH_CONFIRM_MIN_MS = 60_000;

interface UseTimerWorkflowOptions {
  data: StudyDataApi;
  countdownTarget: number;
  setCountdownMinutes: (minutes: number) => void;
  otherModalOpen: boolean;
  showToast: (
    message: string,
    tone?: ToastTone,
    actionLabel?: string,
    onAction?: () => void,
  ) => void;
}

export function useTimerWorkflow({
  data,
  countdownTarget,
  setCountdownMinutes,
  otherModalOpen,
  showToast,
}: UseTimerWorkflowOptions) {
  const [endDialog, setEndDialog] = useState<EndDialogState | null>(null);
  const [switchRequest, setSwitchRequest] = useState<SwitchRequestState | null>(null);
  const [idleDialog, setIdleDialog] = useState<IdleDialogState | null>(null);
  const timerDialogBusy = useRef(false);
  const awayStartRef = useRef<number | null>(null);

  useEffect(() => {
    if (!data.idleNotice) return;
    if (data.autoTimer) {
      data.clearIdleNotice();
      setIdleDialog(null);
      return;
    }
    setIdleDialog({
      open: true,
      minutes: data.idleNotice.minutes,
      awayMs: data.idleNotice.awayMs,
    });
    data.clearIdleNotice();
  }, [data.autoTimer, data.idleNotice, data.clearIdleNotice]);

  useEffect(() => {
    if (!idleDialog?.open) return;
    if (data.timer.status === 'paused' && !data.autoTimer) return;
    setIdleDialog(null);
  }, [data.autoTimer, data.timer.status, idleDialog?.open]);

  useEffect(() => {
    if (!endDialog?.open) return;
    if (data.timer.subjectId) return;
    setEndDialog(null);
  }, [data.timer.subjectId, endDialog?.open]);

  useEffect(() => {
    if (data.timer.status !== 'idle') return;
    if (endDialog?.open) setEndDialog(null);
    if (switchRequest) setSwitchRequest(null);
  }, [data.timer.status, endDialog?.open, switchRequest]);

  const subjectNameOf = useCallback(
    (subjectId: string) =>
      data.subjects.find((subject) => subject.id === subjectId)?.name ?? '新项目',
    [data.subjects],
  );

  const openEndDialog = useCallback(
    async (reason: EndDialogState['reason']) => {
      if (
        data.timer.status === 'idle' ||
        endDialog?.open ||
        idleDialog?.open ||
        switchRequest ||
        timerDialogBusy.current
      ) {
        return 'busy';
      }
      timerDialogBusy.current = true;
      const wasRunning = data.timer.status === 'running';
      const wasAutoStandbyPaused =
        data.autoTimer &&
        !wasRunning &&
        data.timer.status === 'paused' &&
        !data.meta.autoTimerManualPaused;
      const resumeOnCancel = wasRunning || wasAutoStandbyPaused;
      try {
        const paused = resumeOnCancel ? await data.pauseTimer() : data.timer;
        if (paused?.status !== 'paused') return 'failed';
        const durationMs =
          reason === 'countdown'
            ? Math.min(paused.accumulatedMs, countdownTarget)
            : paused.accumulatedMs;
        setEndDialog({
          open: true,
          wasRunning,
          autoStandbyPausedBefore: wasAutoStandbyPaused,
          durationMs,
          reason,
        });
        if (reason === 'countdown') {
          showToast('倒计时结束，已暂停并准备保存', 'info');
        }
        return 'opened';
      } finally {
        timerDialogBusy.current = false;
      }
    },
    [
      countdownTarget,
      data.autoTimer,
      data.meta.autoTimerManualPaused,
      data.pauseTimer,
      data.timer,
      endDialog?.open,
      idleDialog?.open,
      showToast,
      switchRequest,
    ],
  );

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

  const countdownToken =
    data.timer.status === 'running' && data.timer.startedAt !== null && countdownTarget > 0
      ? `${data.timer.startedAt}:${countdownTarget}`
      : null;
  const [pauseFailure, setPauseFailure] = useState<{ token: string; retryAt: number } | null>(null);
  const pauseRetry = pauseFailure?.token === countdownToken ? pauseFailure : null;
  const pauseAttempt = useRef<{ token: string; retryAt: number; failed: boolean } | null>(null);

  const pauseAtDeadline = useCallback(
    async (manual = false) => {
      if (!countdownToken || timerDialogBusy.current) return;
      const previous =
        pauseAttempt.current?.token === countdownToken ? pauseAttempt.current : null;
      if (!manual && previous && Date.now() < previous.retryAt) return;
      pauseAttempt.current = { token: countdownToken, retryAt: Infinity, failed: false };
      const result = await openEndDialog('countdown');
      if (result === 'failed') {
        const failed = {
          token: countdownToken,
          retryAt: previous?.failed ? Infinity : Date.now() + 2000,
          failed: true,
        };
        pauseAttempt.current = failed;
        setPauseFailure(failed);
      } else if (result === 'opened') {
        setPauseFailure(null);
      } else {
        pauseAttempt.current = previous;
      }
    },
    [countdownToken, openEndDialog],
  );

  useEffect(() => {
    if (countdownTarget <= 0) return;
    const startedAt = data.timer.startedAt;
    if (data.timer.status !== 'running' || startedAt === null) return;
    const accumulated = data.timer.accumulatedMs;

    const check = () => {
      if (
        timerDialogBusy.current ||
        endDialog?.open ||
        idleDialog?.open ||
        (pauseRetry && Date.now() < pauseRetry.retryAt)
      ) {
        return;
      }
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
    otherModalOpen ||
    Boolean(endDialog?.open) ||
    Boolean(switchRequest) ||
    Boolean(idleDialog?.open);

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
    void listenDesktopEvent('shortcut-start-pause', toggleFromShortcut).then((unlisten) => {
      if (!unlisten) return;
      if (disposed) unlisten();
      else unlisteners.push(unlisten);
    });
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
    void listenDesktopPayload<{
      durationMs: number;
      subjectId: string;
      subjectName: string;
      saved: boolean;
    }>('study://midnight-ended', (notice) => {
      setEndDialog(null);
      setIdleDialog(null);
      setSwitchRequest(null);
      if (notice?.saved) {
        showToast(
          `已过 24:00，自动结束并保存昨日专注 ${formatMsCN(notice.durationMs)}`,
          'info',
        );
      } else {
        showToast('已过 24:00，计时已自动重置', 'info');
      }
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

  useEffect(() => {
    if (isTauri() || data.autoTimer) return;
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
        idleDialog?.open ||
        timerDialogBusy.current
      ) {
        return;
      }
      const awayMs = Date.now() - awayStart;
      if (awayMs < 60_000) return;
      timerDialogBusy.current = true;
      try {
        if ((await data.pauseTimer())?.status !== 'paused') return;
        setIdleDialog({
          open: true,
          minutes: Math.max(1, Math.round(awayMs / 60_000)),
          awayMs,
        });
      } finally {
        timerDialogBusy.current = false;
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [data.autoTimer, data.pauseTimer, data.timer.status, endDialog?.open, idleDialog?.open]);

  const handleEndSave = async (note: string, durationMs: number) => {
    if (!endDialog || timerDialogBusy.current) return;
    timerDialogBusy.current = true;
    try {
      const saved = await data.endTimer(durationMs, note);
      if (saved === null) {
        throw new Error('写盘未完成，计时和备注已保留，请查看保存错误后重试。');
      }
      setEndDialog(null);
      showToast(
        saved ? `已保存 ${formatMsCN(saved)} 学习记录` : '本次计时太短，未保存',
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
      if (endDialog.wasRunning) {
        if (!(await data.resumeTimer())) return;
      } else if (endDialog.autoStandbyPausedBefore) {
        if (!(await data.setAutoTimer(true))) return;
      }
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

  return {
    endDialog,
    switchRequest,
    setSwitchRequest,
    idleDialog,
    pauseRetry,
    pauseAtDeadline,
    requestEnd,
    requestSubjectSwitch,
    subjectNameOf,
    handleSwitchCarry,
    handleSwitchSplit,
    handleEndSave,
    handleEndDiscard,
    handleEndCancel,
    handleIdleDecision,
  };
}

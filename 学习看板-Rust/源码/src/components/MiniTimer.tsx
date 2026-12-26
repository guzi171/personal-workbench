import { useEffect, useState, type MouseEvent } from 'react';
import { Pause, Play, X } from 'lucide-react';
import { useStudyData } from '../data/store';
import { useTheme } from '../hooks/useTheme';
import { useCountdown } from '../hooks/useCountdown';
import {
  countdownProgressRatio,
  countdownTargetMs,
  formatMiniTimerTooltip,
  miniModeLabel,
} from '../lib/countdown';
import { getTaskbarTheme, setMiniTimer, showMiniMenu } from '../lib/commands';
import { isTauri, listenDesktopEvent } from '../lib/desktop';
import { LiveTime } from './LiveTime';

const MINI_KEY = 'study-board:mini-timer';
const MINI_DISPLAY_KEY = 'study-board:mini-display';

function readShowElapsed(): boolean {
  try {
    return window.localStorage.getItem(MINI_DISPLAY_KEY) === 'elapsed';
  } catch {
    return false;
  }
}

export function MiniTimer() {
  const data = useStudyData();
  useTheme();
  const { countdownMinutes } = useCountdown();
  const effectiveCountdownMinutes = data.autoTimer ? 0 : countdownMinutes;
  const countdownMs = countdownTargetMs(effectiveCountdownMinutes);
  const [taskbarLight, setTaskbarLight] = useState(true);
  const [showElapsed, setShowElapsed] = useState(readShowElapsed);
  const [, setTick] = useState(0);
  const subject =
    data.subjects.find((item) => item.id === data.timer.subjectId) ?? data.subjects[0];
  const running = data.timer.status === 'running';
  const label = running ? '暂停计时' : data.timer.status === 'paused' ? '继续计时' : '开始计时';
  const countingDown = countdownMs > 0;
  const displayRemaining = countingDown && !showElapsed;

  useEffect(() => {
    if (!running || !countingDown) return;
    const interval = window.setInterval(() => {
      setTick((value) => value + 1);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [countingDown, running]);

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    const refresh = () => {
      void getTaskbarTheme()
        .then((light) => {
          if (!disposed) setTaskbarLight(light);
        })
        .catch(() => undefined);
    };
    refresh();
    const interval = window.setInterval(refresh, 15_000);
    window.addEventListener('focus', refresh);

    const unlisteners: Array<() => void> = [];
    void listenDesktopEvent('mini://toggle-display', () => {
      setShowElapsed((prev) => {
        const next = !prev;
        try {
          window.localStorage.setItem(MINI_DISPLAY_KEY, next ? 'elapsed' : 'remaining');
        } catch {
          // best-effort
        }
        return next;
      });
    }).then((unlisten) => {
      if (!unlisten) return;
      if (disposed) unlisten();
      else unlisteners.push(unlisten);
    });
    void listenDesktopEvent('mini://hidden', () => {
      try {
        localStorage.setItem(MINI_KEY, '0');
      } catch {
        // best-effort
      }
    }).then((unlisten) => {
      if (!unlisten) return;
      if (disposed) unlisten();
      else unlisteners.push(unlisten);
    });

    return () => {
      disposed = true;
      window.clearInterval(interval);
      window.removeEventListener('focus', refresh);
      for (const unlisten of unlisteners) unlisten();
    };
  }, []);

  const close = async () => {
    try {
      localStorage.setItem(MINI_KEY, '0');
    } catch {
      return;
    }
    await setMiniTimer(false).catch(() => undefined);
  };

  const handleContextMenu = (event: MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!isTauri()) return;
    void showMiniMenu({
      countdownMinutes: effectiveCountdownMinutes,
      showElapsed,
      timerStatus: data.timer.status,
    }).catch(() => undefined);
  };

  const elapsedMs = running
    ? data.timer.accumulatedMs +
      Math.max(0, Date.now() - (data.timer.startedAt ?? Date.now()))
    : data.timer.accumulatedMs;
  const progress = countingDown
    ? countdownProgressRatio(countdownMs, elapsedMs)
    : 0;

  const tooltip = formatMiniTimerTooltip({
    actionLabel: label,
    subjectName: subject?.name ?? '未选择项目',
    countdownMinutes: effectiveCountdownMinutes,
    showElapsed,
    autoTimer: data.autoTimer,
    autoTimerState: data.autoTimerState,
  });

  return (
    <div
      className="mini-timer"
      data-status={data.timer.status}
      data-taskbar={taskbarLight ? 'light' : 'dark'}
      data-countdown={countingDown}
      data-auto={data.autoTimer}
      data-auto-state={data.autoTimerState}
      onContextMenu={handleContextMenu}
    >
      <button
        type="button"
        className="mini-main"
        onClick={() => void data.toggleTimer()}
        disabled={data.subjects.length === 0}
        aria-label={`${label}，当前项目 ${subject?.name ?? '未选择'}`}
        title={tooltip}
      >
        <span
          className="mini-project-dot"
          style={{ background: subject?.color ?? 'currentColor' }}
          aria-hidden="true"
        />
        <span className="mini-mode-label" aria-hidden="true">
          {miniModeLabel(countingDown, showElapsed, data.autoTimer)}
        </span>
        <LiveTime
          timer={data.timer}
          className="mini-time"
          countdownMs={displayRemaining ? countdownMs : null}
        />
        {running ? (
          <Pause className="mini-state-icon" size={12} aria-hidden="true" />
        ) : (
          <Play className="mini-state-icon" size={12} aria-hidden="true" />
        )}
        {countingDown ? (
          <span className="mini-progress" aria-hidden="true">
            <span
              className="mini-progress-fill"
              style={{
                width: `${Math.round(progress * 100)}%`,
                background: subject?.color ?? 'currentColor',
              }}
            />
          </span>
        ) : null}
      </button>
      <button
        type="button"
        className="mini-close"
        onClick={() => void close()}
        aria-label="关闭迷你计时器"
        title="关闭迷你计时器"
      >
        <X size={11} aria-hidden="true" />
      </button>
    </div>
  );
}

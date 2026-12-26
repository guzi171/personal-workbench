import { useEffect, useRef, useState } from 'react';
import { Pause, Play, Search, Settings2, Square } from 'lucide-react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { LiveTime } from '../components/LiveTime';
import { setWindowTheme, windowAction } from '../lib/commands';
import { isTauri } from '../lib/desktop';
import { useWindowDrag } from './useWindowDrag';
import type { AutoTimerState, TimerState } from '../types';

type WindowGlyphKind = 'minimize' | 'maximize' | 'restore' | 'close';

function WindowGlyph({ kind }: { kind: WindowGlyphKind }) {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.1" aria-hidden="true">
      {kind === 'minimize' ? <path d="M2.5 7h9" /> : null}
      {kind === 'maximize' ? <rect x="2.5" y="2.5" width="9" height="9" rx="0.6" /> : null}
      {kind === 'restore' ? (
        <>
          <path d="M4.7 2.5h5.8a1 1 0 0 1 1 1v5.8" />
          <rect x="2.5" y="4.7" width="7.8" height="7.8" rx="0.6" />
        </>
      ) : null}
      {kind === 'close' ? <path d="M2.9 2.9l8.2 8.2M11.1 2.9l-8.2 8.2" /> : null}
    </svg>
  );
}

interface WorkbenchTitleBarProps {
  title: string;
  dark: boolean;
  timer: TimerState;
  autoTimer: boolean;
  autoTimerState?: AutoTimerState;
  showTimer?: boolean;
  subjectName?: string;
  subjectColor?: string;
  countdownMs: number;
  canStart: boolean;
  onFocus: () => void;
  onToggle: () => void;
  onEnd: () => void;
  onOpenPalette: () => void;
  onOpenSettings: () => void;
  onWindowError: (message: string) => void;
}

export function WorkbenchTitleBar({
  title, dark, timer, autoTimer, autoTimerState, showTimer = true, subjectName, subjectColor, countdownMs, canStart, onFocus, onToggle, onEnd,
  onOpenPalette, onOpenSettings, onWindowError,
}: WorkbenchTitleBarProps) {
  const [maximized, setMaximized] = useState(false);
  const topbarRef = useRef<HTMLElement>(null);
  useWindowDrag(topbarRef, onWindowError);

  useEffect(() => {
    if (isTauri()) void setWindowTheme(dark).catch(() => undefined);
  }, [dark]);

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let revision = 0;
    const nativeWindow = getCurrentWindow();
    const sync = () => {
      const request = ++revision;
      void nativeWindow.isMaximized().then((value) => {
        if (!disposed && request === revision) setMaximized(value);
      }).catch(() => undefined);
    };
    sync();
    let unlisten: (() => void) | undefined;
    void nativeWindow.onResized(sync).then((remove) => {
      if (disposed) remove();
      else {
        unlisten = remove;
        sync();
      }
    }).catch(() => undefined);
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const handleWindowAction = (action: Parameters<typeof windowAction>[0]) => {
    void windowAction(action).catch((error: unknown) => {
      onWindowError(error instanceof Error ? error.message : String(error));
    });
  };

  return (
    <header ref={topbarRef} className="wb-topbar" data-window-drag="deep">
      <div className="wb-topbar-copy"><span className="wb-topbar-title">{title}</span></div>
      <span className="wb-topbar-spacer" />
      {showTimer ? (
        <div className="wb-timer-cluster" data-window-drag="false">
          <div className="wb-current-project" data-status={timer.status} data-auto-state={autoTimerState}>
            <span
              className="wb-status-dot"
              style={timer.status === 'idle' && subjectColor ? { background: subjectColor } : undefined}
              aria-hidden="true"
            />
            {subjectName ? <span className="wb-timer-subject" title={`当前项目：${subjectName}`}>{subjectName}</span> : null}
          </div>
          <div className="wb-timer-pill" data-status={timer.status} data-auto={autoTimer}>
            <button
              type="button"
              className="wb-timer-time"
              onClick={onFocus}
              data-auto-state={autoTimerState}
              title={
                autoTimer
                  ? autoTimerState === 'idle_paused'
                    ? '自动计时：已因 5 分钟无操作暂停，操作电脑自动继续'
                    : autoTimerState === 'waiting'
                      ? '自动计时：自动待机中，操作电脑自动开始'
                      : autoTimerState === 'manual_paused'
                        ? '自动计时：已手动暂停，点击恢复自动计时'
                        : '自动计时中：5 分钟无操作将自动暂停并扣除空闲'
                  : countdownMs > 0
                    ? '倒计时剩余时间，去专注页可调整模式'
                    : '打开专注页'
              }
            >
              {autoTimer ? (
                <span className="wb-timer-mode is-auto" data-auto-state={autoTimerState}>
                  {autoTimerState === 'idle_paused' || autoTimerState === 'manual_paused'
                    ? '暂停'
                    : autoTimerState === 'waiting'
                      ? '待机'
                      : '自动'}
                </span>
              ) : countdownMs > 0 && timer.status !== 'idle' ? (
                <span className="wb-timer-mode">剩余</span>
              ) : null}
              <LiveTime timer={timer} countdownMs={!autoTimer && countdownMs > 0 ? countdownMs : null} />
            </button>
            <button type="button" className={`wb-round-btn${timer.status === 'running' ? '' : ' wb-round-btn-primary'}`} onClick={onToggle} aria-label={timer.status === 'running' ? '暂停计时' : '开始计时'} disabled={!canStart}>
              {timer.status === 'running' ? <Pause size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
            </button>
            {timer.status !== 'idle' ? (
              <button type="button" className="wb-round-btn" onClick={onEnd} aria-label="结束并保存" title="结束并保存">
                <Square size={12} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      <button type="button" className="wb-btn wb-btn-ghost wb-btn-icon" onClick={onOpenPalette} aria-label="打开命令面板" title="命令面板 Ctrl K">
        <Search size={16} aria-hidden="true" />
      </button>
      <button type="button" className="wb-btn wb-btn-ghost wb-btn-icon" onClick={onOpenSettings} aria-label="打开设置" title="设置">
        <Settings2 size={17} aria-hidden="true" />
      </button>
      {isTauri() ? (
        <div className="wb-window-controls" aria-label="窗口控制" data-window-drag="false">
          <button type="button" className="wb-window-btn" onClick={() => handleWindowAction('minimize')} aria-label="最小化窗口" title="最小化">
            <WindowGlyph kind="minimize" />
          </button>
          <button type="button" className="wb-window-btn" onClick={() => handleWindowAction('maximize')} aria-label={maximized ? '还原窗口' : '最大化窗口'} title={maximized ? '向下还原' : '最大化'}>
            <WindowGlyph kind={maximized ? 'restore' : 'maximize'} />
          </button>
          <button type="button" className="wb-window-btn is-close" onClick={() => handleWindowAction('close')} aria-label="关闭窗口并隐藏到托盘" title="关闭窗口（隐藏到托盘）">
            <WindowGlyph kind="close" />
          </button>
        </div>
      ) : null}
    </header>
  );
}

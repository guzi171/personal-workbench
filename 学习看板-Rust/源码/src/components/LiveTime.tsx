import { useEffect, useState } from 'react';
import type { TimerState } from '../types';
import { formatTimer } from '../lib/format';
import { countdownRemainingMs } from '../lib/countdown';

interface LiveTimeProps {
  timer: TimerState;
  className?: string;
  countdownMs?: number | null;
}

export function LiveTime({ timer, className, countdownMs }: LiveTimeProps) {
  const [, force] = useState(0);

  useEffect(() => {
    if (timer.status !== 'running') return;
    let interval: number | undefined;
    const sync = () => {
      window.clearInterval(interval);
      if (document.hidden) return;
      force((value) => value + 1);
      interval = window.setInterval(() => {
        force((value) => value + 1);
      }, 250);
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [timer.accumulatedMs, timer.startedAt, timer.status]);

  const elapsed =
    timer.status === 'running'
      ? timer.accumulatedMs +
        Math.max(0, Date.now() - (timer.startedAt ?? Date.now()))
      : timer.accumulatedMs;

  const counting = Boolean(countdownMs && countdownMs > 0);
  const display = counting ? countdownRemainingMs(countdownMs ?? 0, elapsed) : elapsed;

  return (
    <span
      className={className}
      role="timer"
      aria-label={
        counting
          ? `倒计时剩余 ${formatTimer(display)}`
          : `已学习 ${formatTimer(display)}`
      }
      title={counting ? '倒计时剩余时间' : '已学习时间'}
    >
      {formatTimer(display)}
    </span>
  );
}

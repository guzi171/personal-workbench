import { useMemo } from 'react';
import { Pause, Play, Square } from 'lucide-react';
import type { StudyDataApi } from '../data/store';
import type { TimerState } from '../types';
import { getWeekMinutes, withLiveTimerSession } from '../lib/aggregate';
import { formatMinutesCN } from '../lib/format';
import { LiveTime } from '../components/LiveTime';
import { TopicPicker } from '../components/TopicPicker';
import { CountdownPicker } from '../components/CountdownPicker';
import {
  countdownTargetMs,
  formatCountdownLabel,
} from '../lib/countdown';
import { autoTimerStatusLabel } from '../lib/autoTimer';

interface FocusPageProps {
  data: StudyDataApi;
  now: number;
  countdownMinutes: number;
  onCountdownChange: (minutes: number) => void;
  onAutoTimerChange: (enabled: boolean) => void;
  onToggle: () => void;
  onEnd: () => void;
  onAddSubject: () => void;
  onManageSubjects: () => void;
  onSwitchSubject: (subjectId: string) => void;
}

const STATUS_COPY: Record<TimerState['status'], string> = {
  idle: '准备开始',
  running: '专注中',
  paused: '已暂停',
};

export function FocusPage({
  data,
  now,
  countdownMinutes,
  onCountdownChange,
  onAutoTimerChange,
  onToggle,
  onEnd,
  onAddSubject,
  onManageSubjects,
  onSwitchSubject,
}: FocusPageProps) {
  const liveSessions = useMemo(
    () => withLiveTimerSession(data.sessions, data.timer, now),
    [data.sessions, data.timer, now],
  );
  const weekMin = useMemo(
    () => getWeekMinutes(liveSessions, now),
    [liveSessions, now],
  );

  const weeklyTarget =
    data.settings.goalMode === 'weekly'
      ? data.settings.weeklyGoalMin
      : data.settings.dailyGoalMin *
        Math.max(1, 7 - data.settings.restWeekdays.length);
  const progress =
    weeklyTarget > 0 ? Math.min(1, weekMin / weeklyTarget) : 0;

  const primaryLabel =
    data.timer.status === 'running'
      ? '暂停'
      : data.timer.status === 'paused'
        ? '继续'
        : '开始专注';
  const PrimaryIcon = data.timer.status === 'running' ? Pause : Play;
  const statusLabel = data.autoTimer
    ? data.autoTimerState === 'tracking'
      ? '计时中'
      : autoTimerStatusLabel(data.autoTimerState)
    : STATUS_COPY[data.timer.status];
  const inlineNotice =
    data.subjects.length === 0
      ? '请先添加学习内容'
      : data.autoTimer
        ? data.autoTimerState === 'idle_paused'
          ? '5 分钟无操作已暂停，操作电脑即继续'
          : data.autoTimerState === 'manual_paused'
            ? '已手动暂停，点击继续恢复'
            : data.autoTimerState === 'waiting'
              ? '操作电脑即可自动开始'
              : null
        : null;

  return (
    <div className="wb-page focus-page">
      <span
        className="focus-status"
        data-status={data.timer.status}
        data-auto={data.autoTimer}
        data-auto-state={data.autoTimerState}
      >
        <span className="focus-status-dot" aria-hidden="true" />
        {statusLabel}
      </span>

      <div
        className="focus-stage"
        data-status={data.timer.status}
        data-auto={data.autoTimer}
        data-auto-state={data.autoTimerState}
      >
        <LiveTime
          timer={data.timer}
          className="focus-time"
          countdownMs={
            !data.autoTimer && countdownMinutes > 0
              ? countdownTargetMs(countdownMinutes)
              : null
          }
        />
        {inlineNotice ? (
          <p className="focus-mode-caption is-auto" data-auto-state={data.autoTimerState}>
            {inlineNotice}
          </p>
        ) : !data.autoTimer && countdownMinutes > 0 && data.timer.status !== 'idle' ? (
          <p className="focus-mode-caption">
            倒计时 {formatCountdownLabel(countdownMinutes)} · 已专注{' '}
            <LiveTime timer={data.timer} className="inline-elapsed" />
          </p>
        ) : null}
        <div className="focus-topic">
          <TopicPicker
            subjects={data.subjects}
            activeSubjectId={data.timer.subjectId}
            status={data.timer.status}
            onSelect={onSwitchSubject}
            onAdd={onAddSubject}
            onManage={onManageSubjects}
          />
          <CountdownPicker
            minutes={countdownMinutes}
            autoTimer={data.autoTimer}
            status={data.timer.status}
            onChange={onCountdownChange}
            onAutoTimerChange={onAutoTimerChange}
          />
        </div>
      </div>

      <div className="focus-goal">
        <div className="focus-goal-track">
          <div
            className="focus-goal-fill"
            style={{ width: `${Math.round(progress * 100)}%` }}
          />
        </div>
        <div className="focus-goal-copy">
          <span>本周 {formatMinutesCN(weekMin)}</span>
          <span>目标 {formatMinutesCN(weeklyTarget)}</span>
        </div>
      </div>

      <div className="focus-actions">
        <button
          type="button"
          className="wb-btn wb-btn-primary wb-btn-lg"
          onClick={onToggle}
          disabled={data.subjects.length === 0}
        >
          <PrimaryIcon size={16} strokeWidth={2.4} aria-hidden="true" />
          {primaryLabel}
        </button>
        {data.timer.status !== 'idle' ? (
          <button
            type="button"
            className="wb-btn wb-btn-lg"
            onClick={onEnd}
          >
            <Square size={14} aria-hidden="true" />
            结束并保存
          </button>
        ) : null}
      </div>

      <div className="focus-hints">
        <span>
          <kbd>空格</kbd> 开始 / 暂停
        </span>
        <span>
          <kbd>Esc</kbd> 结束并保存
        </span>
        <span>
          <kbd>Ctrl K</kbd> 命令面板
        </span>
      </div>
    </div>
  );
}

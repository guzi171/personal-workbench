import { Pause, Play, Settings, Square } from 'lucide-react';
import type { Subject, TimerStatus } from '../types';
import { formatTimer } from '../lib/format';
import { TopicPicker } from './TopicPicker';

interface TopBarProps {
  subjects: Subject[];
  activeSubjectId: string;
  status: TimerStatus;
  elapsedMs: number;
  onToggle: () => void;
  onEnd: () => void;
  onSubjectChange: (subjectId: string) => void;
  onAddSubject: () => void;
  onOpenSettings: () => void;
}

const STATUS_COPY: Record<TimerStatus, string> = {
  idle: '准备开始',
  running: '专注中',
  paused: '已暂停',
};

export function TopBar({
  subjects,
  activeSubjectId,
  status,
  elapsedMs,
  onToggle,
  onEnd,
  onSubjectChange,
  onAddSubject,
  onOpenSettings,
}: TopBarProps) {
  const primaryLabel =
    status === 'running' ? '暂停' : status === 'paused' ? '继续' : '开始专注';
  const PrimaryIcon = status === 'running' ? Pause : Play;
  const activeSubject =
    subjects.find((subject) => subject.id === activeSubjectId) ?? subjects[0];

  return (
    <header className="topbar" data-timing={status === 'running'}>
      <div className="topbar-inner">
        <div className="brand-group">
          <span className="brand-dot" aria-hidden="true" />
          <div className="brand-copy">
            <h1>专注学习</h1>
          </div>
        </div>

        <div className="topbar-topic">
          <span className="topbar-label">学习内容</span>
          <TopicPicker
            subjects={subjects}
            activeSubjectId={activeSubjectId}
            status={status}
            onSelect={onSubjectChange}
            onAdd={onAddSubject}
            onManage={onOpenSettings}
          />
        </div>

        <div className="timer-cluster" data-status={status}>
          <span className="timer-status">
            <span className="status-dot" aria-hidden="true" />
            {STATUS_COPY[status]}
          </span>
          <span
            className="timer-value"
            role="timer"
            aria-label={`已学习 ${formatTimer(elapsedMs)}`}
          >
            {formatTimer(elapsedMs)}
          </span>
        </div>

        <div className="topbar-actions">
          <button
            type="button"
            className="btn btn-primary timer-action"
            onClick={onToggle}
            aria-label={`${primaryLabel}计时`}
            title="空格：开始 / 暂停"
            disabled={subjects.length === 0}
          >
            <PrimaryIcon size={16} strokeWidth={2.4} aria-hidden="true" />
            {primaryLabel}
          </button>
          <button
            type="button"
            className="btn btn-secondary end-action"
            onClick={onEnd}
            disabled={status === 'idle'}
            aria-label="结束并保存本次学习"
            title="Esc：结束并保存"
          >
            <Square size={14} strokeWidth={2.2} aria-hidden="true" />
            结束
          </button>
          <button
            type="button"
            className="icon-button settings-button"
            onClick={onOpenSettings}
            aria-label="打开设置"
            title="设置"
          >
            <Settings size={18} aria-hidden="true" />
          </button>
        </div>
      </div>
      <span className="sr-only" aria-live="polite">
        {activeSubject ? `当前学习内容：${activeSubject.name}` : ''}
      </span>
    </header>
  );
}

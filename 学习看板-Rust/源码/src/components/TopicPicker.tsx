import { useCallback, useRef, useState } from 'react';
import { Check, ChevronDown, Plus, Settings2 } from 'lucide-react';
import type { Subject, TimerStatus } from '../types';
import { AnchoredMenu } from './AnchoredMenu';

interface TopicPickerProps {
  subjects: Subject[];
  activeSubjectId: string;
  status: TimerStatus;
  onSelect: (subjectId: string) => void;
  onAdd: () => void;
  onManage: () => void;
}

export function TopicPicker({
  subjects,
  activeSubjectId,
  status,
  onSelect,
  onAdd,
  onManage,
}: TopicPickerProps) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const availableSubjects = subjects.filter((subject) => !subject.archivedAt);
  const active =
    availableSubjects.find((subject) => subject.id === activeSubjectId) ?? availableSubjects[0];
  const locked = status !== 'idle';

  return (
    <div className="topic-picker">
      <button
        ref={anchorRef}
        type="button"
        className="topic-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span
          className="topic-dot"
          style={{ background: active?.color ?? '#94a3b8' }}
          aria-hidden="true"
        />
        <span className="topic-name">{active?.name ?? '选择学习内容'}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>

      {open ? (
        <AnchoredMenu anchorRef={anchorRef} className="topic-menu" label="选择学习内容" onClose={close}>
          <div className="topic-menu-head">
            <span>当前学习内容</span>
            {locked ? (
              <span className="topic-locked">{status === 'paused' ? '已暂停' : '计时中'} · 可切换</span>
            ) : null}
          </div>
          <div className="topic-menu-list anchored-menu-list">
            {availableSubjects.map((subject) => {
              const selected = subject.id === active?.id;
              return (
                <button
                  key={subject.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  tabIndex={-1}
                  className="topic-option"
                  onClick={() => {
                    anchorRef.current?.focus({ preventScroll: true });
                    close();
                    if (!selected) onSelect(subject.id);
                  }}
                >
                  <span
                    className="topic-dot"
                    style={{ background: subject.color }}
                    aria-hidden="true"
                  />
                  <span>{subject.name}</span>
                  {selected ? (
                    <Check size={14} aria-hidden="true" />
                  ) : null}
                </button>
              );
            })}
          </div>
          <div className="topic-menu-foot">
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="topic-manage"
              onClick={() => {
                close();
                onAdd();
              }}
            >
              <Plus size={14} aria-hidden="true" />
              添加内容
            </button>
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="topic-manage"
              onClick={() => {
                close();
                onManage();
              }}
            >
              <Settings2 size={14} aria-hidden="true" />
              管理
            </button>
          </div>
        </AnchoredMenu>
      ) : null}
    </div>
  );
}

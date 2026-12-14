import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowLeftRight, Clock, Pencil, Timer, X } from 'lucide-react';
import type { StudySession, Subject } from '../types';
import { formatTimer, toDatetimeLocal } from '../lib/format';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  labelledBy: string;
  describedBy: string;
  children: ReactNode;
  className?: string;
}

export function Modal({
  open,
  onClose,
  labelledBy,
  describedBy,
  children,
  className = '',
}: ModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      window.setTimeout(() => {
        dialog
          .querySelector<HTMLElement>('[data-autofocus]')
          ?.focus({ preventScroll: true });
      }, 30);
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className={`modal ${className}`}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
    >
      <div className="modal-panel">{children}</div>
    </dialog>
  );
}

interface IdleDialogProps {
  open: boolean;
  minutes: number;
  subjectName: string;
  onInclude: () => void;
  onExclude: () => void;
  onRest: () => void;
  onClose: () => void;
}

export function IdleDialog({
  open,
  minutes,
  subjectName,
  onInclude,
  onExclude,
  onRest,
  onClose,
}: IdleDialogProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      labelledBy="idle-title"
      describedBy="idle-description"
    >
      <div className="modal-head">
        <span className="modal-icon" aria-hidden="true">
          <Clock size={20} />
        </span>
        <button
          type="button"
          className="icon-button modal-close"
          onClick={onClose}
          aria-label="关闭离开确认"
        >
          <X size={17} aria-hidden="true" />
        </button>
      </div>
      <h2 id="idle-title">离开确认</h2>
      <p id="idle-description" className="modal-lead">
        检测到你离开约 {minutes} 分钟，计时已自动暂停。这段时间怎么算？
      </p>
      <p className="modal-context">
        当前内容 · <strong>{subjectName}</strong>
      </p>
      <div className="modal-actions idle-actions">
        <button
          type="button"
          className="btn btn-primary"
          onClick={onInclude}
          data-autofocus
        >
          计入学习
        </button>
        <button type="button" className="btn btn-secondary" onClick={onExclude}>
          不计入
        </button>
        <button type="button" className="btn btn-ghost" onClick={onRest}>
          记为休息
        </button>
      </div>
    </Modal>
  );
}

interface EndDialogProps {
  open: boolean;
  durationMs: number;
  subjectName: string;
  onSave: (note: string, durationMs: number) => Promise<void> | void;
  onDiscard: () => void;
  onCancel: () => void;
}

export function EndDialog({
  open,
  durationMs,
  subjectName,
  onSave,
  onDiscard,
  onCancel,
}: EndDialogProps) {
  const [note, setNote] = useState('');
  const [minutes, setMinutes] = useState('0');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const maxDuration = Math.min(durationMs, 86_400_000);
  const displayedMinutes = String(Math.floor(maxDuration / 600) / 100);
  useEffect(() => {
    if (!open) return;
    setNote('');
    setMinutes(displayedMinutes);
    setError('');
    setSaving(false);
  }, [displayedMinutes, open]);

  const editedMs = minutes === displayedMinutes ? maxDuration : Math.round(Number(minutes) * 60_000);

  const submit = async () => {
    if (!Number.isFinite(editedMs) || editedMs < 10_000) {
      setError('有效时长至少 10 秒；太短的记录不保存。');
      return;
    }
    if (editedMs > maxDuration) {
      setError('有效时长不能超过实际计时或 24 小时。额外时长请手动补录。');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave(note.trim(), editedMs);
    } catch (error) {
      setError(String(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onCancel}
      labelledBy="end-title"
      describedBy="end-description"
    >
      <div className="modal-head">
        <span className="modal-icon is-accent" aria-hidden="true">
          <Timer size={20} />
        </span>
        <button
          type="button"
          className="icon-button modal-close"
          onClick={onCancel}
          aria-label="取消结束并继续计时"
        >
          <X size={17} aria-hidden="true" />
        </button>
      </div>
      <h2 id="end-title">结束本次学习</h2>
      <p id="end-description" className="modal-lead">
        本次有效时长 {formatTimer(durationMs)}，保存吗？
      </p>
      <p className="modal-context">
        学习内容 · <strong>{subjectName}</strong>
      </p>
      <div className="modal-form-grid">
        <label className="field">
          <span>有效时长（分钟）</span>
          <input
            type="number"
            min={0.1}
            max={1440}
            step="any"
            value={minutes}
            onChange={(event) => {
              setMinutes(event.target.value);
              setError('');
            }}
            disabled={saving}
          />
        </label>
        <label className="field field-note">
          <span>备注（可选）</span>
          <input
            type="text"
            maxLength={200}
            value={note}
            placeholder="例如：完成一套真题"
            onChange={(event) => setNote(event.target.value)}
            disabled={saving}
            data-autofocus
          />
        </label>
      </div>
      <p className="form-error" role="alert">
        {error}
      </p>
      <div className="modal-actions">
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void submit()}
          disabled={saving}
        >
          {saving ? '保存中…' : '保存'}
        </button>
        <button
          type="button"
          className="btn btn-danger-soft"
          onClick={onDiscard}
          disabled={saving}
        >
          丢弃
        </button>
      </div>
    </Modal>
  );
}

interface SessionEditDialogProps {
  open: boolean;
  session: StudySession | null;
  subjects: Subject[];
  onClose: () => void;
  onSave: (input: {
    id: string;
    subjectId: string;
    startTs: number;
    endTs: number;
    note?: string;
  }) => Promise<boolean>;
}

export function SessionEditDialog({
  open,
  session,
  subjects,
  onClose,
  onSave,
}: SessionEditDialogProps) {
  const [subjectId, setSubjectId] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !session) return;
    setSubjectId(session.subjectId);
    setStart(toDatetimeLocal(session.startTs));
    setEnd(toDatetimeLocal(session.endTs));
    setNote(session.note ?? '');
    setError('');
    setSaving(false);
  }, [open, session]);

  const submit = async () => {
    if (!session) return;
    const sameRange = start === toDatetimeLocal(session.startTs) && end === toDatetimeLocal(session.endTs);
    const startTs = sameRange ? session.startTs : new Date(start).getTime();
    const endTs = sameRange ? session.endTs : new Date(end).getTime();
    if (Number.isNaN(startTs) || Number.isNaN(endTs)) {
      setError('请选择有效的开始和结束时间。');
      return;
    }
    if (endTs <= startTs) {
      setError('结束时间必须晚于开始时间。');
      return;
    }
    if (!sameRange && endTs - startTs > 24 * 60 * 60 * 1000) {
      setError('单条记录不能超过 24 小时。');
      return;
    }
    if (!sameRange && endTs > Date.now() + 5 * 60_000) {
      setError('不能记录未来的学习时间。');
      return;
    }
    if (!subjectId) {
      setError('请选择学习内容。');
      return;
    }
    setSaving(true);
    const ok = await onSave({
      id: session.id,
      subjectId,
      startTs,
      endTs,
      note,
    });
    setSaving(false);
    if (ok) onClose();
    else setError('保存失败，请查看顶部错误提示。');
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      labelledBy="edit-title"
      describedBy="edit-description"
      className="modal-wide"
    >
      <div className="modal-head">
        <span className="modal-icon" aria-hidden="true">
          <Pencil size={19} />
        </span>
        <button
          type="button"
          className="icon-button modal-close"
          onClick={onClose}
          aria-label="关闭编辑记录"
        >
          <X size={17} aria-hidden="true" />
        </button>
      </div>
      <h2 id="edit-title">编辑学习记录</h2>
      <p id="edit-description" className="modal-lead">
        可以修正学习内容、起止时间和备注，时长会按起止时间重新计算。
      </p>
      <div className="modal-form-grid">
        <label className="field">
          <span>学习内容</span>
          <select
            value={subjectId}
            onChange={(event) => setSubjectId(event.target.value)}
            disabled={saving}
          >
            {subjects.map((subject) => (
              <option key={subject.id} value={subject.id}>
                {subject.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>开始时间</span>
          <input
            type="datetime-local"
            step={1}
            value={start}
            onChange={(event) => setStart(event.target.value)}
            disabled={saving}
          />
        </label>
        <label className="field">
          <span>结束时间</span>
          <input
            type="datetime-local"
            step={1}
            value={end}
            onChange={(event) => setEnd(event.target.value)}
            disabled={saving}
          />
        </label>
        <label className="field field-note">
          <span>备注</span>
          <input
            type="text"
            maxLength={200}
            value={note}
            placeholder="可留空"
            onChange={(event) => setNote(event.target.value)}
            disabled={saving}
          />
        </label>
      </div>
      <p className="form-error" role="alert">
        {error}
      </p>
      <div className="modal-actions">
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void submit()}
          disabled={saving}
          data-autofocus
        >
          {saving ? '保存中…' : '保存修改'}
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={onClose}
          disabled={saving}
        >
          取消
        </button>
      </div>
    </Modal>
  );
}

interface SubjectSwitchDialogProps {
  open: boolean;
  elapsedMs: number;
  fromName: string;
  toName: string;
  onCarry: () => void;
  onSplit: () => void;
  onCancel: () => void;
}

export function SubjectSwitchDialog({
  open,
  elapsedMs,
  fromName,
  toName,
  onCarry,
  onSplit,
  onCancel,
}: SubjectSwitchDialogProps) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      labelledBy="switch-title"
      describedBy="switch-description"
    >
      <div className="modal-head">
        <span className="modal-icon is-accent" aria-hidden="true">
          <ArrowLeftRight size={19} />
        </span>
        <button
          type="button"
          className="icon-button modal-close"
          onClick={onCancel}
          aria-label="关闭并保持原项目"
        >
          <X size={17} aria-hidden="true" />
        </button>
      </div>
      <h2 id="switch-title">切换学习内容</h2>
      <p id="switch-description" className="modal-lead">
        本次已计时 <strong>{formatTimer(elapsedMs)}</strong>，从「{fromName}」切到「
        {toName}」，这段时间怎么算？
      </p>
      <div className="modal-actions switch-actions">
        <button
          type="button"
          className="btn btn-primary"
          onClick={onCarry}
          data-autofocus
        >
          全部计入「{toName}」
        </button>
        <button type="button" className="btn btn-secondary" onClick={onSplit}>
          拆分保存
        </button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          取消
        </button>
      </div>
      <p className="switch-hint">
        拆分：前 {formatTimer(elapsedMs)} 按「{fromName}」保存，新项目从 0
        开始继续计时。全部计入：整段计时改记为新项目。
      </p>
    </Modal>
  );
}

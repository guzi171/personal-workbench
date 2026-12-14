import { useEffect, useId, useMemo, useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { StudySession, Subject } from '../types';
import { toDatetimeLocal } from '../lib/format';

interface ManualEntryProps {
  subjects: Subject[];
  sessions: StudySession[];
  defaultStart: string;
  onAdd: (input: {
    subjectId: string;
    startTs: number;
    endTs: number;
    note?: string;
  }) => Promise<boolean>;
  onNotify: (message: string) => void;
  onClose?: () => void;
}

type EntryMode = 'duration' | 'range';

export function ManualEntry({
  subjects,
  sessions,
  defaultStart,
  onAdd,
  onNotify,
  onClose,
}: ManualEntryProps) {
  const errorId = useId();
  const [mode, setMode] = useState<EntryMode>('duration');
  const [start, setStart] = useState(defaultStart);
  const [end, setEnd] = useState(() => toDatetimeLocal(Date.now()));
  const [minutes, setMinutes] = useState('30');
  const [subjectId, setSubjectId] = useState(subjects[0]?.id ?? '');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!subjects.some((subject) => subject.id === subjectId)) {
      setSubjectId(subjects[0]?.id ?? '');
    }
  }, [subjectId, subjects]);

  const startTs = new Date(start).getTime();
  const endTs =
    mode === 'range'
      ? new Date(end).getTime()
      : startTs + Number(minutes) * 60_000;

  const overlap = useMemo(() => {
    if (!Number.isFinite(startTs) || !Number.isFinite(endTs)) return null;
    if (endTs <= startTs) return null;
    return (
      sessions.find(
        (session) => session.startTs < endTs && session.endTs > startTs,
      ) ?? null
    );
  }, [endTs, sessions, startTs]);

  const submit = async () => {
    if (!Number.isFinite(startTs)) {
      setError('请选择有效的开始日期和时间。');
      return;
    }
    if (mode === 'range' && !Number.isFinite(endTs)) {
      setError('请选择有效的结束日期和时间。');
      return;
    }
    if (mode === 'duration') {
      const parsedMinutes = Number(minutes);
      if (
        !Number.isFinite(parsedMinutes) ||
        parsedMinutes < 1 ||
        parsedMinutes > 600
      ) {
        setError('分钟数需在 1–600 之间。');
        return;
      }
    }
    if (endTs <= startTs) {
      setError('结束时间必须晚于开始时间。');
      return;
    }
    if (endTs - startTs > 24 * 60 * 60 * 1000) {
      setError('单条记录不能超过 24 小时。');
      return;
    }
    if (endTs > Date.now() + 5 * 60_000) {
      setError('不能补录未来的时间段。');
      return;
    }
    if (!subjectId) {
      setError('请选择一个学习内容。');
      return;
    }

    setError('');
    setSaving(true);
    const ok = await onAdd({
      subjectId,
      startTs,
      endTs,
      note: note.trim() || undefined,
    });
    setSaving(false);
    if (!ok) {
      setError('补录失败，请查看顶部错误提示。');
      return;
    }
    setStart(toDatetimeLocal(Date.now() - 30 * 60_000));
    setEnd(toDatetimeLocal(Date.now()));
    setMinutes('30');
    setNote('');
    onNotify(`已补录 ${Math.round((endTs - startTs) / 60_000)} 分钟学习记录`);
    onClose?.();
  };

  return (
    <section className="card manual-card" aria-labelledby="manual-title">
      <div className="manual-heading">
        <div>
          <h2 id="manual-title">手动补录</h2>
          <p>漏记的时段可以在这里补上</p>
        </div>
        {onClose ? (
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label="关闭手动补录"
          >
            <X size={17} aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <form
        className="manual-form"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className="field field-mode">
          <span className="field-label">录入方式</span>
          <div className="segmented segmented-small" role="group">
            <button
              type="button"
              className="segment"
              aria-pressed={mode === 'duration'}
              onClick={() => setMode('duration')}
            >
              时长
            </button>
            <button
              type="button"
              className="segment"
              aria-pressed={mode === 'range'}
              onClick={() => setMode('range')}
            >
              起止时间
            </button>
          </div>
        </div>

        <div className="field">
          <label htmlFor="manual-start">开始时间</label>
          <input
            id="manual-start"
            type="datetime-local"
            step={1}
            value={start}
            onChange={(event) => setStart(event.target.value)}
            aria-invalid={Boolean(error && !start)}
          />
        </div>

        {mode === 'duration' ? (
          <div className="field field-minutes">
            <label htmlFor="manual-minutes">分钟数</label>
            <input
              id="manual-minutes"
              type="number"
              min={1}
              max={600}
              inputMode="numeric"
              value={minutes}
              onChange={(event) => setMinutes(event.target.value)}
              aria-invalid={Boolean(
                error && (!Number(minutes) || Number(minutes) > 600),
              )}
              aria-describedby={error ? errorId : undefined}
            />
          </div>
        ) : (
          <div className="field">
            <label htmlFor="manual-end">结束时间</label>
            <input
              id="manual-end"
              type="datetime-local"
              step={1}
              value={end}
              onChange={(event) => setEnd(event.target.value)}
            />
          </div>
        )}

        <div className="field field-subject">
          <label htmlFor="manual-subject">学习内容</label>
          <select
            id="manual-subject"
            value={subjectId}
            onChange={(event) => setSubjectId(event.target.value)}
          >
            {subjects.map((subject) => (
              <option key={subject.id} value={subject.id}>
                {subject.name}
              </option>
            ))}
          </select>
        </div>

        <div className="field field-note">
          <label htmlFor="manual-note">备注</label>
          <input
            id="manual-note"
            type="text"
            maxLength={200}
            value={note}
            placeholder="可选，例如：补做听力"
            onChange={(event) => setNote(event.target.value)}
          />
        </div>

        <button
          type="submit"
          className="btn btn-primary manual-submit"
          disabled={saving}
        >
          <Plus size={15} strokeWidth={2.4} aria-hidden="true" />
          {saving ? '补录中…' : '补录一条'}
        </button>

        {overlap ? (
          <p className="inline-hint warning">
            与已有记录重叠：{overlap.note ?? '无备注'}。仍可保存，统计会如实累计。
          </p>
        ) : null}
        <p className="form-error" id={errorId} role="alert">
          {error}
        </p>
      </form>
    </section>
  );
}

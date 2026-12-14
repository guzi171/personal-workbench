import { useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Check, NotebookPen, Pencil, Pin, Search, Trash2, X } from 'lucide-react';
import type { StudyDataApi } from '../data/store';
import type { StudyNote } from '../types';
import { formatDateCN, formatTimeHM } from '../lib/format';

export function useNoteDrafts() {
  const [draft, setDraft] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return { draft, setDraft, editingId, setEditingId, editDraft, setEditDraft, busy, setBusy, error, setError };
}

interface NotesPageProps {
  data: StudyDataApi;
  drafts: ReturnType<typeof useNoteDrafts>;
}

export function NotesPage({ data, drafts }: NotesPageProps) {
  const { draft, setDraft, editingId, setEditingId, editDraft, setEditDraft, busy, setBusy, error, setError } = drafts;
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const normalizedQuery = query.trim().toLowerCase();

  const notes = useMemo(() => {
    const filtered = normalizedQuery
      ? data.notes.filter((note) =>
          note.content.toLowerCase().includes(normalizedQuery),
        )
      : data.notes;
    return [...filtered].sort((a, b) => {
      const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
      if (pinDiff !== 0) return pinDiff;
      return (b.createdAt ?? 0) - (a.createdAt ?? 0);
    });
  }, [data.notes, normalizedQuery]);

  const togglePin = async (note: StudyNote) => {
    if (busy) return;
    setBusy(true);
    setError('');
    const ok = await data.setNotePinned(note.id, !note.pinned);
    setBusy(false);
    if (!ok) {
      setError('置顶状态更新失败，请查看顶部错误提示。');
    }
  };

  const save = async () => {
    if (busy) return;
    const text = draft.trim();
    if (!text) {
      setError('先写一点内容再保存。');
      inputRef.current?.focus();
      return;
    }
    setBusy(true);
    setError('');
    const ok = await data.addNote(text);
    setBusy(false);
    if (!ok) {
      setError('保存失败，请查看顶部错误提示。');
      return;
    }
    setDraft('');
    inputRef.current?.focus();
  };

  const startEdit = (note: StudyNote) => {
    if (busy) return;
    setEditingId(note.id);
    setEditDraft(note.content);
    setDeleteId(null);
    setError('');
  };

  const saveEdit = async () => {
    if (!editingId || busy) return;
    const text = editDraft.trim();
    if (!text) {
      setError('记录内容不能为空。');
      return;
    }
    setBusy(true);
    setError('');
    const ok = await data.updateNote(editingId, text);
    setBusy(false);
    if (!ok) {
      setError('保存失败，请查看顶部错误提示。');
      return;
    }
    setEditingId(null);
    setEditDraft('');
  };

  const remove = async (id: string) => {
    setBusy(true);
    setError('');
    const ok = await data.deleteNote(id);
    setBusy(false);
    if (!ok) {
      setError('删除失败，请查看顶部错误提示。');
      return;
    }
    setDeleteId(null);
  };

  const handleComposerKeyDown = (
    event: ReactKeyboardEvent<HTMLTextAreaElement>,
  ) => {
    if (!event.nativeEvent.isComposing && !event.repeat && (event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      void save();
    }
  };

  return (
    <div className="wb-page notes-page">
      <header className="wb-page-head notes-page-head">
        <div>
          <h1>记录</h1>
        </div>
      </header>

      <section className="notes-composer" aria-label="新建记录">
        <textarea
          ref={inputRef}
          value={draft}
          readOnly={busy}
          maxLength={4000}
          placeholder="写点什么…（Ctrl + Enter 保存）"
          onChange={(event) => {
            setDraft(event.target.value);
            setError('');
          }}
          onKeyDown={handleComposerKeyDown}
        />
        <div className="notes-composer-foot">
          <span>{draft ? '未保存 · 切页保留　' : ''}{draft.length} / 4000</span>
          <button
            type="button"
            className="wb-btn wb-btn-primary btn-small"
            disabled={busy || !draft.trim()}
            onClick={() => void save()}
          >
            <NotebookPen size={14} aria-hidden="true" />
            保存记录
          </button>
        </div>
        {error ? (
          <p className="notes-error" role="alert">
            {error}
          </p>
        ) : null}
      </section>

      <div className="notes-list-head">
        <div className="notes-list-title">
          <h2>全部记录</h2>
          <span>
            {normalizedQuery
              ? `匹配 ${notes.length} / ${data.notes.length} 条`
              : `${data.notes.length} 条`}
          </span>
        </div>
        {data.notes.length > 0 ? (
          <div className="notes-search">
            <Search size={14} aria-hidden="true" />
            <input
              type="search"
              value={query}
              placeholder="搜索记录关键词…"
              aria-label="搜索记录"
              onChange={(event) => setQuery(event.target.value)}
            />
            {query ? (
              <button
                type="button"
                className="notes-search-clear"
                aria-label="清空搜索"
                onClick={() => setQuery('')}
              >
                <X size={13} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {notes.length === 0 ? (
        <div className="wb-empty notes-empty">
          <strong>{normalizedQuery ? '没有匹配的记录' : '还没有记录'}</strong>
          <span>
            {normalizedQuery
              ? '换个关键词试试，或清空搜索查看全部记录。'
              : '偶尔写一句，之后回看会很有用。'}
          </span>
        </div>
      ) : (
        <div className="notes-list">
          {notes.map((note) => {
            const createdAt = note.createdAt ?? note.updatedAt ?? 0;
            const editing = editingId === note.id;
            return (
              <article
                key={note.id}
                className={`note-card${note.pinned ? ' is-pinned' : ''}`}
              >
                <div className="note-head">
                  <div className="note-meta">
                    {note.pinned ? (
                      <span className="note-pin-badge">
                        <Pin size={11} aria-hidden="true" />
                        置顶
                      </span>
                    ) : null}
                    <span className="note-date">
                      {formatDateCN(createdAt, true)} {formatTimeHM(createdAt)}
                    </span>
                  </div>
                  <div className="note-actions">
                    {editing ? (
                      <>
                        <button
                          type="button"
                          className="mini-button confirm"
                          aria-label="保存记录"
                          title="保存"
                          disabled={busy || !editDraft.trim()}
                          onClick={() => void saveEdit()}
                        >
                          <Check size={14} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="mini-button"
                          aria-label="取消编辑"
                          disabled={busy}
                          title="取消"
                          onClick={() => {
                            setEditingId(null);
                            setEditDraft('');
                          }}
                        >
                          <X size={14} aria-hidden="true" />
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className={`mini-button${note.pinned ? ' is-active' : ''}`}
                          aria-label={note.pinned ? '取消置顶' : '置顶记录'}
                          disabled={busy}
                          title={note.pinned ? '取消置顶' : '置顶'}
                          onClick={() => void togglePin(note)}
                        >
                          <Pin size={14} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="mini-button"
                          aria-label="编辑记录"
                          disabled={busy || editingId !== null}
                          title={editingId ? '请先保存或取消当前编辑' : '编辑'}
                          onClick={() => startEdit(note)}
                        >
                          <Pencil size={14} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="mini-button danger-hover"
                          aria-label="删除记录"
                          title="删除"
                          onClick={() => setDeleteId(note.id)}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {editing ? (
                  <>
                    <textarea
                      className="note-edit"
                      value={editDraft}
                      readOnly={busy}
                      maxLength={4000}
                      autoFocus
                      onChange={(event) => setEditDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.nativeEvent.isComposing || event.repeat || busy) return;
                        if (
                          (event.ctrlKey || event.metaKey) &&
                          event.key === 'Enter'
                        ) {
                          event.preventDefault();
                          void saveEdit();
                        }
                        if (event.key === 'Escape') {
                          event.preventDefault();
                          setEditingId(null);
                          setEditDraft('');
                        }
                      }}
                    />
                    <div className="note-edit-actions">
                      <button
                        type="button"
                        className="wb-btn wb-btn-primary btn-small"
                        disabled={busy || !editDraft.trim()}
                        onClick={() => void saveEdit()}
                      >
                        保存
                      </button>
                      <button
                        type="button"
                        className="wb-btn btn-small"
                        disabled={busy}
                        onClick={() => {
                          setEditingId(null);
                          setEditDraft('');
                        }}
                      >
                        取消
                      </button>
                    </div>
                  </>
                ) : (
                  <p className="note-body">{note.content}</p>
                )}

                {deleteId === note.id ? (
                  <div className="note-delete-confirm" role="alert">
                    <span>确认删除这条记录？</span>
                    <div>
                      <button
                        type="button"
                        className="wb-text-btn launch-text-danger"
                        disabled={busy}
                        onClick={() => void remove(note.id)}
                      >
                        确认删除
                      </button>
                      <button
                        type="button"
                        className="wb-text-btn"
                        onClick={() => setDeleteId(null)}
                      >
                        取消
                      </button>
                    </div>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

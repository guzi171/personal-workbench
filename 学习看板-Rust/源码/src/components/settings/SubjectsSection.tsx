import type { Dispatch, RefObject, SetStateAction } from 'react';
import { Archive, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import type { Subject, TimerStatus, ToastTone } from '../../types';

interface SubjectsSectionProps {
  SUBJECT_COLORS: string[];
  subjectsHeadingRef: RefObject<HTMLHeadingElement>;
  nameRef: RefObject<HTMLInputElement>;
  subjects: Subject[];
  activeSubjects: Subject[];
  archivedSubjects: Subject[];
  sessionCounts: Record<string, number>;
  timerStatus: TimerStatus;
  activeSubjectId: string;
  deleteId: string | null;
  deleteMode: 'delete' | 'reassign';
  setDeleteMode: Dispatch<SetStateAction<'delete' | 'reassign'>>;
  deleteTargetId: string;
  setDeleteTargetId: Dispatch<SetStateAction<string>>;
  setDeleteId: Dispatch<SetStateAction<string | null>>;
  editingId: string | null;
  editName: string;
  setEditName: Dispatch<SetStateAction<string>>;
  editColor: string;
  setEditColor: Dispatch<SetStateAction<string>>;
  setEditingId: Dispatch<SetStateAction<string | null>>;
  adding: boolean;
  subjectName: string;
  setSubjectName: Dispatch<SetStateAction<string>>;
  subjectColor: string;
  setSubjectColor: Dispatch<SetStateAction<string>>;
  setAdding: Dispatch<SetStateAction<boolean>>;
  subjectError: string;
  setSubjectError: Dispatch<SetStateAction<string>>;
  subjectErrorId: string;
  saveEdit: () => void;
  startEdit: (subject: Subject) => void;
  startDelete: (subject: Subject) => void;
  confirmDeleteSubject: () => void;
  handleAddSubject: () => void;
  onArchiveSubject: (id: string, archived: boolean) => Promise<boolean>;
  onNotify: (message: string, tone: ToastTone) => void;
}

export function SubjectsSection(props: SubjectsSectionProps) {
  const {
    SUBJECT_COLORS,
    subjectsHeadingRef,
    nameRef,
    subjects,
    activeSubjects,
    archivedSubjects,
    sessionCounts,
    timerStatus,
    activeSubjectId,
    deleteId,
    deleteMode,
    setDeleteMode,
    deleteTargetId,
    setDeleteTargetId,
    setDeleteId,
    editingId,
    editName,
    setEditName,
    editColor,
    setEditColor,
    setEditingId,
    adding,
    subjectName,
    setSubjectName,
    subjectColor,
    setSubjectColor,
    setAdding,
    subjectError,
    setSubjectError,
    subjectErrorId,
    saveEdit,
    startEdit,
    startDelete,
    confirmDeleteSubject,
    handleAddSubject,
    onArchiveSubject,
    onNotify,
  } = props;
  return (
<section className="drawer-section" aria-labelledby="subjects-title">
  <div className="section-title">
    <span className="section-mark" aria-hidden="true" />
    <h3 id="subjects-title" ref={subjectsHeadingRef} tabIndex={-1}>学习内容</h3>
    <span className="section-count">{subjects.length}</span>
  </div>

  <ul className="subject-list">
    {activeSubjects.map((subject) => {
      const count = sessionCounts[subject.id] ?? 0;
      const cannotDelete =
        activeSubjects.length <= 1 ||
        (timerStatus !== 'idle' && activeSubjectId === subject.id);
      const confirming = deleteId === subject.id;
      const editing = editingId === subject.id;
      return (
        <li key={subject.id} className="subject-item">
          <span
            className="subject-swatch"
            style={{ background: subject.color }}
            aria-hidden="true"
          />
          {editing ? (
            <div className="subject-edit">
              <input
                type="text"
                maxLength={24}
                value={editName}
                onChange={(event) => setEditName(event.target.value)}
                aria-label={`修改 ${subject.name} 的名称`}
              />
              <div className="swatch-row swatch-row-compact">
                {SUBJECT_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    className="swatch"
                    style={{ background: color }}
                    aria-label={`选择颜色 ${color}`}
                    aria-pressed={editColor === color}
                    onClick={() => setEditColor(color)}
                  />
                ))}
              </div>
              <div className="inline-confirm">
                <button
                  type="button"
                  className="text-button"
                  onClick={() => void saveEdit()}
                >
                  保存
                </button>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setEditingId(null)}
                >
                  取消
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="subject-copy">
                <span className="subject-name">{subject.name}</span>
                <span className="subject-count">{count} 条记录</span>
              </div>
              {confirming ? (
                <div className="subject-delete-panel">
                  <p>删除「{subject.name}」？共 {count} 条记录。</p>
                  {count > 0 ? (
                    <>
                      <label className="radio-line">
                        <input
                          type="radio"
                          checked={deleteMode === 'reassign'}
                          onChange={() => setDeleteMode('reassign')}
                        />
                        <span>迁移到其他内容</span>
                      </label>
                      {deleteMode === 'reassign' ? (
                        <select
                          value={deleteTargetId}
                          onChange={(event) =>
                            setDeleteTargetId(event.target.value)
                          }
                          aria-label="选择迁移目标"
                        >
                          {subjects
                            .filter((item) => item.id !== subject.id)
                            .map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.name}
                              </option>
                            ))}
                        </select>
                      ) : null}
                      <label className="radio-line">
                        <input
                          type="radio"
                          checked={deleteMode === 'delete'}
                          onChange={() => setDeleteMode('delete')}
                        />
                        <span>连同记录一起删除</span>
                      </label>
                    </>
                  ) : null}
                  <div className="inline-confirm">
                    <button
                      type="button"
                      className="text-button danger"
                      onClick={() => void confirmDeleteSubject()}
                    >
                      确认删除
                    </button>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => setDeleteId(null)}
                    >
                      取消
                    </button>
                  </div>
                </div>
              ) : (
                <div className="row-actions">
                  <button
                    type="button"
                    className="mini-button"
                    aria-label={`编辑${subject.name}`}
                    title="重命名/改色"
                    onClick={() => startEdit(subject)}
                  >
                    <Pencil size={14} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="mini-button"
                    aria-label={`归档${subject.name}`}
                    title={cannotDelete ? '计时中或最后一个可用内容不能归档' : '归档后可随时恢复'}
                    disabled={cannotDelete}
                    onClick={() => {
                      void onArchiveSubject(subject.id, true).then((ok) => {
                        if (ok) onNotify(`已归档「${subject.name}」，可在下方恢复`, 'success');
                      });
                    }}
                  >
                    <Archive size={14} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="mini-button danger-hover"
                    aria-label={`删除${subject.name}`}
                    title={
                      cannotDelete
                        ? '计时中的内容或最后一个内容不能删除'
                        : `删除${subject.name}`
                    }
                    disabled={cannotDelete}
                    onClick={() => startDelete(subject)}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </div>
              )}
            </>
          )}
        </li>
      );
    })}
  </ul>

  {archivedSubjects.length > 0 ? (
    <div className="archived-subjects">
      <div className="archived-subjects-head">
        <Archive size={13} aria-hidden="true" />
        <span>已归档</span>
        <span>{archivedSubjects.length}</span>
      </div>
      <ul className="subject-list archived-subject-list">
        {archivedSubjects.map((subject) => (
          <li key={subject.id} className="subject-item is-archived">
            <span className="subject-swatch" style={{ background: subject.color }} aria-hidden="true" />
            <div className="subject-copy">
              <span className="subject-name">{subject.name}</span>
              <span className="subject-count">记录保留，不参与当前计时</span>
            </div>
            <button
              type="button"
              className="mini-button"
              aria-label={`恢复${subject.name}`}
              title="恢复为当前学习内容"
              onClick={() => {
                void onArchiveSubject(subject.id, false).then((ok) => {
                  if (ok) onNotify(`已恢复「${subject.name}」`, 'success');
                });
              }}
            >
              <RotateCcw size={14} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  ) : null}

  {adding ? (
    <form
      className="add-subject-form"
      onSubmit={(event) => {
        event.preventDefault();
        void handleAddSubject();
      }}
    >
      <label className="field-label" htmlFor="new-subject-name">
        名称
      </label>
      <input
        ref={nameRef}
        id="new-subject-name"
        type="text"
        maxLength={24}
        value={subjectName}
        placeholder="例如：LVGL 动画"
        onChange={(event) => setSubjectName(event.target.value)}
        aria-invalid={Boolean(subjectError)}
        aria-describedby={subjectError ? subjectErrorId : undefined}
      />
      <span className="field-label">颜色</span>
      <div className="swatch-row" role="group" aria-label="内容颜色">
        {SUBJECT_COLORS.map((color) => (
          <button
            key={color}
            type="button"
            className="swatch"
            style={{ background: color }}
            aria-label={`选择颜色 ${color}`}
            aria-pressed={subjectColor === color}
            onClick={() => setSubjectColor(color)}
          />
        ))}
      </div>
      <div className="form-actions">
        <button type="submit" className="btn btn-primary btn-small">
          添加
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-small"
          onClick={() => {
            setAdding(false);
            setSubjectName('');
            setSubjectError('');
          }}
        >
          取消
        </button>
      </div>
    </form>
  ) : (
    <button
      type="button"
      className="add-subject-button"
      onClick={() => {
        setAdding(true);
        setSubjectError('');
        window.setTimeout(() => nameRef.current?.focus(), 30);
      }}
    >
      <Plus size={14} aria-hidden="true" />
      添加学习内容
    </button>
  )}
  {subjectError ? (
    <p className="form-error" id={subjectErrorId} role="alert">
      {subjectError}
    </p>
  ) : null}
</section>
  );
}

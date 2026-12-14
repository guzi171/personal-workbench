import { useEffect, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Check,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { SessionSource, StudySession, Subject } from '../types';
import {
  formatDateCN,
  formatMinutesCN,
  formatTimeRange,
  formatWeekdayCN,
} from '../lib/format';

interface SessionTableProps {
  sessions: StudySession[];
  subjects: Subject[];
  onDelete: (session: StudySession) => void;
  onEdit: (session: StudySession) => void;
  onAddManual: () => void;
}

type ChipStyle = CSSProperties & { '--chip-color': string };

const SOURCE_LABELS: Record<SessionSource, string> = {
  timer: '计时',
  manual: '补录',
  device: '导入',
  demo: '示例',
};

const PAGE_SIZE = 50;

export function SessionTable({
  sessions,
  subjects,
  onDelete,
  onEdit,
  onAddManual,
}: SessionTableProps) {
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [page, setPage] = useState(1);
  const subjectMap = useMemo(
    () => new Map(subjects.map((subject) => [subject.id, subject])),
    [subjects],
  );

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return [...sessions]
      .filter((session) => {
        if (subjectFilter !== 'all' && session.subjectId !== subjectFilter) {
          return false;
        }
        if (sourceFilter !== 'all' && session.source !== sourceFilter) {
          return false;
        }
        if (!keyword) return true;
        const subjectName =
          subjectMap.get(session.subjectId)?.name.toLowerCase() ?? '';
        const date = formatDateCN(session.startTs);
        return (
          subjectName.includes(keyword) ||
          date.includes(keyword) ||
          (session.note ?? '').toLowerCase().includes(keyword) ||
          (SOURCE_LABELS[session.source] ?? '补录').includes(keyword)
        );
      })
      .sort((a, b) => b.startTs - a.startTs);
  }, [query, sessions, sourceFilter, subjectFilter, subjectMap]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visible = filtered.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  useEffect(() => {
    setPage(1);
  }, [query, sourceFilter, subjectFilter]);

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  useEffect(() => {
    if (
      pendingDelete &&
      !sessions.some((session) => session.id === pendingDelete)
    ) {
      setPendingDelete(null);
    }
  }, [pendingDelete, sessions]);

  return (
    <section className="card table-card" aria-labelledby="table-title">
      <div className="table-heading">
        <div>
          <h2 id="table-title">学习明细</h2>
        </div>
        <div className="table-heading-actions">
          <span className="count-label">
            共 {filtered.length} 条
            {filtered.length !== sessions.length ? ` / ${sessions.length}` : ''}
          </span>
          <button
            type="button"
            className="btn btn-secondary btn-small"
            onClick={onAddManual}
          >
            <Plus size={14} aria-hidden="true" />
            补录
          </button>
        </div>
      </div>

      <div className="table-tools">
        <label className="search-box">
          <Search size={14} aria-hidden="true" />
          <input
            type="search"
            value={query}
            placeholder="搜索内容、日期、备注"
            onChange={(event) => setQuery(event.target.value)}
            aria-label="搜索学习记录"
          />
        </label>
        <select
          value={subjectFilter}
          onChange={(event) => setSubjectFilter(event.target.value)}
          aria-label="按学习内容筛选"
        >
          <option value="all">全部内容</option>
          {subjects.map((subject) => (
            <option key={subject.id} value={subject.id}>
              {subject.name}
            </option>
          ))}
        </select>
        <select
          value={sourceFilter}
          onChange={(event) => setSourceFilter(event.target.value)}
          aria-label="按来源筛选"
        >
          <option value="all">全部来源</option>
          <option value="timer">计时</option>
          <option value="manual">补录</option>
          <option value="device">导入</option>
          <option value="demo">示例</option>
        </select>
      </div>

      {visible.length === 0 ? (
        <div className="table-empty">
          {sessions.length === 0
            ? '还没有学习记录，开始一次专注或补录一段吧。'
            : '没有匹配的记录，换个关键字或筛选条件试试。'}
        </div>
      ) : (
        <>
          <div className="table-scroll">
            <table className="session-table">
              <colgroup>
                <col className="col-date" />
                <col className="col-time" />
                <col className="col-subject" />
                <col className="col-duration" />
                <col className="col-note" />
                <col className="col-action" />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">日期</th>
                  <th scope="col">起止时间</th>
                  <th scope="col">学习内容 / 来源</th>
                  <th scope="col">时长</th>
                  <th scope="col">备注</th>
                  <th scope="col" className="align-right">
                    操作
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((session) => {
                  const subject = subjectMap.get(session.subjectId);
                  const chipStyle: ChipStyle = {
                    '--chip-color': subject?.color ?? '#94a3b8',
                  };
                  const pending = pendingDelete === session.id;

                  return (
                    <tr key={session.id}>
                      <td>
                        <span className="cell-inline">
                          <span className="cell-main">
                            {formatDateCN(session.startTs)}
                          </span>
                          <span className="cell-sub">
                            {formatWeekdayCN(session.startTs)}
                          </span>
                        </span>
                      </td>
                      <td className="mono cell-time">
                        {formatTimeRange(session.startTs, session.endTs)}
                      </td>
                      <td>
                        <span className="cell-inline cell-inline-subject">
                          <span className="subject-chip" style={chipStyle}>
                            <span className="chip-dot" aria-hidden="true" />
                            {subject?.name ?? '已删除内容'}
                          </span>
                          <span
                            className="source-badge"
                            data-source={session.source}
                          >
                            {SOURCE_LABELS[session.source] ?? '补录'}
                          </span>
                        </span>
                      </td>
                      <td className="mono">
                        {formatMinutesCN(session.ms / 60_000)}
                      </td>
                      <td className="cell-note">
                        <span title={session.note ?? undefined}>
                          {session.note ?? '—'}
                        </span>
                      </td>
                      <td>
                        <div className="row-actions">
                          {pending ? (
                            <>
                              <button
                                type="button"
                                className="mini-button confirm"
                                aria-label={`确认删除 ${formatDateCN(
                                  session.startTs,
                                )}的记录`}
                                title="确认删除"
                                onClick={() => {
                                  onDelete(session);
                                  setPendingDelete(null);
                                }}
                              >
                                <Check size={14} aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                className="mini-button"
                                aria-label="取消删除"
                                title="取消"
                                onClick={() => setPendingDelete(null)}
                              >
                                <X size={14} aria-hidden="true" />
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                className="mini-button"
                                aria-label={`编辑 ${formatDateCN(
                                  session.startTs,
                                )} 的记录`}
                                title="编辑"
                                onClick={() => onEdit(session)}
                              >
                                <Pencil size={14} aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                className="mini-button danger-hover"
                                aria-label={`删除 ${formatDateCN(
                                  session.startTs,
                                )} 的${subject?.name ?? '学习内容'}记录`}
                                title="删除"
                                onClick={() => setPendingDelete(session.id)}
                              >
                                <Trash2 size={14} aria-hidden="true" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {totalPages > 1 ? (
            <div className="table-pager">
              <button
                type="button"
                className="btn btn-ghost btn-small"
                onClick={() => setPage((value) => Math.max(1, value - 1))}
                disabled={safePage <= 1}
              >
                <ChevronLeft size={14} aria-hidden="true" />
                上一页
              </button>
              <span>
                第 {safePage} / {totalPages} 页
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-small"
                onClick={() =>
                  setPage((value) => Math.min(totalPages, value + 1))
                }
                disabled={safePage >= totalPages}
              >
                下一页
                <ChevronRight size={14} aria-hidden="true" />
              </button>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

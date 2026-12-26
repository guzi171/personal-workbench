import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import type { StudyDataApi } from '../data/store';
import type { RangePreset, StudySession } from '../types';
import {
  buildDailyAggregates,
  buildHeatmap,
  getRangeBounds,
  getRangeStats,
  getStreak,
  sessionsInBounds,
  sumOverlapMinutes,
  withLiveTimerSession,
} from '../lib/aggregate';
import {
  addDays,
  dateKey,
  formatMinutesCN,
  formatRangeCaption,
  startOfDay,
} from '../lib/format';
import { RhythmChart } from '../components/RhythmChart';
import { Heatmap } from '../components/Heatmap';
import { SessionTable } from '../components/SessionTable';

interface ReviewPageProps {
  data: StudyDataApi;
  now: number;
  onEdit: (session: StudySession) => void;
  onDelete: (session: StudySession) => void;
  onAddManual: () => void;
}

const RANGES: Array<{ id: RangePreset; label: string }> = [
  { id: 'today', label: '今天' },
  { id: '7d', label: '7 天' },
  { id: '30d', label: '30 天' },
  { id: '90d', label: '90 天' },
  { id: '365d', label: '1 年' },
  { id: 'all', label: '全部' },
  { id: 'custom', label: '自定义' },
];

export function ReviewPage({
  data,
  now,
  onEdit,
  onDelete,
  onAddManual,
}: ReviewPageProps) {
  const [range, setRange] = useState<RangePreset>('7d');
  const [customStart, setCustomStart] = useState(() =>
    dateKey(addDays(startOfDay(now), -6)),
  );
  const [customEnd, setCustomEnd] = useState(() => dateKey(now));

  const liveSessions = useMemo(
    () => withLiveTimerSession(data.sessions, data.timer, now),
    [data.sessions, data.timer, now],
  );

  const bounds = useMemo(
    () => getRangeBounds(range, customStart, customEnd, liveSessions, now),
    [customEnd, customStart, liveSessions, now, range],
  );
  const rangeSessions = useMemo(
    () => sessionsInBounds(data.sessions, bounds),
    [bounds, data.sessions],
  );
  const rangeLiveSessions = useMemo(
    () => sessionsInBounds(liveSessions, bounds),
    [bounds, liveSessions],
  );
  const totalMinutes = useMemo(
    () => sumOverlapMinutes(rangeLiveSessions, bounds.startTs, bounds.endTs),
    [bounds.endTs, bounds.startTs, rangeLiveSessions],
  );
  const days = useMemo(
    () => buildDailyAggregates(liveSessions, bounds, data.subjects),
    [bounds, liveSessions, data.subjects],
  );
  const subjectBreakdown = useMemo(() => {
    const totals = new Map<string, number>();
    for (const day of days) {
      for (const [subjectId, minutes] of Object.entries(day.bySubject)) {
        if (minutes > 0) {
          totals.set(subjectId, (totals.get(subjectId) ?? 0) + minutes);
        }
      }
    }
    const subjectMap = new Map(data.subjects.map((subject) => [subject.id, subject]));
    const sum = Array.from(totals.values()).reduce((acc, value) => acc + value, 0);
    if (sum <= 0) return [];
    return Array.from(totals.entries())
      .map(([id, minutes]) => {
        const subject = subjectMap.get(id);
        return {
          id,
          name: subject?.name ?? '已删除内容',
          color: subject?.color ?? '#94a3b8',
          minutes,
          percent: Math.round((minutes / sum) * 1000) / 10,
        };
      })
      .sort((a, b) => b.minutes - a.minutes);
  }, [days, data.subjects]);
  const stats = useMemo(
    () => getRangeStats(liveSessions, bounds),
    [bounds, liveSessions],
  );
  const heatCells = useMemo(
    () => buildHeatmap(liveSessions, now),
    [liveSessions, now],
  );
  const streak = useMemo(
    () =>
      getStreak(
        liveSessions,
        now,
        data.settings.goalMode === 'daily' ? data.settings.restWeekdays : [],
      ),
    [liveSessions, data.settings, now],
  );

  const rangeLabel =
    range === 'custom'
      ? formatRangeCaption(bounds.startTs, bounds.endTs - 1)
      : RANGES.find((item) => item.id === range)?.label ?? '7 天';

  const renderDurationStat = (minutes: number) => {
    if (minutes > 0 && minutes < 0.5) {
      return (
        <>
          &lt;1<small>分钟</small>
        </>
      );
    }
    const rounded = Math.round(minutes);
    if (rounded < 60) {
      return (
        <>
          {rounded}
          <small>分钟</small>
        </>
      );
    }
    const hours = Math.floor(rounded / 60);
    const rest = rounded % 60;
    if (rest === 0) {
      return (
        <>
          {hours}
          <small>小时</small>
        </>
      );
    }
    return (
      <>
        {hours}
        <small>时</small>
        <span className="review-stat-gap">{rest}</span>
        <small>分</small>
      </>
    );
  };

  return (
    <div className="wb-page">
      <header className="wb-page-head">
        <div>
          <h1>回顾</h1>
          <p>
            {rangeLabel} · 合计 {formatMinutesCN(totalMinutes)}
          </p>
        </div>
        <div className="wb-head-aside">
          <button type="button" className="wb-btn wb-btn-primary" onClick={onAddManual}>
            <Plus size={14} aria-hidden="true" />
            补录
          </button>
        </div>
      </header>

      <div className="review-toolbar">
        <div className="wb-seg" role="group" aria-label="统计范围">
          {RANGES.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={range === item.id}
              onClick={() => setRange(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        {range === 'custom' ? (
          <div className="launch-cats">
            <input
              type="date"
              className="wb-date"
              value={customStart}
              max={customEnd}
              aria-label="开始日期"
              onChange={(event) => {
                setCustomStart(event.target.value);
                if (event.target.value > customEnd) {
                  setCustomEnd(event.target.value);
                }
              }}
            />
            <input
              type="date"
              className="wb-date"
              value={customEnd}
              min={customStart}
              aria-label="结束日期"
              onChange={(event) => {
                setCustomEnd(event.target.value);
                if (event.target.value < customStart) {
                  setCustomStart(event.target.value);
                }
              }}
            />
          </div>
        ) : null}
      </div>

      <div className="review-stats">
        <div className="review-stat">
          <span className="review-stat-label">合计</span>
          <span className="review-stat-value">
            {renderDurationStat(totalMinutes)}
          </span>
        </div>
        <div className="review-stat">
          <span className="review-stat-label">日均</span>
          <span className="review-stat-value">
            {renderDurationStat(stats.averageMin)}
          </span>
        </div>
        <div className="review-stat">
          <span className="review-stat-label">学习天数</span>
          <span className="review-stat-value">
            {stats.studyDays}
            <small>天</small>
          </span>
        </div>
        <div className="review-stat">
          <span className="review-stat-label">连续</span>
          <span className="review-stat-value">
            {streak}
            <small>天</small>
          </span>
        </div>
      </div>

      <section className="wb-panel review-chart" aria-labelledby="rhythm-title">
        <div className="wb-panel-head">
          <h2 className="wb-panel-title" id="rhythm-title">
            学习趋势
          </h2>
          <span className="wb-text-btn">{rangeLabel}</span>
        </div>
        <RhythmChart days={days} subjects={data.subjects} />
      </section>

      {subjectBreakdown.length > 0 ? (
        <section className="wb-panel review-breakdown" aria-labelledby="breakdown-title">
          <div className="wb-panel-head">
            <h2 className="wb-panel-title" id="breakdown-title">
              内容分布
            </h2>
            <span className="wb-text-btn">{subjectBreakdown.length} 项内容</span>
          </div>
          <div className="breakdown-bar" role="img" aria-label="各学习内容时长占比">
            {subjectBreakdown.map((item) => (
              <span
                key={item.id}
                className="breakdown-seg"
                style={{
                  width: `${Math.max(item.percent, 1.2)}%`,
                  backgroundColor: item.color,
                }}
                title={`${item.name} · ${formatMinutesCN(item.minutes)} (${item.percent}%)`}
              />
            ))}
          </div>
          <div className="breakdown-list">
            {subjectBreakdown.map((item) => (
              <div key={item.id} className="breakdown-row">
                <span className="breakdown-name">
                  <span
                    className="dot"
                    style={{ backgroundColor: item.color }}
                    aria-hidden="true"
                  />
                  <span>{item.name}</span>
                </span>
                <span className="breakdown-val">
                  <strong>{formatMinutesCN(item.minutes)}</strong>
                  <small>{item.percent}%</small>
                </span>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="wb-panel review-heat" aria-label="专注热力">
        <Heatmap cells={heatCells} />
      </section>

      <section className="wb-panel review-table" aria-label="学习明细">
        <SessionTable
          sessions={rangeSessions}
          subjects={data.subjects}
          onDelete={onDelete}
          onEdit={onEdit}
          onAddManual={onAddManual}
        />
      </section>
    </div>
  );
}

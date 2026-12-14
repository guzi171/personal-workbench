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

  const bounds = useMemo(
    () => getRangeBounds(range, customStart, customEnd, data.sessions, now),
    [customEnd, customStart, data.sessions, now, range],
  );
  const rangeSessions = useMemo(
    () => sessionsInBounds(data.sessions, bounds),
    [bounds, data.sessions],
  );
  const totalMinutes = useMemo(
    () => sumOverlapMinutes(rangeSessions, bounds.startTs, bounds.endTs),
    [bounds.endTs, bounds.startTs, rangeSessions],
  );
  const days = useMemo(
    () => buildDailyAggregates(data.sessions, bounds, data.subjects),
    [bounds, data.sessions, data.subjects],
  );
  const stats = useMemo(
    () => getRangeStats(data.sessions, bounds),
    [bounds, data.sessions],
  );
  const heatCells = useMemo(
    () => buildHeatmap(data.sessions, now),
    [data.sessions, now],
  );
  const streak = useMemo(
    () =>
      getStreak(
        data.sessions,
        now,
        data.settings.goalMode === 'daily' ? data.settings.restWeekdays : [],
      ),
    [data.sessions, data.settings, now],
  );

  const rangeLabel =
    range === 'custom'
      ? formatRangeCaption(bounds.startTs, bounds.endTs - 1)
      : RANGES.find((item) => item.id === range)?.label ?? '7 天';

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
            {totalMinutes > 0 && totalMinutes < 0.5 ? '<1' : Math.round(totalMinutes)}
            <small>分钟</small>
          </span>
        </div>
        <div className="review-stat">
          <span className="review-stat-label">日均</span>
          <span className="review-stat-value">
            {stats.averageMin > 0 && stats.averageMin < 0.5 ? '<1' : Math.round(stats.averageMin)}
            <small>分钟</small>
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

import type { CSSProperties } from 'react';
import { formatMinutesCN } from '../lib/format';
import type { StudySettings } from '../types';

interface KpiCardsProps {
  todayMin: number;
  weekMin: number;
  averageMin: number;
  studyDays: number;
  streak: number;
  settings: StudySettings;
  todayIsRest: boolean;
}

export function KpiCards({
  todayMin,
  weekMin,
  averageMin,
  studyDays,
  streak,
  settings,
  todayIsRest,
}: KpiCardsProps) {
  const weeklyTargetMin =
    settings.goalMode === 'weekly'
      ? settings.weeklyGoalMin
      : settings.dailyGoalMin * Math.max(1, 7 - settings.restWeekdays.length);
  const dailyProgress =
    settings.goalMode === 'daily' && settings.dailyGoalMin > 0
      ? (todayMin / settings.dailyGoalMin) * 100
      : 0;
  const weeklyProgress =
    weeklyTargetMin > 0 ? (weekMin / weeklyTargetMin) * 100 : 0;
  const dailyAchieved = dailyProgress >= 100;
  const weeklyAchieved = weeklyProgress >= 100;
  const dailyPct = Math.round(dailyProgress);
  const weeklyPct = Math.round(weeklyProgress);
  const dailyStyle: CSSProperties = {
    width: `${Math.min(100, Math.max(0, dailyProgress))}%`,
  };
  const weeklyStyle: CSSProperties = {
    width: `${Math.min(100, Math.max(0, weeklyProgress))}%`,
  };

  return (
    <section className="summary-grid" aria-label="学习概览">
      <article className="card summary-card">
        <div className="summary-head">
          <span className="summary-label">
            {todayIsRest ? '今天休息' : '今日专注'}
          </span>
          {settings.goalMode === 'daily' && !todayIsRest ? (
            <span className="summary-target">
              目标 {formatMinutesCN(settings.dailyGoalMin)}
            </span>
          ) : null}
        </div>
        <div className="summary-value">{formatMinutesCN(todayMin)}</div>
        {settings.goalMode === 'daily' ? (
          todayIsRest ? (
            <p className="summary-caption">休息日不计入目标，安心休息。</p>
          ) : (
            <div className="summary-progress">
              <div
                className="goal-track"
                role="progressbar"
                aria-label="今日学习目标进度"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.min(100, dailyPct)}
                aria-valuetext={`完成 ${dailyPct}%`}
                data-achieved={dailyAchieved}
              >
                <span className="goal-fill" style={dailyStyle} />
              </div>
              <span className={dailyAchieved ? 'goal-done' : ''}>
                {dailyAchieved ? '已达成' : `${dailyPct}%`}
              </span>
            </div>
          )
        ) : (
          <p className="summary-caption">今天学多少都算数，周目标见右侧。</p>
        )}
      </article>

      <article className="card summary-card">
        <div className="summary-head">
          <span className="summary-label">本周</span>
          <span className="summary-target">
            目标 {formatMinutesCN(weeklyTargetMin)}
          </span>
        </div>
        <div className="summary-value">{formatMinutesCN(weekMin)}</div>
        <div className="summary-progress">
          <div
            className="goal-track"
            role="progressbar"
            aria-label="本周学习目标进度"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.min(100, weeklyPct)}
            aria-valuetext={`完成 ${weeklyPct}%`}
            data-achieved={weeklyAchieved}
          >
            <span className="goal-fill" style={weeklyStyle} />
          </div>
          <span className={weeklyAchieved ? 'goal-done' : ''}>
            {weeklyAchieved ? '已达成' : `${weeklyPct}%`}
          </span>
        </div>
      </article>

      <article className="card summary-card">
        <span className="summary-label">日均</span>
        <div className="summary-value">{formatMinutesCN(averageMin)}</div>
        <p className="summary-caption">{studyDays} 个学习日的平均</p>
      </article>

      <article className="card summary-card">
        <span className="summary-label">连续</span>
        <div className="summary-value">
          {streak}
          <span className="summary-unit">天</span>
        </div>
        <p className="summary-caption">
          {settings.goalMode === 'daily' && settings.restWeekdays.length > 0
            ? '休息日不会中断'
            : '每天有记录即连续'}
        </p>
      </article>
    </section>
  );
}

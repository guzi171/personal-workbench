import type { Dispatch, SetStateAction } from 'react';
import { Target } from 'lucide-react';

const WEEKLY_PRESETS = [5, 10, 15, 20];
const DAILY_PRESETS = [30, 60, 90, 120];
const WEEKDAY_LABELS = ['日', '一', '二', '三', '四', '五', '六'];

interface GoalSectionProps {
  goalMode: 'weekly' | 'daily';
  setGoalMode: Dispatch<SetStateAction<'weekly' | 'daily'>>;
  weeklyHours: string;
  setWeeklyHours: Dispatch<SetStateAction<string>>;
  dailyInput: string;
  setDailyInput: Dispatch<SetStateAction<string>>;
  goalError: string;
  setGoalError: Dispatch<SetStateAction<string>>;
  restDays: number[];
  toggleRestDay: (day: number) => void;
  goalErrorId: string;
  derivedWeeklyMinutes: number;
  commitGoal: () => void;
}

export function GoalSection({
  goalMode,
  setGoalMode,
  weeklyHours,
  setWeeklyHours,
  dailyInput,
  setDailyInput,
  goalError,
  setGoalError,
  restDays,
  toggleRestDay,
  goalErrorId,
  derivedWeeklyMinutes,
  commitGoal,
}: GoalSectionProps) {
  return (
    <section className="drawer-section" aria-labelledby="goal-title">
      <div className="section-title">
        <Target size={15} aria-hidden="true" />
        <h3 id="goal-title">学习目标</h3>
      </div>

      <div className="goal-mode" role="group" aria-label="目标方式">
        <button
          type="button"
          className="goal-mode-button"
          aria-pressed={goalMode === 'weekly'}
          onClick={() => setGoalMode('weekly')}
        >
          按周
        </button>
        <button
          type="button"
          className="goal-mode-button"
          aria-pressed={goalMode === 'daily'}
          onClick={() => setGoalMode('daily')}
        >
          按天
        </button>
      </div>

      {goalMode === 'weekly' ? (
        <>
          <div className="goal-presets">
            {WEEKLY_PRESETS.map((hours) => (
              <button
                key={hours}
                type="button"
                className="goal-preset"
                aria-pressed={Number(weeklyHours) === hours}
                onClick={() => setWeeklyHours(String(hours))}
              >
                {hours} 小时
              </button>
            ))}
          </div>
          <div className="input-with-suffix">
            <input
              id="weekly-goal"
              type="number"
              min={0.5}
              max={84}
              step={0.5}
              value={weeklyHours}
              onChange={(event) => {
                setWeeklyHours(event.target.value);
                setGoalError('');
              }}
              aria-invalid={Boolean(goalError)}
              aria-describedby={goalError ? goalErrorId : undefined}
            />
            <span>小时 / 周</span>
          </div>
          <p className="field-hint">按一周总时长计算，不要求每天平均。每周达成即算完成。</p>
        </>
      ) : (
        <>
          <div className="goal-presets">
            {DAILY_PRESETS.map((minutes) => (
              <button
                key={minutes}
                type="button"
                className="goal-preset"
                aria-pressed={Number(dailyInput) === minutes}
                onClick={() => setDailyInput(String(minutes))}
              >
                {minutes} 分钟
              </button>
            ))}
          </div>
          <div className="input-with-suffix">
            <input
              id="daily-goal"
              type="number"
              min={15}
              max={720}
              step={5}
              value={dailyInput}
              onChange={(event) => {
                setDailyInput(event.target.value);
                setGoalError('');
              }}
              aria-invalid={Boolean(goalError)}
              aria-describedby={goalError ? goalErrorId : undefined}
            />
            <span>分钟 / 天</span>
          </div>
          <span className="field-label">每周休息日</span>
          <div className="rest-days" role="group" aria-label="每周休息日">
            {WEEKDAY_LABELS.map((label, day) => (
              <button
                key={label}
                type="button"
                className="rest-day"
                aria-pressed={restDays.includes(day)}
                onClick={() => toggleRestDay(day)}
                title={`周${label}`}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="field-hint">
            每周目标约{' '}
            {Math.max(
              0,
              Math.round(Number(dailyInput)) *
                Math.max(1, 7 - restDays.length),
            ) / 60}{' '}
            小时（每天 {Number(dailyInput) || 0} 分钟 ×{' '}
            {Math.max(1, 7 - restDays.length)} 天）。休息日不会中断连续天数。
          </p>
        </>
      )}

      <div className="form-actions">
        <button type="button" className="btn btn-primary btn-small" onClick={commitGoal}>
          保存目标
        </button>
        <span className="goal-derived">约 {derivedWeeklyMinutes / 60} 小时 / 周</span>
      </div>
      {goalError ? (
        <p className="form-error" id={goalErrorId} role="alert">
          {goalError}
        </p>
      ) : null}
    </section>
  );
}

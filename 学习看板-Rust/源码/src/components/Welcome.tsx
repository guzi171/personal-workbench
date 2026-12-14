import { useState } from 'react';
import { ArrowRight, Plus, X } from 'lucide-react';
import type { StudySettings } from '../types';

const PRESETS = ['STM32', 'LVGL', 'FreeRTOS', 'Linux', 'C / C++', '算法'];
const WEEKLY_GOALS = [5, 10, 15, 20];
const DAILY_GOALS = [30, 60, 90, 120];
const WEEKDAY_LABELS = ['日', '一', '二', '三', '四', '五', '六'];

interface WelcomeProps {
  open: boolean;
  onConfirm: (names: string[], goal: StudySettings) => Promise<void>;
}

export function Welcome({ open, onConfirm }: WelcomeProps) {
  const [selected, setSelected] = useState<string[]>(['STM32', 'LVGL', 'FreeRTOS']);
  const [custom, setCustom] = useState('');
  const [goalMode, setGoalMode] = useState<'weekly' | 'daily'>('weekly');
  const [weeklyHours, setWeeklyHours] = useState(10);
  const [dailyMinutes, setDailyMinutes] = useState(60);
  const [restDays, setRestDays] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const toggle = (name: string) => {
    setSelected((previous) =>
      previous.includes(name)
        ? previous.filter((item) => item !== name)
        : [...previous, name],
    );
  };

  const addCustom = () => {
    const name = custom.trim();
    if (!name) return;
    setSelected((previous) =>
      previous.some((item) => item.toLowerCase() === name.toLowerCase())
        ? previous
        : [...previous, name],
    );
    setCustom('');
  };

  const toggleRestDay = (day: number) => {
    setRestDays((previous) =>
      previous.includes(day)
        ? previous.filter((item) => item !== day)
        : [...previous, day].sort((a, b) => a - b),
    );
  };

  const weeklyTargetMin =
    goalMode === 'weekly'
      ? Math.round(weeklyHours * 60)
      : Math.round(dailyMinutes) * Math.max(1, 7 - restDays.length);

  const submit = async () => {
    const pendingCustom = custom.trim();
    const names = pendingCustom
      ? Array.from(new Set([...selected, pendingCustom]))
      : selected;
    if (
      names.length === 0 ||
      saving ||
      (goalMode === 'daily' && restDays.length >= 7)
    ) {
      return;
    }
    setSaving(true);
    try {
      await onConfirm(names, {
        goalMode,
        dailyGoalMin: dailyMinutes,
        weeklyGoalMin: weeklyTargetMin,
        restWeekdays: goalMode === 'daily' ? restDays : [],
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="welcome-layer" role="dialog" aria-modal="true" aria-labelledby="welcome-title">
      <div className="welcome-card">
        <div className="welcome-brand">
          <span className="brand-dot" aria-hidden="true" />
          <span>专注学习</span>
        </div>

        <div className="welcome-copy">
          <h1 id="welcome-title">先选一下，你正在学什么</h1>
          <p>
            学习内容会用来区分趋势、筛选记录。之后随时可以在设置里增删。
          </p>
        </div>

        <div className="welcome-block">
          <span className="welcome-label">学习内容</span>
          <div className="welcome-chips">
            {PRESETS.map((name) => {
              const active = selected.includes(name);
              return (
                <button
                  key={name}
                  type="button"
                  className="welcome-chip"
                  aria-pressed={active}
                  onClick={() => toggle(name)}
                >
                  {active ? <X size={13} aria-hidden="true" /> : <Plus size={13} aria-hidden="true" />}
                  {name}
                </button>
              );
            })}
            {selected
              .filter((name) => !PRESETS.includes(name))
              .map((name) => (
                <button
                  key={name}
                  type="button"
                  className="welcome-chip"
                  aria-pressed="true"
                  onClick={() => toggle(name)}
                >
                  <X size={13} aria-hidden="true" />
                  {name}
                </button>
              ))}
          </div>
          <div className="welcome-custom">
            <input
              type="text"
              value={custom}
              maxLength={24}
              placeholder="添加自定义内容，例如：Linux 驱动"
              onChange={(event) => setCustom(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  addCustom();
                }
              }}
            />
            <button
              type="button"
              className="btn btn-ghost btn-small"
              onClick={addCustom}
              disabled={!custom.trim()}
            >
              添加
            </button>
          </div>
        </div>

        <div className="welcome-block">
          <span className="welcome-label">学习目标</span>
          <div className="welcome-mode" role="group" aria-label="目标方式">
            <button
              type="button"
              aria-pressed={goalMode === 'weekly'}
              onClick={() => setGoalMode('weekly')}
            >
              按周
            </button>
            <button
              type="button"
              aria-pressed={goalMode === 'daily'}
              onClick={() => setGoalMode('daily')}
            >
              按天
            </button>
          </div>

          {goalMode === 'weekly' ? (
            <>
              <div className="welcome-goals">
                {WEEKLY_GOALS.map((hours) => (
                  <button
                    key={hours}
                    type="button"
                    className="welcome-goal"
                    aria-pressed={weeklyHours === hours}
                    onClick={() => setWeeklyHours(hours)}
                  >
                    {hours} 小时
                  </button>
                ))}
              </div>
              <p className="welcome-hint">
                按一周总时长计算，不要求每天平均；一周内达成即可。
              </p>
            </>
          ) : (
            <>
              <div className="welcome-goals">
                {DAILY_GOALS.map((minutes) => (
                  <button
                    key={minutes}
                    type="button"
                    className="welcome-goal"
                    aria-pressed={dailyMinutes === minutes}
                    onClick={() => setDailyMinutes(minutes)}
                  >
                    {minutes} 分钟
                  </button>
                ))}
              </div>
              <span className="welcome-label welcome-rest-label">每周休息日</span>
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
              <p className="welcome-hint">
                每周目标约 {weeklyTargetMin / 60} 小时（每天 {dailyMinutes} 分钟 ×{' '}
                {Math.max(1, 7 - restDays.length)} 天）。休息日不会中断连续天数。
              </p>
            </>
          )}
        </div>

        <div className="welcome-footer">
          <span>数据只保存在本机 · 每周约 {weeklyTargetMin / 60} 小时</span>
          <button
            type="button"
            className="btn btn-primary welcome-submit"
            onClick={() => void submit()}
            disabled={
              (selected.length === 0 && !custom.trim()) ||
              saving ||
              (goalMode === 'daily' && restDays.length >= 7)
            }
          >
            {saving ? '正在准备…' : '进入看板'}
            <ArrowRight size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}

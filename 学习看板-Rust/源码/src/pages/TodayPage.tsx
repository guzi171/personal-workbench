import { useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { ArrowRight, ArrowUpRight, Pause, Play, Square } from 'lucide-react';
import type { StudyDataApi } from '../data/store';
import type { TimerState } from '../types';
import {
  buildDailyAggregates,
  getStreak,
  getWeekMinutes,
  sessionsInBounds,
} from '../lib/aggregate';
import {
  addDays,
  dateKey,
  formatDateCN,
  formatMinutesCN,
  formatMsCN,
  formatTimeRange,
  formatWeekdayCN,
  nextDayStart,
  startOfWeekMonday,
} from '../lib/format';
import type { LauncherItem, LauncherState } from '../lib/launcher';
import {
  launcherInitial,
  launcherTileStyle,
} from '../lib/launcher';
import { sortLauncherItems } from '../lib/launcherView';
import { TopicPicker } from '../components/TopicPicker';
import { CountdownPicker } from '../components/CountdownPicker';
import { LiveTime } from '../components/LiveTime';
import { countdownTargetMs, formatCountdownLabel } from '../lib/countdown';
import { autoTimerHint, autoTimerStatusLabel } from '../lib/autoTimer';
import type { WorkbenchView } from '../shell/Sidebar';

interface TodayPageProps {
  data: StudyDataApi;
  now: number;
  countdownMinutes: number;
  onCountdownChange: (minutes: number) => void;
  onAutoTimerChange: (enabled: boolean) => void;
  launcher: LauncherState | null;
  onNavigate: (view: WorkbenchView) => void;
  onToggle: () => void;
  onEnd: () => void;
  onAddSubject: () => void;
  onManageSubjects: () => void;
  onSwitchSubject: (subjectId: string) => void;
  onLaunchItem: (item: LauncherItem) => void;
}

const STATUS_COPY: Record<TimerState['status'], string> = {
  idle: '准备开始',
  running: '专注中',
  paused: '已暂停',
};

function formatWeekBarMinutes(totalMin: number): string {
  if (totalMin <= 0) return '';
  if (totalMin < 1) return '<1m';
  const rounded = Math.round(totalMin);
  if (rounded < 60) return `${rounded}m`;
  const hours = Math.round((rounded / 60) * 10) / 10;
  return `${hours}h`;
}

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];

export function TodayPage({
  data,
  now,
  countdownMinutes,
  onCountdownChange,
  onAutoTimerChange,
  launcher,
  onNavigate,
  onToggle,
  onEnd,
  onAddSubject,
  onManageSubjects,
  onSwitchSubject,
  onLaunchItem,
}: TodayPageProps) {
  const weekMin = useMemo(
    () => getWeekMinutes(data.sessions, now),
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

  const weeklyTarget =
    data.settings.goalMode === 'weekly'
      ? data.settings.weeklyGoalMin
      : data.settings.dailyGoalMin *
        Math.max(1, 7 - data.settings.restWeekdays.length);
  const weekProgress =
    weeklyTarget > 0 ? Math.min(1, weekMin / weeklyTarget) : 0;
  const weekPercent = Math.round(weekProgress * 100);

  const weekDays = useMemo(() => {
    const weekStart = startOfWeekMonday(now);
    return buildDailyAggregates(
      data.sessions,
      { startTs: weekStart, endTs: addDays(weekStart, 7) },
      data.subjects,
    );
  }, [data.sessions, data.subjects, now]);

  const targetDay =
    data.settings.goalMode === 'daily'
      ? data.settings.dailyGoalMin
      : Math.round(weeklyTarget / 7);
  const maxDay = Math.max(60, targetDay, ...weekDays.map((day) => day.totalMin));
  const weekTotal = weekDays.reduce((sum, day) => sum + day.totalMin, 0);
  const todayKey = dateKey(now);
  const todayMin = weekDays.find((day) => day.key === todayKey)?.totalMin ?? 0;

  const recent = useMemo(
    () => [...data.sessions].sort((a, b) => b.startTs - a.startTs).slice(0, 3),
    [data.sessions],
  );

  const pinned = useMemo(() => {
    if (!launcher) return [];
    const ordered = sortLauncherItems(launcher.items, launcher.categories);
    const favorites = ordered.filter((item) => item.pinned);
    const launched = ordered
      .filter((item) => !item.pinned && (item.lastLaunchedAt ?? 0) > 0)
      .sort((a, b) => (b.lastLaunchedAt ?? 0) - (a.lastLaunchedAt ?? 0));
    const rest = ordered.filter((item) => !item.pinned && (item.lastLaunchedAt ?? 0) === 0);
    return [...favorites, ...launched, ...rest].slice(0, 4);
  }, [launcher]);

  const activeSubject =
    data.subjects.find((subject) => subject.id === data.timer.subjectId) ??
    data.subjects[0];

  const weekPanelRef = useRef<HTMLElement>(null);
  const [weekHover, setWeekHover] = useState<{
    index: number;
    x: number;
    y: number;
  } | null>(null);

  const hoveredWeek = weekHover ? weekDays[weekHover.index] : null;

  const hoveredWeekSessions = useMemo(() => {
    if (!hoveredWeek) return [];
    return sessionsInBounds(data.sessions, { startTs: hoveredWeek.ts, endTs: nextDayStart(hoveredWeek.ts) })
      .sort((a, b) => a.startTs - b.startTs);
  }, [data.sessions, hoveredWeek]);

  const hoveredWeekNotes = hoveredWeekSessions.filter((session) =>
    Boolean(session.note?.trim()),
  );

  const handleWeekEnter = (
    index: number,
    event: ReactPointerEvent<HTMLElement>,
  ) => {
    const panel = weekPanelRef.current;
    if (!panel) return;
    const rect = panel.getBoundingClientRect();
    const x = Math.min(
      Math.max(event.clientX - rect.left, 120),
      Math.max(120, rect.width - 120),
    );
    setWeekHover({ index, x, y: event.clientY - rect.top });
  };

  const ringRadius = 52;
  const circumference = 2 * Math.PI * ringRadius;

  const primaryLabel =
    data.timer.status === 'running'
      ? '暂停'
      : data.timer.status === 'paused'
        ? '继续'
        : '开始专注';
  const PrimaryIcon = data.timer.status === 'running' ? Pause : Play;
  const statusLabel = data.autoTimer
    ? autoTimerStatusLabel(data.autoTimerState)
    : STATUS_COPY[data.timer.status];
  const autoHint = autoTimerHint(data.autoTimerState, data.subjects.length > 0);

  return (
    <div className="wb-page">
      <header className="wb-page-head">
        <div>
          <h1>今天</h1>
          <p>{formatDateCN(now, true)} · 今日已专注 {formatMinutesCN(todayMin)} · 本周 {formatMinutesCN(weekMin)}</p>
        </div>
        <div className="wb-head-aside">
          <button
            type="button"
            className="wb-btn wb-btn-ghost"
            onClick={() => onNavigate('review')}
          >
            查看回顾
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        </div>
      </header>

      <section
        className="wb-card today-hero"
        data-status={data.timer.status}
        data-auto={data.autoTimer}
        data-auto-state={data.autoTimerState}
        aria-label="今日专注"
      >
        <div className="today-hero-main">
          <div className="today-hero-top">
            <span
              className="today-status"
              data-status={data.timer.status}
              data-auto={data.autoTimer}
              data-auto-state={data.autoTimerState}
            >
              <span className="today-status-dot" aria-hidden="true" />
              {statusLabel}
            </span>
            <div className="today-pickers">
              <CountdownPicker
                minutes={countdownMinutes}
                autoTimer={data.autoTimer}
                status={data.timer.status}
                onChange={onCountdownChange}
                onAutoTimerChange={onAutoTimerChange}
              />
              <TopicPicker
                subjects={data.subjects}
                activeSubjectId={data.timer.subjectId}
                status={data.timer.status}
                onSelect={onSwitchSubject}
                onAdd={onAddSubject}
                onManage={onManageSubjects}
              />
            </div>
          </div>

          <LiveTime
            timer={data.timer}
            className="today-time"
            countdownMs={
              !data.autoTimer && countdownMinutes > 0
                ? countdownTargetMs(countdownMinutes)
                : null
            }
          />

          <div className="today-caption-group">
            <p className="today-caption">
              {data.settings.goalMode === 'weekly'
                ? weekMin >= weeklyTarget
                  ? `本周目标 ${formatMinutesCN(weeklyTarget)} · 已达标`
                  : `本周目标 ${formatMinutesCN(weeklyTarget)} · 还差 ${formatMinutesCN(
                      weeklyTarget - weekMin,
                    )}`
                : `今日目标 ${formatMinutesCN(data.settings.dailyGoalMin)}`}
            </p>
            {data.autoTimer ? (
              <p className="today-caption today-caption-mode is-auto" data-auto-state={data.autoTimerState}>
                {autoHint}
              </p>
            ) : countdownMinutes > 0 ? (
              <p className="today-caption today-caption-mode">
                倒计时 {formatCountdownLabel(countdownMinutes)}
                {data.timer.status !== 'idle' ? (
                  <>
                    {' · 已专注 '}
                    <LiveTime timer={data.timer} className="inline-elapsed" />
                  </>
                ) : (
                  '，结束会自动暂停并弹出保存。'
                )}
              </p>
            ) : null}
          </div>

          <div className="today-actions">
            <button
              type="button"
              className="wb-btn wb-btn-primary wb-btn-lg"
              onClick={onToggle}
              disabled={data.subjects.length === 0}
            >
              <PrimaryIcon size={16} strokeWidth={2.4} aria-hidden="true" />
              {primaryLabel}
            </button>
            <button
              type="button"
              className="wb-btn wb-btn-lg"
              onClick={onEnd}
              disabled={data.timer.status === 'idle'}
            >
              <Square size={14} aria-hidden="true" />
              结束并保存
            </button>
            <button
              type="button"
              className="wb-btn wb-btn-ghost wb-btn-lg"
              onClick={() => onNavigate('focus')}
            >
              进入沉浸模式
            </button>
          </div>
        </div>

        <div className="today-hero-side">
          <div className="today-ring-wrap" data-achieved={weekProgress >= 1}>
            <svg width="126" height="126" viewBox="0 0 126 126" aria-hidden="true">
              <circle
                cx="63"
                cy="63"
                r={ringRadius}
                fill="none"
                stroke="var(--surface-muted)"
                strokeWidth="7"
              />
              <circle
                className="today-ring-progress"
                cx="63"
                cy="63"
                r={ringRadius}
                fill="none"
                stroke={weekProgress >= 1 ? 'var(--success-solid)' : 'var(--accent)'}
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={circumference * (1 - weekProgress)}
                style={{ opacity: weekProgress > 0 ? 1 : 0 }}
              />
            </svg>
            <span className="today-ring-value">
              {weekPercent}%
              <small>本周</small>
            </span>
          </div>
          <p className="today-ring-caption">
            <strong>{formatMinutesCN(weekMin)}</strong> / {formatMinutesCN(weeklyTarget)}
            <br />
            连续 {streak} 天
          </p>
        </div>
      </section>

      <div className="today-grid">
        <section
          className="wb-panel today-week-panel"
          aria-labelledby="week-title"
          ref={weekPanelRef}
          onPointerLeave={() => setWeekHover(null)}
        >
          <div className="wb-panel-head">
            <h2 className="wb-panel-title" id="week-title">
              本周节奏
            </h2>
            <span className="wb-text-btn">{formatMinutesCN(weekMin)}</span>
          </div>
          {weekTotal > 0 ? (
            <div className="week-bars">
              {weekDays.map((day, index) => {
                const isToday = day.key === todayKey;
                return (
                  <div
                    key={day.key}
                    className="week-day"
                    data-today={isToday}
                    data-hovered={weekHover?.index === index}
                    onPointerEnter={(event) => handleWeekEnter(index, event)}
                    role="group"
                    aria-label={`${formatDateCN(day.ts)}，${formatWeekdayCN(
                      day.ts,
                    )}，${
                      day.totalMin > 0
                        ? formatMinutesCN(day.totalMin)
                        : '无记录'
                    }`}
                  >
                    <div className="week-track">
                      <span
                        className={`week-fill${day.totalMin <= 0 ? ' is-empty' : ''}`}
                        style={{
                          height:
                            day.totalMin > 0
                              ? `${Math.max(4, (day.totalMin / maxDay) * 100)}%`
                              : '3px',
                        }}
                      />
                    </div>
                    <span className="week-label">周{WEEKDAYS[index]}</span>
                    <span className="week-minutes">
                      {formatWeekBarMinutes(day.totalMin)}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="week-empty">
              <strong>本周还没有记录</strong>
              <span>今天开始一次，这里就会长出节奏。</span>
            </div>
          )}

          {weekHover && hoveredWeek ? (
            <div
              className={`week-tip${weekHover.y < 120 ? ' is-below' : ''}`}
              style={{ left: weekHover.x, top: weekHover.y }}
              role="tooltip"
            >
              <span className="week-tip-date">
                {formatDateCN(hoveredWeek.ts)} ·{' '}
                {formatWeekdayCN(hoveredWeek.ts)}
              </span>
              <strong>
                {hoveredWeek.ts > now
                  ? '未来日期'
                  : hoveredWeek.totalMin > 0
                    ? formatMinutesCN(hoveredWeek.totalMin)
                    : '无记录'}
              </strong>
              {data.subjects
                .filter(
                  (subject) =>
                    (hoveredWeek.bySubject[subject.id] ?? 0) > 0,
                )
                .map((subject) => (
                  <span className="week-tip-row" key={subject.id}>
                    <i
                      style={{ background: subject.color }}
                      aria-hidden="true"
                    />
                    <span>{subject.name}</span>
                    <b>
                      {formatMinutesCN(
                        hoveredWeek.bySubject[subject.id] ?? 0,
                      )}
                    </b>
                  </span>
                ))}
              {hoveredWeekNotes.slice(0, 3).map((session) => (
                <p className="week-tip-note" key={session.id}>
                  <b>{formatTimeRange(session.startTs, session.endTs)}</b>
                  {session.note}
                </p>
              ))}
              {hoveredWeekNotes.length > 3 ? (
                <p className="week-tip-more">
                  还有 {hoveredWeekNotes.length - 3} 条备注
                </p>
              ) : null}
            </div>
          ) : null}
        </section>

        <section className="wb-panel" aria-labelledby="quick-title">
          <div className="wb-panel-head">
            <h2 className="wb-panel-title" id="quick-title">
              快捷启动
            </h2>
            <button
              type="button"
              className="wb-text-btn"
              onClick={() => onNavigate('launch')}
            >
              全部
              <ArrowRight size={12} aria-hidden="true" />
            </button>
          </div>
          {pinned.length > 0 ? (
            <div className="quick-list">
              {pinned.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="quick-item"
                  onClick={() => onLaunchItem(item)}
                  title={item.path}
                >
                  <span
                    className={`quick-tile${item.icon ? ' has-icon' : ''}`}
                    style={launcherTileStyle(item.name)}
                    aria-hidden="true"
                  >
                    {item.icon ? (
                      <img src={item.icon} alt="" />
                    ) : (
                      launcherInitial(item.name)
                    )}
                    {item.running ? <span className="launch-running-dot" title="正在运行" aria-hidden="true" /> : null}
                  </span>
                  <span className="quick-copy">
                    <span className="quick-name">{item.name}</span>
                    <span className="quick-meta">
                      {launcher?.categories.find(
                        (category) => category.id === item.categoryId,
                      )?.name ?? '快捷方式'}
                    </span>
                  </span>
                  <ArrowUpRight className="quick-arrow" size={14} aria-hidden="true" />
                </button>
              ))}
            </div>
          ) : (
            <div className="wb-empty">
              <strong>还没有常用应用</strong>
              <span>在启动页置顶应用后，这里会显示快捷入口。</span>
            </div>
          )}
        </section>
      </div>

      <section className="wb-panel today-recent" aria-labelledby="recent-title">
        <div className="wb-panel-head">
          <h2 className="wb-panel-title" id="recent-title">
            最近记录
          </h2>
          <button
            type="button"
            className="wb-text-btn"
            onClick={() => onNavigate('review')}
          >
            全部记录
            <ArrowRight size={12} aria-hidden="true" />
          </button>
        </div>
        {recent.length > 0 ? (
          <div className="recent-list">
            {recent.map((session) => {
              const subject = data.subjects.find(
                (item) => item.id === session.subjectId,
              );
              return (
                <div key={session.id} className="recent-row">
                  <span
                    className="recent-dot"
                    style={{ background: subject?.color ?? 'var(--accent)' }}
                    aria-hidden="true"
                  />
                  <span className="recent-name">
                    {subject?.name ?? '未命名内容'}
                  </span>
                  <span className="recent-note" title={session.note ?? undefined}>
                    {session.note ?? ''}
                  </span>
                  <span className="recent-meta">
                    <span className="recent-time">
                      {dateKey(session.startTs) === todayKey
                        ? '今天'
                        : formatDateCN(session.startTs)}{' '}
                      {formatTimeRange(session.startTs, session.endTs)}
                    </span>
                    <span className="recent-duration">
                      {formatMsCN(session.ms)}
                    </span>
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="wb-empty">
            <strong>今天还没有记录</strong>
            <span>点上面的「开始专注」，第一段记录会出现在这里。</span>
          </div>
        )}
      </section>

      {activeSubject ? (
        <span className="sr-only">当前学习内容：{activeSubject.name}</span>
      ) : null}
    </div>
  );
}

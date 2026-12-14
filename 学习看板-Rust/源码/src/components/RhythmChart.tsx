import { useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { DayAggregate, Subject } from '../types';
import {
  formatDateCN,
  formatMinutesCN,
  formatWeekdayCN,
} from '../lib/format';

interface RhythmChartProps {
  days: DayAggregate[];
  subjects: Subject[];
}

interface HoverState {
  index: number;
  x: number;
  y: number;
}

const HEIGHT = 190;
const TOP = 12;
const BOTTOM = 28;
const LEFT = 34;
const RIGHT = 8;

function formatAxis(minutes: number): string {
  if (minutes <= 0) return '0';
  if (minutes < 60) return `${Math.round(minutes)}m`;
  const hours = minutes / 60;
  return `${hours >= 10 ? Math.round(hours) : Math.round(hours * 10) / 10}h`;
}

function dayLabel(ts: number): string {
  const date = new Date(ts);
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

export function RhythmChart({ days, subjects }: RhythmChartProps) {
  const totals = useMemo(() => {
    const map = new Map<string, number>();
    for (const subject of subjects) {
      map.set(
        subject.id,
        days.reduce((sum, day) => sum + (day.bySubject[subject.id] ?? 0), 0),
      );
    }
    return map;
  }, [days, subjects]);

  const maxMinutes = useMemo(() => {
    const raw = Math.max(1, ...days.map((day) => day.totalMin));
    return Math.max(30, Math.ceil(raw / 30) * 30);
  }, [days]);

  const wrapRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<HoverState | null>(null);

  if (days.length === 0 || days.every((day) => day.totalMin === 0)) {
    return (
      <div className="rhythm-empty">
        <strong>这个范围还没有记录</strong>
        <span>开始一次专注，这里会长出你的节奏。</span>
      </div>
    );
  }

  const width = 1000;
  const plotWidth = width - LEFT - RIGHT;
  const plotHeight = HEIGHT - TOP - BOTTOM;
  const slot = plotWidth / days.length;
  const barWidth = Math.max(2, Math.min(18, slot * 0.58));
  const gridValues = [maxMinutes, maxMinutes / 2, 0];
  const labelStep = Math.max(1, Math.ceil(days.length / 7));
  const hoveredDay = hover ? days[hover.index] : null;
  const hoveredSubjects = hoveredDay
    ? subjects.filter(
        (subject) => (hoveredDay.bySubject[subject.id] ?? 0) > 0,
      )
    : [];

  const handlePointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const svgRect = event.currentTarget.getBoundingClientRect();
    if (svgRect.width === 0) return;
    const plotX = ((event.clientX - svgRect.left) / svgRect.width) * width;
    if (plotX < LEFT || plotX > width - RIGHT) {
      setHover(null);
      return;
    }
    const index = Math.floor((plotX - LEFT) / slot);
    if (index < 0 || index >= days.length) {
      setHover(null);
      return;
    }
    const wrapRect = wrap.getBoundingClientRect();
    const x = Math.min(
      Math.max(event.clientX - wrapRect.left, 120),
      Math.max(120, wrapRect.width - 120),
    );
    setHover({ index, x, y: event.clientY - wrapRect.top });
  };

  return (
    <div className="rhythm-wrap" ref={wrapRef}>
      <svg
        className="rhythm-svg"
        viewBox={`0 0 ${width} ${HEIGHT}`}
        role="img"
        aria-label="学习节奏柱状图，悬停查看每天的学习明细"
        onPointerMove={handlePointerMove}
        onPointerLeave={() => setHover(null)}
      >
        {gridValues.map((value) => {
          const y = TOP + plotHeight - (value / maxMinutes) * plotHeight;
          return (
            <g key={value}>
              <line
                x1={LEFT}
                x2={width - RIGHT}
                y1={y}
                y2={y}
                stroke="var(--border)"
                strokeWidth="1"
                strokeDasharray={value === 0 ? undefined : '3 5'}
              />
              <text
                x={LEFT - 7}
                y={y + 3}
                textAnchor="end"
                fill="var(--text-secondary)"
                fontSize="9"
                fontFamily="var(--wb-mono)"
              >
                {formatAxis(value)}
              </text>
            </g>
          );
        })}

        <rect
          x={LEFT}
          y={TOP}
          width={plotWidth}
          height={plotHeight}
          fill="transparent"
          aria-hidden="true"
        />

        {hover ? (
          <rect
            className="rhythm-hover-band"
            x={LEFT + hover.index * slot}
            y={TOP}
            width={slot}
            height={plotHeight}
            aria-hidden="true"
          />
        ) : null}

        {days.map((day, dayIndex) => {
          const x = LEFT + dayIndex * slot + (slot - barWidth) / 2;
          let cursor = TOP + plotHeight;
          const isHovered = hover?.index === dayIndex;
          return (
            <g key={day.key} className="rhythm-day" data-hovered={isHovered}>
              {subjects.map((subject) => {
                const minutes = day.bySubject[subject.id] ?? 0;
                if (minutes <= 0) return null;
                const segment = (minutes / maxMinutes) * plotHeight;
                cursor -= segment;
                return (
                  <rect
                    key={subject.id}
                    className="rhythm-bar"
                    x={x}
                    y={cursor}
                    width={barWidth}
                    height={Math.max(1, segment)}
                    rx={1.5}
                    fill={subject.color}
                    opacity={hover && !isHovered ? 0.56 : 0.9}
                  />
                );
              })}
            </g>
          );
        })}

        {days.map((day, index) => {
          if (index % labelStep !== 0 && index !== days.length - 1) return null;
          const x = LEFT + index * slot + slot / 2;
          return (
            <text
              key={`label-${day.key}`}
              x={x}
              y={HEIGHT - 8}
              textAnchor="middle"
              fill="var(--text-secondary)"
              fontSize="9"
              fontFamily="var(--wb-mono)"
            >
              {dayLabel(day.ts)}
            </text>
          );
        })}
      </svg>

      {hover && hoveredDay ? (
        <div
          className={`rhythm-tip${hover.y < 110 ? ' is-below' : ''}`}
          style={{ left: hover.x, top: hover.y }}
          role="tooltip"
        >
          <span className="rhythm-tip-date">
            {formatDateCN(hoveredDay.ts)} · {formatWeekdayCN(hoveredDay.ts)}
          </span>
          <strong>
            {hoveredDay.totalMin > 0
              ? formatMinutesCN(hoveredDay.totalMin)
              : '无记录'}
          </strong>
          {hoveredSubjects.map((subject) => (
            <span className="rhythm-tip-row" key={subject.id}>
              <i style={{ background: subject.color }} aria-hidden="true" />
              <span>{subject.name}</span>
              <b>
                {formatMinutesCN(hoveredDay.bySubject[subject.id] ?? 0)}
              </b>
            </span>
          ))}
        </div>
      ) : null}

      <div className="rhythm-legend">
        {subjects
          .filter((subject) => (totals.get(subject.id) ?? 0) > 0)
          .slice(0, 6)
          .map((subject) => (
            <span key={subject.id}>
              <i style={{ background: subject.color }} />
              {subject.name}
            </span>
          ))}
      </div>
    </div>
  );
}

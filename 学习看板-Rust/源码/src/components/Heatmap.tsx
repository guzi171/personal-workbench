import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import type { HeatCell } from '../types';
import {
  formatDateCN,
  formatMinutesCN,
  formatWeekdayCN,
} from '../lib/format';

const WEEK_ROWS = ['一', '', '三', '', '五', '', '日'];

interface HeatmapProps {
  cells: HeatCell[];
}

interface HeatHover {
  cell: HeatCell;
  x: number;
  y: number;
}

export function Heatmap({ cells }: HeatmapProps) {
  const weeks = Math.max(1, Math.ceil(cells.length / 7));
  const gridRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLElement>(null);
  const [cellSize, setCellSize] = useState(16);
  const [cellGap, setCellGap] = useState(3);
  const [hover, setHover] = useState<HeatHover | null>(null);

  const showTip = (cell: HeatCell, event: ReactPointerEvent<HTMLElement>) => {
    const card = cardRef.current;
    if (!card) return;
    const rect = card.getBoundingClientRect();
    const x = Math.min(
      Math.max(event.clientX - rect.left, 110),
      Math.max(110, rect.width - 110),
    );
    setHover({ cell, x, y: event.clientY - rect.top });
  };

  useEffect(() => {
    const element = gridRef.current;
    if (!element) return;
    const update = () => {
      const width = element.clientWidth;
      const gap = width >= 1400 ? 4 : 3;
      const available = width - 25;
      const size = Math.max(
        9,
        Math.min(30, (available - gap * (weeks - 1)) / weeks),
      );
      setCellSize(size);
      setCellGap(gap);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [weeks]);

  const gridStyle = {
    '--heat-cell-size': `${cellSize}px`,
    '--heat-gap': `${cellGap}px`,
  } as CSSProperties;

  const stats = useMemo(() => {
    const active = cells.filter((cell) => !cell.future && cell.minutes > 0);
    let longest = 0;
    let current = 0;
    for (const cell of cells) {
      if (!cell.future && cell.minutes > 0) {
        current += 1;
        longest = Math.max(longest, current);
      } else if (!cell.future) {
        current = 0;
      }
    }
    return {
      days: active.length,
      total: active.reduce((sum, cell) => sum + cell.minutes, 0),
      longest,
    };
  }, [cells]);

  const monthLabels = useMemo(() => {
    const labels: Array<{ index: number; label: string }> = [];
    let lastMonth = -1;
    let lastIndex = -99;
    for (let index = 0; index < cells.length; index += 7) {
      const month = new Date(cells[index].ts).getMonth();
      const column = index / 7;
      if (month === lastMonth) continue;
      if (column < 2) {
        lastMonth = month;
        continue;
      }
      if (column - lastIndex < 4) continue;
      lastMonth = month;
      lastIndex = column;
      labels.push({ index: column, label: `${month + 1}月` });
    }
    return labels;
  }, [cells]);

  return (
    <section
      className="card heat-card"
      aria-labelledby="heat-title"
      ref={cardRef}
      onPointerLeave={() => setHover(null)}
    >
      <div className="card-heading">
        <div>
          <h2 id="heat-title">专注热力</h2>
        </div>
        <span className="unit-label">最近 53 周</span>
      </div>

      <div className="heat-grid-wrap" ref={gridRef} style={gridStyle}>
        <div className="heat-weekdays" aria-hidden="true">
          {WEEK_ROWS.map((day, index) => (
            <span key={`${day}-${index}`}>{day}</span>
          ))}
        </div>
        <div className="heat-calendar">
          <div
            className="heat-months"
            style={{ gridTemplateColumns: `repeat(${weeks}, var(--heat-cell-size))` }}
            aria-hidden="true"
          >
            {monthLabels.map((month) => (
              <span
                key={`${month.index}-${month.label}`}
                style={{ gridColumn: month.index + 1 }}
              >
                {month.label}
              </span>
            ))}
          </div>
          <div className="heat-grid" role="group" aria-label="最近 53 周学习热力图">
            {cells.map((cell, index) => {
              const weekIndex = Math.floor(index / 7);
              const label = `${formatDateCN(cell.ts)}，${formatWeekdayCN(
                cell.ts,
              )}，${
                cell.future
                  ? '未来日期'
                  : cell.minutes > 0
                    ? `学习 ${formatMinutesCN(cell.minutes)}`
                    : '无记录'
              }`;

              if (cell.future) {
                return (
                  <span
                    key={cell.key}
                    className="heat-cell is-future"
                    aria-label={label}
                    onPointerEnter={(event) => showTip(cell, event)}
                  />
                );
              }

              return (
                <button
                  key={cell.key}
                  type="button"
                  className="heat-cell"
                  data-level={cell.level}
                  aria-label={label}
                  data-week={weekIndex}
                  tabIndex={cell.minutes > 0 ? 0 : -1}
                  onPointerEnter={(event) => showTip(cell, event)}
                />
              );
            })}
          </div>
        </div>
      </div>

      {hover ? (
        <div
          className={`heat-tip${hover.y < 90 ? ' is-below' : ''}`}
          style={{ left: hover.x, top: hover.y }}
          role="tooltip"
        >
          <span className="heat-tip-date">
            {formatDateCN(hover.cell.ts)} · {formatWeekdayCN(hover.cell.ts)}
          </span>
          <strong>
            {hover.cell.future
              ? '未来日期'
              : hover.cell.minutes > 0
                ? `学习 ${formatMinutesCN(hover.cell.minutes)}`
                : '无记录'}
          </strong>
        </div>
      ) : null}

      <div className="heat-footer">
        <p className="heat-inline-stats">
          有记录 <strong>{stats.days} 天</strong>
          <span>·</span>
          累计 <strong>{formatMinutesCN(stats.total)}</strong>
          <span>·</span>
          最长连续 <strong>{stats.longest} 天</strong>
        </p>
        <div className="heat-footer-right">
          <div className="heat-legend" aria-label="颜色图例：颜色越深学习时间越长">
            <span>少</span>
            {[0, 2, 3, 4, 5].map((level) => (
              <i key={level} data-level={level} aria-hidden="true" />
            ))}
            <span>多</span>
          </div>
        </div>
      </div>
    </section>
  );
}

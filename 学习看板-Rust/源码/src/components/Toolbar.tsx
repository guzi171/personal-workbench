import type { RangePreset } from '../types';
import { formatMinutesCN } from '../lib/format';

const RANGES: Array<{ id: RangePreset; label: string }> = [
  { id: 'today', label: '今天' },
  { id: '7d', label: '7 天' },
  { id: '30d', label: '30 天' },
  { id: '90d', label: '90 天' },
  { id: '365d', label: '1 年' },
  { id: 'all', label: '全部' },
  { id: 'custom', label: '自定义' },
];

interface ToolbarProps {
  range: RangePreset;
  onRangeChange: (range: RangePreset) => void;
  customStart: string;
  customEnd: string;
  onCustomStartChange: (value: string) => void;
  onCustomEndChange: (value: string) => void;
  rangeLabel: string;
  totalMinutes: number;
}

export function Toolbar({
  range,
  onRangeChange,
  customStart,
  customEnd,
  onCustomStartChange,
  onCustomEndChange,
  rangeLabel,
  totalMinutes,
}: ToolbarProps) {
  return (
    <section className="toolbar" aria-label="数据范围">
      <span className="toolbar-label">统计范围</span>
      <div className="segmented" role="group" aria-label="选择统计范围">
        {RANGES.map((item) => (
          <button
            key={item.id}
            type="button"
            className="segment"
            aria-pressed={range === item.id}
            onClick={() => onRangeChange(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {range === 'custom' ? (
        <div className="custom-range">
          <label htmlFor="custom-start">从</label>
          <input
            id="custom-start"
            type="date"
            value={customStart}
            max={customEnd}
            onChange={(event) => onCustomStartChange(event.target.value)}
          />
          <label htmlFor="custom-end">到</label>
          <input
            id="custom-end"
            type="date"
            value={customEnd}
            min={customStart}
            onChange={(event) => onCustomEndChange(event.target.value)}
          />
        </div>
      ) : null}

      <p className="range-summary">
        {rangeLabel} · 合计 <strong>{formatMinutesCN(totalMinutes)}</strong>
      </p>
    </section>
  );
}

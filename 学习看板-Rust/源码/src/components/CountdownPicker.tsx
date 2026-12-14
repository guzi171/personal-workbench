import { useCallback, useRef, useState, type FormEvent } from 'react';
import { Check, ChevronDown, Timer } from 'lucide-react';
import {
  COUNTDOWN_PRESETS,
  MAX_COUNTDOWN_MINUTES,
  formatCountdownLabel,
  isPresetCountdown,
  parseCustomCountdownInput,
} from '../lib/countdown';
import type { TimerStatus } from '../types';
import { AnchoredMenu } from './AnchoredMenu';

interface CountdownPickerProps {
  minutes: number;
  status: TimerStatus;
  onChange: (minutes: number) => void;
}

export function CountdownPicker({
  minutes,
  status,
  onChange,
}: CountdownPickerProps) {
  const [open, setOpen] = useState(false);
  const [customDraft, setCustomDraft] = useState('');
  const [customError, setCustomError] = useState('');
  const anchorRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const locked = status === 'running';
  const hasCustomActive = minutes > 0 && !isPresetCountdown(minutes);

  const toggleMenu = () => {
    setOpen((value) => {
      const next = !value;
      if (next) {
        setCustomDraft(hasCustomActive ? String(minutes) : '');
        setCustomError('');
      }
      return next;
    });
  };

  const applyCustom = (event: FormEvent) => {
    event.preventDefault();
    if (locked) return;
    const parsed = parseCustomCountdownInput(customDraft);
    if (!parsed.ok) {
      setCustomError(parsed.reason);
      inputRef.current?.focus();
      return;
    }
    setCustomError('');
    anchorRef.current?.focus({ preventScroll: true });
    close();
    if (parsed.minutes !== minutes) onChange(parsed.minutes);
  };

  return (
    <div className="countdown-picker">
      <button
        ref={anchorRef}
        type="button"
        className="countdown-trigger"
        data-active={minutes > 0}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`计时模式：${formatCountdownLabel(minutes)}`}
        onClick={toggleMenu}
        title={
          locked
            ? '计时中不可更改模式，暂停后可切换'
            : '选择正计时或倒计时'
        }
      >
        <Timer size={14} aria-hidden="true" />
        <span className="countdown-name">
          {minutes > 0 ? `${formatCountdownLabel(minutes)}倒计时` : '正计时'}
        </span>
        <ChevronDown size={13} aria-hidden="true" />
      </button>

      {open ? (
        <AnchoredMenu anchorRef={anchorRef} align="end" className="countdown-menu" label="选择计时模式" onClose={close}>
          <div className="countdown-menu-head">
            <span>计时模式</span>
            {locked ? <span className="countdown-locked">计时中</span> : null}
          </div>
          <div className="countdown-menu-list anchored-menu-list">
            {COUNTDOWN_PRESETS.map((preset) => {
              const selected = preset.minutes === minutes;
              return (
                <button
                  key={preset.minutes}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  tabIndex={-1}
                  className="countdown-option"
                  disabled={locked && !selected}
                  onClick={() => {
                    anchorRef.current?.focus({ preventScroll: true });
                    close();
                    if (!locked && !selected) onChange(preset.minutes);
                  }}
                >
                  <span>{preset.label}</span>
                  {preset.minutes > 0 ? (
                    <span className="countdown-option-hint">
                      {preset.minutes >= 60
                        ? `${Math.round(preset.minutes / 60)}h`
                        : `${preset.minutes}m`}
                    </span>
                  ) : null}
                  {selected ? <Check size={14} aria-hidden="true" /> : null}
                </button>
              );
            })}
          </div>
          <form className="countdown-custom" onSubmit={applyCustom} noValidate>
            <div className="countdown-custom-head">
              <label htmlFor="countdown-custom-input">自定义时长</label>
              {hasCustomActive ? (
                <span className="countdown-custom-active">
                  当前 {formatCountdownLabel(minutes)}
                </span>
              ) : null}
            </div>
            <div className="countdown-custom-row">
              <input
                ref={inputRef}
                id="countdown-custom-input"
                type="number"
                min={1}
                max={MAX_COUNTDOWN_MINUTES}
                step={1}
                inputMode="numeric"
                className="countdown-custom-input"
                data-invalid={Boolean(customError)}
                placeholder="1–1440"
                disabled={locked}
                value={customDraft}
                onChange={(event) => {
                  setCustomDraft(event.target.value);
                  if (customError) setCustomError('');
                }}
              />
              <span className="countdown-custom-unit">分钟</span>
              <button
                type="submit"
                className="countdown-custom-apply"
                disabled={locked}
              >
                确定
              </button>
            </div>
            {customError ? (
              <p className="countdown-custom-error" role="alert">
                {customError}
              </p>
            ) : null}
          </form>
          <p className="countdown-menu-foot">
            倒计时结束会自动暂停，并弹出保存窗口。
          </p>
        </AnchoredMenu>
      ) : null}
    </div>
  );
}

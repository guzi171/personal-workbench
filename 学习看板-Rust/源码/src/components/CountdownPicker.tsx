import { useCallback, useRef, useState, type FormEvent } from 'react';
import { Activity, Check, ChevronDown, Clock, Timer } from 'lucide-react';
import {
  COUNTDOWN_DURATION_PRESETS,
  MAX_COUNTDOWN_MINUTES,
  formatCountdownLabel,
  isPresetCountdown,
  parseCustomCountdownInput,
} from '../lib/countdown';
import type { TimerStatus } from '../types';
import { AnchoredMenu } from './AnchoredMenu';

interface CountdownPickerProps {
  minutes: number;
  autoTimer: boolean;
  status: TimerStatus;
  onChange: (minutes: number) => void;
  onAutoTimerChange: (enabled: boolean) => void;
}

export function CountdownPicker({
  minutes,
  autoTimer,
  status,
  onChange,
  onAutoTimerChange,
}: CountdownPickerProps) {
  const [open, setOpen] = useState(false);
  const [customDraft, setCustomDraft] = useState('');
  const [customError, setCustomError] = useState('');
  const anchorRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const effectiveMinutes = autoTimer ? 0 : minutes;
  const countdownLocked = status === 'running';
  const modeLocked = status === 'running' && effectiveMinutes > 0;
  const hasCustomActive = effectiveMinutes > 0 && !isPresetCountdown(effectiveMinutes);
  const activeMode = autoTimer ? 'auto' : effectiveMinutes > 0 ? 'countdown' : 'stopwatch';

  const triggerText = autoTimer
    ? '自动计时'
    : effectiveMinutes > 0
      ? `${formatCountdownLabel(effectiveMinutes)}倒计时`
      : '正计时';

  const toggleMenu = () => {
    setOpen((value) => {
      const next = !value;
      if (next) {
        setCustomDraft(hasCustomActive ? String(effectiveMinutes) : '');
        setCustomError('');
      }
      return next;
    });
  };

  const applyCustom = (event: FormEvent) => {
    event.preventDefault();
    if (countdownLocked) return;
    const parsed = parseCustomCountdownInput(customDraft);
    if (!parsed.ok) {
      setCustomError(parsed.reason);
      inputRef.current?.focus();
      return;
    }
    setCustomError('');
    anchorRef.current?.focus({ preventScroll: true });
    close();
    onChange(parsed.minutes);
  };

  return (
    <div className="countdown-picker">
      <button
        ref={anchorRef}
        type="button"
        className="countdown-trigger"
        data-active={activeMode !== 'stopwatch'}
        data-mode={activeMode}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`计时模式：${triggerText}`}
        onClick={toggleMenu}
        title={
          countdownLocked
            ? '倒计时需暂停后切换；正计时与自动计时可随时切换'
            : '选择正计时、自动计时或倒计时'
        }
      >
        {autoTimer ? (
          <Activity size={14} aria-hidden="true" />
        ) : (
          <Timer size={14} aria-hidden="true" />
        )}
        <span className="countdown-name">{triggerText}</span>
        <ChevronDown size={13} aria-hidden="true" />
      </button>

      {open ? (
        <AnchoredMenu
          anchorRef={anchorRef}
          align="end"
          className="countdown-menu"
          label="选择计时模式"
          onClose={close}
        >
          <div className="countdown-menu-head">
            <span>计时模式</span>
            {countdownLocked ? <span className="countdown-locked">计时中</span> : null}
          </div>

          <div className="countdown-menu-list">
            <button
              type="button"
              role="menuitemradio"
              aria-checked={activeMode === 'stopwatch'}
              tabIndex={-1}
              className="countdown-option countdown-mode-option"
              disabled={modeLocked && activeMode !== 'stopwatch'}
              onClick={() => {
                anchorRef.current?.focus({ preventScroll: true });
                close();
                if (modeLocked) return;
                onChange(0);
              }}
            >
              <Clock size={15} className="countdown-option-icon" aria-hidden="true" />
              <span className="countdown-option-copy">
                <strong>正计时</strong>
                <small>手动开始与暂停</small>
              </span>
              {activeMode === 'stopwatch' ? <Check size={14} aria-hidden="true" /> : null}
            </button>

            <button
              type="button"
              role="menuitemradio"
              aria-checked={activeMode === 'auto'}
              tabIndex={-1}
              className="countdown-option countdown-mode-option"
              disabled={modeLocked && activeMode !== 'auto'}
              onClick={() => {
                anchorRef.current?.focus({ preventScroll: true });
                close();
                if (modeLocked) return;
                if (!autoTimer) onAutoTimerChange(true);
              }}
            >
              <Activity size={15} className="countdown-option-icon" aria-hidden="true" />
              <span className="countdown-option-copy">
                <strong>自动计时</strong>
                <small>操作自动开始，5 分钟无操作暂停</small>
              </span>
              {activeMode === 'auto' ? <Check size={14} aria-hidden="true" /> : null}
            </button>

            <div className="countdown-section-label">
              <span>倒计时</span>
              <small>常用预设</small>
            </div>
            <div className="countdown-preset-list">
              {COUNTDOWN_DURATION_PRESETS.map((preset) => {
                const selected = !autoTimer && preset.minutes === minutes;
                return (
                  <button
                    key={preset.minutes}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    tabIndex={-1}
                    className="countdown-option countdown-preset-row"
                    disabled={countdownLocked && !selected}
                    onClick={() => {
                      anchorRef.current?.focus({ preventScroll: true });
                      close();
                      if (countdownLocked) return;
                      if (autoTimer || !selected) onChange(preset.minutes);
                    }}
                  >
                    <Timer size={14} className="countdown-preset-icon" aria-hidden="true" />
                    <span>{preset.label}</span>
                    <span className="countdown-check-slot" aria-hidden="true">
                      {selected ? <Check size={14} /> : null}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <form className="countdown-custom" onSubmit={applyCustom} noValidate>
            <div className="countdown-custom-head">
              <label htmlFor="countdown-custom-input">自定义倒计时</label>
              {hasCustomActive ? (
                <span className="countdown-custom-active">
                  当前 {formatCountdownLabel(effectiveMinutes)}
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
                disabled={countdownLocked}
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
                disabled={countdownLocked}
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
            {autoTimer
              ? '操作自动计时，5 分钟未操作暂停；每天 24:00 自动结束保存。'
              : '倒计时结束自动暂停并弹出保存；每天 24:00 自动结束保存。'}
          </p>
        </AnchoredMenu>
      ) : null}
    </div>
  );
}

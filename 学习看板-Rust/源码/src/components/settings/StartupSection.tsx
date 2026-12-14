import { Power } from 'lucide-react';
import { isTauri } from '../../lib/desktop';

interface StartupSectionProps {
  autostart: boolean | null;
  autostartBusy: boolean;
  autostartError: string;
  miniTimerEnabled: boolean;
  onToggleAutostart: () => void;
  onMiniTimerChange: (enabled: boolean) => void;
}

export function StartupSection({
  autostart,
  autostartBusy,
  autostartError,
  miniTimerEnabled,
  onToggleAutostart,
  onMiniTimerChange,
}: StartupSectionProps) {
  if (!isTauri()) return null;
  return (
    <section className="drawer-section" aria-labelledby="startup-title">
      <div className="section-title">
        <Power size={15} aria-hidden="true" />
        <h3 id="startup-title">启动</h3>
      </div>
      <div className="setting-row">
        <div className="setting-copy">
          <span className="setting-name">开机自动启动</span>
          <span className="setting-hint">登录 Windows 后在托盘静默运行，不弹出窗口。</span>
        </div>
        <button
          type="button"
          role="switch"
          className="switch"
          aria-checked={autostart === true}
          aria-label="开机自动启动"
          disabled={autostart === null || autostartBusy}
          onClick={onToggleAutostart}
        >
          <span className="switch-thumb" aria-hidden="true" />
        </button>
      </div>
      <div className="setting-row">
        <div className="setting-copy">
          <span className="setting-name">任务栏迷你计时器</span>
          <span className="setting-hint">
            在任务栏左下角显示一个可开始或暂停的迷你计时器，位置与任务栏同高。
          </span>
        </div>
        <button
          type="button"
          role="switch"
          className="switch"
          aria-checked={miniTimerEnabled}
          aria-label="任务栏迷你计时器"
          onClick={() => onMiniTimerChange(!miniTimerEnabled)}
        >
          <span className="switch-thumb" aria-hidden="true" />
        </button>
      </div>
      {autostartError ? (
        <p className="form-error" role="alert">
          {autostartError}
        </p>
      ) : null}
    </section>
  );
}

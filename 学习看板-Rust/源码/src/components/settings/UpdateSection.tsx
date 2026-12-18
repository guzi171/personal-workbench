import { useEffect, useState } from 'react';
import { ArrowDownToLine, RefreshCw } from 'lucide-react';
import type { TimerStatus, ToastTone } from '../../types';
import {
  checkForUpdates,
  installUpdate,
  type UpdateCheckResult,
} from '../../lib/commands';
import { isTauri } from '../../lib/desktop';
import pkg from '../../../package.json';

interface UpdateSectionProps {
  timerStatus: TimerStatus;
  initialUpdate?: UpdateCheckResult | null;
  onNotify: (message: string, tone?: ToastTone) => void;
}

function displayVersion(raw: string): string {
  const cleaned = raw.trim().replace(/^v/i, '');
  const parts = cleaned.split('.');
  if (parts.length >= 2 && parts[2] === '0') {
    return `v${parts[0]}.${parts[1]}`;
  }
  return `v${cleaned}`;
}

export function UpdateSection({
  timerStatus,
  initialUpdate = null,
  onNotify,
}: UpdateSectionProps) {
  const [checking, setChecking] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [result, setResult] = useState<UpdateCheckResult | null>(initialUpdate);
  const [error, setError] = useState('');

  useEffect(() => {
    if (initialUpdate) {
      setResult((current) => current ?? initialUpdate);
    }
  }, [initialUpdate]);

  const handleCheck = async () => {
    if (!isTauri()) {
      onNotify('浏览器预览模式不支持在线检查更新', 'info');
      return;
    }
    setChecking(true);
    setError('');
    try {
      const next = await checkForUpdates();
      setResult(next);
      if (next.hasUpdate) {
        onNotify(`发现新版本 ${displayVersion(next.latestVersion)}`, 'info');
      } else {
        onNotify(`当前 ${displayVersion(next.currentVersion)} 已是最新版本`, 'success');
      }
    } catch (err) {
      const msg = typeof err === 'string' ? err : String(err);
      setError(msg);
      onNotify(msg, 'error');
    } finally {
      setChecking(false);
    }
  };

  const handleInstall = async () => {
    if (!isTauri()) return;
    if (timerStatus !== 'idle') {
      onNotify('当前有未结束的计时，请先结束并保存后再更新', 'info');
      return;
    }
    setInstalling(true);
    setError('');
    try {
      const msg = await installUpdate();
      onNotify(msg, 'success');
    } catch (err) {
      const msg = typeof err === 'string' ? err : String(err);
      setError(msg);
      onNotify(msg, 'error');
      setInstalling(false);
    }
  };

  const currentLabel = displayVersion(result?.currentVersion ?? pkg.version);

  return (
    <section className="drawer-section" aria-labelledby="update-title">
      <div className="section-title">
        <RefreshCw size={15} aria-hidden="true" />
        <h3 id="update-title">版本与更新</h3>
      </div>

      <span className="field-label">当前版本</span>
      <div className="path-row">
        <code className="path-box">
          {currentLabel} · GitHub Releases 自动分发
        </code>
      </div>

      {result?.hasUpdate ? (
        <div className="update-banner" role="status">
          <div className="update-banner-head">
            <strong>发现新版本 {displayVersion(result.latestVersion)}</strong>
            <span className="update-mode-tag">
              {result.installMode === 'installer' ? '安装版' : '便携版'}
            </span>
          </div>
          {result.notes ? <p className="update-notes">{result.notes}</p> : null}
        </div>
      ) : result ? (
        <p className="field-hint">
          已检查更新：当前 {currentLabel} 已是最新版本。
        </p>
      ) : (
        <p className="field-hint">
          支持便携版与安装版自动识别、SHA256 校验与一键替换重启，更新不会影响本地数据。
        </p>
      )}

      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}

      <div className="data-grid" style={{ marginTop: 'auto' }}>
        <button
          type="button"
          className="btn btn-secondary btn-small"
          disabled={checking || installing}
          onClick={() => void handleCheck()}
        >
          <RefreshCw size={14} aria-hidden="true" />
          {checking ? '正在检查…' : '检查更新'}
        </button>
        {result?.hasUpdate ? (
          <button
            type="button"
            className="btn btn-primary btn-small"
            disabled={installing || checking || timerStatus !== 'idle'}
            title={
              timerStatus !== 'idle'
                ? '请先结束当前计时再更新'
                : '下载校验并自动替换重启'
            }
            onClick={() => void handleInstall()}
          >
            <ArrowDownToLine size={14} aria-hidden="true" />
            {installing ? '正在下载并安装…' : '一键更新'}
          </button>
        ) : null}
      </div>
    </section>
  );
}

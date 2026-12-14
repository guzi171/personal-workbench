import { Database, Download, FolderOpen, Trash2 } from 'lucide-react';
import type { TimerStatus } from '../../types';
import { openLogsDir } from '../../lib/logging';

interface DataSectionProps {
  dataDir: string;
  sessionsCount: number;
  timerStatus: TimerStatus;
  clearArmed: boolean;
  onOpenDataDir: () => void;
  onExportJson: () => void;
  onExportFullBackup?: () => void;
  onRestoreBackup?: () => void;
  onArmClear: () => void;
  onCancelClear: () => void;
  onConfirmClear: () => void;
}

export function DataSection({
  dataDir,
  sessionsCount,
  timerStatus,
  clearArmed,
  onOpenDataDir,
  onExportJson,
  onExportFullBackup,
  onRestoreBackup,
  onArmClear,
  onCancelClear,
  onConfirmClear,
}: DataSectionProps) {
  return (
    <section className="drawer-section" aria-labelledby="data-title">
      <div className="section-title">
        <Database size={15} aria-hidden="true" />
        <h3 id="data-title">数据</h3>
      </div>
      <span className="field-label">数据文件</span>
      <div className="path-row">
        <code className="path-box">{dataDir || '桌面模式下由 Rust 管理'}</code>
        <button
          type="button"
          className="mini-button"
          onClick={onOpenDataDir}
          aria-label="打开数据目录"
          title="打开数据目录"
        >
          <FolderOpen size={14} aria-hidden="true" />
        </button>
      </div>

      <span className="field-label">错误日志</span>
      <div className="path-row">
        <code className="path-box">logs/app.log · 512KB 轮换，保留 3 份</code>
        <button
          type="button"
          className="mini-button"
          onClick={() => void openLogsDir().catch(() => undefined)}
          aria-label="打开日志目录"
          title="打开日志目录"
        >
          <FolderOpen size={14} aria-hidden="true" />
        </button>
      </div>
      <p className="field-hint">只记录启动失败、读写失败和超过 250ms 的慢启动，平时几乎不写文件。</p>

      <div className="data-grid">
        <button type="button" className="btn btn-secondary btn-small" onClick={onExportJson}>
          <Download size={14} aria-hidden="true" />
          导出学习备份
        </button>
        {onExportFullBackup ? (
          <button
            type="button"
            className="btn btn-secondary btn-small"
            onClick={onExportFullBackup}
            title="导出学习记录、笔记、目标与启动器分类条目，适合跨电脑迁移"
          >
            <Download size={14} aria-hidden="true" />
            导出全量备份
          </button>
        ) : null}
        {onRestoreBackup ? (
          <button
            type="button"
            className="btn btn-secondary btn-small"
            onClick={onRestoreBackup}
            disabled={timerStatus !== 'idle'}
            title={timerStatus !== 'idle' ? '请先结束当前计时' : '自动识别学习备份或全量备份'}
          >
            恢复 JSON 备份
          </button>
        ) : null}
        <button
          type="button"
          className="btn btn-danger-soft btn-small"
          onClick={onArmClear}
          disabled={timerStatus !== 'idle'}
        >
          <Trash2 size={14} aria-hidden="true" />
          清空记录
        </button>
      </div>

      {clearArmed ? (
        <div className="danger-confirm" role="alert">
          <p>
            确认清空全部 {sessionsCount} 条学习记录？学习内容、笔记和目标会保留，桌面端会先创建恢复点。
          </p>
          <div className="form-actions">
            <button type="button" className="btn btn-danger btn-small" onClick={onConfirmClear}>
              确认清空
            </button>
            <button type="button" className="btn btn-ghost btn-small" onClick={onCancelClear}>
              取消
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

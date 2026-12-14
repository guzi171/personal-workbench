import type {
  ImportPayload,
  StudySession,
  StudySettings,
  Subject,
} from '../types';
import { formatTimeHM } from './format';

interface ExportBundle {
  app: string;
  version: 3;
  exportedAt: string;
  subjects: Subject[];
  sessions: StudySession[];
  settings: StudySettings;
}

export function buildExportBundle(
  subjects: Subject[],
  sessions: StudySession[],
  settings: StudySettings,
): ExportBundle {
  return {
    app: 'study-board',
    version: 3,
    exportedAt: new Date().toISOString(),
    subjects,
    sessions,
    settings,
  };
}

export function buildCsv(
  subjects: Subject[],
  sessions: StudySession[],
): string {
  const subjectMap = new Map(subjects.map((subject) => [subject.id, subject]));
  const header = ['日期', '开始', '结束', '学习内容', '时长(分钟)', '来源', '备注'];
  const rows = [...sessions]
    .sort((a, b) => b.startTs - a.startTs)
    .map((session) => {
      const date = new Date(session.startTs);
      const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(
        2,
        '0',
      )}-${String(date.getDate()).padStart(2, '0')}`;
      return [
        day,
        formatTimeHM(session.startTs),
        formatTimeHM(session.endTs),
        subjectMap.get(session.subjectId)?.name ?? '已删除内容',
        String(Math.round(session.ms / 60_000)),
        { timer: '计时', manual: '补录', device: '导入', demo: '示例' }[
          session.source ?? 'manual'
        ],
        session.note ?? '',
      ];
    });

  return [header, ...rows]
    .map((row) => row.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(','))
    .join('\r\n');
}

export function downloadFile(
  content: string,
  filename: string,
  mimeType: string,
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 500);
}

export function exportJson(
  subjects: Subject[],
  sessions: StudySession[],
  settings: StudySettings,
): void {
  const bundle = buildExportBundle(subjects, sessions, settings);
  downloadFile(
    JSON.stringify(bundle, null, 2),
    `学习看板-${bundle.exportedAt.slice(0, 10)}.json`,
    'application/json;charset=utf-8',
  );
}

export function exportCsv(
  subjects: Subject[],
  sessions: StudySession[],
): void {
  const content = `\uFEFF${buildCsv(subjects, sessions)}`;
  downloadFile(
    content,
    `学习看板-${new Date().toISOString().slice(0, 10)}.csv`,
    'text/csv;charset=utf-8',
  );
}

export function parseImportJson(raw: string): {
  payload: ImportPayload | null;
  error: string | null;
} {
  try {
    const parsed = JSON.parse(raw) as Partial<ImportPayload>;
    if (!parsed || typeof parsed !== 'object') {
      return { payload: null, error: '文件内容不是有效的 JSON 对象。' };
    }
    if (!Array.isArray(parsed.subjects) || parsed.subjects.length === 0) {
      return { payload: null, error: '缺少有效的 subjects 学习内容列表。' };
    }
    if (!Array.isArray(parsed.sessions)) {
      return { payload: null, error: '缺少有效的 sessions 记录列表。' };
    }
    return {
      payload: {
        subjects: parsed.subjects,
        sessions: parsed.sessions,
        settings: parsed.settings,
      },
      error: null,
    };
  } catch {
    return { payload: null, error: '无法解析该文件，请选择学习看板导出的 JSON。' };
  }
}

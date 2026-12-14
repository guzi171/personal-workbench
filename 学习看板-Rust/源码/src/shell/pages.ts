import type { WorkbenchView } from './Sidebar';

export const PAGE_META: Record<WorkbenchView, { title: string }> = {
  today: { title: '今天' },
  notes: { title: '记录' },
  focus: { title: '专注' },
  launch: { title: '启动' },
  review: { title: '回顾' },
};

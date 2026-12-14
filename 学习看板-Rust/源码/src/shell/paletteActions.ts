import { BarChart3, LayoutGrid, NotebookPen, Pause, Play, Settings2, Square, Sun, Timer } from 'lucide-react';
import type { TimerStatus } from '../types';
import type { PaletteAction } from './CommandPalette';
import { PAGE_META } from './pages';
import type { WorkbenchView } from './Sidebar';

interface PaletteActionInput {
  timerStatus: TimerStatus;
  toggleTimer: () => void;
  navigate: (view: WorkbenchView) => void;
  requestEnd: () => void;
  openManual: () => void;
  openSettings: () => void;
}

export function buildPaletteActions({
  timerStatus,
  toggleTimer,
  navigate,
  requestEnd,
  openManual,
  openSettings,
}: PaletteActionInput): PaletteAction[] {
  const go = (next: WorkbenchView): PaletteAction => ({
    id: `go-${next}`,
    label: `去${PAGE_META[next].title}`,
    hint: '模块',
    icon:
      next === 'today'
        ? Sun
        : next === 'notes'
          ? NotebookPen
          : next === 'focus'
            ? Timer
            : next === 'launch'
              ? LayoutGrid
              : BarChart3,
    run: () => navigate(next),
  });
  return [
    go('today'),
    go('notes'),
    go('focus'),
    go('launch'),
    go('review'),
    {
      id: 'toggle-timer',
      label: timerStatus === 'running' ? '暂停计时' : '开始 / 继续计时',
      hint: '空格',
      icon: timerStatus === 'running' ? Pause : Play,
      run: toggleTimer,
    },
    {
      id: 'end-timer',
      label: '结束并保存本次计时',
      hint: 'Esc',
      icon: Square,
      run: requestEnd,
    },
    {
      id: 'manual',
      label: '补录一段学习',
      hint: '记录',
      icon: Timer,
      run: openManual,
    },
    {
      id: 'settings',
      label: '打开设置',
      hint: '外观与数据',
      icon: Settings2,
      run: openSettings,
    },
  ];
}

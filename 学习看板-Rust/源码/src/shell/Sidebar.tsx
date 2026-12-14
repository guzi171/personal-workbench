import { useRef } from 'react';
import {
  BarChart3,
  LayoutGrid,
  NotebookPen,
  Settings2,
  Sun,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { version } from '../../package.json';
import { useWindowDrag } from './useWindowDrag';

const displayVersion = `v${version.replace(/^(\d+\.\d+)\.0$/, '$1')}`;

export type WorkbenchView = 'today' | 'focus' | 'notes' | 'launch' | 'review';

interface SidebarProps {
  view: WorkbenchView;
  collapsed: boolean;
  launcherCount: number;
  settingsActive: boolean;
  onNavigate: (view: WorkbenchView) => void;
  onOpenSettings: () => void;
  onToggleCollapse: () => void;
  onWindowError?: (message: string) => void;
}

interface NavItem {
  id: WorkbenchView;
  label: string;
  icon: LucideIcon;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'today', label: '今天', icon: Sun },
  { id: 'notes', label: '记录', icon: NotebookPen },
  { id: 'launch', label: '启动', icon: LayoutGrid },
  { id: 'review', label: '回顾', icon: BarChart3 },
];

function BrandLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="7.2" stroke="rgba(255,255,255,.32)" strokeWidth="2.6" />
      <circle cx="12" cy="12" r="7.2" stroke="#ffffff" strokeWidth="2.6" strokeLinecap="round" strokeDasharray="33 45" transform="rotate(-90 12 12)" />
      <circle cx="12" cy="12" r="1.7" fill="#ffffff" />
    </svg>
  );
}

export function Sidebar({
  view,
  collapsed,
  launcherCount,
  settingsActive,
  onNavigate,
  onOpenSettings,
  onToggleCollapse,
  onWindowError,
}: SidebarProps) {
  const brandRef = useRef<HTMLDivElement>(null);
  useWindowDrag(brandRef, onWindowError);

  return (
    <aside className="wb-sidebar" aria-label="工作台导航">
      <div ref={brandRef} className="wb-brand" data-window-drag="deep">
        <button
          type="button"
          className="wb-logo wb-logo-button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? '展开侧栏' : '收起侧栏'}
          title={collapsed ? '展开侧栏' : '收起侧栏'}
        >
          <BrandLogo />
        </button>
        <span className="wb-brand-copy">
          <strong className="wb-brand-name">个人工作台</strong>
        </span>
      </div>

      <nav className="wb-nav" aria-label="模块">
        <span className="wb-nav-label">工作台</span>
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = view === item.id && !settingsActive;
          return (
            <button
              key={item.id}
              type="button"
              className="wb-nav-item"
              data-active={active}
              aria-current={active ? 'page' : undefined}
              onClick={() => onNavigate(item.id)}
              title={collapsed ? item.label : undefined}
            >
              <Icon size={17} strokeWidth={2} aria-hidden="true" />
              <span className="wb-nav-text">{item.label}</span>
              {item.id === 'launch' && launcherCount > 0 ? (
                <span className="wb-nav-hint">{launcherCount}</span>
              ) : null}
            </button>
          );
        })}
      </nav>

      <div className="wb-sidebar-foot">
        <button
          type="button"
          className="wb-nav-item"
          data-active={settingsActive}
          aria-current={settingsActive ? 'page' : undefined}
          onClick={onOpenSettings}
          title="设置"
        >
          <Settings2 size={17} strokeWidth={2} aria-hidden="true" />
          <span className="wb-nav-text">设置</span>
          <span className="wb-nav-hint">Ctrl ,</span>
        </button>
        <span className="wb-sidebar-note" title={`个人工作台 ${displayVersion}`}>
          {displayVersion}
        </span>
      </div>
    </aside>
  );
}

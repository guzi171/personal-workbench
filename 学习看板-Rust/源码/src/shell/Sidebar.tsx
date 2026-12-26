import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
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
const INDICATOR_HEIGHT = 18;

export type WorkbenchView = 'today' | 'focus' | 'notes' | 'launch' | 'review';
type SidebarActiveKey = Exclude<WorkbenchView, 'focus'> | 'settings' | null;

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
  id: Exclude<WorkbenchView, 'focus'>;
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
  const sidebarRef = useRef<HTMLElement>(null);
  const brandRef = useRef<HTMLDivElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const prevTopRef = useRef<number | null>(null);
  const animRef = useRef<Animation | null>(null);

  useWindowDrag(brandRef, onWindowError);

  const activeKey: SidebarActiveKey = settingsActive
    ? 'settings'
    : view === 'focus'
      ? null
      : view;

  const measureTarget = useCallback((key: SidebarActiveKey) => {
    if (!key) return null;
    const sidebar = sidebarRef.current;
    const button = itemRefs.current[key];
    if (!sidebar || !button) return null;
    const sRect = sidebar.getBoundingClientRect();
    const bRect = button.getBoundingClientRect();
    return {
      left: bRect.left - sRect.left,
      top: bRect.top - sRect.top + (bRect.height - INDICATOR_HEIGHT) / 2,
    };
  }, []);

  useLayoutEffect(() => {
    const indicator = indicatorRef.current;
    if (!indicator) return;

    animRef.current?.cancel();
    animRef.current = null;

    const target = measureTarget(activeKey);
    if (!target) {
      indicator.style.opacity = '0';
      prevTopRef.current = null;
      return;
    }

    const prevTop = prevTopRef.current;
    indicator.style.left = `${target.left}px`;
    indicator.style.top = `${target.top}px`;
    indicator.style.height = `${INDICATOR_HEIGHT}px`;
    indicator.style.opacity = '1';
    prevTopRef.current = target.top;

    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion || typeof indicator.animate !== 'function') return;

    if (prevTop === null) {
      animRef.current = indicator.animate(
        [
          { transform: 'scaleY(0.35)', opacity: 0 },
          { transform: 'scaleY(1)', opacity: 1 },
        ],
        { duration: 190, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      );
      return;
    }

    const dist = Math.abs(target.top - prevTop);
    if (dist < 1) return;

    const maxStretch = Math.min(dist + INDICATOR_HEIGHT, INDICATOR_HEIGHT + 30);
    let midTop: number;
    let midHeight: number;
    if (target.top > prevTop) {
      const midBottom = prevTop + INDICATOR_HEIGHT + dist * 0.78;
      midTop = Math.max(prevTop + dist * 0.28, midBottom - maxStretch);
      midHeight = Math.max(INDICATOR_HEIGHT, midBottom - midTop);
    } else {
      midTop = prevTop - dist * 0.78;
      const midBottom = Math.min(
        prevTop + INDICATOR_HEIGHT - dist * 0.28,
        midTop + maxStretch,
      );
      midHeight = Math.max(INDICATOR_HEIGHT, midBottom - midTop);
    }

    const duration = Math.min(340, Math.max(220, Math.round(190 + dist * 0.25)));
    animRef.current = indicator.animate(
      [
        { top: `${prevTop}px`, height: `${INDICATOR_HEIGHT}px` },
        { top: `${midTop}px`, height: `${midHeight}px`, offset: 0.36 },
        { top: `${target.top}px`, height: `${INDICATOR_HEIGHT}px` },
      ],
      { duration, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
    );
  }, [activeKey, measureTarget]);

  useEffect(() => {
    const sidebar = sidebarRef.current;
    if (!sidebar || typeof ResizeObserver === 'undefined') return;
    const syncPosition = () => {
      const indicator = indicatorRef.current;
      const target = measureTarget(activeKey);
      if (!indicator || !target) return;
      indicator.style.left = `${target.left}px`;
      indicator.style.top = `${target.top}px`;
      indicator.style.height = `${INDICATOR_HEIGHT}px`;
      prevTopRef.current = target.top;
    };
    const observer = new ResizeObserver(syncPosition);
    observer.observe(sidebar);
    return () => observer.disconnect();
  }, [activeKey, collapsed, measureTarget]);

  return (
    <aside ref={sidebarRef} className="wb-sidebar" aria-label="工作台导航">
      <span ref={indicatorRef} className="wb-nav-indicator" aria-hidden="true" />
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
              ref={(node) => {
                itemRefs.current[item.id] = node;
              }}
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
          ref={(node) => {
            itemRefs.current.settings = node;
          }}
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

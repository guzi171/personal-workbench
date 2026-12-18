import { memo } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react';
import {
  ArrowUpRight,
  FolderOpen,
  LoaderCircle,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Play,
  Trash2,
} from 'lucide-react';
import { AnchoredMenu } from '../../components/AnchoredMenu';
import {
  launcherInitial,
  launcherTileStyle,
  type LauncherItem,
} from '../../lib/launcher';
import type { LauncherDisplayItem } from '../../lib/launcherView';

export type LaunchLayout = 'grid' | 'list';

interface LaunchCardProps {
  item: LauncherDisplayItem;
  categoryName: string;
  layout: LaunchLayout;
  active: boolean;
  movable: boolean;
  isMenuOpen: boolean;
  isLaunching: boolean;
  dropPosition: 'before' | 'after' | undefined;
  menuAnchor: RefObject<HTMLButtonElement>;
  onRegisterItemRef: (id: string, node: HTMLButtonElement | null) => void;
  onRegisterMoreRef: (id: string, node: HTMLButtonElement | null) => void;
  onFocusItem: (id: string) => void;
  onOpenItem: (item: LauncherItem) => void;
  onOpenFolder: () => void;
  onOpenMenu: (id: string) => void;
  onCloseMenu: (restoreFocus?: boolean) => void;
  onEditItem: (item: LauncherItem) => void;
  onPinItem: (item: LauncherItem) => void;
  onDeleteItem: (item: LauncherItem) => void;
  onItemKeyDown: (event: ReactKeyboardEvent<HTMLButtonElement>, item: LauncherDisplayItem) => void;
  onDragStartItem: (id: string) => void;
  onDragEndItem: () => void;
  onDragOverItem: (id: string, after: boolean) => void;
  onDragLeaveItem: (id: string) => void;
  onDropItem: (sourceId: string, targetId: string) => void;
}

export const LaunchCard = memo(function LaunchCard({
  item,
  categoryName,
  layout,
  active,
  movable,
  isMenuOpen,
  isLaunching,
  dropPosition,
  menuAnchor,
  onRegisterItemRef,
  onRegisterMoreRef,
  onFocusItem,
  onOpenItem,
  onOpenFolder,
  onOpenMenu,
  onCloseMenu,
  onEditItem,
  onPinItem,
  onDeleteItem,
  onItemKeyDown,
  onDragStartItem,
  onDragEndItem,
  onDragOverItem,
  onDragLeaveItem,
  onDropItem,
}: LaunchCardProps) {
  return (
    <article
      className={`launch-item-wrap${item.groupCount ? ' launch-group-wrap' : ''}`}
      role={layout === 'grid' ? 'row' : 'listitem'}
      draggable={movable}
      data-drop-target={dropPosition}
      onDragStart={(event) => {
        if (!movable) {
          event.preventDefault();
          return;
        }
        event.dataTransfer.setData('text/plain', item.id);
        event.dataTransfer.effectAllowed = 'move';
        onDragStartItem(item.id);
      }}
      onDragEnd={onDragEndItem}
      onDragOver={(event) => {
        if (!movable) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        const rect = event.currentTarget.getBoundingClientRect();
        const after =
          layout === 'grid'
            ? event.clientX > rect.left + rect.width / 2
            : event.clientY > rect.top + rect.height / 2;
        onDragOverItem(item.id, after);
      }}
      onDragLeave={() => onDragLeaveItem(item.id)}
      onDrop={(event) => {
        event.preventDefault();
        const sourceId = event.dataTransfer.getData('text/plain');
        onDropItem(sourceId, item.id);
      }}
    >
      <button
        ref={(node) => onRegisterItemRef(item.id, node)}
        type="button"
        className="launch-item"
        role={layout === 'grid' ? 'gridcell' : undefined}
        tabIndex={layout === 'grid' ? (active ? 0 : -1) : 0}
        onClick={() => {
          if (item.groupCount) {
            onOpenFolder();
            return;
          }
          onOpenItem(item);
        }}
        onFocus={() => onFocusItem(item.id)}
        onKeyDown={(event) => onItemKeyDown(event, item)}
        onContextMenu={(event) => {
          event.preventDefault();
          if (!item.groupCount) onOpenMenu(item.id);
        }}
        title={
          item.groupCount
            ? `${item.name} · ${item.groupCount} 个应用`
            : `${item.name}\n${item.path}${item.args ? `\n${item.args}` : ''}`
        }
        aria-label={
          item.groupCount
            ? `打开${item.name}分组，${item.groupCount} 个应用`
            : `打开${item.name}，${categoryName}${item.pinned ? '，已置顶' : ''}${item.running ? '，正在运行' : ''}`
        }
        aria-busy={isLaunching}
      >
        <span
          className={`launch-icon${item.icon ? ' has-icon' : ''}`}
          style={launcherTileStyle(item.name)}
          aria-hidden="true"
        >
          {item.icon ? (
            <img src={item.icon} alt="" width="34" height="34" loading="lazy" decoding="async" />
          ) : (
            launcherInitial(item.name)
          )}
          {item.groupCount ? <span className="launch-group-count">{item.groupCount}</span> : null}
          {item.running ? <span className="launch-running-dot" title="正在运行" aria-hidden="true" /> : null}
        </span>
        <span className="launch-copy">
          <span className="launch-name-line">
            <span className="launch-name">{item.name}</span>
            {item.pinned ? <Pin className="launch-pin" size={11} fill="currentColor" aria-hidden="true" /> : null}
          </span>
          <span className="launch-path">{item.groupCount ? `${item.groupCount} 个应用` : categoryName}</span>
        </span>
        {layout === 'list' ? <span className="launch-list-path">{item.path}</span> : null}
        <span className="launch-open" aria-hidden="true">
          {item.groupCount ? (
            <FolderOpen size={15} />
          ) : isLaunching ? (
            <LoaderCircle className="launch-spin" size={15} />
          ) : (
            <ArrowUpRight size={15} />
          )}
        </span>
      </button>
      {item.groupCount ? null : (
        <>
          <button
            ref={(node) => onRegisterMoreRef(item.id, node)}
            type="button"
            className="launch-more"
            aria-label={`管理${item.name}`}
            aria-haspopup="menu"
            aria-expanded={isMenuOpen}
            title="管理"
            onPointerDown={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                onOpenMenu(item.id);
              }
            }}
            onClick={(event) => {
              event.stopPropagation();
              if (isMenuOpen) onCloseMenu();
              else onOpenMenu(item.id);
            }}
          >
            <MoreHorizontal size={16} aria-hidden="true" />
          </button>
          {isMenuOpen ? (
            <AnchoredMenu
              anchorRef={menuAnchor}
              align="end"
              className="launch-menu"
              label={`管理${item.name}`}
              onClose={onCloseMenu}
            >
              <button
                type="button"
                role="menuitem"
                tabIndex={-1}
                onClick={() => {
                  onCloseMenu(true);
                  onOpenItem(item);
                }}
              >
                <Play size={13} />
                打开
              </button>
              <button
                type="button"
                role="menuitem"
                tabIndex={-1}
                onClick={() => {
                  onCloseMenu(true);
                  onEditItem(item);
                }}
              >
                <Pencil size={13} />
                编辑
              </button>
              <button
                type="button"
                role="menuitem"
                tabIndex={-1}
                onClick={() => onPinItem(item)}
              >
                {item.pinned ? <PinOff size={13} /> : <Pin size={13} />}
                {item.pinned ? '取消置顶' : '置顶'}
              </button>
              <span className="launch-menu-separator" role="separator" />
              <button
                type="button"
                role="menuitem"
                tabIndex={-1}
                className="danger"
                onClick={() => {
                  onCloseMenu(true);
                  onDeleteItem(item);
                }}
              >
                <Trash2 size={13} />
                删除
              </button>
            </AnchoredMenu>
          ) : null}
        </>
      )}
    </article>
  );
});

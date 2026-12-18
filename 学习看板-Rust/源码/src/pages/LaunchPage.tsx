import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  Folder,
  FolderOpen,
  Grid2X2,
  GripVertical,
  List,
  LoaderCircle,
  Monitor,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Play,
  Plus,
  RefreshCw,
  ScanSearch,
  Search,
  Settings2,
  Trash2,
  WandSparkles,
  X,
} from 'lucide-react';
import { AnchoredMenu } from '../components/AnchoredMenu';
import { CategoryDialog, CategoryManager, LauncherEditor, ModalLayer } from './launch/LaunchDialogs';
import { isTauri } from '../lib/desktop';
import type { ToastTone } from '../types';
import {
  addLauncherCategory,
  addLauncherItem,
  deleteLauncherCategory,
  deleteLauncherItem,
  getDesktopIconsVisible,
  importScannedShortcuts,
  organizeLauncherItems,
  launcherInitial,
  launcherTileStyle,
  moveLauncherCategory,
  renameLauncherCategory,
  setLauncherPin,
  reorderLauncherItems,
  toggleDesktopIcons,
  updateLauncherItem,
  UNFILED_CATEGORY_NAME,
  UNFILED_MOVE_TARGET,
  type LauncherItem,
  type LauncherState,
} from '../lib/launcher';
import {
  buildLauncherSections,
  filterLauncherItems,
  findSpatialTarget,
  getJLinkItems,
  groupLauncherItems,
  sortLauncherItems,
  type LauncherDisplayItem,
  type LauncherSection,
} from '../lib/launcherView';

interface LaunchPageProps {
  state: LauncherState | null;
  loading: boolean;
  loadError: string | null;
  onApply: (state: LauncherState) => void;
  onReload: () => void;
  onLaunch: (item: LauncherItem) => Promise<void> | void;
  onNotify: (message: string, tone?: ToastTone) => void;
}

interface EditorState {
  item: LauncherItem | null;
  categoryId: string;
}

type LaunchLayout = 'grid' | 'list';

const NO_CATEGORY = '';
const LAYOUT_KEY = 'study-board:launcher-layout';

function readLayout(): LaunchLayout {
  try {
    return window.localStorage.getItem(LAYOUT_KEY) === 'list' ? 'list' : 'grid';
  } catch {
    return 'grid';
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && Boolean(target.closest('input, textarea, select, [contenteditable="true"]'));
}

export function LaunchPage({
  state,
  loading,
  loadError,
  onApply,
  onReload,
  onLaunch,
  onNotify,
}: LaunchPageProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [layout, setLayout] = useState<LaunchLayout>(readLayout);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [activeItemId, setActiveItemId] = useState<string | null>(null);
  const [launchingId, setLaunchingId] = useState<string | null>(null);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [deleting, setDeleting] = useState<LauncherItem | null>(null);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [categoryManagerOpen, setCategoryManagerOpen] = useState(false);
  const [dragItemId, setDragItemId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; after: boolean } | null>(null);
  const [folderSource, setFolderSource] = useState<'all' | 'filtered' | null>(null);
  const [organizeOpen, setOrganizeOpen] = useState(false);
  const [managementOpen, setManagementOpen] = useState(false);
  const [dragCategoryId, setDragCategoryId] = useState<string | null>(null);
  const [dropCategoryId, setDropCategoryId] = useState<string | null>(null);
  const [categoryAnnouncement, setCategoryAnnouncement] = useState('');
  const [desktopVisible, setDesktopVisible] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const managementRef = useRef<HTMLDivElement>(null);
  const managementButtonRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const moreRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const menuAnchor = useRef<HTMLButtonElement | null>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const stickyRef = useRef<HTMLDivElement>(null);
  const [sectionOffset, setSectionOffset] = useState(0);
  const previousCategory = useRef(category);

  const categories = state?.categories ?? [];
  const items = state?.items ?? [];
  const pinnedCount = items.filter((item) => item.pinned).length;
  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of items) counts.set(item.categoryId, (counts.get(item.categoryId) ?? 0) + 1);
    return counts;
  }, [items]);
  const categoryLabel = categories.find((entry) => entry.id === category)?.name ?? '全部应用';

  const orderedItems = useMemo(() => sortLauncherItems(items, categories), [categories, items]);
  const filtered = useMemo(
    () => filterLauncherItems(orderedItems, categories, query, category),
    [categories, category, orderedItems, query],
  );
  const runningCount = filtered.filter((item) => item.running).length;

  const { displayItems: groupedItems, members } = useMemo(() => groupLauncherItems(filtered, query), [filtered, query]);
  const manualCategories = state?.manualCategories ?? [];
  const sections = useMemo(() => buildLauncherSections(groupedItems, categories, manualCategories), [categories, groupedItems, manualCategories]);
  const displayItems = useMemo(() => sections.flatMap((section) => section.items), [sections]);
  const sectionHeads = useMemo(() => {
    const heads = new Map<string, LauncherSection>();
    for (const section of sections) {
      const first = section.items[0];
      if (first) heads.set(first.id, section);
    }
    return heads;
  }, [sections]);
  const showSectionHeads = sections.length > 1;
  const allJLinkItems = useMemo(() => getJLinkItems(orderedItems), [orderedItems]);
  const folderItems = folderSource === 'all' ? allJLinkItems : members;
  const hasJLinkCategory = categories.some((entry) => entry.name === 'J-Link');

  useEffect(() => {
    if (previousCategory.current === category) return;
    previousCategory.current = category;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const animation = resultsRef.current?.animate(
      [{ opacity: 0.76, transform: 'translateY(4px)' }, { opacity: 1, transform: 'translateY(0)' }],
      { duration: 200, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );
    return () => animation?.cancel();
  }, [category]);

  useEffect(() => {
    const node = stickyRef.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const sync = () => setSectionOffset(Math.round(node.getBoundingClientRect().height));
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(LAYOUT_KEY, layout);
    } catch {
      return;
    }
  }, [layout]);

  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    void getDesktopIconsVisible().then((visible) => {
      if (active) setDesktopVisible(visible);
    }).catch(() => {
      if (active) setDesktopVisible(null);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!managementOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !managementRef.current?.contains(event.target)) {
        setManagementOpen(false);
      }
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [managementOpen]);

  useEffect(() => {
    if (category !== 'all' && !categories.some((entry) => entry.id === category)) {
      setCategory('all');
    }
  }, [categories, category]);

  useEffect(() => {
    if (displayItems.length === 0) {
      setActiveItemId(null);
      return;
    }
    if (!displayItems.some((item) => item.id === activeItemId)) {
      setActiveItemId(displayItems[0].id);
    }
  }, [activeItemId, displayItems]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === '/' && !isEditableTarget(event.target) && !document.querySelector('dialog[open]')) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const apply = (next: LauncherState) => onApply(next);

  const openItem = async (item: LauncherItem) => {
    if (launchingId) return;
    setLaunchingId(item.id);
    try {
      await onLaunch(item);
    } finally {
      setLaunchingId(null);
    }
  };

  const openMenu = (id: string) => {
    menuAnchor.current = moreRefs.current[id];
    setActiveItemId(id);
    setMenuId(id);
  };

  const closeMenu = useCallback((restoreFocus = false) => {
    setMenuId(null);
    if (restoreFocus) menuAnchor.current?.focus({ preventScroll: true });
  }, []);

  const handleGridKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, item: LauncherItem) => {
    if (layout !== 'grid' || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    const current = itemRefs.current[item.id];
    if (!current) return;
    const currentRect = current.getBoundingClientRect();
    const candidates = displayItems.flatMap((candidate, index) => {
      if (candidate.id === item.id) return [];
      const element = itemRefs.current[candidate.id];
      if (!element || element.getClientRects().length === 0) return [];
      const rect = element.getBoundingClientRect();
      return [{ index, rect }];
    });
    const targetIndex = findSpatialTarget(currentRect, candidates, event.key as 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown');
    if (targetIndex === null) return;
    const target = displayItems[targetIndex];
    if (!target) return;
    event.preventDefault();
    setActiveItemId(target.id);
    itemRefs.current[target.id]?.focus({ preventScroll: true });
    itemRefs.current[target.id]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  const handleToggleDesktop = async () => {
    setBusy(true);
    try {
      const visible = await toggleDesktopIcons();
      setDesktopVisible(visible);
      onNotify(visible ? '已显示桌面图标' : '已隐藏桌面图标', 'success');
    } catch (error) {
      onNotify(typeof error === 'string' ? error : '切换桌面图标失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleScan = async () => {
    if (!isTauri()) {
      onNotify('扫描本机只在桌面版可用', 'info');
      return;
    }
    setBusy(true);
    try {
      const result = await importScannedShortcuts();
      apply(result.view);
      onNotify(
        result.added > 0 ? `已加入 ${result.added} 个快捷方式到「未分类」` : '没有发现新的快捷方式',
        result.added > 0 ? 'success' : 'info',
      );
    } catch (error) {
      onNotify(typeof error === 'string' ? error : '扫描失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      apply(await deleteLauncherItem(deleting.id));
      onNotify(`已删除「${deleting.name}」`, 'info');
      setDeleting(null);
    } catch (error) {
      onNotify(typeof error === 'string' ? error : '删除失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handlePin = async (item: LauncherItem) => {
    closeMenu(true);
    try {
      apply(await setLauncherPin(item.id, !item.pinned));
      onNotify(item.pinned ? '已取消置顶' : '已置顶', 'success');
    } catch (error) {
      onNotify(typeof error === 'string' ? error : '操作失败', 'error');
    }
  };

  const handleSave = async (input: { name: string; path: string; args: string; categoryId: string }) => {
    if (!editor) return;
    setBusy(true);
    try {
      const next = editor.item
        ? await updateLauncherItem({ id: editor.item.id, ...input })
        : await addLauncherItem(input);
      apply(next);
      onNotify(editor.item ? '快捷方式已更新' : '已添加快捷方式', 'success');
      setEditor(null);
    } catch (error) {
      onNotify(typeof error === 'string' ? error : '保存失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleOrganize = async () => {
    setBusy(true);
    try {
      const result = await organizeLauncherItems();
      apply(result.view);
      setOrganizeOpen(false);
      onNotify(
        result.removed > 0 || result.classified > 0
          ? `已移除 ${result.removed} 个系统项，自动分类 ${result.classified} 个应用`
          : '当前无需整理，系统项和分类都已处理',
        result.removed > 0 || result.classified > 0 ? 'success' : 'info',
      );
    } catch (error) {
      onNotify(typeof error === 'string' ? error : '自动整理失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleMoveCategory = async (id: string, targetId?: string) => {
    const movedName = categories.find((entry) => entry.id === id)?.name;
    try {
      const next = await moveLauncherCategory(id, targetId);
      apply(next);
      if (movedName) {
        const position = next.categories.findIndex((entry) => entry.id === id);
        setCategoryAnnouncement(`已将${movedName}调整到第 ${position + 1} 项`);
      }
    } catch (error) {
      onNotify(typeof error === 'string' ? error : '调整分类顺序失败', 'error');
    } finally {
      setDragCategoryId(null);
      setDropCategoryId(null);
    }
  };

  const handleAddCategory = async (name: string) => {
    setBusy(true);
    try {
      apply(await addLauncherCategory(name));
      onNotify(`已添加分类「${name.trim()}」`, 'success');
      setCategoryOpen(false);
    } catch (error) {
      onNotify(typeof error === 'string' ? error : '添加分类失败', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRenameCategory = async (id: string, name: string): Promise<boolean> => {
    setBusy(true);
    try {
      apply(await renameLauncherCategory(id, name));
      onNotify('分类已重命名', 'success');
      return true;
    } catch (error) {
      onNotify(typeof error === 'string' ? error : '重命名失败', 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCategory = async (id: string, moveTo?: string): Promise<boolean> => {
    setBusy(true);
    try {
      apply(await deleteLauncherCategory(id, moveTo));
      if (category === id) setCategory('all');
      const targetName =
        moveTo === UNFILED_MOVE_TARGET
          ? UNFILED_CATEGORY_NAME
          : categories.find((entry) => entry.id === moveTo)?.name;
      onNotify(
        targetName ? `分类已删除，应用已移至「${targetName}」` : '分类已删除',
        'success',
      );
      return true;
    } catch (error) {
      onNotify(typeof error === 'string' ? error : '删除分类失败', 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const movableItem = (item: LauncherDisplayItem) => !item.groupCount && !item.pinned && !item.running;

  const persistOrder = async (categoryId: string, ids: string[]) => {
    try {
      apply(await reorderLauncherItems(categoryId, ids));
      setCategoryAnnouncement('已调整应用顺序');
    } catch (error) {
      onNotify(typeof error === 'string' ? error : '调整顺序失败', 'error');
    }
  };

  const moveItem = async (item: LauncherItem, targetId: string, after: boolean) => {
    const section = sections.find((entry) => entry.items.some((candidate) => candidate.id === item.id));
    if (!section || section.key === 'pinned' || section.key === 'running') return;
    const block = section.items.filter((candidate) => !candidate.groupCount);
    if (!block.some((candidate) => candidate.id === targetId)) return;
    const moved = block.filter((candidate) => candidate.id !== item.id);
    const targetIndex = moved.findIndex((candidate) => candidate.id === targetId);
    if (targetIndex === -1) return;
    moved.splice(targetIndex + (after ? 1 : 0), 0, item);
    const categoryIds = displayItems
      .filter((candidate) => candidate.categoryId === item.categoryId && !candidate.groupCount)
      .map((candidate) => candidate.id);
    const leading = categoryIds.filter((id) => !moved.some((candidate) => candidate.id === id));
    await persistOrder(item.categoryId, [...leading, ...moved.map((candidate) => candidate.id)]);
  };

  const renderCard = (item: LauncherDisplayItem) => {
    const categoryName = categories.find((entry) => entry.id === item.categoryId)?.name ?? '未分类';
    const active = activeItemId === item.id;
    return (
      <article
        className={`launch-item-wrap${item.groupCount ? ' launch-group-wrap' : ''}`}
        role={layout === 'grid' ? 'row' : 'listitem'}
        draggable={movableItem(item)}
        data-drop-target={dropTarget?.id === item.id ? (dropTarget.after ? 'after' : 'before') : undefined}
        onDragStart={(event) => {
          if (!movableItem(item)) {
            event.preventDefault();
            return;
          }
          event.dataTransfer.setData('text/plain', item.id);
          event.dataTransfer.effectAllowed = 'move';
          setDragItemId(item.id);
        }}
        onDragEnd={() => {
          setDragItemId(null);
          setDropTarget(null);
        }}
        onDragOver={(event) => {
          if (!dragItemId || dragItemId === item.id || !movableItem(item)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
          const rect = event.currentTarget.getBoundingClientRect();
          const after = layout === 'grid'
            ? event.clientX > rect.left + rect.width / 2
            : event.clientY > rect.top + rect.height / 2;
          if (dropTarget?.id !== item.id || dropTarget.after !== after) setDropTarget({ id: item.id, after });
        }}
        onDragLeave={() => setDropTarget((current) => (current?.id === item.id ? null : current))}
        onDrop={(event) => {
          event.preventDefault();
          const sourceId = dragItemId ?? event.dataTransfer.getData('text/plain');
          const source = displayItems.find((candidate) => candidate.id === sourceId);
          const after = dropTarget?.id === item.id ? dropTarget.after : true;
          setDragItemId(null);
          setDropTarget(null);
          if (source && source.id !== item.id) void moveItem(source, item.id, after);
        }}
      >
        <button
          ref={(node) => { itemRefs.current[item.id] = node; }}
          type="button"
          className="launch-item"
          role={layout === 'grid' ? 'gridcell' : undefined}
          tabIndex={layout === 'grid' ? (active ? 0 : -1) : 0}
          onClick={() => {
            if (item.groupCount) {
              setFolderSource('filtered');
              return;
            }
            void openItem(item);
          }}
          onFocus={() => setActiveItemId(item.id)}
          onKeyDown={(event) => {
          if (event.altKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
            if (!movableItem(item)) return;
            const section = sections.find((entry) => entry.items.some((candidate) => candidate.id === item.id));
            const block = section?.items.filter((candidate) => !candidate.groupCount) ?? [];
            const index = block.findIndex((candidate) => candidate.id === item.id);
            const neighbor = block[index + (event.key === 'ArrowRight' ? 1 : -1)];
            if (!neighbor) return;
            event.preventDefault();
            void moveItem(item, neighbor.id, event.key === 'ArrowRight');
            return;
          }
          handleGridKeyDown(event, item);
        }}
          onContextMenu={(event) => {
            event.preventDefault();
            if (!item.groupCount) openMenu(item.id);
          }}
          title={item.groupCount ? `${item.name} · ${item.groupCount} 个应用` : `${item.name}\n${item.path}${item.args ? `\n${item.args}` : ''}`}
          aria-label={item.groupCount ? `打开${item.name}分组，${item.groupCount} 个应用` : `打开${item.name}，${categoryName}${item.pinned ? '，已置顶' : ''}${item.running ? '，正在运行' : ''}`}
          aria-busy={launchingId === item.id}
        >
          <span className={`launch-icon${item.icon ? ' has-icon' : ''}`} style={launcherTileStyle(item.name)} aria-hidden="true">
            {item.icon ? <img src={item.icon} alt="" width="52" height="52" /> : launcherInitial(item.name)}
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
            ) : launchingId === item.id ? (
              <LoaderCircle className="launch-spin" size={15} />
            ) : (
              <ArrowUpRight size={15} />
            )}
          </span>
        </button>
        {item.groupCount ? null : (
          <>
            <button
              ref={(node) => { moreRefs.current[item.id] = node; }}
              type="button"
              className="launch-more"
              aria-label={`管理${item.name}`}
              aria-haspopup="menu"
              aria-expanded={menuId === item.id}
              title="管理"
              onPointerDown={(event) => event.stopPropagation()}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  openMenu(item.id);
                }
              }}
              onClick={(event) => {
                event.stopPropagation();
                if (menuId === item.id) closeMenu();
                else openMenu(item.id);
              }}
            >
              <MoreHorizontal size={16} aria-hidden="true" />
            </button>
            {menuId === item.id ? (
              <AnchoredMenu anchorRef={menuAnchor} align="end" className="launch-menu" label={`管理${item.name}`} onClose={closeMenu}>
                <button type="button" role="menuitem" tabIndex={-1} onClick={() => { closeMenu(true); void openItem(item); }}><Play size={13} />打开</button>
                <button type="button" role="menuitem" tabIndex={-1} onClick={() => { closeMenu(true); setEditor({ item, categoryId: item.categoryId }); }}><Pencil size={13} />编辑</button>
                <button type="button" role="menuitem" tabIndex={-1} onClick={() => void handlePin(item)}>
                  {item.pinned ? <PinOff size={13} /> : <Pin size={13} />}{item.pinned ? '取消置顶' : '置顶'}
                </button>
                <span className="launch-menu-separator" role="separator" />
                <button type="button" role="menuitem" tabIndex={-1} className="danger" onClick={() => { closeMenu(true); setDeleting(item); }}><Trash2 size={13} />删除</button>
              </AnchoredMenu>
            ) : null}
          </>
        )}
      </article>
    );
  };

  return (
    <div className="wb-page launch-page">
      <div ref={stickyRef} className="launch-sticky">
        <header className="wb-page-head launch-page-head">
          <div className="launch-heading">
            <span className="launch-heading-icon"><Grid2X2 size={22} aria-hidden="true" /></span>
            <div>
              <h1>应用启动台</h1>
              <p>{state ? `${items.length} 个应用${pinnedCount ? ` · ${pinnedCount} 个置顶` : ''}` : '正在读取快捷方式…'}</p>
            </div>
          </div>
          <div className="launch-actions">
            <div
              className="launch-management"
              ref={managementRef}
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) setManagementOpen(false);
              }}
              onKeyDown={(event) => {
                if (event.key !== 'Escape' || !managementOpen) return;
                event.preventDefault();
                event.stopPropagation();
                setManagementOpen(false);
                managementButtonRef.current?.focus();
              }}
            >
              <button
                ref={managementButtonRef}
                type="button"
                className="wb-btn"
                aria-expanded={managementOpen}
                aria-controls={managementOpen ? 'launch-management-actions' : undefined}
                onClick={() => setManagementOpen((current) => !current)}
              >
                <Settings2 size={15} aria-hidden="true" />管理<ChevronDown size={13} aria-hidden="true" />
              </button>
              {managementOpen ? (
                <div
                  className="launch-menu launch-management-panel"
                  id="launch-management-actions"
                  role="group"
                  aria-label="启动台管理操作"
                  onClick={(event) => {
                    if (!(event.target instanceof Element) || !event.target.closest('button')) return;
                    setManagementOpen(false);
                    managementButtonRef.current?.focus();
                  }}
                >
                  <button type="button" onClick={() => setCategoryOpen(true)} disabled={busy}><Folder size={15} aria-hidden="true" />新建分类</button>
                  <button type="button" onClick={() => setCategoryManagerOpen(true)} disabled={busy || categories.length === 0}><Settings2 size={15} aria-hidden="true" />管理分类</button>
                  <span className="launch-menu-separator" />
                  <button type="button" onClick={() => void handleScan()} disabled={busy}><ScanSearch size={15} aria-hidden="true" />扫描本机</button>
                  <button type="button" onClick={() => setOrganizeOpen(true)} disabled={busy || items.length === 0}><WandSparkles size={15} aria-hidden="true" />自动整理</button>
                  <button type="button" onClick={onReload} disabled={busy || loading}><RefreshCw size={15} aria-hidden="true" />刷新快捷方式</button>
                  <button type="button" onClick={() => void handleToggleDesktop()} disabled={busy || desktopVisible === null}>
                    <Monitor size={15} aria-hidden="true" />
                    {desktopVisible === null ? '桌面图标' : desktopVisible ? '隐藏桌面图标' : '显示桌面图标'}
                  </button>
                </div>
              ) : null}
            </div>
            <button
              type="button"
              className="wb-btn wb-btn-primary"
              onClick={() => setEditor({ item: null, categoryId: category === 'all' ? categories[0]?.id ?? NO_CATEGORY : category })}
            >
              <Plus size={16} aria-hidden="true" />添加应用
            </button>
          </div>
        </header>

      <div className="launch-toolbar">
        <div className="launch-tools">
          <div className="wb-search launch-search">
            <Search size={17} aria-hidden="true" />
            <input
              ref={searchRef}
              type="search"
              value={query}
              placeholder="搜索应用、分类或拼音"
              aria-label="搜索快捷方式"
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && query) {
                  event.preventDefault();
                  event.stopPropagation();
                  setQuery('');
                } else if (event.key === 'ArrowDown' && displayItems.length) {
                  event.preventDefault();
                  itemRefs.current[displayItems[0].id]?.focus();
                }
              }}
            />
            {query ? (
              <button type="button" className="launch-search-clear" onClick={() => { setQuery(''); searchRef.current?.focus(); }} aria-label="清空搜索"><X size={13} /></button>
            ) : <kbd title="按 / 快速搜索">/</kbd>}
          </div>
          <div className="launch-layout" role="group" aria-label="显示方式">
            <button type="button" aria-pressed={layout === 'grid'} onClick={() => setLayout('grid')} title="卡片视图" aria-label="卡片视图"><Grid2X2 size={16} /></button>
            <button type="button" aria-pressed={layout === 'list'} onClick={() => setLayout('list')} title="列表视图" aria-label="列表视图"><List size={17} /></button>
          </div>
        </div>
        <div
          className="launch-cats"
          role="group"
          aria-label="应用分类"
          onDragOver={(event) => {
            if (dragCategoryId && event.target === event.currentTarget) event.preventDefault();
          }}
          onDrop={(event) => {
            if (event.target !== event.currentTarget) return;
            event.preventDefault();
            const id = dragCategoryId ?? event.dataTransfer.getData('text/plain');
            if (id) void handleMoveCategory(id);
          }}
        >
          <button type="button" className="wb-chip" aria-pressed={category === 'all'} onClick={() => setCategory('all')}>
            全部
          </button>
          {!hasJLinkCategory && allJLinkItems.length >= 2 ? (
            <button
              type="button"
              className="wb-chip launch-family-chip"
              aria-pressed={folderSource === 'all'}
              onClick={() => setFolderSource('all')}
              title="打开 J-Link 工具分组"
            >
              J-Link<span>{allJLinkItems.length}</span>
            </button>
          ) : null}
          {categories.map((entry, index) => (
            <button
              key={entry.id}
              type="button"
              className="wb-chip launch-category-chip"
              aria-pressed={category === entry.id}
              data-dragging={dragCategoryId === entry.id}
              data-drop-target={dropCategoryId === entry.id && dragCategoryId !== entry.id}
              title={`${entry.name}：拖动左侧手柄排序，或按 Alt + 左右方向键`}
              onClick={() => setCategory(entry.id)}
              onKeyDown={(event) => {
                if (!event.altKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
                const direction = event.key === 'ArrowLeft' ? -1 : 1;
                const destination = index + direction;
                if (destination < 0 || destination >= categories.length) return;
                event.preventDefault();
                const target = direction < 0 ? categories[destination]?.id : categories[index + 2]?.id;
                void handleMoveCategory(entry.id, target);
              }}
              onDragOver={(event) => {
                if (!dragCategoryId || dragCategoryId === entry.id) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                setDropCategoryId(entry.id);
              }}
              onDragLeave={() => setDropCategoryId((current) => current === entry.id ? null : current)}
              onDrop={(event) => {
                event.preventDefault();
                const id = dragCategoryId ?? event.dataTransfer.getData('text/plain');
                if (id) void handleMoveCategory(id, entry.id);
              }}
            >
              <span
                className="launch-drag-handle"
                draggable
                aria-hidden="true"
                onDragStart={(event) => {
                  event.dataTransfer.setData('text/plain', entry.id);
                  event.dataTransfer.effectAllowed = 'move';
                  setDragCategoryId(entry.id);
                }}
                onDragEnd={() => {
                  setDragCategoryId(null);
                  setDropCategoryId(null);
                }}
                onClick={(event) => event.preventDefault()}
              >
                <GripVertical size={11} />
              </span>
              {entry.name}<span>{categoryCounts.get(entry.id) ?? 0}</span>
            </button>
          ))}
        </div>
      </div>
      </div>

      {!loading && items.length > 0 ? (
        <div className="launch-results-head">
          <h2>{query.trim() ? '搜索结果' : categoryLabel}</h2>
          {query.trim() || category !== 'all' ? <span className="launch-results-count" aria-live="polite">{filtered.length} 个应用</span> : null}
          {runningCount ? <span className="launch-running-status"><span aria-hidden="true" />{runningCount} 个运行中</span> : null}
        </div>
      ) : null}

      {loadError ? (
        <div className="wb-empty launch-empty" role="alert">
          <strong>{state ? '刷新快捷方式失败，仍显示上次加载的列表' : '无法读取快捷方式'}</strong>
          <span>{loadError}</span>
          <button type="button" className="wb-btn" disabled={loading} onClick={onReload}>重试读取</button>
        </div>
      ) : null}

      {loading && !state ? (
        <div className="wb-empty"><strong>正在读取快捷方式…</strong><span>数据只保存在本机。</span></div>
      ) : loadError && !state ? null : items.length === 0 ? (
        <div className="wb-empty launch-empty">
          <span className="launch-empty-icon"><Grid2X2 size={24} aria-hidden="true" /></span>
          <strong>把常用应用放在这里</strong>
          <span>添加一个程序，或者扫描开始菜单和桌面自动导入。</span>
          <div className="launch-empty-actions">
            <button type="button" className="wb-btn wb-btn-primary" onClick={() => setEditor({ item: null, categoryId: categories[0]?.id ?? NO_CATEGORY })}><Plus size={14} />添加第一个应用</button>
            <button type="button" className="wb-btn" onClick={() => void handleScan()}><ScanSearch size={14} />扫描本机</button>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="wb-empty launch-empty">
          <strong>没有找到匹配的应用</strong>
          <span>试试其他关键词，或清除当前筛选。</span>
          <button type="button" className="wb-btn" onClick={() => { setQuery(''); setCategory('all'); }}>清除筛选</button>
        </div>
      ) : (
        <div
          ref={resultsRef}
          className={`launch-grid launch-${layout}`}
          style={{ '--launch-section-offset': `${sectionOffset}px` } as CSSProperties}
          role={layout === 'grid' ? 'grid' : 'list'}
          aria-label="应用列表"
        >
          {displayItems.map((item) => {
            const section = sectionHeads.get(item.id);
            return (
              <Fragment key={item.id}>
                {showSectionHeads && section ? (
                  <div className="launch-section-head" role="presentation">
                    <span className="launch-section-name">{section.title}</span>
                    <span className="launch-section-count">{section.items.length}</span>
                  </div>
                ) : null}
                {renderCard(item)}
              </Fragment>
            );
          })}
        </div>
      )}

      <span className="sr-only" role="status" aria-live="polite">{categoryAnnouncement}</span>

      {editor ? (
        <ModalLayer onClose={() => setEditor(null)} label={editor.item ? '编辑快捷方式' : '添加快捷方式'}>
          <LauncherEditor item={editor.item} categories={categories} defaultCategoryId={editor.categoryId} busy={busy} onClose={() => setEditor(null)} onSave={(input) => void handleSave(input)} />
        </ModalLayer>
      ) : null}

      {deleting ? (
        <ModalLayer onClose={() => setDeleting(null)} label="删除快捷方式">
          <div className="launch-modal launch-confirm">
            <span className="launch-confirm-icon"><Trash2 size={19} aria-hidden="true" /></span>
            <h3>删除「{deleting.name}」？</h3>
            <p>只会移除工作台里的入口，不会删除原程序。</p>
            <div className="launch-modal-actions">
              <button type="button" className="wb-btn" autoFocus onClick={() => setDeleting(null)} disabled={busy}>取消</button>
              <button type="button" className="wb-btn launch-danger" onClick={() => void handleDelete()} disabled={busy}>{busy ? '正在删除…' : '删除'}</button>
            </div>
          </div>
        </ModalLayer>
      ) : null}

      {categoryOpen ? (
        <ModalLayer onClose={() => setCategoryOpen(false)} label="新建分类">
          <CategoryDialog busy={busy} onClose={() => setCategoryOpen(false)} onSave={(name) => void handleAddCategory(name)} />
        </ModalLayer>
      ) : null}

      {organizeOpen ? (
        <ModalLayer onClose={() => setOrganizeOpen(false)} label="自动整理应用">
          <div className="launch-modal launch-confirm">
            <span className="launch-organize-icon"><WandSparkles size={20} aria-hidden="true" /></span>
            <h3>自动整理启动页？</h3>
            <p>移除重复应用、系统管理、安装帮助和说明文档等入口，并将「未分类」应用归入 AI 工具、开发、学习、办公、设计、音乐、游戏或工具。</p>
            <p>只移除工作台里的入口，不卸载软件；你手动调整过的分类不会改变。</p>
            <div className="launch-modal-actions">
              <button type="button" className="wb-btn" autoFocus onClick={() => setOrganizeOpen(false)} disabled={busy}>取消</button>
              <button type="button" className="wb-btn wb-btn-primary" onClick={() => void handleOrganize()} disabled={busy}>{busy ? '正在整理…' : '开始整理'}</button>
            </div>
          </div>
        </ModalLayer>
      ) : null}

      {categoryManagerOpen ? (
        <ModalLayer onClose={() => setCategoryManagerOpen(false)} label="管理分类">
          <CategoryManager categories={categories} items={items} busy={busy} onClose={() => setCategoryManagerOpen(false)} onRename={handleRenameCategory} onDelete={handleDeleteCategory} />
        </ModalLayer>
      ) : null}

      {folderSource ? (
        <ModalLayer onClose={() => setFolderSource(null)} label="J-Link 工具">
          <div className="launch-modal launch-folder">
            <div className="launch-modal-head">
              <div>
                <h3>J-Link 工具</h3>
                <p>{folderItems.length} 个工具，单击打开。</p>
              </div>
              <button type="button" className="wb-round-btn" onClick={() => setFolderSource(null)} aria-label="关闭">
                <X size={16} />
              </button>
            </div>
            <div className="launch-folder-grid">
              {folderItems.map((entry) => (
                <div className="launch-folder-item-wrap" key={entry.id}>
                  <button
                    type="button"
                    className="launch-folder-item"
                    title={entry.name}
                    onClick={() => {
                      setFolderSource(null);
                      void openItem(entry);
                    }}
                  >
                    <span className={`launch-folder-icon${entry.icon ? ' has-icon' : ''}`} style={launcherTileStyle(entry.name)} aria-hidden="true">
                      {entry.icon ? <img src={entry.icon} alt="" /> : launcherInitial(entry.name)}
                    </span>
                    <span>{entry.name}</span>
                  </button>
                  <button
                    type="button"
                    className="launch-folder-remove"
                    aria-label={`删除${entry.name}`}
                    title="移除入口"
                    onClick={() => {
                      setFolderSource(null);
                      setDeleting(entry);
                    }}
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              ))}
            </div>
            <div className="launch-folder-foot">
              <span className="launch-folder-hint">点垃圾桶可移除入口</span>
              <button type="button" className="wb-btn wb-btn-primary" onClick={() => setFolderSource(null)}>
                完成
              </button>
            </div>
          </div>
        </ModalLayer>
      ) : null}
    </div>
  );
}


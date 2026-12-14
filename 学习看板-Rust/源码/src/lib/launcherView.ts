import { pinyin } from 'pinyin-pro';
import type { LauncherCategory, LauncherItem, LauncherState } from './launcher';

export type LauncherDisplayItem = LauncherItem & { groupCount?: number };

const nameCollator = new Intl.Collator('zh-Hans', { numeric: true, sensitivity: 'base' });
const flagRank = (value: boolean | undefined) => (value ? 1 : 0);

export function sortLauncherItems(items: LauncherItem[], categories: LauncherCategory[]): LauncherItem[] {
  const ranks = new Map(
    [...categories]
      .sort((a, b) => a.order - b.order || nameCollator.compare(a.name, b.name))
      .map((entry, index) => [entry.id, index] as const),
  );
  const categoryRank = (item: LauncherItem) => ranks.get(item.categoryId) ?? Number.MAX_SAFE_INTEGER;
  return [...items].sort(
    (a, b) =>
      flagRank(b.pinned) - flagRank(a.pinned) ||
      flagRank(b.running) - flagRank(a.running) ||
      categoryRank(a) - categoryRank(b) ||
      nameCollator.compare(a.name, b.name),
  );
}

export interface LauncherSection {
  key: string;
  title: string;
  items: LauncherDisplayItem[];
}

export function buildLauncherSections(
  items: LauncherDisplayItem[],
  categories: LauncherCategory[],
  manualCategories: string[] = [],
): LauncherSection[] {
  const orderedCategories = [...categories].sort(
    (a, b) => a.order - b.order || nameCollator.compare(a.name, b.name),
  );
  const names = new Map(orderedCategories.map((entry) => [entry.id, entry.name] as const));
  const ranks = new Map(orderedCategories.map((entry, index) => [entry.id, index] as const));
  const manual = new Set(manualCategories);
  const byName = (a: LauncherDisplayItem, b: LauncherDisplayItem) => nameCollator.compare(a.name, b.name);
  const byManual = (a: LauncherDisplayItem, b: LauncherDisplayItem) =>
    a.order - b.order || nameCollator.compare(a.name, b.name);

  const pinned = items.filter((item) => item.pinned).sort(byName);
  const running = items.filter((item) => !item.pinned && item.running).sort(byName);
  const rest = items.filter((item) => !item.pinned && !item.running);

  const sections: LauncherSection[] = [];
  if (pinned.length > 0) sections.push({ key: 'pinned', title: '置顶', items: pinned });
  if (running.length > 0) sections.push({ key: 'running', title: '运行中', items: running });

  const buckets = new Map<string, LauncherDisplayItem[]>();
  for (const item of rest) {
    const bucket = buckets.get(item.categoryId);
    if (bucket) bucket.push(item);
    else buckets.set(item.categoryId, [item]);
  }
  const categoryKeys = [...buckets.keys()].sort(
    (a, b) =>
      (ranks.get(a) ?? Number.MAX_SAFE_INTEGER) - (ranks.get(b) ?? Number.MAX_SAFE_INTEGER) ||
      nameCollator.compare(names.get(a) ?? '', names.get(b) ?? ''),
  );
  for (const key of categoryKeys) {
    const section = buckets.get(key)!;
    sections.push({
      key,
      title: names.get(key) ?? '未分类',
      items: section.sort(manual.has(key) ? byManual : byName),
    });
  }
  return sections;
}

const searchTextCache = new Map<string, string>();

function searchText(name: string): string {
  const cached = searchTextCache.get(name);
  if (cached !== undefined) return cached;
  const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const text = [
    name.toLocaleLowerCase(),
    pinyin(name, { toneType: 'none', type: 'array' }).join('').toLocaleLowerCase(),
    pinyin(name, { pattern: 'first', toneType: 'none', type: 'array' }).join('').toLocaleLowerCase(),
    words.map((word) => word[0]).join('').toLocaleLowerCase(),
  ].join('\u0000');
  searchTextCache.set(name, text);
  return text;
}

export function getJLinkItems(items: LauncherItem[]): LauncherItem[] {
  return items.filter((item) => /^j-(link|flash|mem|scope)/i.test(item.name) || /segger/i.test(item.name));
}

export function groupLauncherItems(items: LauncherItem[], query: string) {
  const members = query.trim() ? [] : getJLinkItems(items);
  if (members.length < 2) return { displayItems: items as LauncherDisplayItem[], members };

  const first = members[0];
  const groupedIds = new Set(members.map((item) => item.id));
  const displayItems: LauncherDisplayItem[] = [];
  for (const item of items) {
    if (item.id === first.id) {
      displayItems.push({ ...first, id: 'group:jlink', name: 'J-Link 工具', path: '', args: '', pinned: false, running: false, groupCount: members.length });
    } else if (!groupedIds.has(item.id)) {
      displayItems.push(item);
    }
  }
  return { displayItems, members };
}

export function mergeLauncherRunning(state: LauncherState, running: Record<string, boolean>): LauncherState {
  let changed = false;
  const items = state.items.map((item) => {
    const next = running[item.id];
    if (typeof next !== 'boolean' || Boolean(item.running) === next) return item;
    changed = true;
    return { ...item, running: next };
  });
  return changed ? { ...state, items } : state;
}

export function mergeLauncherRecent(state: LauncherState, recent: Record<string, number>): LauncherState {
  let changed = false;
  const items = state.items.map((item) => {
    const next = recent[item.id] ?? 0;
    if ((item.lastLaunchedAt ?? 0) === next) return item;
    changed = true;
    return { ...item, lastLaunchedAt: next };
  });
  return changed ? { ...state, items } : state;
}

export type SpatialDirection = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown';

export interface SpatialRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface SpatialCandidate {
  index: number;
  rect: SpatialRect;
}

export function filterLauncherItems(
  items: LauncherItem[],
  categories: LauncherCategory[],
  query: string,
  category: string,
): LauncherItem[] {
  const keyword = query.trim().toLocaleLowerCase();
  const compact = keyword.replace(/\s+/g, '');
  const categoryNames = keyword ? new Map(categories.map((entry) => [entry.id, entry.name])) : null;
  return items.filter((item) => {
    if (category !== 'all' && item.categoryId !== category) return false;
    if (!keyword) return true;
    const categoryName = categoryNames?.get(item.categoryId) ?? '';
    const haystack = `${searchText(item.name)} ${searchText(categoryName)} ${item.path.toLocaleLowerCase()}`;
    return haystack.includes(keyword) || (compact !== keyword && haystack.includes(compact));
  });
}

export function findSpatialTarget(
  current: SpatialRect,
  candidates: SpatialCandidate[],
  direction: SpatialDirection,
): number | null {
  const horizontal = direction === 'ArrowLeft' || direction === 'ArrowRight';
  const sign = direction === 'ArrowLeft' || direction === 'ArrowUp' ? -1 : 1;
  const positioned = candidates.flatMap((candidate) => {
    const { rect } = candidate;
    const primaryGap = horizontal
      ? sign > 0
        ? rect.left - current.right
        : current.left - rect.right
      : sign > 0
        ? rect.top - current.bottom
        : current.top - rect.bottom;
    if (primaryGap < -1) return [];
    const currentCenter = horizontal
      ? (current.top + current.bottom) / 2
      : (current.left + current.right) / 2;
    const candidateCenter = horizontal
      ? (rect.top + rect.bottom) / 2
      : (rect.left + rect.right) / 2;
    const overlap = horizontal
      ? rect.top < current.bottom && rect.bottom > current.top
      : rect.left < current.right && rect.right > current.left;
    return [{
      index: candidate.index,
      gap: Math.max(0, primaryGap),
      offset: Math.abs(candidateCenter - currentCenter),
      overlap,
    }];
  });

  const aligned = positioned.filter((candidate) => candidate.overlap);
  const pool = aligned.length > 0 ? aligned : positioned;
  pool.sort((a, b) => {
    const aScore = a.gap + (aligned.length > 0 ? 0 : a.offset * 2);
    const bScore = b.gap + (aligned.length > 0 ? 0 : b.offset * 2);
    return aScore - bScore || a.offset - b.offset;
  });
  return pool[0]?.index ?? null;
}

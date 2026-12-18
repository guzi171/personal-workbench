import type { CSSProperties } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { isTauri } from './desktop';

export const UNFILED_CATEGORY_NAME = '未分类';
export const UNFILED_MOVE_TARGET = '__unfiled__';

export interface LauncherCategory {
  id: string;
  name: string;
  order: number;
}

export interface LauncherItem {
  id: string;
  name: string;
  path: string;
  args: string;
  categoryId: string;
  pinned: boolean;
  order: number;
  icon?: string | null;
  running?: boolean;
  lastLaunchedAt?: number;
}

export interface LauncherState {
  dir: string;
  categories: LauncherCategory[];
  items: LauncherItem[];
  manualCategories?: string[];
}

export interface ImportSummary {
  added: number;
  view: LauncherState;
}

export interface OrganizeSummary {
  removed: number;
  classified: number;
  view: LauncherState;
}

const DEMO: LauncherState = {
  dir: '浏览器预览 · 仅用于界面检查',
  categories: [
    { id: 'study', name: '学习', order: 0 },
    { id: 'daily', name: '日常', order: 1 },
  ],
  items: [
    {
      id: 'd1',
      name: 'STM32CubeMX',
      path: 'C:/Tools/STM32CubeMX.exe',
      args: '',
      categoryId: 'study',
      pinned: true,
      order: 0,
      icon: null,
      running: true,
    },
    {
      id: 'd2',
      name: 'Keil uVision5',
      path: 'C:/Keil/UV4.exe',
      args: '',
      categoryId: 'study',
      pinned: true,
      order: 1,
      icon: null,
    },
    {
      id: 'd3',
      name: 'Visual Studio Code',
      path: 'C:/VSCode/Code.exe',
      args: '',
      categoryId: 'study',
      pinned: false,
      order: 2,
      icon: null,
    },
    {
      id: 'd4',
      name: '飞书',
      path: 'C:/Apps/Feishu.exe',
      args: '',
      categoryId: 'daily',
      pinned: false,
      order: 3,
      icon: null,
    },
    {
      id: 'd5',
      name: 'NoteBoard',
      path: 'C:/Apps/NoteBoard.exe',
      args: '',
      categoryId: 'daily',
      pinned: false,
      order: 4,
      icon: null,
    },
  ],
};

function prefersDemo(): boolean {
  try {
    return new URLSearchParams(window.location.search).get('demo') === '1';
  } catch {
    return false;
  }
}

function requireDesktop(): void {
  if (!isTauri()) {
    throw new Error('快捷方式编辑只在桌面版可用');
  }
}

export async function getLauncherState(): Promise<LauncherState> {
  if (!isTauri()) {
    return prefersDemo() ? DEMO : { dir: '', categories: [], items: [] };
  }
  return invoke<LauncherState>('get_launcher_state');
}

export async function getLauncherIcons(
  ids: string[],
): Promise<Record<string, string | null>> {
  if (!isTauri() || ids.length === 0) return {};
  return invoke<Record<string, string | null>>('get_launcher_icons', { ids });
}

export async function getLauncherRunning(): Promise<Record<string, boolean>> {
  if (!isTauri()) return {};
  return invoke<Record<string, boolean>>('get_launcher_running');
}

export async function getLauncherRecent(): Promise<Record<string, number>> {
  if (!isTauri()) return {};
  return invoke<Record<string, number>>('get_launcher_recent');
}

export async function addLauncherItem(input: {
  name: string;
  path: string;
  args?: string;
  categoryId?: string;
}): Promise<LauncherState> {
  requireDesktop();
  return invoke<LauncherState>('add_launcher_item', {
    name: input.name,
    path: input.path,
    args: input.args ?? '',
    categoryId: input.categoryId,
  });
}

export async function updateLauncherItem(input: {
  id: string;
  name: string;
  path: string;
  args: string;
  categoryId: string;
}): Promise<LauncherState> {
  requireDesktop();
  return invoke<LauncherState>('update_launcher_item', input);
}

export async function deleteLauncherItem(id: string): Promise<LauncherState> {
  requireDesktop();
  return invoke<LauncherState>('delete_launcher_item', { id });
}

export async function setLauncherPin(
  id: string,
  pinned: boolean,
): Promise<LauncherState> {
  requireDesktop();
  return invoke<LauncherState>('set_launcher_pin', { id, pinned });
}

export async function reorderLauncherItems(
  categoryId: string,
  ids: string[],
): Promise<LauncherState> {
  requireDesktop();
  return invoke<LauncherState>('reorder_launcher_items', { categoryId, ids });
}

export async function moveLauncherCategory(
  id: string,
  targetId?: string,
): Promise<LauncherState> {
  requireDesktop();
  return invoke<LauncherState>('move_launcher_category', { id, targetId });
}

export async function addLauncherCategory(
  name: string,
): Promise<LauncherState> {
  requireDesktop();
  return invoke<LauncherState>('add_launcher_category', { name });
}

export async function renameLauncherCategory(
  id: string,
  name: string,
): Promise<LauncherState> {
  requireDesktop();
  return invoke<LauncherState>('rename_launcher_category', { id, name });
}

export async function deleteLauncherCategory(
  id: string,
  moveTo?: string,
): Promise<LauncherState> {
  requireDesktop();
  return invoke<LauncherState>('delete_launcher_category', { id, moveTo });
}

export async function importScannedShortcuts(): Promise<ImportSummary> {
  requireDesktop();
  return invoke<ImportSummary>('import_scanned_shortcuts');
}

export async function organizeLauncherItems(): Promise<OrganizeSummary> {
  requireDesktop();
  return invoke<OrganizeSummary>('organize_launcher_items');
}

export async function getDesktopIconsVisible(): Promise<boolean> {
  requireDesktop();
  return invoke<boolean>('get_desktop_icons_visible');
}

export async function toggleDesktopIcons(): Promise<boolean> {
  requireDesktop();
  return invoke<boolean>('toggle_desktop_icons');
}

export async function launchLauncherItem(id: string): Promise<void> {
  if (!isTauri()) throw new Error('快捷启动只在桌面版可用');
  await invoke('launch_launcher_item', { id });
}

const TILE_HUES = [216, 158, 32, 280, 344, 196, 12, 92];

export function launcherTileStyle(name: string): CSSProperties {
  let hash = 0;
  for (let index = 0; index < name.length; index += 1) {
    hash = (hash * 31 + name.charCodeAt(index)) % 100000;
  }
  const hue = TILE_HUES[hash % TILE_HUES.length];
  return { '--tile-hue': hue } as CSSProperties;
}

export function launcherInitial(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '?';
  return trimmed.slice(0, 1).toUpperCase();
}

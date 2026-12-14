import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';

export function isTauri(): boolean {
  return (
    typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
  );
}

export async function loadDesktopState<T>(): Promise<T | null> {
  if (!isTauri()) return null;
  try {
    return await invoke<T | null>('load_app_data');
  } catch (error) {
    console.error('读取桌面数据失败', error);
    return null;
  }
}

export async function saveDesktopState(data: unknown): Promise<void> {
  if (!isTauri()) return;
  try {
    await invoke('save_app_data', { data });
  } catch (error) {
    console.error('保存桌面数据失败', error);
  }
}

export async function listenDesktopEvent(
  event: string,
  handler: () => void,
): Promise<UnlistenFn | null> {
  if (!isTauri()) return null;
  try {
    return await listen(event, handler);
  } catch (error) {
    console.error(`监听桌面事件失败：${event}`, error);
    return null;
  }
}

export async function listenDesktopPayload<T>(
  event: string,
  handler: (payload: T) => void,
): Promise<UnlistenFn | null> {
  if (!isTauri()) return null;
  try {
    return await listen<T>(event, (message) => handler(message.payload));
  } catch (error) {
    console.error(`监听桌面事件失败：${event}`, error);
    return null;
  }
}

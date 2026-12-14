import { invoke } from '@tauri-apps/api/core';
import { isTauri } from './desktop';

export type ClientLogLevel = 'INFO' | 'WARN' | 'ERROR';

export function logClient(level: ClientLogLevel, event: string, detail = ''): void {
  if (!isTauri()) return;
  void invoke('log_client_event', { level, event, detail }).catch(() => undefined);
}

export async function openLogsDir(): Promise<void> {
  if (!isTauri()) return;
  await invoke('open_logs_dir');
}

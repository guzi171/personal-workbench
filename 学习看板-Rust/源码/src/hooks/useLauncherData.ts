import { useCallback, useEffect, useRef, useState } from 'react';
import { isTauri } from '../lib/desktop';
import {
  getLauncherRecent,
  getLauncherRunning,
  getLauncherState,
  type LauncherState,
} from '../lib/launcher';
import { mergeLauncherRecent, mergeLauncherRunning } from '../lib/launcherView';

export function useLauncherData(shouldPoll: boolean) {
  const [data, setData] = useState<LauncherState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const revision = useRef(0);
  const pendingRefresh = useRef<Promise<void> | null>(null);

  const reload = useCallback(async () => {
    const requested = ++revision.current;
    setLoading(true);
    try {
      const next = await getLauncherState();
      if (requested !== revision.current) return;
      setData(next);
      setLoadError(null);
    } catch (error) {
      if (requested === revision.current) setLoadError(error instanceof Error ? error.message : String(error));
    } finally {
      if (requested === revision.current) setLoading(false);
    }
  }, []);

  const refresh = useCallback(() => {
    if (!isTauri()) return Promise.resolve();
    if (pendingRefresh.current) return pendingRefresh.current;
    const requested = revision.current;
    const request = Promise.all([getLauncherRunning(), getLauncherRecent()])
      .then(([running, recent]) => {
        setData((previous) => previous && requested === revision.current
          ? mergeLauncherRecent(mergeLauncherRunning(previous, running), recent)
          : previous);
      })
      .catch(() => undefined)
      .finally(() => {
        pendingRefresh.current = null;
      });
    pendingRefresh.current = request;
    return request;
  }, []);

  useEffect(() => {
    void reload();
    return () => { revision.current += 1; };
  }, [reload]);

  const hasData = data !== null;
  useEffect(() => {
    if (!hasData || !shouldPoll || !isTauri()) return;
    let interval: number | undefined;
    const syncVisibility = () => {
      window.clearInterval(interval);
      if (document.hidden) return;
      void refresh();
      interval = window.setInterval(() => void refresh(), 10_000);
    };
    syncVisibility();
    document.addEventListener('visibilitychange', syncVisibility);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', syncVisibility);
    };
  }, [hasData, refresh, shouldPoll]);

  const apply = useCallback((next: LauncherState) => {
    revision.current += 1;
    setData(next);
    setLoading(false);
    setLoadError(null);
  }, []);

  return {
    data,
    loading,
    loadError,
    reload,
    refresh,
    apply,
  };
}

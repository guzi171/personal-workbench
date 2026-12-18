import { useCallback, useEffect, useRef, useState } from 'react';
import { isTauri } from '../lib/desktop';
import {
  getLauncherIcons,
  getLauncherRecent,
  getLauncherRunning,
  getLauncherState,
  type LauncherState,
} from '../lib/launcher';
import { mergeLauncherRecent, mergeLauncherRunning } from '../lib/launcherView';

const ICON_BATCH_SIZE = 36;

function iconCacheKey(id: string, path: string): string {
  return `${id}\u0000${path}`;
}

function hydrateCachedIcons(
  state: LauncherState,
  cache: Map<string, string | null>,
): LauncherState {
  let changed = false;
  const items = state.items.map((item) => {
    if (item.icon) {
      cache.set(iconCacheKey(item.id, item.path), item.icon);
      return item;
    }
    const cached = cache.get(iconCacheKey(item.id, item.path));
    if (cached === undefined || cached === (item.icon ?? null)) return item;
    changed = true;
    return { ...item, icon: cached };
  });
  return changed ? { ...state, items } : state;
}

export function useLauncherData(shouldPoll: boolean) {
  const [data, setData] = useState<LauncherState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const revision = useRef(0);
  const iconEpoch = useRef(0);
  const iconCache = useRef<Map<string, string | null>>(new Map());
  const pendingRefresh = useRef<Promise<void> | null>(null);

  const loadMissingIcons = useCallback(async (state: LauncherState, epoch: number) => {
    if (!isTauri()) return;
    const missing = state.items.filter(
      (item) => !item.icon && !iconCache.current.has(iconCacheKey(item.id, item.path)),
    );
    if (missing.length === 0) return;

    for (let index = 0; index < missing.length; index += ICON_BATCH_SIZE) {
      if (epoch !== iconEpoch.current) return;
      const batch = missing.slice(index, index + ICON_BATCH_SIZE);
      const batchKeys = new Map(batch.map((item) => [item.id, iconCacheKey(item.id, item.path)]));
      let fetched: Record<string, string | null>;
      try {
        fetched = await getLauncherIcons(batch.map((item) => item.id));
      } catch {
        return;
      }
      if (epoch !== iconEpoch.current) return;
      for (const item of batch) {
        const key = batchKeys.get(item.id);
        if (key) iconCache.current.set(key, fetched[item.id] ?? null);
      }
      setData((previous) => {
        if (!previous) return previous;
        let changed = false;
        const items = previous.items.map((item) => {
          const expectedKey = batchKeys.get(item.id);
          if (!expectedKey || iconCacheKey(item.id, item.path) !== expectedKey) return item;
          const nextIcon = fetched[item.id] ?? null;
          if ((item.icon ?? null) === nextIcon) return item;
          changed = true;
          return { ...item, icon: nextIcon };
        });
        return changed ? { ...previous, items } : previous;
      });
    }
  }, []);

  const commitState = useCallback(
    (next: LauncherState, resetIcons = false) => {
      if (resetIcons) {
        iconCache.current.clear();
      }
      const hydrated = hydrateCachedIcons(next, iconCache.current);
      setData(hydrated);
      const epoch = ++iconEpoch.current;
      void loadMissingIcons(hydrated, epoch);
    },
    [loadMissingIcons],
  );

  const reload = useCallback(async () => {
    const requested = ++revision.current;
    setLoading(true);
    try {
      const next = await getLauncherState();
      if (requested !== revision.current) return;
      commitState(next, true);
      setLoadError(null);
    } catch (error) {
      if (requested === revision.current) setLoadError(error instanceof Error ? error.message : String(error));
    } finally {
      if (requested === revision.current) setLoading(false);
    }
  }, [commitState]);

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
    return () => {
      revision.current += 1;
      iconEpoch.current += 1;
    };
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

  const apply = useCallback(
    (next: LauncherState) => {
      revision.current += 1;
      commitState(next, false);
      setLoading(false);
      setLoadError(null);
    },
    [commitState],
  );

  return {
    data,
    loading,
    loadError,
    reload,
    refresh,
    apply,
  };
}

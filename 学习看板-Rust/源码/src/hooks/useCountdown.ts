import { useCallback, useEffect, useState } from 'react';
import {
  COUNTDOWN_KEY,
  normalizeCountdownMinutes,
  parseCountdownMinutes,
} from '../lib/countdown';
import { listenDesktopPayload } from '../lib/desktop';

function readStoredMinutes(): number {
  try {
    return parseCountdownMinutes(window.localStorage.getItem(COUNTDOWN_KEY));
  } catch {
    return 0;
  }
}

export function useCountdown() {
  const [countdownMinutes, setMinutes] = useState(readStoredMinutes);

  const applyMinutes = useCallback((next: number) => {
    const value = normalizeCountdownMinutes(next);
    setMinutes(value);
    try {
      window.localStorage.setItem(COUNTDOWN_KEY, String(value));
    } catch {
      // best-effort
    }
    return value;
  }, []);

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key !== COUNTDOWN_KEY) return;
      setMinutes(parseCountdownMinutes(event.newValue));
    };
    window.addEventListener('storage', sync);

    let disposed = false;
    let unlistenFn: (() => void) | null = null;
    void listenDesktopPayload<number>('study://countdown-minutes', (minutes) => {
      applyMinutes(minutes);
    }).then((unlisten) => {
      if (!unlisten) return;
      if (disposed) unlisten();
      else unlistenFn = unlisten;
    });

    return () => {
      disposed = true;
      window.removeEventListener('storage', sync);
      unlistenFn?.();
    };
  }, [applyMinutes]);

  return { countdownMinutes, setCountdownMinutes: applyMinutes };
}

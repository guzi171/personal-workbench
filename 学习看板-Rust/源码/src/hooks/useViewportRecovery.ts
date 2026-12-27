import { useEffect } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { isTauri } from '../lib/desktop';

export function useViewportRecovery() {
  useEffect(() => {
    if (!isTauri()) return;
    const nativeWindow = getCurrentWindow();
    const root = document.documentElement;
    let disposed = false;
    let debounce: number | undefined;
    let reset: number | undefined;
    const kick = () => {
      window.clearTimeout(debounce);
      window.clearTimeout(reset);
      debounce = window.setTimeout(() => {
        root.classList.add('wb-repaint');
        void root.getBoundingClientRect();
        reset = window.setTimeout(() => root.classList.remove('wb-repaint'), 160);
      }, 150);
    };
    const unlisteners: Array<() => void> = [];
    const register = (unlisten: () => void) => {
      if (disposed) unlisten();
      else unlisteners.push(unlisten);
    };
    void nativeWindow.onResized(kick).then(register).catch(() => undefined);
    void nativeWindow.onMoved(kick).then(register).catch(() => undefined);
    void nativeWindow.onScaleChanged(kick).then(register).catch(() => undefined);
    return () => {
      disposed = true;
      window.clearTimeout(debounce);
      window.clearTimeout(reset);
      root.classList.remove('wb-repaint');
      for (const unlisten of unlisteners) unlisten();
    };
  }, []);
}

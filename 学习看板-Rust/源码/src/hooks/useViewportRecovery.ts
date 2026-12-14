import { useEffect } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { isTauri } from '../lib/desktop';

export function useViewportRecovery() {
  useEffect(() => {
    if (!isTauri()) return;
    const nativeWindow = getCurrentWindow();
    const root = document.documentElement;
    let debounce: number | undefined;
    let reset: number | undefined;
    const kick = () => {
      window.clearTimeout(debounce);
      debounce = window.setTimeout(() => {
        root.classList.add('wb-repaint');
        void root.getBoundingClientRect();
        reset = window.setTimeout(() => root.classList.remove('wb-repaint'), 160);
      }, 150);
    };
    const unlisteners: Array<() => void> = [];
    void nativeWindow.onResized(kick).then((unlisten) => unlisteners.push(unlisten)).catch(() => undefined);
    void nativeWindow.onMoved(kick).then((unlisten) => unlisteners.push(unlisten)).catch(() => undefined);
    void nativeWindow.onScaleChanged(kick).then((unlisten) => unlisteners.push(unlisten)).catch(() => undefined);
    return () => {
      window.clearTimeout(debounce);
      window.clearTimeout(reset);
      root.classList.remove('wb-repaint');
      for (const unlisten of unlisteners) unlisten();
    };
  }, []);
}

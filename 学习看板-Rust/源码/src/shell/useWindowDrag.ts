import { useEffect, useRef, type RefObject } from 'react';
import { startWindowDrag, windowAction } from '../lib/commands';
import { isTauri } from '../lib/desktop';
import { bindWindowDrag } from '../lib/windowDrag';

export function useWindowDrag(
  ref: RefObject<HTMLElement | null>,
  onError?: (message: string) => void,
): void {
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    const element = ref.current;
    if (!element || !isTauri()) return;
    const report = (error: unknown) => {
      onErrorRef.current?.(error instanceof Error ? error.message : String(error));
    };
    return bindWindowDrag(element, {
      onStartDrag: () => {
        void startWindowDrag().catch(report);
      },
      onToggleMaximize: () => {
        void windowAction('maximize').catch(report);
      },
    });
  }, [ref]);
}

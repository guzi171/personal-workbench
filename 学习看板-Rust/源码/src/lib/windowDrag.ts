export const WINDOW_DRAG_ATTR = 'data-window-drag';
export const DRAG_THRESHOLD_PX = 4;

const CLICKABLE_TAGS = new Set([
  'A',
  'BUTTON',
  'INPUT',
  'SELECT',
  'TEXTAREA',
  'LABEL',
  'SUMMARY',
]);

const INTERACTIVE_ROLES = new Set([
  'button',
  'link',
  'menuitem',
  'tab',
  'checkbox',
  'radio',
  'switch',
  'option',
]);

export interface DragElementLike {
  tagName: string;
  hasAttribute: (name: string) => boolean;
  getAttribute: (name: string) => string | null;
}

export interface Point2D {
  x: number;
  y: number;
}

function isDragElementLike(node: unknown): node is DragElementLike {
  return (
    typeof node === 'object' &&
    node !== null &&
    typeof (node as DragElementLike).tagName === 'string' &&
    typeof (node as DragElementLike).hasAttribute === 'function' &&
    typeof (node as DragElementLike).getAttribute === 'function'
  );
}

export function isClickableElement(el: DragElementLike): boolean {
  const tag = el.tagName.toUpperCase();
  const role = el.getAttribute('role');
  return (
    CLICKABLE_TAGS.has(tag) ||
    (el.hasAttribute('contenteditable') && el.getAttribute('contenteditable') !== 'false') ||
    (el.hasAttribute('tabindex') && el.getAttribute('tabindex') !== '-1') ||
    (role !== null && INTERACTIVE_ROLES.has(role))
  );
}

/**
 * 判断事件冒泡路径是否命中了允许拖动窗口的区域。
 * 与 Tauri 内置判定一致：先排除交互控件及显式 `false` 子树，再匹配 `deep` 或自身。
 */
export function isWindowDragPath(composedPath: ReadonlyArray<unknown>): boolean {
  for (const node of composedPath) {
    if (!isDragElementLike(node)) continue;
    const attr = node.getAttribute(WINDOW_DRAG_ATTR);
    if (attr === 'false') return false;
    if (isClickableElement(node) && attr === null) return false;
    if (attr === null) continue;
    if (attr === 'deep') return true;
    if (attr === '' || attr === 'true') return node === composedPath[0];
  }
  return false;
}

export function shouldStartWindowDrag(start: Point2D, current: Point2D, buttons: number): boolean {
  if ((buttons & 1) === 0) return false;
  return Math.hypot(current.x - start.x, current.y - start.y) >= DRAG_THRESHOLD_PX;
}

export interface WindowDragHandlers {
  onStartDrag: () => void;
  onToggleMaximize: () => void;
}

export function bindWindowDrag(element: HTMLElement, handlers: WindowDragHandlers): () => void {
  let cleanupPending: (() => void) | null = null;

  const clearPending = () => {
    cleanupPending?.();
    cleanupPending = null;
  };

  const onMouseDown = (event: MouseEvent) => {
    if (event.button !== 0 || event.detail > 1) return;
    if (!isWindowDragPath(event.composedPath())) return;

    clearPending();
    const start: Point2D = { x: event.clientX, y: event.clientY };

    const onMouseMove = (moveEvent: MouseEvent) => {
      if ((moveEvent.buttons & 1) === 0) {
        clearPending();
        return;
      }
      if (!shouldStartWindowDrag(start, { x: moveEvent.clientX, y: moveEvent.clientY }, moveEvent.buttons)) {
        return;
      }
      clearPending();
      moveEvent.preventDefault();
      window.getSelection()?.removeAllRanges();
      handlers.onStartDrag();
    };

    const cancel = () => {
      clearPending();
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', cancel);
    window.addEventListener('blur', cancel);
    cleanupPending = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', cancel);
      window.removeEventListener('blur', cancel);
    };
  };

  const onDblClick = (event: MouseEvent) => {
    if (event.button !== 0) return;
    if (!isWindowDragPath(event.composedPath())) return;
    clearPending();
    event.preventDefault();
    window.getSelection()?.removeAllRanges();
    handlers.onToggleMaximize();
  };

  element.addEventListener('mousedown', onMouseDown);
  element.addEventListener('dblclick', onDblClick);

  return () => {
    clearPending();
    element.removeEventListener('mousedown', onMouseDown);
    element.removeEventListener('dblclick', onDblClick);
  };
}

import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';

interface AnchoredMenuProps {
  anchorRef: RefObject<HTMLButtonElement>;
  align?: 'start' | 'end';
  className: string;
  label: string;
  onClose: () => void;
  children: ReactNode;
}

const menuItemSelector = 'button:is([role="menuitem"], [role="menuitemradio"]):not(:disabled)';
const edge = 8;
const gap = 8;

export function AnchoredMenu({
  anchorRef,
  align = 'start',
  className,
  label,
  onClose,
  children,
}: AnchoredMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const menu = menuRef.current;
    if (!anchor || !menu) return;

    let positionedAt: DOMRect;
    const position = () => {
      const bounds = anchor.getBoundingClientRect();
      positionedAt = bounds;
      const { clientWidth, clientHeight } = document.documentElement;
      menu.style.maxHeight = '';
      const below = Math.max(0, clientHeight - bounds.bottom - gap - edge);
      const above = Math.max(0, bounds.top - gap - edge);
      const opensAbove = menu.offsetHeight > below && above > below;
      menu.dataset.side = opensAbove ? 'above' : 'below';
      menu.style.maxHeight = `${opensAbove ? above : below}px`;
      const left = align === 'end' ? bounds.right - menu.offsetWidth : bounds.left;
      menu.style.left = `${Math.max(edge, Math.min(left, clientWidth - menu.offsetWidth - edge))}px`;
      menu.style.top = `${opensAbove ? bounds.top - gap - menu.offsetHeight : bounds.bottom + gap}px`;
    };

    const items = () => Array.from(menu.querySelectorAll<HTMLButtonElement>(menuItemSelector));
    const focusItem = (item?: HTMLButtonElement) => {
      (item ?? menu).focus({ preventScroll: true });
      item?.scrollIntoView({ block: 'nearest' });
    };
    const restoreFocus = () => anchor.focus({ preventScroll: true });
    const isOutside = (event: Event) => {
      const path = event.composedPath();
      return !path.includes(anchor) && !path.includes(menu);
    };
    const dismissOutside = (event: Event) => {
      if (isOutside(event)) onClose();
    };
    const dismissOnScroll = (event: Event) => {
      if (!event.composedPath().includes(menu)) {
        const bounds = anchor.getBoundingClientRect();
        if (bounds.top === positionedAt.top && bounds.left === positionedAt.left) return;
        if (menu.contains(document.activeElement)) restoreFocus();
        onClose();
      }
    };
    const settlePosition = (event: AnimationEvent) => {
      if (event.target instanceof Element && event.target.contains(anchor)) position();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || isOutside(event)) return;
      const inTextInput =
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement;
      if (event.key === 'Escape') {
        event.preventDefault();
        restoreFocus();
        onClose();
        return;
      }
      if (inTextInput) return;
      if (event.key === 'Tab') {
        restoreFocus();
        onClose();
        return;
      }
      if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const options = items();
      if (!options.length) return;
      const current = options.findIndex((option) => option === document.activeElement);
      const last = options.length - 1;
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? last
        : event.key === 'ArrowUp' ? (current <= 0 ? last : current - 1)
          : (current + 1) % options.length;
      focusItem(options[next]);
    };

    position();
    const options = items();
    focusItem(options.find((option) => option.getAttribute('aria-checked') === 'true') ?? options[0]);
    document.addEventListener('pointerdown', dismissOutside, true);
    document.addEventListener('focusin', dismissOutside, true);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('scroll', dismissOnScroll, true);
    window.addEventListener('resize', position);
    document.addEventListener('animationend', settlePosition);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside, true);
      document.removeEventListener('focusin', dismissOutside, true);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('scroll', dismissOnScroll, true);
      window.removeEventListener('resize', position);
      document.removeEventListener('animationend', settlePosition);
    };
  }, [align, anchorRef, onClose]);

  return createPortal(
    <div ref={menuRef} className={`anchored-menu ${className}`} role="menu" aria-label={label} tabIndex={-1}>
      {children}
    </div>,
    document.body,
  );
}

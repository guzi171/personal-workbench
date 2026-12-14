import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export interface PaletteAction {
  id: string;
  label: string;
  hint?: string;
  icon: LucideIcon;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  actions: PaletteAction[];
  onClose: () => void;
}

export function CommandPalette({ open, actions, onClose }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (!keyword) return actions;
    return actions.filter((action) =>
      `${action.label} ${action.hint ?? ''}`.toLowerCase().includes(keyword),
    );
  }, [actions, query]);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;
    const opener = document.activeElement;
    setQuery('');
    setActive(0);
    dialog.showModal();
    inputRef.current?.focus({ preventScroll: true });
    return () => {
      dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected && document.activeElement === document.body) {
        opener.focus({ preventScroll: true });
      }
    };
  }, [open]);

  useEffect(() => {
    if (active >= filtered.length) setActive(Math.max(0, filtered.length - 1));
  }, [active, filtered.length]);

  if (!open) return null;

  const dismiss = () => {
    dialogRef.current?.close();
    onClose();
  };

  const run = (index: number) => {
    const action = filtered[index];
    if (!action) return;
    dismiss();
    action.run();
  };

  return (
    <dialog
      ref={dialogRef}
      className="cmdk-layer"
      aria-label="命令面板"
      onCancel={(event) => { event.preventDefault(); dismiss(); }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        dismiss();
      }}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) dismiss();
      }}
    >
      <div className="cmdk">
        <div className="cmdk-input">
          <Search size={16} aria-hidden="true" />
          <input
            ref={inputRef}
            value={query}
            placeholder="搜索模块或操作…"
            aria-label="搜索命令"
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setActive((value) =>
                  filtered.length === 0 ? 0 : (value + 1) % filtered.length,
                );
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setActive((value) =>
                  filtered.length === 0
                    ? 0
                    : (value - 1 + filtered.length) % filtered.length,
                );
              } else if (event.key === 'Enter') {
                event.preventDefault();
                run(active);
              }
            }}
          />
          <kbd>Esc</kbd>
        </div>
        <div className="cmdk-list">
          {filtered.length === 0 ? (
            <div className="cmdk-empty">没有匹配的命令</div>
          ) : (
            filtered.map((action, index) => {
              const Icon = action.icon;
              return (
                <button
                  key={action.id}
                  type="button"
                  className="cmdk-item"
                  data-active={index === active}
                  onPointerEnter={() => setActive(index)}
                  onClick={() => run(index)}
                >
                  <Icon size={15} aria-hidden="true" />
                  <span>{action.label}</span>
                  {action.hint ? <small>{action.hint}</small> : null}
                </button>
              );
            })
          )}
        </div>
      </div>
    </dialog>
  );
}

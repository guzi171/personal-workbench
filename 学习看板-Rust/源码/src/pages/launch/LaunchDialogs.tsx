import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { open } from '@tauri-apps/plugin-dialog';
import { Check, Folder, FolderOpen, Pencil, Trash2, X } from 'lucide-react';
import { isTauri } from '../../lib/desktop';
import {
  UNFILED_CATEGORY_NAME,
  UNFILED_MOVE_TARGET,
  type LauncherCategory,
  type LauncherItem,
  type LauncherState,
} from '../../lib/launcher';
export function ModalLayer({ children, onClose, label }: { children: ReactNode; onClose: () => void; label: string }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pressedOutside = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const outside = (event: React.PointerEvent<HTMLDialogElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
  };

  return createPortal(
    <dialog
      ref={dialogRef}
      className="launch-dialog-shell"
      aria-label={label}
      {...({ closedby: 'any' } as Record<string, string>)}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClose={onClose}
      onKeyDown={(event) => { if (event.key === 'Escape') event.stopPropagation(); }}
      onPointerDown={(event) => { pressedOutside.current = outside(event); }}
      onPointerUp={(event) => {
        if (!('closedBy' in HTMLDialogElement.prototype) && pressedOutside.current && outside(event)) onClose();
        pressedOutside.current = false;
      }}
    >
      {children}
    </dialog>,
    document.body,
  );
}

export function LauncherEditor({
  item,
  categories,
  defaultCategoryId,
  busy,
  onClose,
  onSave,
}: {
  item: LauncherItem | null;
  categories: LauncherState['categories'];
  defaultCategoryId: string;
  busy: boolean;
  onClose: () => void;
  onSave: (input: { name: string; path: string; args: string; categoryId: string }) => void;
}) {
  const [name, setName] = useState(item?.name ?? '');
  const [path, setPath] = useState(item?.path ?? '');
  const [args, setArgs] = useState(item?.args ?? '');
  const [categoryId, setCategoryId] = useState(item?.categoryId ?? defaultCategoryId ?? categories[0]?.id ?? '');
  const [error, setError] = useState('');

  const pickPath = async () => {
    if (!isTauri()) {
      setError('选择文件只在桌面版可用，可以直接粘贴路径。');
      return;
    }
    try {
      const selected = await open({ multiple: false, directory: false, title: '选择要添加的程序或快捷方式' });
      if (typeof selected === 'string') {
        setPath(selected);
        if (!name.trim()) {
          const base = selected.split(/[\\/]/).pop() ?? '';
          setName(base.replace(/\.(exe|lnk|url|bat|cmd)$/i, ''));
        }
        setError('');
      }
    } catch (errorValue) {
      setError(String(errorValue));
    }
  };

  const submit = () => {
    if (!path.trim()) {
      setError('请选择程序或填写路径。');
      return;
    }
    if (!categoryId) {
      setError('请先创建一个分类。');
      return;
    }
    onSave({ name: name.trim(), path: path.trim(), args: args.trim(), categoryId });
  };

  return (
    <form className="launch-modal" onSubmit={(event) => { event.preventDefault(); submit(); }}>
      <div className="launch-modal-head">
        <div><h3>{item ? '编辑快捷方式' : '添加应用'}</h3><p>支持 .lnk、.exe、.url 和 shell: 条目。</p></div>
        <button type="button" className="wb-round-btn" onClick={onClose} aria-label="关闭"><X size={16} /></button>
      </div>
      <label className="launch-field"><span>名称</span><input autoFocus value={name} placeholder="留空时使用文件名" onChange={(event) => setName(event.target.value)} /></label>
      <label className="launch-field">
        <span>程序或快捷方式</span>
        <div className="launch-path-row">
          <input value={path} placeholder="C:\Program Files\App\app.exe" onChange={(event) => setPath(event.target.value)} />
          <button type="button" className="wb-btn wb-btn-icon" onClick={() => void pickPath()} title="选择文件" aria-label="选择程序文件"><FolderOpen size={15} /></button>
        </div>
      </label>
      <label className="launch-field"><span>分类</span><select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>{categories.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></label>
      <label className="launch-field"><span>启动参数（可选）</span><input value={args} placeholder="例如 --profile work" onChange={(event) => setArgs(event.target.value)} /></label>
      <p className="form-error launch-form-error" role={error ? 'alert' : undefined}>{error}</p>
      <div className="launch-modal-actions">
        <button type="button" className="wb-btn" onClick={onClose} disabled={busy}>取消</button>
        <button type="submit" className="wb-btn wb-btn-primary" disabled={busy}>{busy ? '正在保存…' : item ? '保存修改' : '添加应用'}</button>
      </div>
    </form>
  );
}

export function CategoryDialog({ busy, onClose, onSave }: { busy: boolean; onClose: () => void; onSave: (name: string) => void }) {
  const [name, setName] = useState('');
  return (
    <form className="launch-modal launch-confirm" onSubmit={(event) => { event.preventDefault(); if (name.trim()) onSave(name); }}>
      <div className="launch-modal-head"><div><h3>新建分类</h3><p>例如：学习、开发、日常、音乐。</p></div><button type="button" className="wb-round-btn" onClick={onClose} aria-label="关闭"><X size={16} /></button></div>
      <label className="launch-field"><span>分类名称</span><input autoFocus maxLength={20} value={name} placeholder="例如：开发" onChange={(event) => setName(event.target.value)} /></label>
      <div className="launch-modal-actions"><button type="button" className="wb-btn" onClick={onClose} disabled={busy}>取消</button><button type="submit" className="wb-btn wb-btn-primary" disabled={busy || !name.trim()}>创建</button></div>
    </form>
  );
}

export function CategoryManager({
  categories,
  items,
  busy,
  onClose,
  onRename,
  onDelete,
}: {
  categories: LauncherCategory[];
  items: LauncherItem[];
  busy: boolean;
  onClose: () => void;
  onRename: (id: string, name: string) => Promise<boolean>;
  onDelete: (id: string, moveTo?: string) => Promise<boolean>;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [moveTo, setMoveTo] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [batchDeleting, setBatchDeleting] = useState(false);
  const [batchMoveTo, setBatchMoveTo] = useState('');
  const [batchBusy, setBatchBusy] = useState(false);

  const allSelected =
    categories.length > 0 && selected.size === categories.length;
  const selectedCategories = categories.filter((entry) =>
    selected.has(entry.id),
  );
  const unfiledCategory = categories.find(
    (entry) => entry.name === UNFILED_CATEGORY_NAME,
  );
  const selectedIncludesUnfiled = selectedCategories.some(
    (entry) => entry.name === UNFILED_CATEGORY_NAME,
  );
  const batchTargets = categories.filter(
    (entry) =>
      !selected.has(entry.id) && entry.name !== UNFILED_CATEGORY_NAME,
  );
  const batchFallbackTarget = selectedIncludesUnfiled
    ? (batchTargets[0]?.id ?? '')
    : UNFILED_MOVE_TARGET;
  const batchTarget =
    batchMoveTo === UNFILED_MOVE_TARGET && !selectedIncludesUnfiled
      ? UNFILED_MOVE_TARGET
      : batchTargets.some((entry) => entry.id === batchMoveTo)
        ? batchMoveTo
        : batchFallbackTarget;
  const batchAppCount = selectedCategories.reduce(
    (sum, entry) =>
      sum + items.filter((item) => item.categoryId === entry.id).length,
    0,
  );
  const canBatchDelete =
    selected.size > 0 && selected.size < categories.length;

  const toggleSelected = (id: string) => {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setBatchDeleting(false);
  };

  const toggleAll = () => {
    setSelected(
      allSelected ? new Set() : new Set(categories.map((entry) => entry.id)),
    );
    setBatchDeleting(false);
  };

  const startBatchDelete = () => {
    if (!canBatchDelete) return;
    setBatchMoveTo(batchFallbackTarget);
    setBatchDeleting(true);
  };

  const confirmBatchDelete = async () => {
    if (!canBatchDelete || !batchTarget) return;
    setBatchBusy(true);
    try {
      for (const id of [...selected]) {
        const ok = await onDelete(id, batchTarget);
        if (!ok) break;
      }
    } finally {
      setBatchBusy(false);
      setSelected(new Set());
      setBatchDeleting(false);
    }
  };

  const finishDelete = (id: string) => {
    setDeletingId(null);
    setSelected((previous) => {
      const next = new Set(previous);
      next.delete(id);
      return next;
    });
  };

  const saveRename = async () => {
    if (!editingId || !editName.trim()) return;
    if (await onRename(editingId, editName.trim())) setEditingId(null);
  };

  return (
    <div className="launch-modal launch-category-manager">
      <div className="launch-modal-head"><div><h3>管理分类</h3><p>重命名分类；删除分类后，其中的应用会移到「未分类」或你指定的分类。</p></div><button type="button" className="wb-round-btn" onClick={onClose} aria-label="关闭"><X size={16} /></button></div>
      <div className="launch-batch-bar">
        <label>
          <input
            type="checkbox"
            checked={allSelected}
            onChange={toggleAll}
            disabled={busy || batchBusy || categories.length === 0}
          />
          全选
        </label>
        <span className="launch-batch-count">
          {selected.size > 0
            ? `已选 ${selected.size} 个分类`
            : '勾选分类后可批量删除'}
        </span>
        <button
          type="button"
          className="wb-text-btn launch-text-danger"
          disabled={!canBatchDelete || busy || batchBusy}
          onClick={startBatchDelete}
        >
          批量删除{selected.size > 0 ? ` (${selected.size})` : ''}
        </button>
      </div>
      <ul className="launch-category-list">
        {categories.map((entry) => {
          const count = items.filter((item) => item.categoryId === entry.id).length;
          const entryIsUnfiled = entry.name === UNFILED_CATEGORY_NAME;
          const targets = categories.filter(
            (target) =>
              target.id !== entry.id && target.name !== UNFILED_CATEGORY_NAME,
          );
          const defaultTarget = entryIsUnfiled
            ? (targets[0]?.id ?? '')
            : UNFILED_MOVE_TARGET;
          const target =
            moveTo === UNFILED_MOVE_TARGET && !entryIsUnfiled
              ? UNFILED_MOVE_TARGET
              : targets.some((item) => item.id === moveTo)
                ? moveTo
                : defaultTarget;
          return (
            <li key={entry.id} className="launch-category-row">
              <div className="launch-category-main">
                <input
                  type="checkbox"
                  className="launch-category-check"
                  aria-label={`选择分类：${entry.name}`}
                  checked={selected.has(entry.id)}
                  disabled={busy || batchBusy}
                  onChange={() => toggleSelected(entry.id)}
                />
                <span className="launch-category-icon"><Folder size={16} aria-hidden="true" /></span>
                {editingId === entry.id ? (
                  <input
                    autoFocus
                    value={editName}
                    maxLength={20}
                    aria-label={`重命名${entry.name}`}
                    onChange={(event) => setEditName(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') { event.preventDefault(); void saveRename(); }
                      if (event.key === 'Escape') { event.stopPropagation(); setEditingId(null); }
                    }}
                  />
                ) : <span className="launch-category-copy"><strong>{entry.name}</strong><small>{count} 个应用</small></span>}
                <div className="launch-category-actions">
                  {editingId === entry.id ? (
                    <>
                      <button type="button" className="mini-button confirm" aria-label="保存分类名称" disabled={busy || !editName.trim()} onClick={() => void saveRename()}><Check size={14} /></button>
                      <button type="button" className="mini-button" aria-label="取消重命名" onClick={() => setEditingId(null)}><X size={14} /></button>
                    </>
                  ) : (
                    <>
                      <button type="button" className="mini-button" aria-label={`重命名${entry.name}`} title="重命名" disabled={busy} onClick={() => { setEditingId(entry.id); setEditName(entry.name); setDeletingId(null); }}><Pencil size={14} /></button>
                      <button type="button" className="mini-button danger-hover" aria-label={`删除${entry.name}分类`} title={categories.length <= 1 ? '至少保留一个分类' : '删除分类'} disabled={busy || categories.length <= 1} onClick={() => { setDeletingId(entry.id); setMoveTo(entryIsUnfiled ? (targets[0]?.id ?? '') : UNFILED_MOVE_TARGET); setEditingId(null); }}><Trash2 size={14} /></button>
                    </>
                  )}
                </div>
              </div>
              {deletingId === entry.id ? (
                <div className="launch-category-delete">
                  {count === 0 ? (
                    <>
                      <p>删除「{entry.name}」？该分类下没有应用。</p>
                      <div>
                        <button type="button" className="wb-text-btn" onClick={() => setDeletingId(null)}>取消</button>
                        <button type="button" className="wb-text-btn launch-text-danger" disabled={busy} onClick={() => void onDelete(entry.id).then((ok) => { if (ok) finishDelete(entry.id); })}>确认删除</button>
                      </div>
                    </>
                  ) : (
                    <>
                      <p>删除「{entry.name}」后，{count} 个应用将移至：</p>
                      <select value={target} onChange={(event) => setMoveTo(event.target.value)} aria-label="选择应用迁移目标">
                        {entryIsUnfiled ? null : (
                          <option value={UNFILED_MOVE_TARGET}>
                            未分类{unfiledCategory ? '' : '（新建）'}
                          </option>
                        )}
                        {targets.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                      </select>
                      <div>
                        <button type="button" className="wb-text-btn" onClick={() => setDeletingId(null)}>取消</button>
                        <button type="button" className="wb-text-btn launch-text-danger" disabled={busy || !target} onClick={() => void onDelete(entry.id, target).then((ok) => { if (ok) finishDelete(entry.id); })}>确认删除</button>
                      </div>
                    </>
                  )}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {batchDeleting ? (
        <div className="launch-category-delete launch-category-batch-delete">
          <p>
            删除选中的 {selected.size} 个分类后，{batchAppCount} 个应用将移至：
          </p>
          <select
            value={batchTarget}
            onChange={(event) => setBatchMoveTo(event.target.value)}
            aria-label="选择批量迁移目标"
          >
            {selectedIncludesUnfiled ? null : (
              <option value={UNFILED_MOVE_TARGET}>
                未分类{unfiledCategory ? '' : '（新建）'}
              </option>
            )}
            {batchTargets.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
          </select>
          <div>
            <button
              type="button"
              className="wb-text-btn"
              disabled={batchBusy}
              onClick={() => setBatchDeleting(false)}
            >
              取消
            </button>
            <button
              type="button"
              className="wb-text-btn launch-text-danger"
              disabled={batchBusy || !batchTarget}
              onClick={() => void confirmBatchDelete()}
            >
              {batchBusy ? '删除中…' : '确认批量删除'}
            </button>
          </div>
        </div>
      ) : null}
      <div className="launch-modal-actions"><button type="button" className="wb-btn wb-btn-primary" onClick={onClose}>完成</button></div>
    </div>
  );
}


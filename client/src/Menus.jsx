import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { LABELS } from './api.js';

export function ContextMenu({ x, y, asset, editors, onClose, onOpen, onEdit, onChoose, onManage, onDefault, onReveal, onCopy, onRate, onLabel }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.right > window.innerWidth - 8) el.style.left = `${Math.max(8, window.innerWidth - rect.width - 8)}px`;
    if (rect.bottom > window.innerHeight - 8) el.style.top = `${Math.max(8, window.innerHeight - rect.height - 8)}px`;
  }, []);

  useEffect(() => {
    function onPointer(event) {
      if (ref.current && !ref.current.contains(event.target)) onClose();
    }
    function onKey(event) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('mousedown', onPointer);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onPointer);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  return (
    <div className="menu" ref={ref} style={{ left: x, top: y }} role="menu">
      <div className="menu-title" title={asset.path}>{asset.name}</div>
      <div className="menu-label">Edit in</div>
      <div className="menu-editors">
        {editors.length === 0 && <div className="menu-empty">No editors found on this PC yet.</div>}
        {editors.map((editor) => (
          <button key={editor.id} role="menuitem" onClick={() => onEdit(editor)}>{editor.name}</button>
        ))}
        <button role="menuitem" onClick={onChoose}>Choose another editor…</button>
      </div>
      <hr />
      <button role="menuitem" onClick={onOpen}>View</button>
      <button role="menuitem" onClick={onDefault}>Open with Windows default</button>
      <button role="menuitem" onClick={onReveal}>Show in File Explorer</button>
      <button role="menuitem" onClick={onCopy}>Copy file path</button>
      <hr />
      <div className="menu-stars">
        {[1, 2, 3, 4, 5].map((star) => (
          <button key={star} className={asset.rating >= star ? 'star on' : 'star'} onClick={() => onRate(star === asset.rating ? 0 : star)}>
            {asset.rating >= star ? '★' : '☆'}
          </button>
        ))}
      </div>
      <div className="menu-labels">
        {LABELS.map((label) => (
          <button
            key={label.id}
            className={asset.colorLabel === label.id ? 'dot active' : 'dot'}
            style={{ background: label.color }}
            title={label.name}
            onClick={() => onLabel(asset.colorLabel === label.id ? null : label.id)}
          />
        ))}
      </div>
      <hr />
      <button role="menuitem" onClick={onManage}>Manage editors…</button>
    </div>
  );
}

export function FolderMenu({ x, y, folder, onClose, onOpen, onReveal, onCopy }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.right > window.innerWidth - 8) el.style.left = `${Math.max(8, window.innerWidth - rect.width - 8)}px`;
    if (rect.bottom > window.innerHeight - 8) el.style.top = `${Math.max(8, window.innerHeight - rect.height - 8)}px`;
  }, []);
  useEffect(() => {
    function onPointer(event) {
      if (ref.current && !ref.current.contains(event.target)) onClose();
    }
    function onKey(event) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('mousedown', onPointer);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onPointer);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
  return (
    <div className="menu" ref={ref} style={{ left: x, top: y }} role="menu">
      <div className="menu-title" title={folder.path}>{folder.up ? 'Up one folder' : folder.name}</div>
      <button role="menuitem" onClick={onOpen}>Open</button>
      <button role="menuitem" onClick={onReveal}>Show in File Explorer</button>
      <button role="menuitem" onClick={onCopy}>Copy folder path</button>
    </div>
  );
}

export function NameEditorDialog({ draft, onChange, onCancel, onSave }) {
  return (
    <div className="modal-back">
      <form
        className="modal"
        onSubmit={(event) => {
          event.preventDefault();
          onSave(Boolean(draft.assetId));
        }}
      >
        <h2>Name this editor</h2>
        <p>{draft.assetId
          ? 'It will be saved and used to open this photo. Next time it is one click on the right-click menu.'
          : 'It will be added to the editor list. Right-click a photo later to open it in this program.'}</p>
        <label>
          Name
          <input value={draft.name} onChange={(event) => onChange({ ...draft, name: event.target.value })} autoFocus />
        </label>
        <label>
          Program
          <input value={draft.exePath} readOnly />
        </label>
        <label>
          Arguments
          <input value={draft.args} onChange={(event) => onChange({ ...draft, args: event.target.value })} />
        </label>
        <p className="fine">{'{file}'} is replaced with the photo path.</p>
        <div className="modal-actions">
          <button type="button" onClick={onCancel}>Cancel</button>
          {draft.assetId ? (
            <>
              <button type="button" onClick={() => onSave(false)}>Save</button>
              <button className="gold" type="submit">Save and open</button>
            </>
          ) : (
            <button className="gold" type="submit">Add editor</button>
          )}
        </div>
      </form>
    </div>
  );
}

export function ManageEditors({ editors, onClose, onRescan, onAdd, onRemove, onArgs, onSaveArgs }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="modal-back">
      <div className="modal wide">
        <h2>Editors</h2>
        <p>These programs appear when you right-click a photo. Add any application on this PC. Dragon Studios does not edit the file itself.</p>
        <div className="editor-list">
          {editors.length === 0 && <p className="tree-note">No editors yet. Add one, or rescan this PC.</p>}
          {editors.map((editor) => (
            <div key={editor.id} className="editor-item">
              <div>
                <strong>{editor.name}</strong>
                <span title={editor.exePath}>{editor.exePath}</span>
                <input
                  value={editor.args}
                  onChange={(event) => onArgs(editor.id, event.target.value)}
                  onBlur={(event) => onSaveArgs(editor, event.target.value)}
                  aria-label={`${editor.name} arguments`}
                />
              </div>
              <button onClick={() => onRemove(editor.id)}>Remove</button>
            </div>
          ))}
        </div>
        <div className="modal-actions">
          <button onClick={onClose}>Close</button>
          <button
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try { await onRescan(); } finally { setBusy(false); }
            }}
          >{busy ? 'Scanning…' : 'Rescan this PC'}</button>
          <button className="gold" onClick={onAdd}>Add editor…</button>
        </div>
      </div>
    </div>
  );
}

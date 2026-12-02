import { useEffect, useRef, useState } from 'react';
import { api, crumbs, LABELS } from './api.js';

export default function FolderPane({ location, bookmarks, needsKeywords = 0, onOpenFolder, onOpenCatalog, onBookmark, onRemoveBookmark }) {
  const [drives, setDrives] = useState([]);
  const [cache, setCache] = useState({});
  const [expanded, setExpanded] = useState(() => new Set());
  const [networkPath, setNetworkPath] = useState('');
  const [error, setError] = useState('');
  const cacheRef = useRef({});
  const pendingRef = useRef(new Map());
  const paneRef = useRef(null);

  useEffect(() => {
    api.drives().then((data) => setDrives(data.drives || [])).catch((err) => setError(err.message));
  }, []);

  function load(folderPath) {
    const existing = cacheRef.current[folderPath];
    if (existing?.loaded) return Promise.resolve(existing);
    const pending = pendingRef.current.get(folderPath);
    if (pending) return pending;
    const task = (async () => {
      setCache((current) => ({
        ...current,
        [folderPath]: current[folderPath]?.loaded ? current[folderPath] : { loaded: false, folders: [], error: '' },
      }));
      try {
        const data = await api.folders(folderPath);
        const node = { loaded: true, folders: data.folders, error: '' };
        cacheRef.current[folderPath] = node;
        setCache((current) => ({ ...current, [folderPath]: node }));
        return node;
      } catch (err) {
        const node = { loaded: true, folders: [], error: err.message };
        cacheRef.current[folderPath] = node;
        setCache((current) => ({ ...current, [folderPath]: node }));
        return node;
      } finally {
        pendingRef.current.delete(folderPath);
      }
    })();
    pendingRef.current.set(folderPath, task);
    return task;
  }

  useEffect(() => {
    if (location?.type !== 'folder' || !drives.length) return undefined;
    const chain = crumbs(location.path).map((crumb) => crumb.path);
    if (!chain.length) return undefined;
    let cancelled = false;
    (async () => {
      for (const folderPath of chain) {
        if (cancelled) return;
        await load(folderPath);
        if (cancelled) return;
        setExpanded((current) => {
          if (current.has(folderPath)) return current;
          const next = new Set(current);
          next.add(folderPath);
          return next;
        });
      }
    })();
    return () => { cancelled = true; };
  }, [drives, location?.path, location?.type]);

  useEffect(() => {
    const row = paneRef.current?.querySelector('.tree-row.active');
    row?.scrollIntoView({ block: 'nearest' });
  }, [cache, expanded, location?.path]);

  function toggle(folderPath) {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(folderPath)) next.delete(folderPath);
      else next.add(folderPath);
      return next;
    });
    load(folderPath);
  }

  function openDrive(drive) {
    onOpenFolder(drive.path);
    if (!expanded.has(drive.path)) toggle(drive.path);
    else load(drive.path);
  }

  function addNetwork(event) {
    event.preventDefault();
    const folderPath = networkPath.trim();
    if (!folderPath) return;
    onOpenFolder(folderPath);
    if (folderPath.startsWith('\\\\')) onBookmark(folderPath);
    setNetworkPath('');
  }

  function Tree({ folderPath, depth }) {
    const node = cache[folderPath];
    if (!node?.loaded) return <div className="tree-note" style={{ paddingLeft: 28 + depth * 14 }}>Reading…</div>;
    if (node.error) return <div className="tree-note warn" style={{ paddingLeft: 28 + depth * 14 }}>{node.error}</div>;
    if (!node.folders.length) return <div className="tree-note" style={{ paddingLeft: 28 + depth * 14 }}>No subfolders</div>;
    return node.folders.map((folder) => {
      const open = expanded.has(folder.path);
      const active = location?.type === 'folder' && location.path === folder.path;
      return (
        <div key={folder.path}>
          <div className={active ? 'tree-row active' : 'tree-row'} style={{ paddingLeft: 8 + depth * 14 }}>
            <button className="twist" onClick={() => toggle(folder.path)} aria-label={open ? 'Collapse' : 'Expand'}>{open ? '▾' : '▸'}</button>
            <button className="tree-name" onClick={() => onOpenFolder(folder.path)} title={folder.path}>{folder.name}</button>
          </div>
          {open && <Tree folderPath={folder.path} depth={depth + 1} />}
        </div>
      );
    });
  }

  return (
    <aside className="folders" ref={paneRef}>
      <section>
        <h2>Catalog</h2>
        <button className={location?.catalog === 'all' ? 'nav active' : 'nav'} onClick={() => onOpenCatalog({ catalog: 'all', title: 'All indexed photos' })}>All indexed photos</button>
        <button className={location?.catalog === 'rated' ? 'nav active' : 'nav'} onClick={() => onOpenCatalog({ catalog: 'rated', title: 'Rated photos' })}>Rated</button>
        <button className={location?.catalog === 'needs-keywords' ? 'nav active' : 'nav'} onClick={() => onOpenCatalog({ catalog: 'needs-keywords', title: 'Needs keywords' })}>
          Needs keywords{needsKeywords > 0 ? ` (${needsKeywords.toLocaleString()})` : ''}
        </button>
        <div className="label-nav">
          {LABELS.map((label) => (
            <button
              key={label.id}
              className={location?.label === label.id ? 'dot active' : 'dot'}
              style={{ background: label.color }}
              title={label.name}
              onClick={() => onOpenCatalog({ catalog: 'label', label: label.id, title: `${label.name} label` })}
            />
          ))}
        </div>
      </section>

      <section>
        <h2>Saved places</h2>
        {bookmarks.length === 0 && <p className="tree-note">Network folders you open are kept here.</p>}
        {bookmarks.map((bookmark) => (
          <div key={bookmark.path} className={location?.path === bookmark.path ? 'tree-row active' : 'tree-row'}>
            <button className="tree-name" onClick={() => onOpenFolder(bookmark.path)} title={bookmark.path}>{bookmark.label || bookmark.path}</button>
            <button className="icon-btn" title="Remove from saved places" onClick={() => onRemoveBookmark(bookmark.path)}>×</button>
          </div>
        ))}
      </section>

      <section className="drive-section">
        <h2>This PC</h2>
        {error && <p className="tree-note warn">{error}</p>}
        {drives.map((drive) => {
          const open = expanded.has(drive.path);
          const active = location?.type === 'folder' && location.path === drive.path;
          return (
            <div key={drive.path}>
              <div className={active ? 'tree-row active' : 'tree-row'}>
                <button className="twist" onClick={() => toggle(drive.path)}>{open ? '▾' : '▸'}</button>
                <button className="tree-name" onClick={() => openDrive(drive)} title={drive.unc || drive.path}>
                  <span className={`drive-type ${drive.type}`}>{drive.type === 'network' ? 'NET' : drive.type === 'removable' ? 'USB' : 'LOC'}</span>
                  {drive.name}
                </button>
              </div>
              {open && <Tree folderPath={drive.path} depth={1} />}
            </div>
          );
        })}
      </section>

      <form className="network-form" onSubmit={addNetwork}>
        <label htmlFor="network-path">Open a folder or network path</label>
        <div className="network-row">
          <input
            id="network-path"
            value={networkPath}
            onChange={(event) => setNetworkPath(event.target.value)}
            placeholder="\\server\share\photos"
          />
          <button type="submit">Open</button>
        </div>
      </form>
    </aside>
  );
}

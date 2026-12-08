import { useEffect, useRef, useState } from 'react';
import { formatBytes } from './api.js';

function Icon({ d }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const ICONS = {
  up: 'M8 13V3M4 7l4-4 4 4',
  home: 'M2.5 7.2 8 2.8l5.5 4.4V13.2H10V9.2H6v4H2.5z',
  refresh: 'M13.2 6.2A5.2 5.2 0 1 0 13.4 9M13.4 3.2v3.2H10.2',
  editors: 'M2.5 4.5h11M2.5 8h8M2.5 11.5h10',
  catalog: 'M3 2.5h6.2L13 6.2V13.5H3zM9.2 2.7V6.2H13',
  compact: 'M3 4.5h10M4.2 8h7.6M5.2 11.5h5.6',
  backup: 'M8 2.5v7M5 7l3 3 3-3M3 13.5h10',
  cache: 'M3 4h10M3 8h10M3 12h10',
  missing: 'M5 4h6M6.4 4V2.8h3.2V4M4.6 4.6l.7 8h5.4l.7-8',
};

function Menu({ id, label, open, onOpen, onClose, children }) {
  return (
    <div className={open ? 'menu-host open' : 'menu-host'} onMouseEnter={() => open && onOpen(id)}>
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        className={open ? 'open' : ''}
        onClick={() => (open ? onClose() : onOpen(id))}
        onMouseEnter={() => open && onOpen(id)}
      >
        {label}
      </button>
      {open && (
        <div className="menudrop" role="menu" aria-label={label}>
          {children}
        </div>
      )}
    </div>
  );
}

function Item({ children, disabled, onClick, checked }) {
  return (
    <button type="button" role="menuitem" disabled={disabled} onClick={onClick}>
      <i>{checked ? '✓' : ''}</i>
      {children}
    </button>
  );
}

export default function CommandBar({
  canUp,
  canRefresh,
  home,
  atHome,
  canSetHome,
  canCopy,
  view,
  kind,
  sort,
  busy,
  onUp,
  onHome,
  onSetHome,
  onClearHome,
  onRefresh,
  onIndex,
  onFindKeywords,
  onEditors,
  onSelectAll,
  onCopyPath,
  onView,
  onKind,
  onSort,
  onCatalog,
  onCompact,
  onBackup,
  onChooseBackup,
  onUseDefaultBackup,
  backupCustom,
  onClearCache,
  onRemoveMissing,
  onShowFolder,
  onAbout,
  onGuide,
  onCheckUpdate,
  onLicense,
}) {
  const [open, setOpen] = useState(null);
  const barRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    function onPointer(event) {
      if (barRef.current && !barRef.current.contains(event.target)) setOpen(null);
    }
    function onKey(event) {
      if (event.key === 'Escape') setOpen(null);
    }
    window.addEventListener('mousedown', onPointer);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onPointer);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  function pick(action) {
    setOpen(null);
    action();
  }

  return (
    <div className="commandbar" ref={barRef}>
      <div className="menubar" role="menubar">
        <Menu id="file" label="File" open={open === 'file'} onOpen={setOpen} onClose={() => setOpen(null)}>
          <Item disabled={!home} onClick={() => pick(onHome)}>Go home</Item>
          <Item disabled={!canSetHome} checked={atHome} onClick={() => pick(onSetHome)}>Set current folder as home</Item>
          <Item disabled={!home} onClick={() => pick(onClearHome)}>Clear home</Item>
          <hr />
          <Item disabled={!canRefresh} onClick={() => pick(onRefresh)}>Refresh this folder</Item>
          <Item disabled={!canRefresh} onClick={() => pick(onIndex)}>Index subfolders</Item>
          <hr />
          <Item onClick={() => pick(onFindKeywords)}>Catalog Photos</Item>
          <hr />
          <Item onClick={() => pick(onEditors)}>Editors…</Item>
        </Menu>
        <Menu id="edit" label="Edit" open={open === 'edit'} onOpen={setOpen} onClose={() => setOpen(null)}>
          <Item onClick={() => pick(onSelectAll)}>Select all</Item>
          <Item disabled={!canCopy} onClick={() => pick(onCopyPath)}>Copy path</Item>
        </Menu>
        <Menu id="view" label="View" open={open === 'view'} onOpen={setOpen} onClose={() => setOpen(null)}>
          <Item checked={view === 'grid'} onClick={() => pick(() => onView('grid'))}>Grid</Item>
          <Item checked={view === 'list'} onClick={() => pick(() => onView('list'))}>Details</Item>
          <hr />
          <Item checked={kind === 'all'} onClick={() => pick(() => onKind('all'))}>All photos</Item>
          <Item checked={kind === 'raw'} onClick={() => pick(() => onKind('raw'))}>RAW only</Item>
          <Item checked={kind === 'standard'} onClick={() => pick(() => onKind('standard'))}>Standard only</Item>
          <hr />
          <Item checked={sort === 'name'} onClick={() => pick(() => onSort('name'))}>Sort by name</Item>
          <Item checked={sort === 'taken'} onClick={() => pick(() => onSort('taken'))}>Sort by date taken</Item>
          <Item checked={sort === 'modified'} onClick={() => pick(() => onSort('modified'))}>Sort by date modified</Item>
          <Item checked={sort === 'rating'} onClick={() => pick(() => onSort('rating'))}>Sort by rating</Item>
          <Item checked={sort === 'size'} onClick={() => pick(() => onSort('size'))}>Sort by size</Item>
          <Item checked={sort === 'type'} onClick={() => pick(() => onSort('type'))}>Sort by type</Item>
          <Item checked={sort === 'camera'} onClick={() => pick(() => onSort('camera'))}>Sort by camera</Item>
        </Menu>
        <Menu id="database" label="Database" open={open === 'database'} onOpen={setOpen} onClose={() => setOpen(null)}>
          <Item disabled={!!busy} onClick={() => pick(onCatalog)}>Catalog info…</Item>
          <Item disabled={!!busy} onClick={() => pick(onCompact)}>Compact database</Item>
          <Item disabled={!!busy} onClick={() => pick(onBackup)}>Back up catalog</Item>
          <Item disabled={!!busy} onClick={() => pick(onChooseBackup)}>Choose backup folder…</Item>
          <Item disabled={!!busy || !backupCustom} onClick={() => pick(onUseDefaultBackup)}>Use default backup folder</Item>
          <hr />
          <Item disabled={!!busy} onClick={() => pick(onClearCache)}>Clear thumbnail cache</Item>
          <Item disabled={!!busy} onClick={() => pick(onRemoveMissing)}>Remove missing photos</Item>
          <hr />
          <Item onClick={() => pick(onShowFolder)}>Show catalog folder</Item>
        </Menu>
        <Menu id="help" label="Help" open={open === 'help'} onOpen={setOpen} onClose={() => setOpen(null)}>
          <Item onClick={() => pick(onGuide)}>How to…</Item>
          <Item onClick={() => pick(onLicense)}>License…</Item>
          <Item onClick={() => pick(onCheckUpdate)}>Check for updates…</Item>
          <Item onClick={() => pick(onAbout)}>About Dragon Studios</Item>
        </Menu>
      </div>
      <div className="win-toolbar" role="toolbar" aria-label="Commands">
        <button type="button" className="cmd" disabled={!canUp} onClick={onUp} title="Up one folder">
          <Icon d={ICONS.up} />
          <span>Up</span>
        </button>
        <button type="button" className={atHome ? 'cmd on' : 'cmd'} disabled={!home} onClick={onHome} title={home ? `Home: ${home}` : 'Set a home folder from the File menu'}>
          <Icon d={ICONS.home} />
          <span>Home</span>
        </button>
        <button type="button" className="cmd" disabled={!canRefresh || busy === 'refresh'} onClick={onRefresh} title="Read this folder again">
          <Icon d={ICONS.refresh} />
          <span>Refresh</span>
        </button>
        <button type="button" className="cmd" onClick={onEditors} title="Choose the programs that open photos">
          <Icon d={ICONS.editors} />
          <span>Editors</span>
        </button>
        <i className="cmd-gap" />
        <button type="button" className="cmd" disabled={!!busy} onClick={onCatalog} title="Database size, photo counts, and cache">
          <Icon d={ICONS.catalog} />
          <span>Catalog</span>
        </button>
        <button type="button" className="cmd" disabled={!!busy} onClick={onCompact} title="Rewrite the database so it takes less space">
          <Icon d={ICONS.compact} />
          <span>Compact</span>
        </button>
        <button type="button" className="cmd" disabled={!!busy} onClick={onBackup} title="Save a copy of the catalog">
          <Icon d={ICONS.backup} />
          <span>Backup</span>
        </button>
        <button type="button" className="cmd" disabled={!!busy} onClick={onClearCache} title="Delete cached thumbnails and previews">
          <Icon d={ICONS.cache} />
          <span>Clear cache</span>
        </button>
        <button type="button" className="cmd" disabled={!!busy} onClick={onRemoveMissing} title="Drop catalog rows for files that are no longer on disk">
          <Icon d={ICONS.missing} />
          <span>Remove missing</span>
        </button>
      </div>
    </div>
  );
}

export function DatabaseDialog({ dialog, busy, update, onClose, onConfirm, onReveal, onCheckUpdate, onDownloadUpdate }) {
  if (!dialog) return null;
  if (dialog.kind === 'about') {
    const checking = update?.phase === 'checking' || update?.phase === 'downloading';
    return (
      <div className="modal-back">
        <div className="modal about" role="dialog" aria-labelledby="about-title">
          <img className="about-logo" src="/logo.png" alt="" />
          <div className="about-identity">
            <h2 id="about-title">Dragon Studios Photo Browser</h2>
            <p className="about-version">Version 1.0.0</p>
          </div>
          <p className="about-maker"><span>By</span> SchmitForge Digital</p>
          {(update?.message || update?.phase === 'downloading') && (
            <div className="about-status">
              {update?.message && <p>{update.message}</p>}
              {update?.phase === 'downloading' && <progress className="update-progress" max="100" value={update.progress || 0} />}
            </div>
          )}
          <div className="modal-actions">
            <button type="button" onClick={onClose} disabled={update?.phase === 'downloading'}>Close</button>
            <button type="button" onClick={onCheckUpdate} disabled={checking}>{checking ? 'Checking…' : 'Check for updates'}</button>
            {update?.updateAvailable && update?.release?.hasInstaller && update?.phase !== 'downloading' && (
              <button type="button" className="gold" onClick={onDownloadUpdate}>Download & install</button>
            )}
          </div>
        </div>
      </div>
    );
  }
  if (dialog.kind === 'info') {
    const stats = dialog.stats;
    return (
      <div className="modal-back">
        <div className="modal wide">
          <h2>Catalog</h2>
          <p>The database is on this PC. Photos stay in their original folders.</p>
          <div className="stat-grid">
            <span>Photos</span><strong>{stats.photos.toLocaleString()}</strong>
            <span>RAW</span><strong>{stats.raw.toLocaleString()}</strong>
            <span>Rated</span><strong>{stats.rated.toLocaleString()}</strong>
            <span>Missing</span><strong>{stats.missing.toLocaleString()}</strong>
            <span>Database</span><strong>{formatBytes(stats.databaseBytes)}</strong>
            <span>Thumbnail cache</span><strong>{formatBytes(stats.cacheBytes)}</strong>
            <span>Backups</span><strong>{stats.backupCount.toLocaleString()} · {formatBytes(stats.backupBytes)}</strong>
            <span>Backup folder</span><strong title={stats.backupFolder}>{stats.backupFolder}</strong>
            <span>File</span><strong title={stats.path}>{stats.path}</strong>
          </div>
          <div className="modal-actions">
            <button type="button" onClick={onClose}>Close</button>
            <button type="button" onClick={onReveal}>Show folder</button>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="modal-back">
      <form
        className="modal"
        onSubmit={(event) => {
          event.preventDefault();
          onConfirm();
        }}
      >
        <h2>{dialog.title}</h2>
        <p>{dialog.body}</p>
        <div className="modal-actions">
          <button type="button" onClick={onClose} disabled={!!busy}>Cancel</button>
          <button className="gold" type="submit" disabled={!!busy}>{busy ? 'Working…' : dialog.confirm}</button>
        </div>
      </form>
    </div>
  );
}

export function LicenseDialog({ license, licenseKey, error, busy, onKey, onActivate, onCopy, onClose }) {
  if (!license) return null;
  const licensed = license.state === 'licensed';
  const expired = license.state === 'expired';
  const title = licensed ? 'Licensed' : (expired ? 'Trial ended' : 'Trial');
  const detail = licensed
    ? `${license.licensee ? `Licensed to ${license.licensee}. ` : ''}This license does not expire.`
    : (expired
      ? 'The 30-day trial has ended. Enter a license key to continue.'
      : `${license.daysLeft} ${license.daysLeft === 1 ? 'day' : 'days'} left in the trial. A license does not expire.`);
  return (
    <div className="modal-back">
      <div className="modal about license" role="dialog" aria-labelledby="license-title">
        <img className="about-logo" src="/logo.png" alt="" />
        <div className="about-identity">
          <h2 id="license-title">{title}</h2>
          <p className="about-version">{licensed ? 'Perpetual' : '30-day trial'}</p>
        </div>
        <p className="about-maker"><span>By</span> SchmitForge Digital</p>
        <div className="license-body">
          <p>{detail}</p>
          <p className="license-id">{license.licenseId}</p>
          <button type="button" onClick={onCopy}>Copy license id</button>
          {!licensed && (
            <textarea
              className="license-key"
              value={licenseKey}
              placeholder="License key"
              spellCheck={false}
              onChange={(event) => onKey(event.target.value)}
            />
          )}
          {error && <p className="license-error">{error}</p>}
        </div>
        <div className="modal-actions">
          {!expired && <button type="button" onClick={onClose}>Close</button>}
          {!licensed && <button type="button" className="gold" disabled={busy || !licenseKey.trim()} onClick={onActivate}>{busy ? 'Checking…' : 'Activate'}</button>}
        </div>
      </div>
    </div>
  );
}

export function UpdateDialog({
  info,
  checkOnStart,
  onToggleCheck,
  onCheck,
  onDownload,
  onCancelDownload,
  onInstall,
  onOpenRelease,
  onClose,
}) {
  const release = info?.release;
  const downloading = info?.phase === 'downloading';
  const ready = info?.phase === 'ready';
  const size = release?.installerSize
    ? ` (${(release.installerSize / (1024 * 1024)).toFixed(1)} MB)`
    : '';
  const title = downloading
    ? 'Downloading update'
    : (info?.updateAvailable ? 'Update available' : 'Check for updates');
  const versionText = info?.updateAvailable && release?.version
    ? `Version ${release.version}`
    : (info?.current ? `Version ${info.current}` : null);
  return (
    <div className="modal-back">
      <div className="modal about update" role="dialog" aria-labelledby="update-title">
        <img className="about-logo" src="/logo.png" alt="" />
        <div className="about-identity">
          <h2 id="update-title">{title}</h2>
          {versionText && <p className="about-version">{versionText}</p>}
        </div>
        <p className="about-maker"><span>By</span> SchmitForge Digital</p>
        <div className="update-body">
          <p>{info?.message || 'Checking GitHub Releases…'}</p>
          {info?.updateAvailable && (
            <p>
              {`Download and install ${release?.version || 'the update'}${size}? The app verifies the download, opens the Windows setup, and closes. Your catalog stays on this PC.`}
            </p>
          )}
          {release?.notes && <pre className="update-notes">{release.notes}</pre>}
          {downloading && <progress className="update-progress" max="100" value={info.progress || 0} />}
        </div>
        <label className="check-row">
          <input type="checkbox" checked={checkOnStart} onChange={(event) => onToggleCheck(event.target.checked)} />
          Check for updates automatically on startup
        </label>
        <div className="modal-actions">
          <button type="button" onClick={onClose} disabled={downloading}>Close</button>
          {downloading && <button type="button" onClick={onCancelDownload}>Cancel</button>}
          {!downloading && <button type="button" onClick={onCheck}>Check again</button>}
          {info?.updateAvailable && release?.hasInstaller && !ready && !downloading && (
            <button type="button" className="gold" onClick={onDownload}>Download & install</button>
          )}
          {ready && <button type="button" className="gold" onClick={onInstall}>Install and close</button>}
          {info?.updateAvailable && !release?.hasInstaller && (
            <button type="button" className="gold" onClick={onOpenRelease}>Open the release page</button>
          )}
        </div>
      </div>
    </div>
  );
}

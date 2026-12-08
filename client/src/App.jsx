import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, crumbs, parentPath } from './api.js';
import CommandBar, { DatabaseDialog, LicenseDialog, UpdateDialog } from './CommandBar.jsx';
import FolderPane from './FolderPane.jsx';
import Inspector from './Inspector.jsx';
import { ContextMenu, FolderMenu, ManageEditors, NameEditorDialog } from './Menus.jsx';
import PhotoPane from './PhotoPane.jsx';
import Viewer from './Viewer.jsx';

function readStored(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function typingTarget(target) {
  const tag = target?.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable;
}

function storedHome() {
  const value = readStored('ds.home', '');
  return typeof value === 'string' ? value : '';
}

export default function App() {
  const [home, setHome] = useState(storedHome);
  const [library, setLibrary] = useState('');
  const [backupDir, setBackupDir] = useState('');
  const [backupCustom, setBackupCustom] = useState(false);
  const [askLibrary, setAskLibrary] = useState(false);
  const [scanDone, setScanDone] = useState(null);
  const [location, setLocation] = useState(() => {
    const savedHome = storedHome();
    if (savedHome) return { type: 'folder', path: savedHome, title: savedHome };
    return readStored('ds.location', null);
  });
  const [assets, setAssets] = useState([]);
  const [subfolders, setSubfolders] = useState([]);
  const [truncated, setTruncated] = useState(false);
  const [bookmarks, setBookmarks] = useState([]);
  const [editors, setEditors] = useState([]);
  const [editorId, setEditorId] = useState(null);
  const [status, setStatus] = useState(null);
  const [toast, setToast] = useState('');
  const [selected, setSelected] = useState(() => new Set());
  const [focusId, setFocusId] = useState(null);
  const [anchor, setAnchor] = useState(null);
  const [viewerId, setViewerId] = useState(null);
  const [menu, setMenu] = useState(null);
  const [naming, setNaming] = useState(null);
  const [manage, setManage] = useState(false);
  const [picking, setPicking] = useState('');
  const [confirmDeep, setConfirmDeep] = useState(false);
  const [dbBusy, setDbBusy] = useState('');
  const [dbDialog, setDbDialog] = useState(null);
  const [pathDraft, setPathDraft] = useState(location?.type === 'folder' ? location.path : '');
  const [pathFocused, setPathFocused] = useState(false);
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState(() => readStored('ds.sort', 'name'));
  const [dir, setDir] = useState(() => readStored('ds.dir', 'asc'));
  const [kind, setKind] = useState('all');
  const [rating, setRating] = useState(0);
  const [view, setView] = useState(() => readStored('ds.view', 'grid'));
  const [cell, setCell] = useState(() => readStored('ds.cell', 180));
  const [scanNonce, setScanNonce] = useState(0);
  const [checkOnStart, setCheckOnStart] = useState(true);
  const [updateInfo, setUpdateInfo] = useState(null);
  const [updateOpen, setUpdateOpen] = useState(false);
  const [license, setLicense] = useState(null);
  const [licenseOpen, setLicenseOpen] = useState(false);
  const [licenseKey, setLicenseKey] = useState('');
  const [licenseError, setLicenseError] = useState('');
  const [licenseBusy, setLicenseBusy] = useState(false);

  const reqRef = useRef(0);
  const loadRef = useRef(null);
  const modeRef = useRef({ recursive: false, force: false, purpose: '' });
  const flashTimer = useRef(0);
  const paneRef = useRef(null);
  const askLibraryRef = useRef(false);
  const updateNoticePending = useRef(false);

  const flash = useCallback((message) => {
    setToast(message);
    clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setToast(''), 4200);
  }, []);

  const loadAssets = useCallback(async () => {
    if (!location) {
      setAssets([]);
      setSubfolders([]);
      setTruncated(false);
      return;
    }
    const req = ++reqRef.current;
    const params = {
      sort,
      dir,
      q: query,
      kind: kind === 'all' ? '' : kind,
      rating: rating || '',
    };
    if (query) {
      // A search looks through every indexed photo, including keywords.
    } else if (location.type === 'folder') params.folder = location.path;
    else if (location.catalog === 'rated') params.catalog = 'rated';
    else if (location.catalog === 'needs-keywords') params.catalog = 'needs-keywords';
    else if (location.label) params.label = location.label;
    try {
      const folderRequest = location.type === 'folder'
        ? api.folders(location.path).catch(() => ({ folders: [] }))
        : Promise.resolve({ folders: [] });
      const [data, listed] = await Promise.all([api.assets(params), folderRequest]);
      if (req !== reqRef.current) return;
      setAssets(data.assets);
      setSubfolders(listed.folders || []);
      setTruncated(data.truncated);
    } catch (error) {
      if (req === reqRef.current) flash(error.message);
    }
  }, [dir, flash, kind, location, query, rating, sort]);

  useEffect(() => { localStorage.setItem('ds.location', JSON.stringify(location)); }, [location]);
  useEffect(() => { localStorage.setItem('ds.sort', JSON.stringify(sort)); }, [sort]);
  useEffect(() => { localStorage.setItem('ds.dir', JSON.stringify(dir)); }, [dir]);
  useEffect(() => { localStorage.setItem('ds.view', JSON.stringify(view)); }, [view]);
  useEffect(() => { localStorage.setItem('ds.cell', JSON.stringify(cell)); }, [cell]);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(queryInput.trim()), 200);
    return () => clearTimeout(timer);
  }, [queryInput]);
  useEffect(() => {
    if (!pathFocused && location?.type === 'folder') setPathDraft(location.path);
  }, [location, pathFocused]);

  useEffect(() => {
    api.bookmarks().then((data) => setBookmarks(data.bookmarks || [])).catch(() => {});
    api.editors().then((data) => {
      setEditors(data.editors || []);
      setEditorId(data.lastEditorId || data.editors?.[0]?.id || null);
    }).catch(() => {});
    api.status().then(setStatus).catch(() => {});
  }, []);

  loadRef.current = loadAssets;
  useEffect(() => { loadAssets(); }, [loadAssets]);

  const folderPath = location?.type === 'folder' ? location.path : '';
  useEffect(() => {
    let stop = false;
    let timer;
    const mode = modeRef.current;
    modeRef.current = { recursive: false, force: false };
    let awaitingKeywordScan = mode.purpose === 'keywords' && mode.recursive;
    async function loop() {
      if (stop) return;
      try {
        const next = await api.status();
        if (stop) return;
        setStatus(next);
        await loadRef.current();
        const busy = next.job?.status === 'running' || (next.queue || 0) > 0;
        const finished = awaitingKeywordScan
          && !busy
          && next.job?.status === 'done'
          && next.job?.purpose === 'keywords'
          && next.job?.recursive
          && next.job?.path === folderPath;
        if (finished) {
          awaitingKeywordScan = false;
          setScanDone({
            seen: next.job.seen || 0,
            folders: next.job.folders || 0,
            needs: next.needsKeywords || 0,
          });
        }
        if (busy) timer = setTimeout(loop, 700);
      } catch {
        if (!stop) timer = setTimeout(loop, 1200);
      }
    }
    if (folderPath) {
      api.scan(folderPath, mode.recursive, mode.force, mode.purpose || '')
        .catch((error) => { if (!stop) flash(error.message); })
        .finally(() => { if (!stop) loop(); });
    }
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [flash, folderPath, scanNonce]);

  useEffect(() => {
    setSelected(new Set());
    setFocusId(null);
    setAnchor(null);
    setViewerId(null);
    setMenu(null);
  }, [location?.type, location?.path, location?.catalog, location?.label]);

  const entries = useMemo(() => {
    const items = [];
    if (location?.type === 'folder') {
      const parent = parentPath(location.path);
      if (parent) items.push({ type: 'folder', id: `folder:${parent}`, name: '..', path: parent, up: true });
      const needle = query.toLowerCase();
      for (const folder of subfolders) {
        if (needle && !folder.name.toLowerCase().includes(needle)) continue;
        items.push({ type: 'folder', id: `folder:${folder.path}`, name: folder.name, path: folder.path });
      }
    }
    for (const asset of assets) items.push({ type: 'photo', id: asset.id, name: asset.name, path: asset.path, asset });
    return items;
  }, [assets, location, query, subfolders]);
  const focusedEntry = entries.find((entry) => entry.id === focusId) || null;
  const focused = focusedEntry?.type === 'photo' ? focusedEntry.asset : null;
  const focusedFolder = focusedEntry?.type === 'folder' ? focusedEntry : null;
  const viewerAsset = assets.find((asset) => asset.id === viewerId) || null;
  const viewerIndex = viewerAsset ? assets.findIndex((asset) => asset.id === viewerAsset.id) : -1;
  const savedHere = !!(location?.type === 'folder' && bookmarks.some((bookmark) => bookmark.path === location.path));
  const hotkeys = !viewerAsset && !menu && !naming && !manage && !picking && !dbDialog && !askLibrary && !scanDone && !updateOpen && !licenseOpen;

  function openFolder(folder) {
    const cleaned = String(folder || '').trim().replace(/^["']|["']$/g, '');
    if (!cleaned) return;
    setConfirmDeep(false);
    modeRef.current = { recursive: false, force: false, purpose: 'keywords' };
    setLocation({ type: 'folder', path: cleaned, title: cleaned });
    setPathDraft(cleaned);
    if (cleaned.startsWith('\\\\')) {
      const parts = cleaned.split('\\').filter(Boolean);
      api.saveBookmark(cleaned, parts.at(-1) || cleaned)
        .then((data) => setBookmarks(data.bookmarks || []))
        .catch((error) => flash(error.message));
    }
  }

  function openCatalog(next) {
    setLocation({ type: 'catalog', ...next });
  }

  function rememberHome(next) {
    const value = next || '';
    setHome(value);
    try {
      localStorage.setItem('ds.home', JSON.stringify(value));
    } catch {
      // The catalog still keeps the home folder if the window cannot store it.
    }
  }

  const openFolderRef = useRef(openFolder);
  openFolderRef.current = openFolder;
  useEffect(() => {
    let stop = false;
    api.settings().then((data) => {
      if (stop) return;
      const next = data.home || '';
      rememberHome(next);
      setLibrary(data.library || '');
      setBackupDir(data.backupDir || '');
      setBackupCustom(!!data.backupCustom);
      const prompt = data.libraryPrompt !== 'never' && data.libraryPrompt !== 'ok';
      askLibraryRef.current = prompt;
      setAskLibrary(prompt);
      setCheckOnStart(data.checkForUpdates !== false);
      if (next) openFolderRef.current(next);
      api.license().then((result) => {
        if (stop) return;
        setLicense(result);
        if (result.state === 'expired') setLicenseOpen(true);
      }).catch(() => {});
      if (data.checkForUpdates !== false) {
        window.setTimeout(() => {
          if (stop) return;
          api.checkUpdate().then((result) => {
            if (stop) return;
            setUpdateInfo(result);
            if (result.updateAvailable) {
              if (askLibraryRef.current) updateNoticePending.current = true;
              else setUpdateOpen(true);
            }
          }).catch(() => {});
        }, 4000);
      }
    }).catch(() => {});
    return () => { stop = true; };
  }, []);

  useEffect(() => {
    askLibraryRef.current = askLibrary;
    if (!askLibrary && updateNoticePending.current) {
      updateNoticePending.current = false;
      setUpdateOpen(true);
    }
  }, [askLibrary]);

  async function setCurrentAsHome() {
    if (location?.type !== 'folder') return;
    try {
      const data = await api.saveHome(location.path);
      rememberHome(data.home);
      if (data.home !== location.path) openFolder(data.home);
      flash('This folder opens when the app starts');
    } catch (error) {
      flash(error.message);
    }
  }

  function beginKeywordScan(folder) {
    modeRef.current = { recursive: true, force: false, purpose: 'keywords' };
    if (location?.type === 'folder' && location.path === folder) setScanNonce((value) => value + 1);
    else {
      setLocation({ type: 'folder', path: folder, title: folder });
      setPathDraft(folder);
    }
  }

  async function chooseLibraryFolder() {
    setPicking('folder');
    try {
      const picked = await api.pickFolder();
      if (picked.cancelled || !picked.path) return;
      const data = await api.saveLibrary(picked.path);
      setLibrary(data.library);
      beginKeywordScan(data.library);
    } catch (error) {
      flash(error.message);
    } finally {
      setPicking('');
    }
  }

  async function answerLibraryPrompt(value) {
    try {
      await api.saveLibraryPrompt(value);
      setAskLibrary(false);
      if (value === 'ok') {
        if (library) beginKeywordScan(library);
        else await chooseLibraryFolder();
      }
    } catch (error) {
      flash(error.message);
    }
  }

  async function chooseBackupFolder() {
    setPicking('backup');
    try {
      const picked = await api.pickFolder('backup');
      if (picked.cancelled || !picked.path) return;
      const data = await api.saveBackupDir(picked.path);
      setBackupDir(data.backupDir);
      setBackupCustom(true);
      flash(`Backups will be saved to ${data.backupDir}`);
    } catch (error) {
      flash(error.message);
    } finally {
      setPicking('');
    }
  }

  async function useDefaultBackupFolder() {
    try {
      const data = await api.clearBackupDir();
      setBackupDir(data.backupDir);
      setBackupCustom(false);
      flash('Backups will be saved in the catalog folder');
    } catch (error) {
      flash(error.message);
    }
  }

  function startKeywordProcess() {
    if (library) beginKeywordScan(library);
    else chooseLibraryFolder();
  }

  function cancelKeywordScan() {
    api.cancelScan()
      .then(() => flash('Keyword scan canceled'))
      .catch((error) => flash(error.message));
  }

  async function clearHomeFolder() {
    try {
      await api.clearHome();
      rememberHome('');
      flash('Home folder cleared. The app will reopen the last folder.');
    } catch (error) {
      flash(error.message);
    }
  }

  async function toggleBookmark() {
    if (location?.type !== 'folder') return;
    try {
      const data = savedHere
        ? await api.deleteBookmark(location.path)
        : await api.saveBookmark(location.path, location.path.split('\\').filter(Boolean).at(-1) || location.path);
      setBookmarks(data.bookmarks || []);
    } catch (error) {
      flash(error.message);
    }
  }

  function selectEntry(entry, index, event) {
    if (event?.shiftKey && anchor != null) {
      const start = Math.min(anchor, index);
      const end = Math.max(anchor, index);
      const next = new Set(event.ctrlKey || event.metaKey ? selected : []);
      for (let i = start; i <= end; i += 1) next.add(entries[i].id);
      setSelected(next);
      setFocusId(entry.id);
      return;
    }
    if (event?.ctrlKey || event?.metaKey) {
      const next = new Set(selected);
      if (next.has(entry.id)) next.delete(entry.id);
      else next.add(entry.id);
      setSelected(next);
      setFocusId(entry.id);
      setAnchor(index);
      return;
    }
    setSelected(new Set([entry.id]));
    setFocusId(entry.id);
    setAnchor(index);
  }

  function editIds() {
    const photos = [...selected].filter((id) => typeof id === 'number');
    if (focused && photos.includes(focused.id)) return photos;
    return focused ? [focused.id] : [];
  }

  function replaceAssets(nextAssets) {
    const byId = new Map(nextAssets.map((asset) => [asset.id, asset]));
    setAssets((current) => current.flatMap((asset) => {
      const updated = byId.get(asset.id);
      if (!updated) return [asset];
      const merged = { ...asset, ...updated };
      if (rating && merged.rating < rating) return [];
      if (location?.catalog === 'rated' && merged.rating <= 0) return [];
      if (location?.label && merged.colorLabel !== location.label) return [];
      return [merged];
    }));
  }

  async function patch(ids, body) {
    if (!ids.length) return;
    try {
      const data = await api.patchAssets(ids, body);
      replaceAssets(data.assets || []);
    } catch (error) {
      flash(error.message);
    }
  }

  async function openInEditor(id, asset) {
    const target = asset || focused;
    if (!target || !id) {
      flash('Choose an editor first.');
      return;
    }
    try {
      const result = await api.openIn(target.id, id);
      flash(`Opened in ${result.editor}`);
      const data = await api.editors();
      setEditors(data.editors || []);
      setEditorId(data.lastEditorId || id);
      setMenu(null);
    } catch (error) {
      flash(error.message);
    }
  }

  async function chooseEditor(asset) {
    setMenu(null);
    setPicking('editor');
    try {
      const picked = await api.pickEditor();
      if (!picked.cancelled && picked.exePath) {
        setNaming({
          exePath: picked.exePath,
          name: picked.suggestedName || '',
          args: '"{file}"',
          assetId: asset?.id || null,
        });
      }
    } catch (error) {
      flash(error.message);
    } finally {
      setPicking('');
    }
  }

  async function saveNamed(openAfter) {
    try {
      const saved = await api.saveEditor({ name: naming.name, exePath: naming.exePath, args: naming.args });
      setEditors(saved.editors || []);
      setEditorId(saved.id);
      const asset = assets.find((item) => item.id === naming.assetId) || focused;
      setNaming(null);
      if (openAfter && asset) await openInEditor(saved.id, asset);
      else {
        flash(`${saved.name || naming.name} added to the editor list`);
        setManage(true);
      }
    } catch (error) {
      flash(error.message);
    }
  }

  function changeSort(column) {
    if (sort === column) setDir((current) => (current === 'asc' ? 'desc' : 'asc'));
    else {
      setSort(column);
      setDir(['taken', 'modified', 'rating', 'size'].includes(column) ? 'desc' : 'asc');
    }
  }

  useEffect(() => {
    function onKey(event) {
      if (typingTarget(event.target)) return;
      if (viewerAsset || menu || naming || manage || picking || dbDialog || askLibrary || scanDone) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
        event.preventDefault();
        setSelected(new Set(entries.map((entry) => entry.id)));
        return;
      }
      if (event.key === 'Backspace' && location?.type === 'folder') {
        const parent = parentPath(location.path);
        if (parent) {
          event.preventDefault();
          openFolder(parent);
        }
        return;
      }
      if (/^[0-5]$/.test(event.key) && editIds().length) {
        event.preventDefault();
        patch(editIds(), { rating: Number(event.key) });
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const rawCount = assets.filter((asset) => asset.raw).length;
  let statusLine = toast;
  if (!statusLine && status?.job?.status === 'running') {
    const seen = status.job.seen.toLocaleString();
    statusLine = status.job.phase === 'tagging'
      ? `Adding keywords from the photo… ${(status.job.tagged || 0).toLocaleString()} of ${(status.job.tagTotal || 0).toLocaleString()}`
      : status.job.purpose === 'keywords'
      ? (status.job.recursive
        ? `Finding photos that need keywords… ${seen} photos in ${status.job.folders} folders`
        : `Checking this folder for photos that need keywords… ${seen} photos`)
      : status.job.recursive
        ? `Indexing subfolders… ${seen} photos in ${status.job.folders} folders`
        : `Indexing this folder… ${seen} photos`;
  } else if (!statusLine && status?.queue > 0) {
    const pending = status.needsKeywords ? ` · ${status.needsKeywords.toLocaleString()} have no keywords` : '';
    statusLine = `Reading metadata and thumbnails… ${status.queue.toLocaleString()} left${pending}`;
  } else if (!statusLine && status?.job?.status === 'error' && status.job.path === folderPath) {
    statusLine = status.job.error;
  } else if (!statusLine) {
    const folderCount = entries.filter((entry) => entry.type === 'folder' && !entry.up).length;
    statusLine = query
      ? `${assets.length.toLocaleString()} photo${assets.length === 1 ? '' : 's'} match “${query}” in the catalog`
      : `${folderCount ? `${folderCount.toLocaleString()} folders · ` : ''}${assets.length.toLocaleString()} photos${rawCount ? ` · ${rawCount.toLocaleString()} RAW` : ''}${truncated ? ' · showing the first 20,000' : ''} · ${(status?.catalogCount || 0).toLocaleString()} in the catalog`;
  }

  const empty = !location
    ? 'Choose a folder on this PC, or open a network path such as \\\\server\\share\\photos.'
    : status?.job?.status === 'running'
      ? 'Looking through this folder…'
      : location?.catalog === 'needs-keywords'
        ? 'No indexed photo is missing keywords.'
        : query || kind !== 'all' || rating
          ? 'Nothing in this view matches the current filters.'
          : 'This folder is empty.';

  const cacheEpoch = status?.cacheEpoch || 0;
  const copyTarget = focused?.path || focusedFolder?.path || (location?.type === 'folder' ? location.path : '');

  function askDatabase(action) {
    const prompts = {
      compact: {
        title: 'Compact database',
        body: 'Rewrite the catalog file so it uses less disk space. Photos, ratings, and captions stay as they are. This can take a moment.',
        confirm: 'Compact',
      },
      backup: {
        title: 'Back up catalog',
        body: `Save a copy of the catalog to ${backupDir || 'the catalog folder'}. The copy includes ratings, captions, keywords, and editor settings.`,
        confirm: 'Back up',
      },
      clear: {
        title: 'Clear thumbnail cache',
        body: 'Delete cached thumbnails and previews. They are created again as you browse. Ratings, captions, and the photo files stay.',
        confirm: 'Clear cache',
      },
      missing: {
        title: 'Remove missing photos',
        body: 'Remove catalog rows for files that are no longer on disk. The photo files are already gone. Ratings stored for those files go with them.',
        confirm: 'Remove missing',
      },
    };
    setDbDialog({ kind: 'confirm', action, ...prompts[action] });
  }

  async function showCatalogInfo() {
    try {
      setDbDialog({ kind: 'info', stats: await api.catalogInfo() });
    } catch (error) {
      flash(error.message);
    }
  }

  async function runDatabase() {
    const action = dbDialog?.action;
    if (!action) return;
    const calls = {
      compact: () => api.compactCatalog(),
      backup: () => api.backupCatalog(),
      clear: () => api.clearCache(),
      missing: () => api.removeMissing(),
    };
    setDbBusy(action);
    try {
      const result = await calls[action]();
      flash(result.message);
      const next = await api.status();
      setStatus(next);
      await loadAssets();
      if (action === 'compact' || action === 'backup') setDbDialog({ kind: 'info', stats: await api.catalogInfo() });
      else setDbDialog(null);
    } catch (error) {
      flash(error.message);
      setDbBusy('');
    } finally {
      setDbBusy('');
    }
  }

  async function runUpdateCheck(openDialog = true) {
    if (openDialog) setUpdateOpen(true);
    setUpdateInfo((current) => ({ ...(current || {}), phase: 'checking', message: 'Checking GitHub Releases…', updateAvailable: false }));
    try {
      setUpdateInfo(await api.checkUpdate());
    } catch (error) {
      setUpdateInfo({ phase: 'error', message: error.message, updateAvailable: false });
    }
  }

  async function downloadUpdate() {
    const timer = window.setInterval(() => {
      api.updateStatus().then(setUpdateInfo).catch(() => {});
    }, 400);
    try {
      const result = await api.downloadUpdate();
      setUpdateInfo(result);
      if (result.phase === 'ready') {
        await api.installUpdate();
        window.close();
      }
    } catch (error) {
      const status = await api.updateStatus().catch(() => null);
      setUpdateInfo(status || { phase: 'error', message: error.message, updateAvailable: true });
    } finally {
      window.clearInterval(timer);
    }
  }

  async function installUpdate() {
    try {
      await api.installUpdate();
      window.close();
    } catch (error) {
      flash(error.message);
    }
  }

  return (
    <div className="app">
      <div className="chrome">
      <CommandBar
        canUp={location?.type === 'folder' && !!parentPath(location.path)}
        canRefresh={location?.type === 'folder'}
        home={home}
        atHome={!!(home && location?.type === 'folder' && location.path === home)}
        canSetHome={location?.type === 'folder'}
        canCopy={!!copyTarget}
        view={view}
        kind={kind}
        sort={sort}
        busy={dbBusy}
        onUp={() => {
          const parent = location?.type === 'folder' ? parentPath(location.path) : null;
          if (parent) openFolder(parent);
        }}
        onHome={() => { if (home) openFolder(home); }}
        onSetHome={setCurrentAsHome}
        onClearHome={clearHomeFolder}
        onRefresh={() => { modeRef.current = { recursive: false, force: true }; setScanNonce((value) => value + 1); }}
        onIndex={() => setConfirmDeep(true)}
        onFindKeywords={startKeywordProcess}
        onEditors={() => setManage(true)}
        onSelectAll={() => setSelected(new Set(entries.map((entry) => entry.id)))}
        onCopyPath={() => navigator.clipboard.writeText(copyTarget).then(() => flash('Copied the path')).catch(() => flash('Could not copy the path'))}
        onView={setView}
        onKind={setKind}
        onSort={changeSort}
        onCatalog={showCatalogInfo}
        onCompact={() => askDatabase('compact')}
        onBackup={() => askDatabase('backup')}
        onChooseBackup={chooseBackupFolder}
        onUseDefaultBackup={useDefaultBackupFolder}
        backupCustom={backupCustom}
        onClearCache={() => askDatabase('clear')}
        onRemoveMissing={() => askDatabase('missing')}
        onShowFolder={() => api.revealCatalog().catch((error) => flash(error.message))}
        onAbout={() => setDbDialog({ kind: 'about' })}
        onCheckUpdate={() => { setDbDialog({ kind: 'about' }); runUpdateCheck(false); }}
        onGuide={() => api.openGuide().catch((error) => flash(error.message))}
        onLicense={() => { setLicenseError(''); setLicenseOpen(true); }}
      />
      {license?.state === 'trial' && !licenseOpen && (
        <div className="update-bar trial-bar">
          <span>{`${license.daysLeft} ${license.daysLeft === 1 ? 'day' : 'days'} left in your trial.`}</span>
          <button type="button" onClick={() => { setLicenseError(''); setLicenseOpen(true); }}>Enter license</button>
        </div>
      )}
      {updateInfo?.updateAvailable && !updateOpen && (
        <div className="update-bar">
          <span>{`A newer version is available — ${updateInfo.release?.version || 'update'}. You have ${updateInfo.current || '1.0.0'}.`}</span>
          <button type="button" onClick={() => setUpdateOpen(true)}>Download & install</button>
        </div>
      )}
      <header className="topbar">
        <div className="brand">
          <img className="brand-logo" src="/logo.png" alt="" />
          <div>
            <strong>Dragon Studios</strong>
            <em>Photo Browser</em>
          </div>
        </div>
        <form className="path-form" onSubmit={(event) => { event.preventDefault(); openFolder(pathDraft); }}>
          <input
            value={pathDraft}
            aria-label="Folder path"
            placeholder="Folder or \\server\share"
            onFocus={() => setPathFocused(true)}
            onBlur={() => setPathFocused(false)}
            onChange={(event) => setPathDraft(event.target.value)}
          />
          <button type="button" className={savedHere ? 'icon-btn on' : 'icon-btn'} title={savedHere ? 'Remove saved place' : 'Save this place'} onClick={toggleBookmark} disabled={location?.type !== 'folder'}>★</button>
        </form>
        <input className="search" value={queryInput} onChange={(event) => setQueryInput(event.target.value)} placeholder="Search keywords, name, camera, caption" aria-label="Search keywords, name, camera, caption" />
      </header>
      </div>

      <div className="workspace">
        <FolderPane
          location={location}
          bookmarks={bookmarks}
          onOpenFolder={openFolder}
          onOpenCatalog={openCatalog}
          onBookmark={(folder) => {
            const parts = folder.split('\\').filter(Boolean);
            api.saveBookmark(folder, parts.at(-1) || folder).then((data) => setBookmarks(data.bookmarks || [])).catch((error) => flash(error.message));
          }}
          onRemoveBookmark={(folder) => api.deleteBookmark(folder).then((data) => setBookmarks(data.bookmarks || [])).catch((error) => flash(error.message))}
          needsKeywords={status?.needsKeywords || 0}
        />

        <main className="browser">
          <div className="toolbar">
            <div className="crumbs">
              <button
                type="button"
                onClick={() => {
                  const parent = location?.type === 'folder' ? parentPath(location.path) : null;
                  if (parent) openFolder(parent);
                }}
                disabled={location?.type !== 'folder' || !parentPath(location?.path)}
                title="Up one folder"
                className="up-btn"
              >Up</button>
              {location?.type === 'folder'
                ? crumbs(location.path).map((crumb, index, all) => (
                  <span key={crumb.path}>
                    {index > 0 && <i>/</i>}
                    <button type="button" onClick={() => openFolder(crumb.path)} className={index === all.length - 1 ? 'current' : ''}>{crumb.name}</button>
                  </span>
                ))
                : <strong>{location?.title || 'No folder open'}</strong>}
            </div>
            <div className="tools">
              <div className="segment">
                {['all', 'raw', 'standard'].map((value) => (
                  <button key={value} className={kind === value ? 'on' : ''} onClick={() => setKind(value)}>
                    {value === 'all' ? 'All' : value === 'raw' ? 'RAW' : 'Standard'}
                  </button>
                ))}
              </div>
              <select value={rating} onChange={(event) => setRating(Number(event.target.value))} aria-label="Minimum rating">
                <option value={0}>Any rating</option>
                {[1, 2, 3, 4, 5].map((star) => <option key={star} value={star}>{star} star{star > 1 ? 's' : ''} & up</option>)}
              </select>
              <select value={sort} onChange={(event) => changeSort(event.target.value)} aria-label="Sort">
                <option value="name">Name</option>
                <option value="taken">Date taken</option>
                <option value="modified">Date modified</option>
                <option value="rating">Rating</option>
                <option value="size">Size</option>
                <option value="type">Type</option>
                <option value="camera">Camera</option>
              </select>
              <button onClick={() => setDir((current) => (current === 'asc' ? 'desc' : 'asc'))} title="Reverse sort">{dir === 'asc' ? 'Asc' : 'Desc'}</button>
              <div className="segment">
                <button className={view === 'grid' ? 'on' : ''} onClick={() => setView('grid')}>Grid</button>
                <button className={view === 'list' ? 'on' : ''} onClick={() => setView('list')}>Details</button>
              </div>
              {view === 'grid' && <input className="sizer" type="range" min="140" max="320" value={cell} onChange={(event) => setCell(Number(event.target.value))} aria-label="Thumbnail size" />}
              <button onClick={() => { modeRef.current = { recursive: false, force: true }; setScanNonce((value) => value + 1); }} disabled={location?.type !== 'folder'}>Refresh</button>
              <button onClick={() => setConfirmDeep(true)} disabled={location?.type !== 'folder'}>Index subfolders</button>
              <button onClick={() => setManage(true)}>Editors</button>
              {(status?.job?.status === 'running' || status?.queue > 0) && <button onClick={cancelKeywordScan}>Cancel</button>}
            </div>
          </div>
          {confirmDeep && (
            <div className="confirm">
              <p>Index every subfolder of this location? Photos stay where they are. Thumbnails and metadata are cached in the catalog, which is what makes a network folder fast the next time.</p>
              <button onClick={() => setConfirmDeep(false)}>Not now</button>
              <button className="gold" onClick={() => { setConfirmDeep(false); modeRef.current = { recursive: true, force: false }; setScanNonce((value) => value + 1); }}>Index subfolders</button>
            </div>
          )}
          {status?.job?.purpose === 'keywords' && status.job.recursive && (status.job.status === 'running' || status?.queue > 0) && (
            <div className="confirm">
              <p>Looking through every subfolder for photos that need keywords. This can be canceled.</p>
              <button type="button" onClick={cancelKeywordScan}>Cancel</button>
            </div>
          )}
          <PhotoPane
            ref={paneRef}
            entries={entries}
            view={view}
            cell={cell}
            selected={selected}
            focusId={focusId}
            sort={sort}
            dir={dir}
            hotkeys={hotkeys}
            empty={empty}
            cacheEpoch={cacheEpoch}
            onSelect={selectEntry}
            onOpen={(entry) => {
              if (entry.type === 'folder') openFolder(entry.path);
              else {
                setFocusId(entry.id);
                setSelected(new Set([entry.id]));
                setViewerId(entry.asset.id);
              }
            }}
            onContext={(event, entry) => {
              event.preventDefault();
              event.stopPropagation();
              if (!selected.has(entry.id)) {
                setSelected(new Set([entry.id]));
                setFocusId(entry.id);
              }
              setMenu(entry.type === 'folder'
                ? { x: event.clientX, y: event.clientY, folder: entry }
                : { x: event.clientX, y: event.clientY, asset: entry.asset });
            }}
            onSort={changeSort}
            showPlace={!!query || location?.catalog === 'needs-keywords'}
          />
        </main>

        <Inspector
          asset={focused}
          folder={focused ? null : focusedFolder}
          onOpenFolder={openFolder}
          selectedCount={selected.size}
          editors={editors}
          editorId={editorId}
          onEditorId={setEditorId}
          onPreview={() => focused && setViewerId(focused.id)}
          onOpenEditor={(id) => openInEditor(id, focused)}
          onChooseEditor={() => chooseEditor(focused)}
          onRate={(value) => patch(editIds(), { rating: value })}
          onLabel={(colorLabel) => patch(editIds(), { colorLabel })}
          onSaveDetails={(body) => focused && patch([focused.id], body)}
          cacheEpoch={cacheEpoch}
        />
      </div>

      <footer>
        <span>{statusLine}</span>
        <span>Right-click a photo to choose an editor · 1–5 rate · 0 clears</span>
      </footer>

      {menu?.folder && (
        <FolderMenu
          x={menu.x}
          y={menu.y}
          folder={menu.folder}
          onClose={() => setMenu(null)}
          onOpen={() => { openFolder(menu.folder.path); setMenu(null); }}
          onReveal={() => api.revealFolder(menu.folder.path).then(() => setMenu(null)).catch((error) => flash(error.message))}
          onCopy={() => navigator.clipboard.writeText(menu.folder.path).then(() => { setMenu(null); flash('Copied the folder path'); }).catch(() => flash('Could not copy the path'))}
        />
      )}

      {menu?.asset && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          asset={menu.asset}
          editors={editors}
          onClose={() => setMenu(null)}
          onOpen={() => { setViewerId(menu.asset.id); setMenu(null); }}
          onEdit={(editor) => openInEditor(editor.id, menu.asset)}
          onChoose={() => chooseEditor(menu.asset)}
          onManage={() => { setMenu(null); setManage(true); }}
          onDefault={() => api.openDefault(menu.asset.id).then(() => { setMenu(null); flash('Opened with the Windows default app'); }).catch((error) => flash(error.message))}
          onReveal={() => api.reveal(menu.asset.id).then(() => setMenu(null)).catch((error) => flash(error.message))}
          onCopy={() => navigator.clipboard.writeText(menu.asset.path).then(() => { setMenu(null); flash('Copied the file path'); }).catch(() => flash('Could not copy the path'))}
          onRate={(value) => { patch([menu.asset.id], { rating: value }); setMenu(null); }}
          onLabel={(colorLabel) => { patch([menu.asset.id], { colorLabel }); setMenu(null); }}
        />
      )}

      {viewerAsset && (
        <Viewer
          asset={viewerAsset}
          index={viewerIndex}
          total={assets.length}
          onClose={() => setViewerId(null)}
          onPrev={() => viewerIndex > 0 && setViewerId(assets[viewerIndex - 1].id)}
          onNext={() => viewerIndex < assets.length - 1 && setViewerId(assets[viewerIndex + 1].id)}
          onContext={(event, asset) => {
            event.preventDefault();
            setMenu({ x: event.clientX, y: event.clientY, asset });
          }}
          onRate={(value) => patch([viewerAsset.id], { rating: value })}
          cacheEpoch={cacheEpoch}
        />
      )}

      {naming && (
        <NameEditorDialog
          draft={naming}
          onChange={setNaming}
          onCancel={() => setNaming(null)}
          onSave={saveNamed}
        />
      )}
      {manage && (
        <ManageEditors
          editors={editors}
          onClose={() => setManage(false)}
          onRescan={async () => {
            const data = await api.rescanEditors();
            setEditors(data.editors || []);
            setEditorId(data.lastEditorId || data.editors?.[0]?.id || null);
          }}
          onAdd={() => { setManage(false); chooseEditor(null); }}
          onRemove={async (id) => {
            const data = await api.deleteEditor(id);
            setEditors(data.editors || []);
            setEditorId(data.lastEditorId || data.editors?.[0]?.id || null);
          }}
          onArgs={(id, args) => setEditors((current) => current.map((editor) => (editor.id === id ? { ...editor, args } : editor)))}
          onSaveArgs={(editor, args) => api.saveEditor({ name: editor.name, exePath: editor.exePath, args }).catch((error) => flash(error.message))}
        />
      )}
      {picking && (
        <div className="picking">
          {picking === 'folder'
            ? 'A Windows folder picker is open. Choose the main photo folder. If you don’t see it, check the taskbar.'
            : picking === 'backup'
              ? 'A Windows folder picker is open. Choose where catalog backups are saved. If you don’t see it, check the taskbar.'
              : 'A Windows file picker is open. Choose the editor’s .exe. If you don’t see it, check the taskbar.'}
        </div>
      )}
      {scanDone && (
        <div className="modal-back">
          <div className="modal" role="dialog" aria-labelledby="scan-done-title">
            <h2 id="scan-done-title">Scan finished</h2>
            <p>
              {`Looked through ${scanDone.seen.toLocaleString()} ${scanDone.seen === 1 ? 'photo' : 'photos'} in ${scanDone.folders.toLocaleString()} ${scanDone.folders === 1 ? 'folder' : 'folders'}. ${scanDone.needs.toLocaleString()} ${scanDone.needs === 1 ? 'photo in the catalog has' : 'photos in the catalog have'} no keywords.`}
            </p>
            <div className="modal-actions">
              {scanDone.needs > 0 && (
                <button type="button" onClick={() => { setScanDone(null); openCatalog({ catalog: 'needs-keywords', title: 'Needs keywords' }); }}>Show photos</button>
              )}
              <button type="button" className="gold" onClick={() => setScanDone(null)}>OK</button>
            </div>
          </div>
        </div>
      )}
      {licenseOpen && (
        <LicenseDialog
          license={license}
          licenseKey={licenseKey}
          error={licenseError}
          busy={licenseBusy}
          onKey={(value) => { setLicenseKey(value); setLicenseError(''); }}
          onCopy={() => navigator.clipboard.writeText(license?.licenseId || '').then(() => flash('Copied the license id')).catch(() => flash('Could not copy the license id'))}
          onActivate={async () => {
            setLicenseBusy(true);
            try {
              const result = await api.activateLicense(licenseKey);
              setLicense(result);
              setLicenseKey('');
              setLicenseError('');
              setLicenseOpen(false);
              flash(result.licensee ? `Licensed to ${result.licensee}` : 'License activated');
            } catch (error) {
              setLicenseError(error.message);
            } finally {
              setLicenseBusy(false);
            }
          }}
          onClose={() => { if (license?.state !== 'expired') setLicenseOpen(false); }}
        />
      )}
      {askLibrary && license?.state !== 'expired' && (
        <div className="modal-back">
          <div className="modal" role="dialog" aria-labelledby="library-title">
            <h2 id="library-title">Choose your photo library</h2>
            <p>This scan is for searching your photos by keyword. The app copies keywords already stored in a photo file or in ACDSee. For a photo that still has none, it looks at the picture and adds keywords. The photo files are not changed.</p>
            <p>How long it takes depends on how many photos there are. A folder on a network drive can take a while. You can cancel the scan after you click OK.</p>
            <p>Skip closes this until the next time the app starts. Never stops the prompt.</p>
            <div className="modal-actions">
              <button type="button" onClick={() => setAskLibrary(false)}>Skip</button>
              <button type="button" onClick={() => answerLibraryPrompt('never')}>Never</button>
              <button type="button" className="gold" onClick={() => answerLibraryPrompt('ok')}>OK</button>
            </div>
          </div>
        </div>
      )}
      {updateOpen && (
        <UpdateDialog
          info={updateInfo}
          checkOnStart={checkOnStart}
          onToggleCheck={(enabled) => {
            setCheckOnStart(enabled);
            api.saveCheckForUpdates(enabled).catch((error) => flash(error.message));
          }}
          onCheck={runUpdateCheck}
          onDownload={downloadUpdate}
          onCancelDownload={() => api.cancelUpdate().then(setUpdateInfo).catch((error) => flash(error.message))}
          onInstall={installUpdate}
          onOpenRelease={() => api.openRelease(updateInfo?.release?.htmlUrl).catch((error) => flash(error.message))}
          onClose={() => { if (updateInfo?.phase !== 'downloading') setUpdateOpen(false); }}
        />
      )}
      <DatabaseDialog
        dialog={dbDialog}
        busy={dbBusy}
        update={dbDialog?.kind === 'about' ? updateInfo : null}
        onClose={() => { if (!dbBusy && updateInfo?.phase !== 'downloading') setDbDialog(null); }}
        onConfirm={runDatabase}
        onReveal={() => api.revealCatalog().catch((error) => flash(error.message))}
        onCheckUpdate={() => runUpdateCheck(false)}
        onDownloadUpdate={downloadUpdate}
      />
    </div>
  );
}

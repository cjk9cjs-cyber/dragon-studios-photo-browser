import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { backupCatalog, backupLocation, cacheEpoch, catalogInfo, clearThumbnailCache, compactCatalog, removeMissingPhotos } from './catalog.js';
import { catalogCount, countNeedingKeywords, deleteBookmark, getAsset, getSetting, listBookmarks, queryAssets, saveBookmark, setSetting, updateAssets } from './db.js';
import { deleteEditor, discoverEditors, listEditors, openInEditor, openWithDefault, pickExecutable, rememberEditor, revealFolder, revealInExplorer } from './editors.js';
import { ensurePreview, ensureThumb, exifFor, shutdownImages } from './images.js';
import { closeListing } from './listing.js';
import { canon, dataDir } from './paths.js';
import { cancelScan, enqueue, getJob, listFolders, queueSize, startScan } from './scanner.js';
import { getDrives, pickFolder } from './system.js';
import { activateLicense, licenseStatus } from './license.js';
import { APP_VERSION, cancelDownload, checkForUpdate, downloadUpdate, launchInstaller, openReleasePage, openWindowsTarget, updateStatus } from './updates.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 47321);
const app = express();
app.use(express.json({ limit: '1mb' }));

function wrap(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, version: APP_VERSION });
});

app.get('/api/license', (_req, res) => {
  res.json(licenseStatus());
});

app.post('/api/license', wrap(async (req, res) => {
  res.json(activateLicense(req.body?.key || ''));
}));

app.use((req, res, next) => {
  if (!req.path.startsWith('/api')) return next();
  if (req.path === '/api/health' || req.path === '/api/license' || req.path.startsWith('/api/updates')) return next();
  if (licenseStatus().state === 'expired') {
    res.status(402).json({ error: 'The trial has ended. Enter a license to continue.' });
    return;
  }
  next();
});

app.post('/api/guide', wrap(async (_req, res) => {
  const guide = process.env.DRAGON_GUIDE && fs.existsSync(process.env.DRAGON_GUIDE)
    ? process.env.DRAGON_GUIDE
    : path.join(root, 'guide', 'How to use Dragon Studios Photo Browser.html');
  if (!fs.existsSync(guide)) throw new Error('The How to guide was not found.');
  openWindowsTarget(guide);
  res.json({ ok: true });
}));

app.get('/api/drives', wrap(async (_req, res) => {
  res.json({ drives: await getDrives() });
}));

app.get('/api/folders', wrap(async (req, res) => {
  res.json(await listFolders(String(req.query.path || '')));
}));

app.get('/api/settings', (_req, res) => {
  const backups = backupLocation();
  res.json({
    home: getSetting('home') || '',
    library: getSetting('library') || '',
    libraryPrompt: getSetting('libraryPrompt') || '',
    backupDir: backups.folder,
    backupCustom: backups.custom,
    checkForUpdates: getSetting('checkForUpdates') !== '0',
  });
});

app.put('/api/settings/check-updates', (req, res) => {
  const enabled = req.body?.enabled !== false;
  setSetting('checkForUpdates', enabled ? '1' : '0');
  res.json({ checkForUpdates: enabled });
});

app.get('/api/updates', (_req, res) => {
  res.json(updateStatus());
});

app.post('/api/updates/check', wrap(async (_req, res) => {
  res.json(await checkForUpdate());
}));

app.post('/api/updates/download', wrap(async (_req, res) => {
  res.json(await downloadUpdate());
}));

app.post('/api/updates/cancel', (_req, res) => {
  cancelDownload();
  res.json(updateStatus());
});

app.post('/api/updates/install', wrap(async (_req, res) => {
  res.json(launchInstaller());
}));

app.post('/api/updates/open', wrap(async (req, res) => {
  res.json(openReleasePage(req.body?.url || ''));
}));

app.put('/api/settings/backup-dir', wrap(async (req, res) => {
  const folder = canon(req.body?.path || '');
  if (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) throw new Error('Choose a folder that is available.');
  setSetting('backupDir', folder);
  res.json({ backupDir: folder, backupCustom: true });
}));

app.delete('/api/settings/backup-dir', (_req, res) => {
  setSetting('backupDir', '');
  res.json({ backupDir: backupLocation().folder, backupCustom: false });
});

app.put('/api/settings/library-prompt', (req, res) => {
  const value = String(req.body?.value || '');
  if (value !== 'never' && value !== 'ok') {
    res.status(400).json({ error: 'Choose Never or OK.' });
    return;
  }
  setSetting('libraryPrompt', value);
  res.json({ libraryPrompt: value });
});

app.put('/api/settings/library', wrap(async (req, res) => {
  const folder = canon(req.body?.path || '');
  if (!fs.existsSync(folder)) throw new Error('That folder is not available.');
  setSetting('library', folder);
  res.json({ library: folder });
}));

app.post('/api/folders/pick', wrap(async (req, res) => {
  const backup = req.body?.purpose === 'backup';
  res.json(await pickFolder(
    backup ? 'Choose where catalog backups are saved' : 'Choose the main folder that holds your photos',
    backup,
  ));
}));

app.put('/api/settings/home', wrap(async (req, res) => {
  const folder = canon(req.body?.path || '');
  if (!fs.existsSync(folder)) throw new Error('That folder is not available.');
  setSetting('home', folder);
  res.json({ home: folder });
}));

app.delete('/api/settings/home', (_req, res) => {
  setSetting('home', '');
  res.json({ home: '' });
});

app.get('/api/bookmarks', (_req, res) => {
  res.json({ bookmarks: listBookmarks() });
});

app.post('/api/bookmarks', wrap(async (req, res) => {
  const folder = canon(req.body?.path || '');
  const label = String(req.body?.label || path.basename(folder) || folder).slice(0, 120);
  saveBookmark(folder, label);
  res.json({ bookmarks: listBookmarks() });
}));

app.delete('/api/bookmarks', wrap(async (req, res) => {
  deleteBookmark(canon(String(req.query.path || '')));
  res.json({ bookmarks: listBookmarks() });
}));

app.get('/api/assets', wrap(async (req, res) => {
  const rating = req.query.rating ? Number(req.query.rating) : 0;
  res.json(queryAssets({
    folder: req.query.folder ? canon(String(req.query.folder)) : '',
    catalog: String(req.query.catalog || ''),
    q: String(req.query.q || '').trim(),
    rating: Number.isFinite(rating) ? rating : 0,
    label: String(req.query.label || ''),
    kind: String(req.query.kind || 'all'),
    sort: String(req.query.sort || 'name'),
    dir: String(req.query.dir || 'asc'),
  }));
}));

app.patch('/api/assets', wrap(async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
  res.json({ assets: updateAssets(ids, req.body || {}) });
}));

app.post('/api/scan', wrap(async (req, res) => {
  const job = startScan(req.body?.path || '', {
    recursive: !!req.body?.recursive,
    force: !!req.body?.force,
    purpose: req.body?.purpose === 'keywords' ? 'keywords' : 'index',
  });
  res.json({ job });
}));

app.post('/api/scan/cancel', (_req, res) => {
  cancelScan();
  res.json({ job: getJob() });
});

app.get('/api/status', (_req, res) => {
  res.json({
    job: getJob(),
    queue: queueSize(),
    catalogCount: catalogCount(),
    needsKeywords: countNeedingKeywords(),
    cacheEpoch: cacheEpoch(),
  });
});

app.get('/api/catalog', wrap(async (_req, res) => {
  res.json(catalogInfo());
}));

app.post('/api/catalog/compact', wrap(async (_req, res) => {
  res.json(await compactCatalog());
}));

app.post('/api/catalog/backup', wrap(async (_req, res) => {
  res.json(await backupCatalog());
}));

app.post('/api/catalog/clear-cache', wrap(async (_req, res) => {
  res.json(await clearThumbnailCache());
}));

app.post('/api/catalog/remove-missing', wrap(async (_req, res) => {
  res.json(await removeMissingPhotos());
}));

app.post('/api/catalog/reveal', wrap(async (_req, res) => {
  res.json(revealFolder(dataDir));
}));

app.get('/api/assets/:id/exif', wrap(async (req, res) => {
  const asset = getAsset(Number(req.params.id));
  if (!asset || asset.missing) return res.status(404).json({ error: 'That photo is not in the catalog.' });
  res.json({ tags: await exifFor(asset) });
}));

app.get('/api/assets/:id/thumb', wrap(async (req, res) => {
  const asset = getAsset(Number(req.params.id));
  if (!asset || asset.missing) return res.status(404).end();
  enqueue(asset, true);
  try {
    const file = await ensureThumb(asset);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.sendFile(file);
  } catch {
    res.status(404).end();
  }
}));

app.get('/api/assets/:id/preview', wrap(async (req, res) => {
  const asset = getAsset(Number(req.params.id));
  if (!asset || asset.missing) return res.status(404).end();
  try {
    const file = await ensurePreview(asset);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.sendFile(file);
  } catch {
    res.status(404).end();
  }
}));

app.get('/api/editors', (_req, res) => {
  res.json(listEditors());
});

app.post('/api/editors/rescan', wrap(async (_req, res) => {
  res.json(await discoverEditors());
}));

app.post('/api/editors/pick', wrap(async (_req, res) => {
  res.json(await pickExecutable());
}));

app.post('/api/editors', wrap(async (req, res) => {
  res.json(rememberEditor({
    name: req.body?.name,
    exePath: req.body?.exePath,
    args: req.body?.args,
  }));
}));

app.delete('/api/editors/:id', (req, res) => {
  res.json(deleteEditor(req.params.id));
});

app.post('/api/open', wrap(async (req, res) => {
  res.json(await openInEditor(req.body?.editorId, req.body?.assetId));
}));

app.post('/api/open/default', wrap(async (req, res) => {
  res.json(await openWithDefault(req.body?.assetId));
}));

app.post('/api/reveal', wrap(async (req, res) => {
  res.json(revealInExplorer(req.body?.assetId));
}));

app.post('/api/reveal-folder', wrap(async (req, res) => {
  res.json(revealFolder(req.body?.path || ''));
}));

const dist = path.join(root, 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
    res.sendFile(path.join(dist, 'index.html'));
  });
}

app.use((error, _req, res, _next) => {
  const message = error?.message || 'Something went wrong';
  const status = /not found|not available|not in the catalog/i.test(message) ? 404 : 400;
  if (status === 400) console.error('[dragon]', message);
  res.status(status).json({ error: message });
});

const server = app.listen(port, '127.0.0.1', () => {
  console.log(`[dragon] catalog http://127.0.0.1:${port}`);
  discoverEditors().catch((error) => console.error('[dragon] editor scan failed:', error.message));
  getDrives().catch(() => {});
});

async function shutdown() {
  server.close();
  closeListing();
  await shutdownImages();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

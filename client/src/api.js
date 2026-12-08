async function request(url, options) {
  const response = await fetch(url, options);
  const isJson = (response.headers.get('content-type') || '').includes('json');
  const data = isJson ? await response.json().catch(() => ({})) : null;
  if (!response.ok) throw new Error(data?.error || `Request failed (${response.status})`);
  return data;
}

function send(url, body, method = 'POST') {
  return request(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
}

export const api = {
  drives: () => request('/api/drives'),
  folders: (folderPath) => request(`/api/folders?path=${encodeURIComponent(folderPath)}`),
  settings: () => request('/api/settings'),
  saveHome: (folderPath) => send('/api/settings/home', { path: folderPath }, 'PUT'),
  clearHome: () => send('/api/settings/home', null, 'DELETE'),
  saveLibrary: (folderPath) => send('/api/settings/library', { path: folderPath }, 'PUT'),
  saveBackupDir: (folderPath) => send('/api/settings/backup-dir', { path: folderPath }, 'PUT'),
  clearBackupDir: () => send('/api/settings/backup-dir', null, 'DELETE'),
  saveLibraryPrompt: (value) => send('/api/settings/library-prompt', { value }, 'PUT'),
  pickFolder: (purpose = '') => send('/api/folders/pick', purpose ? { purpose } : {}),
  bookmarks: () => request('/api/bookmarks'),
  saveBookmark: (folderPath, label) => send('/api/bookmarks', { path: folderPath, label }),
  deleteBookmark: (folderPath) => send(`/api/bookmarks?path=${encodeURIComponent(folderPath)}`, null, 'DELETE'),
  assets: (params) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') query.set(key, value);
    }
    return request(`/api/assets?${query.toString()}`);
  },
  patchAssets: (ids, patch) => send('/api/assets', { ids, ...patch }, 'PATCH'),
  scan: (folderPath, recursive = false, force = false, purpose = '') => send('/api/scan', { path: folderPath, recursive, force, purpose }),
  cancelScan: () => send('/api/scan/cancel', {}),
  status: () => request('/api/status'),
  editors: () => request('/api/editors'),
  rescanEditors: () => send('/api/editors/rescan', {}),
  pickEditor: () => send('/api/editors/pick', {}),
  saveEditor: (body) => send('/api/editors', body),
  deleteEditor: (id) => send(`/api/editors/${id}`, null, 'DELETE'),
  openIn: (assetId, editorId) => send('/api/open', { assetId, editorId }),
  openDefault: (assetId) => send('/api/open/default', { assetId }),
  exif: (id) => request(`/api/assets/${id}/exif`),
  reveal: (assetId) => send('/api/reveal', { assetId }),
  revealFolder: (folderPath) => send('/api/reveal-folder', { path: folderPath }),
  catalogInfo: () => request('/api/catalog'),
  compactCatalog: () => send('/api/catalog/compact', {}),
  backupCatalog: () => send('/api/catalog/backup', {}),
  clearCache: () => send('/api/catalog/clear-cache', {}),
  removeMissing: () => send('/api/catalog/remove-missing', {}),
  revealCatalog: () => send('/api/catalog/reveal', {}),
  openGuide: () => send('/api/guide', {}),
  saveCheckForUpdates: (enabled) => send('/api/settings/check-updates', { enabled }, 'PUT'),
  updateStatus: () => request('/api/updates'),
  checkUpdate: () => send('/api/updates/check', {}),
  downloadUpdate: () => send('/api/updates/download', {}),
  cancelUpdate: () => send('/api/updates/cancel', {}),
  installUpdate: () => send('/api/updates/install', {}),
  openRelease: (url) => send('/api/updates/open', url ? { url } : {}),
  license: () => request('/api/license'),
  activateLicense: (key) => send('/api/license', { key }),
};

export const LABELS = [
  { id: 'red', name: 'Red', color: '#e15b5b' },
  { id: 'yellow', name: 'Yellow', color: '#e2c14a' },
  { id: 'green', name: 'Green', color: '#3dae72' },
  { id: 'blue', name: 'Blue', color: '#4c93d6' },
  { id: 'purple', name: 'Purple', color: '#8d74d6' },
  { id: 'orange', name: 'Orange', color: '#e39a45' },
];

export function formatBytes(size) {
  if (size == null) return '';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = size;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

export function formatWhen(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).replace('T', ' ').slice(0, 16);
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function parentPath(folderPath) {
  if (!folderPath) return null;
  if (folderPath.startsWith('\\\\')) {
    const parts = folderPath.split('\\').filter(Boolean);
    if (parts.length <= 2) return null;
    return `\\\\${parts.slice(0, -1).join('\\')}`;
  }
  const bits = folderPath.replace(/[\\/]+$/, '').split('\\').filter(Boolean);
  if (bits.length <= 1) return null;
  if (bits.length === 2) return `${bits[0]}\\`;
  return bits.slice(0, -1).join('\\');
}

export function crumbs(folderPath) {
  if (!folderPath) return [];
  if (folderPath.startsWith('\\\\')) {
    const parts = folderPath.split('\\').filter(Boolean);
    const items = [];
    for (let index = 1; index < parts.length; index += 1) {
      const full = `\\\\${parts.slice(0, index + 1).join('\\')}`;
      items.push({ name: index === 1 ? full : parts[index], path: full });
    }
    return items;
  }
  const bits = folderPath.replace(/[\\/]+$/, '').split('\\').filter(Boolean);
  return bits.map((bit, index) => ({
    name: bit,
    path: index === 0 ? `${bit}\\` : bits.slice(0, index + 1).join('\\'),
  }));
}

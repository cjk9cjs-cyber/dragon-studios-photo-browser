import { app, BrowserWindow, clipboard, dialog, ipcMain } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { backupPrivateKey, issueLicense } from './issue.js';
import { currentUserSid } from './sid.js';

const here = path.dirname(fileURLToPath(import.meta.url));

app.setName('Dragon Studios Key Maker');
app.setAppUserModelId('com.schmitforge.keymaker');
app.setPath('userData', path.join(app.getPath('appData'), 'Dragon Studios Key Maker'));

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

let window;

function createWindow() {
  window = new BrowserWindow({
    width: 480,
    height: 700,
    minWidth: 420,
    minHeight: 620,
    show: false,
    backgroundColor: '#101114',
    autoHideMenuBar: true,
    title: 'License Keys',
    icon: path.join(here, 'icon.ico'),
    webPreferences: {
      preload: path.join(here, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  window.removeMenu();
  window.once('ready-to-show', () => window.show());
  window.loadFile(path.join(here, 'index.html'));
}

app.on('second-instance', () => {
  if (!window) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
});

app.whenReady().then(() => {
  ipcMain.handle('issue', (_event, details) => {
    try {
      return { ok: true, token: issueLicense(details || {}) };
    } catch (error) {
      return { ok: false, error: error.message || 'Could not create a key.' };
    }
  });
  ipcMain.handle('this-user', () => {
    try {
      return { ok: true, user: currentUserSid() };
    } catch (error) {
      return { ok: false, error: error.message || 'Could not read this PC.' };
    }
  });
  ipcMain.handle('copy', (_event, text) => {
    clipboard.writeText(String(text || ''));
    return true;
  });
  ipcMain.handle('backup', async () => {
    try {
      const result = await dialog.showSaveDialog(window, {
        title: 'Back up the signing key',
        defaultPath: path.join(app.getPath('documents'), 'DragonStudios-license-private.pem'),
        filters: [{ name: 'Signing key', extensions: ['pem'] }],
      });
      if (result.canceled || !result.filePath) return { ok: false, canceled: true };
      return { ok: true, file: backupPrivateKey(result.filePath) };
    } catch (error) {
      return { ok: false, error: error.message || 'Could not save the backup.' };
    }
  });
  if (gotLock) createWindow();
});

app.on('window-all-closed', () => app.quit());

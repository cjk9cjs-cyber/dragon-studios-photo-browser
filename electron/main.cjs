const { app, BrowserWindow, screen } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const startUrl = app.isPackaged
  ? 'http://127.0.0.1:47321'
  : (process.env.DRAGON_URL || 'http://127.0.0.1:5173');
let serverProcess = null;

function startPackagedServer() {
  if (!app.isPackaged) return;
  const appPath = app.getAppPath();
  const nodeExe = path.join(path.dirname(process.execPath), 'node.exe');
  const serverScript = path.join(appPath, 'server', 'index.js');
  const guide = path.join(appPath, 'guide', 'How to use Dragon Studios Photo Browser.html');
  serverProcess = spawn(nodeExe, [serverScript], {
    cwd: appPath,
    windowsHide: true,
    env: { ...process.env, PORT: '47321', DRAGON_GUIDE: guide },
  });
  serverProcess.stdout.on('data', (chunk) => process.stdout.write(chunk));
  serverProcess.stderr.on('data', (chunk) => process.stderr.write(chunk));
}

function stopPackagedServer() {
  if (serverProcess && !serverProcess.killed) serverProcess.kill();
  serverProcess = null;
}
const iconPath = path.join(__dirname, 'icon.ico');
const boundsFile = path.join(
  process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
  'DragonStudios',
  'PhotoBrowser',
  'window.json',
);

app.setAppUserModelId('DragonStudios.PhotoBrowser');

function waitFor(url) {
  const deadline = Date.now() + 30000;
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const request = http.get(url, (response) => {
        response.resume();
        resolve();
      });
      request.on('error', () => {
        if (Date.now() > deadline) reject(new Error(`Dragon Studios did not start at ${url}`));
        else setTimeout(attempt, 300);
      });
    };
    attempt();
  });
}

function onScreen(x, y, width, height) {
  return screen.getAllDisplays().some((display) => {
    const area = display.workArea;
    const visibleWidth = Math.min(x + width, area.x + area.width) - Math.max(x, area.x);
    const visibleHeight = Math.min(y + height, area.y + area.height) - Math.max(y, area.y);
    return visibleWidth >= 160 && visibleHeight >= 80;
  });
}

function readWindowState() {
  const fallback = { width: 1440, height: 920, maximized: false };
  try {
    const saved = JSON.parse(fs.readFileSync(boundsFile, 'utf8'));
    const width = Math.round(Number(saved.width));
    const height = Math.round(Number(saved.height));
    const state = {
      width: Number.isFinite(width) ? Math.min(8000, Math.max(960, width)) : fallback.width,
      height: Number.isFinite(height) ? Math.min(8000, Math.max(640, height)) : fallback.height,
      maximized: saved.maximized === true,
    };
    const x = Math.round(Number(saved.x));
    const y = Math.round(Number(saved.y));
    if (Number.isFinite(x) && Number.isFinite(y) && onScreen(x, y, state.width, state.height)) {
      state.x = x;
      state.y = y;
    }
    return state;
  } catch {
    return fallback;
  }
}

function writeWindowState(state) {
  try {
    fs.mkdirSync(path.dirname(boundsFile), { recursive: true });
    fs.writeFileSync(boundsFile, JSON.stringify(state));
  } catch (error) {
    console.error(error);
  }
}

function rememberWindow(window, state) {
  if (window.isDestroyed()) return;
  const maximized = window.isMaximized();
  if (!maximized && !window.isMinimized()) {
    const bounds = window.getBounds();
    const area = screen.getDisplayMatching(bounds).workArea;
    const filling = Math.abs(bounds.width - area.width) < 16 && Math.abs(bounds.height - area.height) < 16;
    if (!filling) {
      state.x = bounds.x;
      state.y = bounds.y;
      state.width = bounds.width;
      state.height = bounds.height;
    }
  }
  state.maximized = maximized;
  writeWindowState(state);
}

const splashMs = 5000;

function createSplash() {
  const splash = new BrowserWindow({
    width: 460,
    height: 300,
    frame: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    center: true,
    show: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    backgroundColor: '#0B1220',
    icon: iconPath,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });
  splash.loadFile(path.join(__dirname, 'splash.html'));
  return splash;
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function createWindow() {
  const splash = createSplash();
  const shownAt = Date.now();
  startPackagedServer();
  try {
    await waitFor(startUrl);
  } catch (error) {
    if (!splash.isDestroyed()) splash.close();
    throw error;
  }
  const remaining = splashMs - (Date.now() - shownAt);
  if (remaining > 0) await wait(remaining);
  const saved = readWindowState();
  const state = {
    x: saved.x,
    y: saved.y,
    width: saved.width,
    height: saved.height,
    maximized: saved.maximized,
  };
  const options = {
    width: saved.width,
    height: saved.height,
    minWidth: 960,
    minHeight: 640,
    title: 'Dragon Studios Photo Browser v0.5.2',
    icon: iconPath,
    backgroundColor: '#101114',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  };
  if (saved.x != null && saved.y != null) {
    options.x = saved.x;
    options.y = saved.y;
  }
  const window = new BrowserWindow(options);
  window.on('page-title-updated', (event) => event.preventDefault());
  let timer = null;
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => rememberWindow(window, state), 200);
  };
  window.on('resize', schedule);
  window.on('move', schedule);
  window.on('maximize', schedule);
  window.on('unmaximize', schedule);
  window.on('close', () => {
    clearTimeout(timer);
    rememberWindow(window, state);
  });
  window.once('ready-to-show', () => {
    if (saved.maximized) window.maximize();
    window.show();
    if (!splash.isDestroyed()) splash.close();
  });
  await window.loadURL(startUrl);
}

app.whenReady().then(createWindow).catch((error) => {
  console.error(error);
  app.quit();
});

app.on('before-quit', stopPackagedServer);
app.on('window-all-closed', () => {
  stopPackagedServer();
  app.quit();
});

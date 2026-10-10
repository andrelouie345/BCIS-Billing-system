import { app, shell, BrowserWindow, ipcMain } from 'electron';
import { join } from 'path';
import { electronApp, optimizer, is } from '@electron-toolkit/utils';
import * as fs from 'fs';

const CONFIG_FILE_PATH = join(app.getPath('userData'), 'bcis-config.json');

interface LocalConfig {
  apiBaseUrl: string;
}

function loadLocalConfig(): LocalConfig {
  try {
    if (fs.existsSync(CONFIG_FILE_PATH)) {
      const data = fs.readFileSync(CONFIG_FILE_PATH, 'utf-8');
      const parsed = JSON.parse(data);
      if (parsed.apiBaseUrl) {
        return { apiBaseUrl: parsed.apiBaseUrl };
      }
    }
  } catch (err) {
    console.error('Failed to load local config, using defaults:', err);
  }
  return { apiBaseUrl: 'http://localhost:3001' };
}

function saveLocalConfig(config: LocalConfig): boolean {
  try {
    fs.writeFileSync(CONFIG_FILE_PATH, JSON.stringify(config, null, 2), 'utf-8');
    return true;
  } catch (err) {
    console.error('Failed to save local config:', err);
    return false;
  }
}

let mainWindow: BrowserWindow | null = null;

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    autoHideMenuBar: true,
    title: 'BCIS Subscription Billing & Collection System',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url);
    return { action: 'deny' };
  });

  // HMR for renderer base on electron-vite cli
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL']);
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'));
  }
}

app.whenReady().then(() => {
  electronApp.setAppUserModelId('ph.bcis.billing');

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window);
  });

  // Setup IPC Handlers for typed preload bridge
  ipcMain.handle('config:getApiBaseUrl', () => {
    return loadLocalConfig().apiBaseUrl;
  });

  ipcMain.handle('config:setApiBaseUrl', (_, url: string) => {
    return saveLocalConfig({ apiBaseUrl: url });
  });

  ipcMain.handle('app:getVersion', () => {
    return app.getVersion();
  });

  ipcMain.handle('window:print', () => {
    mainWindow?.webContents.print({ silent: false, printBackground: true });
    return true;
  });

  createWindow();

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

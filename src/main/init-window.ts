import { BrowserWindow } from 'electron';
import * as path from 'path';
import { app } from 'electron';

let initWindow: BrowserWindow | null = null;

/**
 * Create and show the initialization/setup window
 */
export function createInitWindow(): BrowserWindow {
  initWindow = new BrowserWindow({
    width: 600,
    height: 580,
    frame: false,
    backgroundColor: '#1a1a2e',
    alwaysOnTop: true,
    resizable: false,
    center: true,
    show: false, // Don't show until ready
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  const initHtmlPath = app.isPackaged
    ? path.join(__dirname, '../src/renderer-init/index.html')
    : path.join(__dirname, '../../src/renderer-init/index.html');

  console.log('[Init Window] Loading from:', initHtmlPath);

  initWindow.loadFile(initHtmlPath);

  // Show window once it's ready to avoid flicker
  initWindow.once('ready-to-show', () => {
    initWindow?.show();
  });

  // Optionally open DevTools in development
  if (!app.isPackaged) {
    // initWindow.webContents.openDevTools();
  }

  initWindow.on('closed', () => {
    initWindow = null;
  });

  return initWindow;
}

/**
 * Get the current init window instance
 */
export function getInitWindow(): BrowserWindow | null {
  return initWindow;
}

/**
 * Close the init window
 */
export function closeInitWindow(): void {
  if (initWindow && !initWindow.isDestroyed()) {
    initWindow.close();
    initWindow = null;
  }
}

/**
 * Send progress update to init window
 */
export function sendInitProgress(step: string, message: string, progress?: number): void {
  if (initWindow && !initWindow.isDestroyed()) {
    initWindow.webContents.send('init:progress', { step, message, progress });
  }
}

/**
 * Send error to init window
 */
export function sendInitError(error: string): void {
  if (initWindow && !initWindow.isDestroyed()) {
    initWindow.webContents.send('init:error', error);
  }
}

/**
 * Mark first-time setup
 */
export function markFirstRun(): void {
  if (initWindow && !initWindow.isDestroyed()) {
    initWindow.webContents.send('init:first-run');
  }
}

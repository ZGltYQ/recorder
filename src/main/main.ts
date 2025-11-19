import { app, BrowserWindow, ipcMain, dialog } from 'electron';
import * as path from 'path';
import Store from 'electron-store';
import { AudioCapture } from './audio-capture';
import { registerIPCHandlers, getModelPathForLanguage } from './ipc-handlers';
import { ConversationManager } from './conversation-manager';
import { DatabaseManager } from './database';
import { setupPythonEnvironment } from './python-setup';
import { createInitWindow, closeInitWindow, sendInitProgress, sendInitError, markFirstRun } from './init-window';

// Enable app to run without showing in taskbar if needed
// app.commandLine.appendSwitch('enable-transparent-visuals');

let mainWindow: BrowserWindow | null = null;
let audioCapture: AudioCapture | null = null;
let conversationManager: ConversationManager | null = null;
let dbManager: DatabaseManager | null = null;

const store = new Store({
  name: 'config',
  watch: true,
  // Keep accessPropertiesByDotNotation: true (default) for nested structure
});

console.log('Store initialized at:', store.path);
console.log('Initial store contents:', store.store);

function createWindow() {
  const iconPath = app.isPackaged
    ? path.join(process.resourcesPath, '../icon.png')
    : path.join(__dirname, '../../assets/icon.png');

  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
    icon: iconPath,
  });

  // Load the React app
  if (process.env.NODE_ENV === 'development') {
    // In development, load the built React app from src/renderer/build
    mainWindow.loadFile(path.join(__dirname, '../src/renderer/build/index.html'));
    mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadFile(path.join(__dirname, '../src/renderer/build/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  // Step 1: Create and show init window IMMEDIATELY
  const initWindow = createInitWindow();

  // Wait for init window to load
  await new Promise(resolve => {
    initWindow.webContents.once('did-finish-load', resolve);
  });

  try {
    // Step 2: Check if first run
    const isFirstRun = !store.get('setupComplete', false);
    if (isFirstRun) {
      console.log('First-time setup detected');
      markFirstRun();
    }

    // Step 3: Python environment setup with progress
    sendInitProgress('python', 'Checking Python environment...');
    const pythonSetup = await setupPythonEnvironment((message) => {
      console.log(`[Python Setup] ${message}`);
      sendInitProgress('python', message);
    });

    if (!pythonSetup.success) {
      sendInitError(pythonSetup.message);

      // Wait for user action (retry or continue)
      // For now, show the error and continue after 3 seconds
      await new Promise(resolve => setTimeout(resolve, 3000));

      // Create minimal setup for app to run
      dbManager = new DatabaseManager(path.join(app.getPath('userData'), 'conversations.db'));
      await dbManager.initialize();
      conversationManager = new ConversationManager(store, dbManager);
      audioCapture = new AudioCapture(undefined);
      registerIPCHandlers(ipcMain, audioCapture, conversationManager, store);

      closeInitWindow();
      createWindow();
      return;
    }

    sendInitProgress('python', 'Python environment ready', 100);
    console.log('Python environment ready!');

    // Step 4: Initialize database
    sendInitProgress('database', 'Initializing database...');
    dbManager = new DatabaseManager(path.join(app.getPath('userData'), 'conversations.db'));
    await dbManager.initialize();
    sendInitProgress('database', 'Database initialized', 100);

    // Step 5: Initialize conversation manager
    sendInitProgress('database', 'Loading settings...');
    conversationManager = new ConversationManager(store, dbManager);

    // Step 6: Initialize audio capture
    audioCapture = new AudioCapture(pythonSetup.pythonPath);

    // Step 7: Register IPC handlers
    registerIPCHandlers(ipcMain, audioCapture, conversationManager, store);

    // Step 8: Load speech recognition settings
    const savedLanguage = store.get('stt.language', 'auto') as string;
    const savedModel = store.get('stt.voskModel', 'auto') as string;
    const modelPath = getModelPathForLanguage(savedLanguage, savedModel);
    audioCapture.setVoskModelPath(modelPath);
    conversationManager.updateLanguage(savedLanguage);
    console.log(`Loaded speech recognition: language=${savedLanguage}, model=${savedModel} (path: ${modelPath || 'auto-detect'})`);
    sendInitProgress('database', 'Settings loaded', 100);

    // Step 9: Mark setup as complete
    if (isFirstRun) {
      store.set('setupComplete', true);
    }

    // Step 10: Close init window and show main window
    await new Promise(resolve => setTimeout(resolve, 500)); // Brief pause to show completion
    closeInitWindow();
    createWindow();

  } catch (error: any) {
    console.error('Initialization error:', error);
    sendInitError(`Initialization failed: ${error.message}`);

    await new Promise(resolve => setTimeout(resolve, 3000));
    closeInitWindow();
    app.quit();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    if (audioCapture) {
      audioCapture.stop();
    }
    app.quit();
  }
});

// Handle cleanup on quit
app.on('before-quit', () => {
  if (audioCapture) {
    audioCapture.stop();
  }
  if (dbManager) {
    dbManager.close();
  }
});

// Export for IPC handlers
export function getMainWindow(): BrowserWindow | null {
  return mainWindow;
}

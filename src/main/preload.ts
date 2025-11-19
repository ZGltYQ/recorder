import { contextBridge, ipcRenderer } from 'electron';

// Expose protected methods that allow the renderer process to use ipcRenderer
contextBridge.exposeInMainWorld('electronAPI', {
  // Audio controls
  listAudioSources: () => ipcRenderer.invoke('audio:list-sources'),
  listAudioProcesses: () => ipcRenderer.invoke('audio:list-processes'),
  startRecording: (sourceName: string, sourceType?: 'hardware' | 'monitor' | 'application') =>
    ipcRenderer.invoke('audio:start', sourceName, sourceType),
  stopRecording: () => ipcRenderer.invoke('audio:stop'),
  getRecordingStatus: () => ipcRenderer.invoke('audio:status'),

  // Conversation management
  newConversation: (title?: string) => ipcRenderer.invoke('conversation:new', title),
  getMessages: () => ipcRenderer.invoke('conversation:get-messages'),
  clearConversation: () => ipcRenderer.invoke('conversation:clear'),
  summarizeConversation: () => ipcRenderer.invoke('conversation:summarize'),
  loadConversation: (sessionId: string) => ipcRenderer.invoke('conversation:load', sessionId),
  requestAISuggestion: (message: any) => ipcRenderer.invoke('conversation:request-suggestion', message),
  exportConversation: () => ipcRenderer.invoke('conversation:export'),

  // Settings
  getSetting: (key: string) => ipcRenderer.invoke('settings:get', key),
  setSetting: (key: string, value: any) => ipcRenderer.invoke('settings:set', key, value),
  getAllSettings: () => ipcRenderer.invoke('settings:get-all'),

  // Model management
  listModels: () => ipcRenderer.invoke('model:list'),
  searchModels: (query: string) => ipcRenderer.invoke('model:search', query),
  downloadModel: (modelUrl: string, modelFilename: string) => ipcRenderer.invoke('model:download', modelUrl, modelFilename),
  onModelDownloadProgress: (callback: (data: any) => void) => {
    const listener = (_: any, data: any) => callback(data);
    ipcRenderer.on('model:download-progress', listener);
    return () => ipcRenderer.removeListener('model:download-progress', listener);
  },

  // Event listeners
  onTranscription: (callback: (data: any) => void) => {
    ipcRenderer.on('transcription:new', (_, data) => callback(data));
  },
  onSpeakerUpdate: (callback: (updates: any) => void) => {
    ipcRenderer.on('speaker:update', (_, updates) => callback(updates));
  },
  onAISuggestion: (callback: (data: any) => void) => {
    ipcRenderer.on('ai:suggestion', (_, data) => callback(data));
  },
  onAudioError: (callback: (error: string) => void) => {
    ipcRenderer.on('audio:error', (_, error) => callback(error));
  },

  // Init window listeners
  onInitProgress: (callback: (data: any) => void) => {
    ipcRenderer.on('init:progress', (_, data) => callback(data));
  },
  onInitError: (callback: (error: string) => void) => {
    ipcRenderer.on('init:error', (_, error) => callback(error));
  },
  onInitComplete: (callback: () => void) => {
    ipcRenderer.on('init:complete', () => callback());
  },
  onInitFirstRun: (callback: () => void) => {
    ipcRenderer.on('init:first-run', () => callback());
  },
  initRetry: () => ipcRenderer.send('init:retry'),
  initContinue: () => ipcRenderer.send('init:continue'),

  // Remove listeners
  removeTranscriptionListener: () => {
    ipcRenderer.removeAllListeners('transcription:new');
  },
  removeSpeakerUpdateListener: () => {
    ipcRenderer.removeAllListeners('speaker:update');
  },
  removeAISuggestionListener: () => {
    ipcRenderer.removeAllListeners('ai:suggestion');
  },
  removeAudioErrorListener: () => {
    ipcRenderer.removeAllListeners('audio:error');
  },
});

// Type definitions for the renderer process
export interface ElectronAPI {
  listAudioSources: () => Promise<any[]>;
  listAudioProcesses: () => Promise<any[]>;
  startRecording: (sourceName: string, sourceType?: 'hardware' | 'monitor' | 'application') => Promise<{ success: boolean }>;
  stopRecording: () => Promise<{ success: boolean }>;
  getRecordingStatus: () => Promise<{ isRecording: boolean; currentSource: string | null }>;
  newConversation: (title?: string) => Promise<{ sessionId: string }>;
  getMessages: () => Promise<any[]>;
  clearConversation: () => Promise<{ success: boolean }>;
  summarizeConversation: () => Promise<{ summary: string }>;
  loadConversation: (sessionId: string) => Promise<{ success: boolean }>;
  requestAISuggestion: (message: any) => Promise<{ success: boolean }>;
  exportConversation: () => Promise<{ success: boolean; filePath?: string; canceled?: boolean }>;
  getSetting: (key: string) => Promise<any>;
  setSetting: (key: string, value: any) => Promise<{ success: boolean }>;
  getAllSettings: () => Promise<any>;
  listModels: () => Promise<any[]>;
  searchModels: (query: string) => Promise<any[]>;
  downloadModel: (modelUrl: string, modelFilename: string) => Promise<{ success: boolean; message: string }>;
  onModelDownloadProgress: (callback: (data: any) => void) => () => void;
  onTranscription: (callback: (data: any) => void) => void;
  onSpeakerUpdate: (callback: (updates: any) => void) => void;
  onAISuggestion: (callback: (data: any) => void) => void;
  onAudioError: (callback: (error: string) => void) => void;
  onInitProgress: (callback: (data: any) => void) => void;
  onInitError: (callback: (error: string) => void) => void;
  onInitComplete: (callback: () => void) => void;
  onInitFirstRun: (callback: () => void) => void;
  initRetry: () => void;
  initContinue: () => void;
  removeTranscriptionListener: () => void;
  removeSpeakerUpdateListener: () => void;
  removeAISuggestionListener: () => void;
  removeAudioErrorListener: () => void;
}

declare global {
  interface Window {
    electronAPI: ElectronAPI;
  }
}

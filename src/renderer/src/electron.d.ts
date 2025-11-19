// Type definitions for Electron API exposed via preload script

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
  onInitProgress?: (callback: (data: any) => void) => void;
  onInitError?: (callback: (error: string) => void) => void;
  onInitComplete?: (callback: () => void) => void;
  onInitFirstRun?: (callback: () => void) => void;
  initRetry?: () => void;
  initContinue?: () => void;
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

export {};

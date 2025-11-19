import { IpcMain, dialog } from 'electron';
import Store from 'electron-store';
import * as path from 'path';
import * as fs from 'fs';
import { app } from 'electron';
import { AudioCapture } from './audio-capture';
import { ConversationManager } from './conversation-manager';
import { getMainWindow } from './main';

/**
 * Map language code to Vosk model path
 * Returns null for 'auto' (let Python auto-detect)
 */
export function getModelPathForLanguage(language: string, selectedModel?: string): string | null {
  const modelsDir = path.join(
    app.isPackaged ? process.resourcesPath : __dirname,
    '../models'
  );

  // If user manually selected a specific model, use that
  if (selectedModel && selectedModel !== 'auto') {
    const modelPath = path.join(modelsDir, selectedModel);
    if (fs.existsSync(modelPath)) {
      console.log(`Using manually selected model: ${modelPath}`);
      return modelPath;
    } else {
      console.warn(`Manually selected model not found: ${modelPath}, falling back to auto-detect`);
    }
  }

  if (language === 'auto') {
    return null; // Let Python auto-detect
  }

  const languageModels: { [key: string]: string[] } = {
    en: [
      'vosk-model-en-us-0.42',        // Large (best accuracy)
      'vosk-model-en-us-0.22',        // Large
      'vosk-model-en-us-0.22-lgraph', // Medium
      'vosk-model-small-en-us-0.15',  // Small (fallback)
    ],
    ru: [
      'vosk-model-ru-0.42',         // Large (best accuracy)
      'vosk-model-small-ru-0.22',   // Small (fallback)
    ],
    uk: [
      'vosk-model-uk-v3',           // Large (best accuracy)
      'vosk-model-small-uk-v3-nano', // Small (fallback)
    ],
  };

  const models = languageModels[language] || [];

  // Try to find the first existing model for the language
  for (const model of models) {
    const modelPath = path.join(modelsDir, model);
    if (fs.existsSync(modelPath)) {
      console.log(`Found ${language} model: ${modelPath}`);
      return modelPath;
    }
  }

  console.warn(`No model found for language: ${language}`);
  return null; // Fallback to auto-detect
}

export function registerIPCHandlers(
  ipcMain: IpcMain,
  audioCapture: AudioCapture,
  conversationManager: ConversationManager,
  store: Store
): void {
  // Audio source listing (includes hardware, monitors, and applications)
  ipcMain.handle('audio:list-sources', async () => {
    try {
      return await audioCapture.listAllAudioSources();
    } catch (error: any) {
      console.error('Error listing audio sources:', error);
      throw error;
    }
  });

  // Audio process listing
  ipcMain.handle('audio:list-processes', async () => {
    try {
      return await audioCapture.listAudioProcesses();
    } catch (error: any) {
      console.error('Error listing audio processes:', error);
      throw error;
    }
  });

  // Start recording
  ipcMain.handle('audio:start', async (_, sourceName: string, sourceType?: 'hardware' | 'monitor' | 'application') => {
    try {
      // Create a new conversation session if one doesn't exist
      if (!conversationManager.getCurrentSessionId()) {
        const timestamp = new Date().toLocaleString();
        const sessionId = await conversationManager.startNewSession(`Recording ${timestamp}`);
        console.log(`📝 Created new conversation session: ${sessionId}`);
      }

      // Set up transcription callback
      audioCapture.onTranscription(async (result) => {
        const mainWindow = getMainWindow();
        if (mainWindow) {
          mainWindow.webContents.send('transcription:new', result);
        }

        // Add to conversation manager if final result
        if (result.isFinal && result.text.trim()) {
          // Store empty string if speaker not yet identified; will be updated by diarization
          const speaker = result.speaker || '';
          const message = await conversationManager.addMessage(speaker, result.text, result.messageId);

          // Check if it's a question and generate response
          if (message.isQuestion) {
            try {
              const response = await conversationManager.generateResponse(message.text);
              if (mainWindow) {
                mainWindow.webContents.send('ai:suggestion', {
                  id: message.id,
                  question: message.text,
                  response,
                  timestamp: Date.now(),
                });
              }
            } catch (error) {
              console.error('Error generating AI response:', error);
            }
          }
        }
      });

      // Set up error callback
      audioCapture.onError((error) => {
        const mainWindow = getMainWindow();
        if (mainWindow) {
          mainWindow.webContents.send('audio:error', error);
        }
      });

      // Set up speaker update callback
      audioCapture.onSpeakerUpdate(async (updates) => {
        console.log('🎯 SPEAKER UPDATE CALLBACK TRIGGERED!', JSON.stringify(updates));

        const mainWindow = getMainWindow();
        if (mainWindow) {
          console.log('📡 Sending speaker updates to UI');
          mainWindow.webContents.send('speaker:update', updates);
        }

        // Check if we have an active session
        const sessionId = conversationManager.getCurrentSessionId();
        console.log('🗄️ Current session ID:', sessionId);

        // Update database with speaker information
        console.log('📝 Persisting speaker updates to database:', updates);
        for (const update of updates) {
          try {
            console.log(`🔄 Attempting to update message ${update.messageId} with speaker ${update.speaker}`);
            await conversationManager.updateMessageSpeaker(update.messageId, update.speaker);
            console.log(`✅ Updated speaker for message ${update.messageId} to ${update.speaker}`);
          } catch (error) {
            console.error(`❌ Failed to update speaker for message ${update.messageId}:`, error);
          }
        }
        console.log('✨ Speaker update callback completed');
      });

      await audioCapture.start(sourceName, sourceType);
      return { success: true };
    } catch (error: any) {
      console.error('Error starting recording:', error);
      throw error;
    }
  });

  // Stop recording
  ipcMain.handle('audio:stop', async () => {
    try {
      await audioCapture.stop();
      return { success: true };
    } catch (error: any) {
      console.error('Error stopping recording:', error);
      throw error;
    }
  });

  // Get recording status
  ipcMain.handle('audio:status', async () => {
    return {
      isRecording: audioCapture.getIsRecording(),
      currentSource: audioCapture.getCurrentSource(),
    };
  });

  // Conversation management
  ipcMain.handle('conversation:new', async (_, title?: string) => {
    try {
      const sessionId = await conversationManager.startNewSession(title);
      return { sessionId };
    } catch (error: any) {
      console.error('Error creating new conversation:', error);
      throw error;
    }
  });

  ipcMain.handle('conversation:get-messages', async () => {
    return conversationManager.getMessages();
  });

  ipcMain.handle('conversation:clear', async () => {
    await conversationManager.clearConversation();
    return { success: true };
  });

  ipcMain.handle('conversation:summarize', async () => {
    try {
      const summary = await conversationManager.summarizeConversation();
      return { summary };
    } catch (error: any) {
      console.error('Error summarizing conversation:', error);
      throw error;
    }
  });

  ipcMain.handle('conversation:load', async (_, sessionId: string) => {
    try {
      await conversationManager.loadSession(sessionId);
      return { success: true };
    } catch (error: any) {
      console.error('Error loading conversation:', error);
      throw error;
    }
  });

  ipcMain.handle('conversation:export', async () => {
    try {
      const sessionId = conversationManager.getCurrentSessionId();
      if (!sessionId) {
        throw new Error('No active session to export');
      }

      // Show save dialog
      const mainWindow = getMainWindow();
      if (!mainWindow) {
        throw new Error('Main window not found');
      }

      const result = await dialog.showSaveDialog(mainWindow, {
        title: 'Export Transcription',
        defaultPath: `transcription-${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
        filters: [
          { name: 'JSON Files', extensions: ['json'] },
          { name: 'All Files', extensions: ['*'] }
        ]
      });

      if (result.canceled || !result.filePath) {
        return { success: false, canceled: true };
      }

      // Export session data
      const data = await conversationManager.exportSession(sessionId);

      // Write to file
      await fs.promises.writeFile(result.filePath, JSON.stringify(data, null, 2), 'utf-8');

      console.log(`📤 Exported session ${sessionId} to ${result.filePath}`);
      return { success: true, filePath: result.filePath };
    } catch (error: any) {
      console.error('Error exporting conversation:', error);
      throw error;
    }
  });

  ipcMain.handle('conversation:request-suggestion', async (_, message: any) => {
    try {
      console.log(`💡 Generating AI suggestion for message: "${message.text}"`);
      const response = await conversationManager.generateResponse(message.text);

      const mainWindow = getMainWindow();
      if (mainWindow) {
        mainWindow.webContents.send('ai:suggestion', {
          id: message.id || `suggestion-${Date.now()}`,
          question: message.text,
          response,
          timestamp: Date.now(),
        });
      }

      return { success: true };
    } catch (error: any) {
      console.error('Error generating AI suggestion:', error);
      throw error;
    }
  });

  // Settings
  ipcMain.handle('settings:get', async (_, key: string) => {
    return store.get(key);
  });

  ipcMain.handle('settings:set', async (_, key: string, value: any) => {
    console.log(`Setting ${key} =`, value);
    store.set(key, value);

    // Verify it was saved
    const saved = store.get(key);
    console.log(`Verified ${key} =`, saved);
    console.log('Store path:', store.path);

    // Handle special cases
    if (key === 'openrouter.apiKey') {
      conversationManager.updateApiKey(value);
    } else if (key === 'openrouter.model') {
      conversationManager.updateModel(value);
    } else if (key === 'stt.language') {
      // Update the Vosk model path based on selected language and model
      const selectedModel = store.get('stt.voskModel', 'auto') as string;
      const modelPath = getModelPathForLanguage(value, selectedModel);
      audioCapture.setVoskModelPath(modelPath);
      // Update question detection language
      conversationManager.updateLanguage(value);
      console.log(`Speech recognition language set to: ${value} (model: ${modelPath || 'auto-detect'})`);
    } else if (key === 'stt.voskModel') {
      // Update the Vosk model path based on selected model
      const language = store.get('stt.language', 'auto') as string;
      const modelPath = getModelPathForLanguage(language, value);
      audioCapture.setVoskModelPath(modelPath);
      console.log(`Vosk model set to: ${value} (path: ${modelPath || 'auto-detect'})`);
    }

    return { success: true };
  });

  ipcMain.handle('settings:get-all', async () => {
    console.log('Getting all settings from:', store.path);
    const rawSettings = store.store as Record<string, any>;
    console.log('Raw settings:', rawSettings);

    // Flatten the nested settings structure for easier access in the renderer
    const flatSettings: Record<string, any> = {};

    // Handle nested openrouter settings
    if (rawSettings.openrouter && typeof rawSettings.openrouter === 'object') {
      Object.keys(rawSettings.openrouter).forEach(key => {
        flatSettings[`openrouter.${key}`] = rawSettings.openrouter[key];
      });
    }

    // Handle nested stt settings
    if (rawSettings.stt && typeof rawSettings.stt === 'object') {
      Object.keys(rawSettings.stt).forEach(key => {
        flatSettings[`stt.${key}`] = rawSettings.stt[key];
      });
    }

    console.log('Flattened settings:', flatSettings);
    return flatSettings;
  });

  // Model management
  ipcMain.handle('model:list', async () => {
    const modelsDir = path.join(
      app.isPackaged ? process.resourcesPath : __dirname,
      '../models'
    );

    const availableModels = [
      // English
      { lang: 'en', name: 'English (Small)', filename: 'vosk-model-small-en-us-0.15', size: '40 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip' },
      { lang: 'en', name: 'English (Medium)', filename: 'vosk-model-en-us-0.22-lgraph', size: '128 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-en-us-0.22-lgraph.zip' },
      { lang: 'en', name: 'English (Large)', filename: 'vosk-model-en-us-0.22', size: '1.8 GB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-en-us-0.22.zip' },
      { lang: 'en', name: 'English (Large - Best)', filename: 'vosk-model-en-us-0.42', size: '1.9 GB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-en-us-0.42.zip' },
      { lang: 'en', name: 'English India (Small)', filename: 'vosk-model-small-en-in-0.4', size: '31 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-en-in-0.4.zip' },
      { lang: 'en', name: 'English India (Large)', filename: 'vosk-model-en-in-0.5', size: '1.0 GB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-en-in-0.5.zip' },

      // Chinese
      { lang: 'zh', name: 'Chinese (Small)', filename: 'vosk-model-small-cn-0.22', size: '42 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-cn-0.22.zip' },
      { lang: 'zh', name: 'Chinese (Large)', filename: 'vosk-model-cn-0.22', size: '1.3 GB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-cn-0.22.zip' },

      // Russian
      { lang: 'ru', name: 'Russian (Small)', filename: 'vosk-model-small-ru-0.22', size: '45 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-ru-0.22.zip' },
      { lang: 'ru', name: 'Russian (Large)', filename: 'vosk-model-ru-0.42', size: '2.5 GB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-ru-0.42.zip' },

      // French
      { lang: 'fr', name: 'French (Small)', filename: 'vosk-model-small-fr-0.22', size: '41 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-fr-0.22.zip' },
      { lang: 'fr', name: 'French (Large)', filename: 'vosk-model-fr-0.22', size: '1.5 GB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-fr-0.22.zip' },

      // German
      { lang: 'de', name: 'German (Small)', filename: 'vosk-model-small-de-0.15', size: '45 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-de-0.15.zip' },
      { lang: 'de', name: 'German (Large)', filename: 'vosk-model-de-0.21', size: '3.0 GB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-de-0.21.zip' },

      // Spanish
      { lang: 'es', name: 'Spanish (Small)', filename: 'vosk-model-small-es-0.42', size: '39 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-es-0.42.zip' },
      { lang: 'es', name: 'Spanish (Large)', filename: 'vosk-model-es-0.42', size: '1.4 GB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-es-0.42.zip' },

      // Portuguese
      { lang: 'pt', name: 'Portuguese (Small)', filename: 'vosk-model-small-pt-0.3', size: '31 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-pt-0.3.zip' },
      { lang: 'pt', name: 'Portuguese (Large)', filename: 'vosk-model-pt-fb-v0.1.1-20220516_2113', size: '1.5 GB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-pt-fb-v0.1.1-20220516_2113.zip' },

      // Italian
      { lang: 'it', name: 'Italian (Small)', filename: 'vosk-model-small-it-0.22', size: '48 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-it-0.22.zip' },
      { lang: 'it', name: 'Italian (Large)', filename: 'vosk-model-it-0.22', size: '1.2 GB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-it-0.22.zip' },

      // Dutch
      { lang: 'nl', name: 'Dutch (Small)', filename: 'vosk-model-small-nl-0.22', size: '39 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-nl-0.22.zip' },
      { lang: 'nl', name: 'Dutch (Large)', filename: 'vosk-model-nl-spraakherkenning-0.6', size: '860 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-nl-spraakherkenning-0.6.zip' },

      // Ukrainian
      { lang: 'uk', name: 'Ukrainian (Small)', filename: 'vosk-model-small-uk-v3-nano', size: '73 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-uk-v3-nano.zip' },
      { lang: 'uk', name: 'Ukrainian (Small)', filename: 'vosk-model-small-uk-v3-small', size: '133 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-uk-v3-small.zip' },
      { lang: 'uk', name: 'Ukrainian (Large)', filename: 'vosk-model-uk-v3', size: '1.3 GB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-uk-v3.zip' },

      // Japanese
      { lang: 'ja', name: 'Japanese (Small)', filename: 'vosk-model-small-ja-0.22', size: '48 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-ja-0.22.zip' },
      { lang: 'ja', name: 'Japanese (Large)', filename: 'vosk-model-ja-0.22', size: '1.0 GB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-ja-0.22.zip' },

      // Korean
      { lang: 'ko', name: 'Korean (Small)', filename: 'vosk-model-small-ko-0.22', size: '42 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-ko-0.22.zip' },

      // Hindi
      { lang: 'hi', name: 'Hindi (Small)', filename: 'vosk-model-small-hi-0.22', size: '38 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-hi-0.22.zip' },
      { lang: 'hi', name: 'Hindi (Large)', filename: 'vosk-model-hi-0.22', size: '1.8 GB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-hi-0.22.zip' },

      // Vietnamese
      { lang: 'vi', name: 'Vietnamese (Small)', filename: 'vosk-model-small-vi-0.4', size: '32 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-vi-0.4.zip' },

      // Arabic
      { lang: 'ar', name: 'Arabic (Small)', filename: 'vosk-model-ar-mgb2-0.4', size: '78 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-ar-mgb2-0.4.zip' },

      // Turkish
      { lang: 'tr', name: 'Turkish (Small)', filename: 'vosk-model-small-tr-0.3', size: '35 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-tr-0.3.zip' },

      // Farsi/Persian
      { lang: 'fa', name: 'Farsi (Small)', filename: 'vosk-model-small-fa-0.5', size: '47 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-fa-0.5.zip' },
      { lang: 'fa', name: 'Farsi (Large)', filename: 'vosk-model-fa-0.5', size: '1.0 GB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-fa-0.5.zip' },

      // Greek
      { lang: 'el', name: 'Greek (Small)', filename: 'vosk-model-el-gr-0.7', size: '32 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-el-gr-0.7.zip' },

      // Catalan
      { lang: 'ca', name: 'Catalan (Small)', filename: 'vosk-model-small-ca-0.4', size: '35 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-ca-0.4.zip' },

      // Czech
      { lang: 'cs', name: 'Czech (Small)', filename: 'vosk-model-small-cs-0.4-rhasspy', size: '44 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-cs-0.4-rhasspy.zip' },

      // Polish
      { lang: 'pl', name: 'Polish (Small)', filename: 'vosk-model-small-pl-0.22', size: '45 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-pl-0.22.zip' },

      // Swedish
      { lang: 'sv', name: 'Swedish (Small)', filename: 'vosk-model-small-sv-rhasspy-0.15', size: '42 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-sv-rhasspy-0.15.zip' },

      // Kazakh
      { lang: 'kk', name: 'Kazakh (Small)', filename: 'vosk-model-small-kz-0.15', size: '42 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-kz-0.15.zip' },

      // Uzbek
      { lang: 'uz', name: 'Uzbek (Small)', filename: 'vosk-model-small-uz-0.22', size: '49 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-uz-0.22.zip' },

      // Tagalog/Filipino
      { lang: 'tl', name: 'Tagalog (Small)', filename: 'vosk-model-tl-ph-generic-0.6', size: '32 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-tl-ph-generic-0.6.zip' },

      // Bengali
      { lang: 'bn', name: 'Bengali (Small)', filename: 'vosk-model-small-bn-0.5', size: '35 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-bn-0.5.zip' },

      // Esperanto
      { lang: 'eo', name: 'Esperanto (Small)', filename: 'vosk-model-small-eo-0.42', size: '42 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-eo-0.42.zip' },

      // Punjabi
      { lang: 'pa', name: 'Punjabi (Small)', filename: 'vosk-model-pa-in-0.5', size: '36 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-pa-in-0.5.zip' },

      // Tatar
      { lang: 'tt', name: 'Tatar (Small)', filename: 'vosk-model-small-tt-0.5', size: '39 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-tt-0.5.zip' },
    ];

    // Check which models are installed
    for (const model of availableModels) {
      const modelPath = path.join(modelsDir, model.filename);
      model.installed = fs.existsSync(modelPath);
    }

    return availableModels;
  });

  // Model search functionality
  ipcMain.handle('model:search', async (_, query: string) => {
    const modelsDir = path.join(
      app.isPackaged ? process.resourcesPath : __dirname,
      '../models'
    );

    // Get all models (same list as model:list)
    const availableModels = [
      // English
      { lang: 'en', name: 'English (Small)', filename: 'vosk-model-small-en-us-0.15', size: '40 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip' },
      { lang: 'en', name: 'English (Medium)', filename: 'vosk-model-en-us-0.22-lgraph', size: '128 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-en-us-0.22-lgraph.zip' },
      { lang: 'en', name: 'English (Large)', filename: 'vosk-model-en-us-0.22', size: '1.8 GB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-en-us-0.22.zip' },
      { lang: 'en', name: 'English (Large - Best)', filename: 'vosk-model-en-us-0.42', size: '1.9 GB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-en-us-0.42.zip' },
      { lang: 'en', name: 'English India (Small)', filename: 'vosk-model-small-en-in-0.4', size: '31 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-en-in-0.4.zip' },
      { lang: 'en', name: 'English India (Large)', filename: 'vosk-model-en-in-0.5', size: '1.0 GB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-en-in-0.5.zip' },
      { lang: 'zh', name: 'Chinese (Small)', filename: 'vosk-model-small-cn-0.22', size: '42 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-cn-0.22.zip' },
      { lang: 'zh', name: 'Chinese (Large)', filename: 'vosk-model-cn-0.22', size: '1.3 GB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-cn-0.22.zip' },
      { lang: 'ru', name: 'Russian (Small)', filename: 'vosk-model-small-ru-0.22', size: '45 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-ru-0.22.zip' },
      { lang: 'ru', name: 'Russian (Large)', filename: 'vosk-model-ru-0.42', size: '2.5 GB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-ru-0.42.zip' },
      { lang: 'fr', name: 'French (Small)', filename: 'vosk-model-small-fr-0.22', size: '41 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-fr-0.22.zip' },
      { lang: 'fr', name: 'French (Large)', filename: 'vosk-model-fr-0.22', size: '1.5 GB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-fr-0.22.zip' },
      { lang: 'de', name: 'German (Small)', filename: 'vosk-model-small-de-0.15', size: '45 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-de-0.15.zip' },
      { lang: 'de', name: 'German (Large)', filename: 'vosk-model-de-0.21', size: '3.0 GB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-de-0.21.zip' },
      { lang: 'es', name: 'Spanish (Small)', filename: 'vosk-model-small-es-0.42', size: '39 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-es-0.42.zip' },
      { lang: 'es', name: 'Spanish (Large)', filename: 'vosk-model-es-0.42', size: '1.4 GB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-es-0.42.zip' },
      { lang: 'pt', name: 'Portuguese (Small)', filename: 'vosk-model-small-pt-0.3', size: '31 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-pt-0.3.zip' },
      { lang: 'pt', name: 'Portuguese (Large)', filename: 'vosk-model-pt-fb-v0.1.1-20220516_2113', size: '1.5 GB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-pt-fb-v0.1.1-20220516_2113.zip' },
      { lang: 'it', name: 'Italian (Small)', filename: 'vosk-model-small-it-0.22', size: '48 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-it-0.22.zip' },
      { lang: 'it', name: 'Italian (Large)', filename: 'vosk-model-it-0.22', size: '1.2 GB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-it-0.22.zip' },
      { lang: 'nl', name: 'Dutch (Small)', filename: 'vosk-model-small-nl-0.22', size: '39 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-nl-0.22.zip' },
      { lang: 'nl', name: 'Dutch (Large)', filename: 'vosk-model-nl-spraakherkenning-0.6', size: '860 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-nl-spraakherkenning-0.6.zip' },
      { lang: 'uk', name: 'Ukrainian (Small)', filename: 'vosk-model-small-uk-v3-nano', size: '73 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-uk-v3-nano.zip' },
      { lang: 'uk', name: 'Ukrainian (Small)', filename: 'vosk-model-small-uk-v3-small', size: '133 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-uk-v3-small.zip' },
      { lang: 'uk', name: 'Ukrainian (Large)', filename: 'vosk-model-uk-v3', size: '1.3 GB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-uk-v3.zip' },
      { lang: 'ja', name: 'Japanese (Small)', filename: 'vosk-model-small-ja-0.22', size: '48 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-ja-0.22.zip' },
      { lang: 'ja', name: 'Japanese (Large)', filename: 'vosk-model-ja-0.22', size: '1.0 GB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-ja-0.22.zip' },
      { lang: 'ko', name: 'Korean (Small)', filename: 'vosk-model-small-ko-0.22', size: '42 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-ko-0.22.zip' },
      { lang: 'hi', name: 'Hindi (Small)', filename: 'vosk-model-small-hi-0.22', size: '38 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-hi-0.22.zip' },
      { lang: 'hi', name: 'Hindi (Large)', filename: 'vosk-model-hi-0.22', size: '1.8 GB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-hi-0.22.zip' },
      { lang: 'vi', name: 'Vietnamese (Small)', filename: 'vosk-model-small-vi-0.4', size: '32 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-vi-0.4.zip' },
      { lang: 'ar', name: 'Arabic (Small)', filename: 'vosk-model-ar-mgb2-0.4', size: '78 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-ar-mgb2-0.4.zip' },
      { lang: 'tr', name: 'Turkish (Small)', filename: 'vosk-model-small-tr-0.3', size: '35 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-tr-0.3.zip' },
      { lang: 'fa', name: 'Farsi (Small)', filename: 'vosk-model-small-fa-0.5', size: '47 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-fa-0.5.zip' },
      { lang: 'fa', name: 'Farsi (Large)', filename: 'vosk-model-fa-0.5', size: '1.0 GB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-fa-0.5.zip' },
      { lang: 'el', name: 'Greek (Small)', filename: 'vosk-model-el-gr-0.7', size: '32 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-el-gr-0.7.zip' },
      { lang: 'ca', name: 'Catalan (Small)', filename: 'vosk-model-small-ca-0.4', size: '35 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-ca-0.4.zip' },
      { lang: 'cs', name: 'Czech (Small)', filename: 'vosk-model-small-cs-0.4-rhasspy', size: '44 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-cs-0.4-rhasspy.zip' },
      { lang: 'pl', name: 'Polish (Small)', filename: 'vosk-model-small-pl-0.22', size: '45 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-pl-0.22.zip' },
      { lang: 'sv', name: 'Swedish (Small)', filename: 'vosk-model-small-sv-rhasspy-0.15', size: '42 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-sv-rhasspy-0.15.zip' },
      { lang: 'kk', name: 'Kazakh (Small)', filename: 'vosk-model-small-kz-0.15', size: '42 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-kz-0.15.zip' },
      { lang: 'uz', name: 'Uzbek (Small)', filename: 'vosk-model-small-uz-0.22', size: '49 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-uz-0.22.zip' },
      { lang: 'tl', name: 'Tagalog (Small)', filename: 'vosk-model-tl-ph-generic-0.6', size: '32 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-tl-ph-generic-0.6.zip' },
      { lang: 'bn', name: 'Bengali (Small)', filename: 'vosk-model-small-bn-0.5', size: '35 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-bn-0.5.zip' },
      { lang: 'eo', name: 'Esperanto (Small)', filename: 'vosk-model-small-eo-0.42', size: '42 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-eo-0.42.zip' },
      { lang: 'pa', name: 'Punjabi (Small)', filename: 'vosk-model-pa-in-0.5', size: '36 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-pa-in-0.5.zip' },
      { lang: 'tt', name: 'Tatar (Small)', filename: 'vosk-model-small-tt-0.5', size: '39 MB', installed: false, url: 'https://alphacephei.com/vosk/models/vosk-model-small-tt-0.5.zip' },
    ];

    // Check installation status
    for (const model of availableModels) {
      const modelPath = path.join(modelsDir, model.filename);
      model.installed = fs.existsSync(modelPath);
    }

    // If query is empty, return all models
    if (!query || query.trim() === '') {
      return availableModels;
    }

    // Filter models by query (case-insensitive search)
    const lowerQuery = query.toLowerCase();
    const filteredModels = availableModels.filter(model =>
      model.name.toLowerCase().includes(lowerQuery) ||
      model.lang.toLowerCase().includes(lowerQuery) ||
      model.filename.toLowerCase().includes(lowerQuery)
    );

    return filteredModels;
  });

  ipcMain.handle('model:download', async (_, modelUrl: string, modelFilename: string) => {
    const modelsDir = path.join(
      app.isPackaged ? process.resourcesPath : __dirname,
      '../models'
    );

    const mainWindow = getMainWindow();
    if (!mainWindow) {
      throw new Error('Main window not available');
    }

    try {
      const { spawn } = require('child_process');
      const tempZip = path.join(modelsDir, `${modelFilename}.zip`);

      console.log(`Starting download: ${modelUrl} -> ${tempZip}`);

      // Download using wget with better progress format
      return new Promise((resolve, reject) => {
        const wget = spawn('wget', [
          '-O', tempZip,
          '--progress=bar:force',
          '--show-progress',
          modelUrl
        ], { cwd: modelsDir });

        let lastProgress = 0;

        wget.stdout.on('data', (data: Buffer) => {
          const output = data.toString();

          // Parse wget progress bar format: "50% [=====>    ]"
          const percentMatch = output.match(/(\d+)%/);
          if (percentMatch) {
            const progress = parseInt(percentMatch[1]);
            if (progress !== lastProgress && progress >= 0 && progress <= 100) {
              lastProgress = progress;
              console.log(`📥 Download progress for ${modelFilename}: ${progress}%`);
              mainWindow.webContents.send('model:download-progress', { filename: modelFilename, progress });
            }
          }
        });

        wget.stderr.on('data', (data: Buffer) => {
          // Log any errors
          const output = data.toString();
          if (output.includes('ERROR') || output.includes('failed')) {
            console.error('wget stderr:', output);
          }
        });

        wget.on('error', (err: Error) => {
          console.error('wget spawn error:', err);
          reject(new Error(`Failed to start download: ${err.message}`));
        });

        wget.on('close', (code: number) => {
          console.log(`wget exited with code ${code}`);

          if (code === 0) {
            // Send 100% progress before extraction
            mainWindow.webContents.send('model:download-progress', { filename: modelFilename, progress: 100 });

            console.log('Starting extraction...');
            // Unzip the model
            const unzip = spawn('unzip', ['-q', tempZip], { cwd: modelsDir });

            unzip.stderr.on('data', (data: Buffer) => {
              console.error('unzip error:', data.toString());
            });

            unzip.on('close', (unzipCode: number) => {
              console.log(`unzip exited with code ${unzipCode}`);

              // Clean up zip file
              try {
                if (fs.existsSync(tempZip)) {
                  fs.unlinkSync(tempZip);
                  console.log('Cleaned up zip file');
                }
              } catch (err) {
                console.error('Failed to delete zip:', err);
              }

              if (unzipCode === 0) {
                resolve({ success: true, message: 'Model downloaded and extracted successfully' });
              } else {
                reject(new Error('Failed to extract model'));
              }
            });

            unzip.on('error', (err: Error) => {
              console.error('unzip spawn error:', err);
              reject(new Error(`Failed to start extraction: ${err.message}`));
            });
          } else {
            reject(new Error(`Download failed with exit code ${code}`));
          }
        });
      });
    } catch (error: any) {
      console.error('Download error:', error);
      throw new Error(`Download failed: ${error.message}`);
    }
  });
}

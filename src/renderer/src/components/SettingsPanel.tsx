import React, { useState, useEffect } from 'react';
import { Settings, X, Check, Save, Download, CheckCircle } from 'lucide-react';
import { cn } from '../lib/utils';
import ModelSelector from './ModelSelector';

interface Props {
  onClose: () => void;
}

interface VoskModel {
  lang: string;
  name: string;
  filename: string;
  size: string;
  installed: boolean;
  url?: string;
}

const SettingsPanel: React.FC<Props> = ({ onClose }) => {
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState('anthropic/claude-3.5-sonnet');
  const [language, setLanguage] = useState('auto');
  const [selectedVoskModel, setSelectedVoskModel] = useState('auto');
  const [saved, setSaved] = useState(false);
  const [models, setModels] = useState<VoskModel[]>([]);
  const [downloadingModel, setDownloadingModel] = useState<string | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<{ [key: string]: number }>({});

  useEffect(() => {
    loadSettings();
    loadModels();

    // Listen for download progress
    const cleanup = window.electronAPI.onModelDownloadProgress((data: { filename: string; progress: number }) => {
      console.log('📥 Download progress update:', data);
      setDownloadProgress(prev => ({ ...prev, [data.filename]: data.progress }));
    });

    // Cleanup listener on unmount
    return () => {
      if (cleanup) cleanup();
    };
  }, []);

  const loadSettings = async () => {
    try {
      const settings = await window.electronAPI.getAllSettings();
      setApiKey(settings['openrouter.apiKey'] || '');
      setModel(settings['openrouter.model'] || 'anthropic/claude-3.5-sonnet');
      setLanguage(settings['stt.language'] || 'auto');
      setSelectedVoskModel(settings['stt.voskModel'] || 'auto');
    } catch (error) {
      console.error('Failed to load settings:', error);
    }
  };

  const loadModels = async () => {
    try {
      const modelList = await window.electronAPI.listModels();
      setModels(modelList);
    } catch (error) {
      console.error('Failed to load models:', error);
    }
  };

  const handleDownloadModel = async (modelUrl: string, modelFilename: string) => {
    try {
      setDownloadingModel(modelFilename);
      setDownloadProgress(prev => ({ ...prev, [modelFilename]: 0 }));

      await window.electronAPI.downloadModel(modelUrl, modelFilename);

      // Reload models list to update installed status
      await loadModels();
      setDownloadingModel(null);
    } catch (error: any) {
      console.error('Failed to download model:', error);
      alert(`Failed to download model: ${error.message}`);
      setDownloadingModel(null);
    }
  };

  const handleSave = async () => {
    try {
      await window.electronAPI.setSetting('openrouter.apiKey', apiKey);
      await window.electronAPI.setSetting('openrouter.model', model);
      await window.electronAPI.setSetting('stt.language', language);
      await window.electronAPI.setSetting('stt.voskModel', selectedVoskModel);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (error) {
      console.error('Failed to save settings:', error);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-background/80 backdrop-blur-sm flex items-center justify-center z-50"
      onClick={onClose}
    >
      <div
        className="bg-card border border-border rounded-lg shadow-2xl w-[90%] max-w-2xl max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center w-10 h-10 rounded-lg bg-primary/20">
              <Settings className="w-5 h-5 text-primary" />
            </div>
            <h2 className="text-xl font-semibold text-foreground">Settings</h2>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-secondary transition-colors"
          >
            <X className="w-5 h-5 text-muted-foreground hover:text-foreground" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-6 space-y-6">
          <div className="space-y-3">
            <label htmlFor="api-key" className="block text-sm font-semibold text-foreground">
              OpenRouter API Key
            </label>
            <input
              id="api-key"
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="sk-or-v1-..."
              className={cn(
                "w-full px-4 py-2.5 rounded-lg border border-border bg-background text-foreground",
                "text-sm transition-colors placeholder:text-muted-foreground",
                "focus:outline-none focus:ring-2 focus:ring-ring"
              )}
            />
            <p className="text-xs text-muted-foreground">
              Get your API key from{' '}
              <a
                href="https://openrouter.ai/keys"
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary hover:underline"
              >
                OpenRouter
              </a>
            </p>
          </div>

          <div className="space-y-3">
            <label className="block text-sm font-semibold text-foreground">
              AI Model
            </label>
            <ModelSelector value={model} onChange={setModel} />
            <p className="text-xs text-muted-foreground">
              Choose the model for summarization and response generation
            </p>
          </div>

          <div className="space-y-3 pt-4 border-t border-border">
            <label htmlFor="language" className="block text-sm font-semibold text-foreground">
              Transcription Language
            </label>
            <select
              id="language"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className={cn(
                "w-full px-4 py-2.5 rounded-lg border border-border bg-background text-foreground",
                "text-sm transition-colors cursor-pointer",
                "focus:outline-none focus:ring-2 focus:ring-ring"
              )}
            >
              <option value="auto">Auto-detect (First available model)</option>
              <option value="en">English</option>
              <option value="ru">Russian</option>
              <option value="uk">Ukrainian</option>
            </select>
            <p className="text-xs text-muted-foreground">
              Choose the language for speech recognition. Download models below if needed.
            </p>
          </div>

          <div className="space-y-3">
            <label htmlFor="vosk-model" className="block text-sm font-semibold text-foreground">
              Vosk Model
            </label>
            <select
              id="vosk-model"
              value={selectedVoskModel}
              onChange={(e) => setSelectedVoskModel(e.target.value)}
              className={cn(
                "w-full px-4 py-2.5 rounded-lg border border-border bg-background text-foreground",
                "text-sm transition-colors cursor-pointer",
                "focus:outline-none focus:ring-2 focus:ring-ring"
              )}
            >
              <option value="auto">Auto (Use largest available model)</option>
              {models
                .filter((m) => m.installed)
                .map((m) => (
                  <option key={m.filename} value={m.filename}>
                    {m.name} ({m.size})
                  </option>
                ))}
            </select>
            <p className="text-xs text-muted-foreground">
              Select which installed model to use. Larger models have better accuracy but use more resources.
            </p>
          </div>

          <div className="space-y-3 pt-4 border-t border-border">
            <h3 className="text-base font-semibold text-primary">
              Language Models
            </h3>
            <div className="space-y-2">
              {models.map((modelInfo) => (
                <div
                  key={modelInfo.filename}
                  className="flex items-center justify-between p-3 rounded-lg bg-secondary/50 border border-border"
                >
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-sm text-foreground">{modelInfo.name}</span>
                      {modelInfo.installed && (
                        <CheckCircle className="w-4 h-4 text-green-500" />
                      )}
                    </div>
                    <span className="text-xs text-muted-foreground">{modelInfo.size}</span>
                  </div>
                  {!modelInfo.installed && modelInfo.url && (
                    <button
                      onClick={() => handleDownloadModel(modelInfo.url!, modelInfo.filename)}
                      disabled={downloadingModel === modelInfo.filename}
                      className={cn(
                        "flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all",
                        downloadingModel === modelInfo.filename
                          ? "bg-primary/50 text-primary-foreground cursor-not-allowed"
                          : "bg-primary text-primary-foreground hover:bg-primary/90"
                      )}
                    >
                      <Download className="w-4 h-4" />
                      {downloadingModel === modelInfo.filename
                        ? `${downloadProgress[modelInfo.filename] || 0}%`
                        : 'Download'}
                    </button>
                  )}
                  {modelInfo.installed && (
                    <span className="text-sm text-green-500 font-medium">Installed</span>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-3 pt-4 border-t border-border">
            <h3 className="text-base font-semibold text-primary">
              Speaker Diarization Setup
            </h3>
            <div className="text-sm text-foreground/90 leading-relaxed space-y-3">
              <p>To enable speaker identification:</p>
              <ol className="space-y-2 ml-5 list-decimal">
                <li>
                  Create a HuggingFace account at{' '}
                  <a
                    href="https://huggingface.co"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary hover:underline"
                  >
                    huggingface.co
                  </a>
                </li>
                <li>
                  Accept terms at{' '}
                  <a
                    href="https://huggingface.co/pyannote/speaker-diarization-3.1"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary hover:underline"
                  >
                    pyannote model page
                  </a>
                </li>
                <li>
                  Generate a token at{' '}
                  <a
                    href="https://huggingface.co/settings/tokens"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary hover:underline"
                  >
                    settings/tokens
                  </a>
                </li>
                <li>
                  Set environment variable:{' '}
                  <code className="px-2 py-1 bg-secondary rounded text-xs font-mono text-primary">
                    export HUGGINGFACE_TOKEN=your_token
                  </code>
                </li>
              </ol>
            </div>
          </div>
        </div>

        <div className="flex justify-end px-6 py-4 border-t border-border">
          <button
            onClick={handleSave}
            className={cn(
              "flex items-center gap-2 px-6 py-2.5 rounded-lg font-semibold text-sm transition-all",
              "bg-primary text-primary-foreground hover:bg-primary/90",
              "hover:-translate-y-0.5 hover:shadow-lg",
              saved && "bg-primary/80"
            )}
          >
            {saved ? (
              <>
                <Check className="w-4 h-4" />
                <span>Saved</span>
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                <span>Save Settings</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

export default SettingsPanel;

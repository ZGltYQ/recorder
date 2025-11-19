import React, { useState, useEffect, useCallback } from 'react';
import { Monitor, Mic, RefreshCw, Circle, Play, Laptop } from 'lucide-react';
import { cn } from '../lib/utils';

interface AudioSource {
  name: string;
  description: string;
  index: number;
  isMonitor: boolean;
  type: 'hardware' | 'monitor' | 'application';
  processId?: number;
  sinkInputId?: number;
  iconName?: string;
}

interface Props {
  isRecording: boolean;
  currentSource: string | null;
  onStart: (sourceName: string, sourceType: 'hardware' | 'monitor' | 'application') => void;
  onStop: () => void;
}

const AudioSourceSelector: React.FC<Props> = ({
  isRecording,
  currentSource,
  onStart,
  onStop,
}) => {
  const [sources, setSources] = useState<AudioSource[]>([]);
  const [selectedSource, setSelectedSource] = useState<string>('');
  const [loading, setLoading] = useState(false);

  const loadSources = useCallback(async () => {
    try {
      setLoading(true);
      const audioSources = await window.electronAPI.listAudioSources();
      setSources(audioSources);

      // Auto-select first monitor source
      const defaultSource = audioSources.find((s: AudioSource) => s.isMonitor);
      if (defaultSource && !selectedSource) {
        setSelectedSource(defaultSource.name);
      }
    } catch (error) {
      console.error('Failed to load audio sources:', error);
    } finally {
      setLoading(false);
    }
  }, [selectedSource]);

  useEffect(() => {
    loadSources();
  }, [loadSources]);

  const handleToggleRecording = () => {
    if (isRecording) {
      onStop();
    } else {
      if (selectedSource) {
        // Find the source type
        const source = sources.find(s => s.name === selectedSource);
        const sourceType = source?.type || 'hardware';

        // Pass source name and type to parent
        onStart(selectedSource, sourceType);
      }
    }
  };

  const getSourceIcon = (source: AudioSource) => {
    if (source.type === 'application') {
      return <Laptop className="w-4 h-4 text-accent-foreground" />;
    } else if (source.isMonitor || source.type === 'monitor') {
      return <Monitor className="w-4 h-4 text-muted-foreground" />;
    } else {
      return <Mic className="w-4 h-4 text-muted-foreground" />;
    }
  };

  // Group sources by type
  const hardwareSources = sources.filter(s => s.type === 'hardware');
  const monitorSources = sources.filter(s => s.type === 'monitor');
  const applicationSources = sources.filter(s => s.type === 'application');

  return (
    <div className="flex items-center gap-3 flex-wrap flex-1">
      <div className="flex items-center gap-2 flex-1 min-w-[300px]">
        <label htmlFor="audio-source" className="text-sm font-medium whitespace-nowrap">
          Audio Source:
        </label>
        <div className="relative flex-1">
          <select
            id="audio-source"
            value={selectedSource}
            onChange={(e) => setSelectedSource(e.target.value)}
            disabled={isRecording || loading}
            className={cn(
              "w-full px-3 py-2 pr-8 rounded-lg border border-border bg-background text-foreground",
              "text-sm font-medium transition-colors cursor-pointer",
              "focus:outline-none focus:ring-2 focus:ring-ring",
              "disabled:opacity-50 disabled:cursor-not-allowed",
              "appearance-none"
            )}
          >
            <option value="">Select audio source...</option>

            {hardwareSources.length > 0 && (
              <optgroup label="Hardware Sources">
                {hardwareSources.map((source) => (
                  <option key={source.name} value={source.name}>
                    🎤 {source.description || source.name}
                  </option>
                ))}
              </optgroup>
            )}

            {monitorSources.length > 0 && (
              <optgroup label="System Audio">
                {monitorSources.map((source) => (
                  <option key={source.name} value={source.name}>
                    🖥️ {source.description || source.name}
                  </option>
                ))}
              </optgroup>
            )}

            {applicationSources.length > 0 && (
              <optgroup label="Running Applications">
                {applicationSources.map((source) => (
                  <option key={source.name} value={source.name}>
                    💻 {source.description}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
            {loading ? (
              <RefreshCw className="w-4 h-4 text-muted-foreground animate-spin" />
            ) : (
              <div className="w-4 h-4 text-muted-foreground">
                {selectedSource && sources.find(s => s.name === selectedSource) &&
                  getSourceIcon(sources.find(s => s.name === selectedSource)!)}
              </div>
            )}
          </div>
        </div>
        <button
          onClick={loadSources}
          disabled={isRecording || loading}
          className={cn(
            "p-2 rounded-lg border border-border bg-secondary hover:bg-secondary/80",
            "transition-colors",
            "disabled:opacity-50 disabled:cursor-not-allowed"
          )}
          title="Refresh sources"
        >
          <RefreshCw className={cn("w-4 h-4", loading && "animate-spin")} />
        </button>
      </div>

      <button
        onClick={handleToggleRecording}
        disabled={!selectedSource && !isRecording}
        className={cn(
          "flex items-center gap-2 px-6 py-2 rounded-lg font-semibold text-sm transition-all",
          "disabled:opacity-50 disabled:cursor-not-allowed",
          isRecording
            ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
            : "bg-primary text-primary-foreground hover:bg-primary/90 hover:-translate-y-0.5 hover:shadow-lg"
        )}
      >
        {isRecording ? (
          <>
            <Circle className="w-4 h-4 fill-current animate-pulse-slow" />
            <span>Stop Recording</span>
          </>
        ) : (
          <>
            <Play className="w-4 h-4 fill-current" />
            <span>Start Recording</span>
          </>
        )}
      </button>
    </div>
  );
};

export default AudioSourceSelector;

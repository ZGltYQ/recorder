import React, { useEffect, useRef, useState } from 'react';
import { Mic, User, Lightbulb, Download, Trash2 } from 'lucide-react';
import { cn } from '../lib/utils';
import './TranscriptionView.css';

interface TranscriptionMessage {
  text: string;
  speaker?: string;
  timestamp: number;
  isFinal: boolean;
  id?: string;
  speakerStatus?: 'pending' | 'identified' | 'unknown';
}

interface Props {
  transcriptions: TranscriptionMessage[];
  isRecording: boolean;
  onRequestAISuggestion?: (message: TranscriptionMessage) => void;
  onExport?: () => void;
  onClear?: () => void;
}

const SPEAKER_COLORS = [
  'hsl(217.2 91.2% 59.8%)', // Primary blue
  'hsl(0 84.2% 60.2%)',     // Red
  'hsl(142.1 76.2% 36.3%)', // Green
  'hsl(38 92% 50%)',        // Orange
  'hsl(280 100% 70%)',      // Purple
  'hsl(174 72% 56%)',       // Turquoise
  'hsl(25 95% 53%)',        // Carrot
  'hsl(217.2 32.6% 17.5%)', // Dark gray
];

const TranscriptionView: React.FC<Props> = ({ transcriptions, isRecording, onRequestAISuggestion, onExport, onClear }) => {
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [speakerColorMap, setSpeakerColorMap] = useState<Map<string, string>>(new Map());
  const hasTranscriptions = transcriptions.length > 0;

  // Auto-scroll to bottom when new transcriptions arrive
  useEffect(() => {
    // Method 1: Use scrollIntoView with the dummy element at the bottom
    messagesEndRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'end'
    });

    // Method 2: Also try direct scrollTop manipulation as fallback
    if (containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight;
    }
  }, [transcriptions]);

  const getSpeakerColor = (speaker: string | undefined): string => {
    if (!speaker) return 'hsl(var(--muted-foreground))';

    if (!speakerColorMap.has(speaker)) {
      const colorIndex = speakerColorMap.size % SPEAKER_COLORS.length;
      setSpeakerColorMap(new Map(speakerColorMap).set(speaker, SPEAKER_COLORS[colorIndex]));
    }

    return speakerColorMap.get(speaker)!;
  };

  const formatTimestamp = (timestamp: number): string => {
    if (!timestamp || isNaN(timestamp) || timestamp <= 0) {
      return new Date().toLocaleTimeString();
    }
    const date = new Date(timestamp);
    if (isNaN(date.getTime())) {
      return new Date().toLocaleTimeString();
    }
    return date.toLocaleTimeString();
  };

  return (
    <div className="absolute inset-0 flex flex-col">
      {/* Toolbar - only show when there are transcriptions */}
      {hasTranscriptions && (onExport || onClear) && (
        <div className="flex-shrink-0 px-6 py-2 border-b border-border flex justify-end gap-2">
          {onExport && (
            <button
              onClick={onExport}
              className="flex items-center gap-2 px-3 py-1.5 rounded-md text-sm font-medium transition-colors bg-primary/10 text-primary hover:bg-primary/20"
              title="Export transcription to JSON"
            >
              <Download className="w-4 h-4" />
              Export
            </button>
          )}
          {onClear && (
            <button
              onClick={onClear}
              className="flex items-center gap-2 px-3 py-1.5 rounded-md text-sm font-medium transition-colors bg-destructive/10 text-destructive hover:bg-destructive/20"
              title="Clear all transcriptions"
            >
              <Trash2 className="w-4 h-4" />
              Clear
            </button>
          )}
        </div>
      )}

      {/* Transcriptions */}
      <div className="flex-1 overflow-y-auto transcription-scrollbar" ref={containerRef}>
        <div className="px-6 py-4">
          {transcriptions.length === 0 ? (
          <div className="flex flex-col items-center justify-center min-h-[400px] text-center gap-4">
            {isRecording ? (
              <>
                <div className="flex items-center justify-center w-16 h-16 rounded-full bg-primary/20 animate-pulse-slow">
                  <Mic className="w-8 h-8 text-primary" />
                </div>
                <p className="text-muted-foreground">Listening for speech...</p>
              </>
            ) : (
              <>
                <div className="flex items-center justify-center w-16 h-16 rounded-full bg-muted">
                  <Mic className="w-8 h-8 text-muted-foreground" />
                </div>
                <div className="text-muted-foreground space-y-1">
                  <p>No transcriptions yet.</p>
                  <p className="text-sm">Select an audio source and start recording to begin.</p>
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {transcriptions.map((msg) => (
              <div
                key={msg.id}
                className={cn(
                  "rounded-lg p-4 border-l-4 transition-all",
                  msg.isFinal
                    ? "bg-card border-l-primary shadow-sm"
                    : "bg-card/70 border-l-primary/40 opacity-80 italic"
                )}
              >
                <div className="flex justify-between items-center mb-2">
                  <div className="flex items-center gap-2">
                    <div
                      className="flex items-center justify-center w-6 h-6 rounded-full"
                      style={{ backgroundColor: getSpeakerColor(msg.speaker) + '20' }}
                    >
                      <User
                        className="w-4 h-4"
                        style={{ color: getSpeakerColor(msg.speaker) }}
                      />
                    </div>
                    <span
                      className="font-semibold text-sm flex items-center gap-2"
                      style={{ color: getSpeakerColor(msg.speaker) }}
                    >
                      {msg.speakerStatus === 'pending' ? (
                        <>
                          <span className="opacity-60">Identifying speaker</span>
                          <span className="inline-flex gap-0.5">
                            <span className="w-1 h-1 bg-current rounded-full animate-bounce" style={{ animationDelay: '0ms' }}></span>
                            <span className="w-1 h-1 bg-current rounded-full animate-bounce" style={{ animationDelay: '150ms' }}></span>
                            <span className="w-1 h-1 bg-current rounded-full animate-bounce" style={{ animationDelay: '300ms' }}></span>
                          </span>
                        </>
                      ) : (
                        msg.speaker || 'Unknown'
                      )}
                    </span>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {formatTimestamp(msg.timestamp)}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <div className="text-sm leading-relaxed text-foreground break-words flex-1">
                    {msg.text}
                  </div>
                  {msg.isFinal && onRequestAISuggestion && (
                    <button
                      onClick={() => onRequestAISuggestion(msg)}
                      className="flex-shrink-0 p-1.5 rounded-md hover:bg-secondary/80 transition-colors group"
                      title="Get AI suggestion for this message"
                      aria-label="Get AI suggestion"
                    >
                      <Lightbulb className="w-4 h-4 text-primary/60 group-hover:text-primary transition-colors" />
                    </button>
                  )}
                </div>
              </div>
            ))}
            {/* Dummy element for auto-scrolling */}
            <div ref={messagesEndRef} />
          </div>
        )}
        </div>
      </div>
    </div>
  );
};

export default TranscriptionView;

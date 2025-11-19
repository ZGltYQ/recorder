import React, { useState, useEffect } from 'react';
import { Mic, Settings, X, FileText, AlertTriangle } from 'lucide-react';
import AudioSourceSelector from './components/AudioSourceSelector';
import TranscriptionView from './components/TranscriptionView';
import AISuggestionsPanel from './components/AISuggestionsPanel';
import SettingsPanel from './components/SettingsPanel';
import { cn } from './lib/utils';

interface TranscriptionMessage {
  text: string;
  speaker?: string;
  timestamp: number;
  isFinal: boolean;
  id?: string;
  messageId?: string;
  speakerStatus?: 'pending' | 'identified' | 'unknown';
}

interface AISuggestion {
  id: string;
  question: string;
  response: string;
  timestamp: number;
}

// Helper function to normalize text for comparison
const normalizeText = (text: string): string => {
  return text
    .toLowerCase()
    .trim()
    .replace(/[.,/#!$%^&*;:{}=\-_`~()]/g, '') // Remove punctuation
    .replace(/\s+/g, ' '); // Normalize whitespace
};

// Helper function for fuzzy text matching
const fuzzyMatch = (text1: string, text2: string): boolean => {
  const t1 = normalizeText(text1);
  const t2 = normalizeText(text2);

  // Exact match (normalized)
  if (t1 === t2) {
    console.log(`  ✓ Exact match (normalized): "${t1}"`);
    return true;
  }

  // Check if one text starts with the other (common for partial -> final transitions)
  if (t1.startsWith(t2) || t2.startsWith(t1)) {
    console.log(`  ✓ Prefix match: "${t1}" vs "${t2}"`);
    return true;
  }

  // Calculate word-level similarity
  const words1 = t1.split(/\s+/).filter(w => w.length > 0);
  const words2 = t2.split(/\s+/).filter(w => w.length > 0);

  // If one is much shorter, check if it's a prefix
  const minLength = Math.min(words1.length, words2.length);
  if (minLength === 0) return false;

  // Count matching words at the start
  let matchingWords = 0;
  for (let i = 0; i < minLength; i++) {
    if (words1[i] === words2[i]) {
      matchingWords++;
    } else {
      break;
    }
  }

  // Consider it a match if 70% or more of the shorter text matches
  const similarity = matchingWords / minLength;
  const isMatch = similarity >= 0.7;

  if (isMatch) {
    console.log(`  ✓ Word similarity match: ${(similarity * 100).toFixed(0)}% (${matchingWords}/${minLength} words)`);
  }

  return isMatch;
};

function App() {
  const [isRecording, setIsRecording] = useState(false);
  const [currentSource, setCurrentSource] = useState<string | null>(null);
  const [transcriptions, setTranscriptions] = useState<TranscriptionMessage[]>([]);
  const [aiSuggestions, setAISuggestions] = useState<AISuggestion[]>([]);
  const [showSettings, setShowSettings] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const messageIdCounter = React.useRef(0);
  const speakerTimeouts = React.useRef<Map<string, NodeJS.Timeout>>(new Map());

  // Cleanup old partial results (grey blocks) that never got finalized
  useEffect(() => {
    const cleanupInterval = setInterval(() => {
      setTranscriptions(prev => {
        const now = Date.now();
        const filtered = prev.filter(msg => {
          // Keep all final results
          if (msg.isFinal) return true;

          // Remove partials older than 10 seconds
          const age = now - msg.timestamp;
          if (age > 10000) {
            console.log(`🧹 Cleaning up old partial result: "${msg.text}" (${age}ms old)`);
            return false;
          }

          return true;
        });

        return filtered.length !== prev.length ? filtered : prev;
      });
    }, 5000); // Run cleanup every 5 seconds

    return () => clearInterval(cleanupInterval);
  }, []);

  // Initialize Electron API listeners
  useEffect(() => {
    if (!window.electronAPI) {
      setError('Electron API not available. Please run in Electron.');
      return;
    }

    // Listen for transcriptions
    window.electronAPI.onTranscription((data: TranscriptionMessage) => {
      console.log(`🔔 RAW transcription - text: "${data.text.substring(0, 50)}...", isFinal: ${data.isFinal}, messageId: ${data.messageId}`);

      setTranscriptions(prev => {
        // If it's a partial result, update the last entry if it's also partial
        if (!data.isFinal && prev.length > 0 && !prev[prev.length - 1].isFinal) {
          const newTranscriptions = [...prev];
          // Keep the same ID for partial updates
          newTranscriptions[newTranscriptions.length - 1] = {
            ...data,
            id: prev[prev.length - 1].id,
            speakerStatus: prev[prev.length - 1].speakerStatus
          };
          console.log(`📝 Updated partial result at index ${prev.length - 1}`);
          return newTranscriptions;
        }

        // For final results, check for duplicates and similar partials
        if (data.isFinal && prev.length > 0) {
          const newTranscriptions = [...prev];

          // Check last 3 messages for similar partials to remove
          console.log(`🔍 Checking for similar partials (last ${Math.min(3, newTranscriptions.length)} messages)...`);
          for (let i = newTranscriptions.length - 1; i >= Math.max(0, newTranscriptions.length - 3); i--) {
            const msg = newTranscriptions[i];

            // Skip if it's already a final result
            if (msg.isFinal) continue;

            // Use fuzzy matching to check if this partial is similar to the incoming final
            console.log(`  Comparing with partial[${i}]: "${msg.text.substring(0, 50)}..."`);
            if (fuzzyMatch(data.text, msg.text)) {
              console.log(`🎯 Fuzzy match found - removing partial at index ${i}`);
              // Remove the partial message
              newTranscriptions.splice(i, 1);
              break; // Only remove one partial per final
            }
          }

          // Check last 5 messages for exact duplicates (with better normalization)
          console.log(`🔍 Checking for duplicate finals (last ${Math.min(5, newTranscriptions.length)} messages)...`);
          for (let i = newTranscriptions.length - 1; i >= Math.max(0, newTranscriptions.length - 5); i--) {
            const msg = newTranscriptions[i];

            // Skip partials
            if (!msg.isFinal) continue;

            const timeDiff = Math.abs(data.timestamp - msg.timestamp);
            const normalizedNew = normalizeText(data.text);
            const normalizedExisting = normalizeText(msg.text);

            // Check for duplicates within 3-second window with normalized text
            if (timeDiff < 3000 && normalizedNew === normalizedExisting) {
              console.log(`⏭️ Skipping duplicate final result (time diff: ${timeDiff}ms)`);
              return prev;
            }

            // Also check by messageId if available
            if (data.messageId && msg.id === data.messageId) {
              console.log(`⏭️ Skipping duplicate by messageId: ${data.messageId}`);
              return prev;
            }
          }

          // Add the final message with proper ID preservation
          const messageId = data.messageId || `msg_${messageIdCounter.current++}`;

          // Log ID handling for debugging
          if (data.messageId) {
            console.log(`📨 Adding final - preserving Python messageId: ${messageId}`);
          } else {
            console.warn(`⚠️ No messageId from Python, generated fallback: ${messageId}`);
          }

          const newMessage: TranscriptionMessage = {
            ...data,
            id: messageId,
            speakerStatus: 'pending' // Start as pending, will be updated when speaker identified
          };

          // Set timeout to mark as 'unknown' if speaker not identified within 20 seconds
          const timeoutId = setTimeout(() => {
            console.log(`⏱️ Speaker timeout for message ${messageId} - marking as unknown`);
            setTranscriptions(current => {
              return current.map(msg => {
                if (msg.id === messageId && msg.speakerStatus === 'pending') {
                  return { ...msg, speakerStatus: 'unknown' };
                }
                return msg;
              });
            });
          }, 20000);

          speakerTimeouts.current.set(messageId, timeoutId);

          return [...newTranscriptions, newMessage];
        }

        // Add new partial or first message
        const messageId = data.messageId || `msg_${messageIdCounter.current++}`;
        console.log(`📨 New ${data.isFinal ? 'final' : 'partial'} - messageId: ${messageId}`);

        return [...prev, {
          ...data,
          id: messageId,
          speakerStatus: data.isFinal ? 'pending' : undefined
        }];
      });
    });

    // Listen for speaker updates from diarization
    window.electronAPI.onSpeakerUpdate((updates: Array<{messageId: string, speaker: string}>) => {
      console.log(`🎤 Received ${updates.length} speaker update(s):`, updates);

      setTranscriptions(prev => {
        const updated = [...prev];
        console.log(`📋 Current transcriptions: ${prev.length} messages, IDs: [${prev.map(m => m.id).join(', ')}]`);

        let updatedCount = 0;
        let notFoundCount = 0;

        updates.forEach(update => {
          const index = updated.findIndex(msg => msg.id === update.messageId);
          console.log(`🔍 Looking for messageId: ${update.messageId}, found at index: ${index}`);

          if (index !== -1) {
            // Clear the timeout since speaker was identified
            const timeoutId = speakerTimeouts.current.get(update.messageId);
            if (timeoutId) {
              clearTimeout(timeoutId);
              speakerTimeouts.current.delete(update.messageId);
              console.log(`⏱️ Cleared timeout for message ${update.messageId}`);
            }

            // Update message with speaker info
            updated[index] = {
              ...updated[index],
              speaker: update.speaker,
              speakerStatus: 'identified'
            };
            updatedCount++;
            console.log(`✅ Updated message ${update.messageId} with speaker: ${update.speaker}`);
          } else {
            notFoundCount++;
            console.error(`❌ Message ${update.messageId} not found! Available IDs: [${prev.map(m => m.id).join(', ')}]`);
          }
        });

        console.log(`📊 Speaker update summary: ${updatedCount} updated, ${notFoundCount} not found`);
        return updated;
      });
    });

    // Listen for AI suggestions
    window.electronAPI.onAISuggestion((data: AISuggestion) => {
      setAISuggestions(prev => [...prev, data]);
    });

    // Listen for audio errors
    window.electronAPI.onAudioError((errorMsg: string) => {
      setError(errorMsg);
    });

    // Check recording status on mount
    window.electronAPI.getRecordingStatus().then(status => {
      setIsRecording(status.isRecording);
      setCurrentSource(status.currentSource);
    });

    return () => {
      // Clean up all speaker timeouts
      // eslint-disable-next-line react-hooks/exhaustive-deps
      const timeouts = speakerTimeouts.current;
      timeouts.forEach(timeout => clearTimeout(timeout));
      timeouts.clear();

      window.electronAPI.removeTranscriptionListener();
      window.electronAPI.removeSpeakerUpdateListener();
      window.electronAPI.removeAISuggestionListener();
      window.electronAPI.removeAudioErrorListener();
    };
  }, []);

  const handleStartRecording = async (sourceName: string, sourceType: 'hardware' | 'monitor' | 'application') => {
    try {
      setError(null);
      await window.electronAPI.startRecording(sourceName, sourceType);
      setIsRecording(true);
      setCurrentSource(sourceName);
    } catch (err: any) {
      setError(err.message || 'Failed to start recording');
    }
  };

  const handleStopRecording = async () => {
    try {
      await window.electronAPI.stopRecording();
      setIsRecording(false);
      setCurrentSource(null);
    } catch (err: any) {
      setError(err.message || 'Failed to stop recording');
    }
  };

  const handleClearTranscriptions = async () => {
    try {
      await window.electronAPI.clearConversation();
      setTranscriptions([]);
      setAISuggestions([]);

      // Clear all pending speaker timeouts
      speakerTimeouts.current.forEach(timeout => clearTimeout(timeout));
      speakerTimeouts.current.clear();
    } catch (err: any) {
      setError(err.message || 'Failed to clear conversation');
    }
  };

  const handleExportTranscriptions = async () => {
    try {
      const result = await window.electronAPI.exportConversation();
      if (result.canceled) {
        // User canceled the export dialog
        return;
      }
      if (result.success && result.filePath) {
        console.log(`✅ Successfully exported to ${result.filePath}`);
        // Could show a success message to the user here if desired
      }
    } catch (err: any) {
      setError(err.message || 'Failed to export conversation');
    }
  };

  const handleSummarize = async () => {
    try {
      const result = await window.electronAPI.summarizeConversation();
      // Add summary as an AI suggestion
      setAISuggestions(prev => [
        ...prev,
        {
          id: `summary-${Date.now()}`,
          question: 'Conversation Summary',
          response: result.summary,
          timestamp: Date.now(),
        },
      ]);
    } catch (err: any) {
      setError(err.message || 'Failed to summarize conversation');
    }
  };

  const handleRequestAISuggestion = async (message: TranscriptionMessage) => {
    try {
      // Trigger AI suggestion generation for the specific message
      // The response will be received via the onAISuggestion listener
      console.log(`💡 Requesting AI suggestion for message: "${message.text}"`);

      // Use the existing conversation manager to generate a response
      // This will trigger the AI suggestion based on conversation context
      await window.electronAPI.requestAISuggestion(message);
    } catch (err: any) {
      console.error('Failed to request AI suggestion:', err);
      setError(err.message || 'Failed to request AI suggestion');
    }
  };

  return (
    <div className="flex flex-col h-screen bg-background text-foreground">
      {/* Header */}
      <header className="flex items-center justify-between px-6 py-4 border-b border-border bg-card">
        <div className="flex items-center gap-3">
          <div className={cn(
            "p-2 rounded-lg transition-colors",
            isRecording ? "bg-destructive/20 text-destructive" : "bg-primary/20 text-primary"
          )}>
            <Mic className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-semibold">Audio Recorder STT</h1>
            {isRecording && currentSource && (
              <p className="text-sm text-muted-foreground">Recording from {currentSource}</p>
            )}
          </div>
        </div>
        <button
          onClick={() => setShowSettings(!showSettings)}
          className="flex items-center gap-2 px-4 py-2 rounded-lg bg-secondary hover:bg-secondary/80 transition-colors"
        >
          <Settings className="w-4 h-4" />
          <span className="text-sm font-medium">Settings</span>
        </button>
      </header>

      {/* Error Banner */}
      {error && (
        <div className="flex items-center justify-between px-6 py-3 bg-destructive/10 border-b border-destructive/20">
          <div className="flex items-center gap-2 text-destructive">
            <AlertTriangle className="w-4 h-4" />
            <span className="text-sm">{error}</span>
          </div>
          <button
            onClick={() => setError(null)}
            className="p-1 rounded hover:bg-destructive/20 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 flex flex-col overflow-hidden">
        {/* Control Panel */}
        <div className="px-6 py-4 border-b border-border bg-card/50 flex-shrink-0">
          <div className="flex items-center gap-4">
            <div className="flex-1">
              <AudioSourceSelector
                isRecording={isRecording}
                currentSource={currentSource}
                onStart={handleStartRecording}
                onStop={handleStopRecording}
              />
            </div>

            <button
              onClick={handleSummarize}
              disabled={transcriptions.length === 0 || isRecording}
              className={cn(
                "flex items-center gap-2 px-4 py-2 rounded-lg font-medium text-sm transition-colors",
                "bg-primary text-primary-foreground",
                transcriptions.length === 0 || isRecording
                  ? "opacity-50 cursor-not-allowed"
                  : "hover:bg-primary/90"
              )}
            >
              <FileText className="w-4 h-4" />
              <span>Summarize</span>
            </button>
          </div>
        </div>

        {/* Content Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-[2fr,1fr] flex-1 min-h-0 overflow-hidden">
          <div className="flex flex-col h-full border-r border-border">
            <div className="px-6 py-3 border-b border-border flex-shrink-0">
              <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
                Live Transcription
              </h2>
            </div>
            <div className="flex-1 min-h-0 overflow-hidden relative">
              <TranscriptionView
                transcriptions={transcriptions}
                isRecording={isRecording}
                onRequestAISuggestion={handleRequestAISuggestion}
                onExport={handleExportTranscriptions}
                onClear={handleClearTranscriptions}
              />
            </div>
          </div>

          <div className="flex flex-col h-full">
            <div className="px-6 py-3 border-b border-border flex-shrink-0">
              <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
                AI Suggestions
              </h2>
            </div>
            <div className="flex-1 min-h-0 overflow-hidden relative">
              <AISuggestionsPanel suggestions={aiSuggestions} />
            </div>
          </div>
        </div>
      </main>

      {/* Settings Panel */}
      {showSettings && (
        <SettingsPanel onClose={() => setShowSettings(false)} />
      )}
    </div>
  );
}

export default App;

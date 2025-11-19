import React, { useState, useEffect, useRef } from 'react';
import { Lightbulb, HelpCircle, Check, Clipboard } from 'lucide-react';
import { cn } from '../lib/utils';
import './AISuggestionsPanel.css';

interface AISuggestion {
  id: string;
  question: string;
  response: string;
  timestamp: number;
}

interface Props {
  suggestions: AISuggestion[];
}

const AISuggestionsPanel: React.FC<Props> = ({ suggestions }) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const suggestionsEndRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to bottom when new suggestions arrive
  useEffect(() => {
    // Method 1: Use scrollIntoView with the dummy element at the bottom
    suggestionsEndRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'end'
    });

    // Method 2: Also try direct scrollTop manipulation as fallback
    if (containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight;
    }
  }, [suggestions]);

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text).then(() => {
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    });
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
      {suggestions.length === 0 ? (
        <div className="flex flex-col items-center justify-center h-full text-center px-8 py-12 gap-3">
          <div className="flex items-center justify-center w-16 h-16 rounded-full bg-accent/20">
            <Lightbulb className="w-8 h-8 text-accent-foreground" />
          </div>
          <div className="space-y-2">
            <p className="text-muted-foreground">
              AI-generated responses will appear here when questions are detected.
            </p>
            <p className="text-xs text-muted-foreground/70">
              Make sure to configure your OpenRouter API key in settings.
            </p>
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4 suggestions-scrollbar" ref={containerRef}>
          {suggestions.map((suggestion) => (
            <div
              key={suggestion.id}
              className="bg-card rounded-lg p-4 border border-border hover:border-border/80 transition-colors"
            >
              <div className="flex justify-between items-center mb-3">
                <div className="flex items-center gap-2">
                  <div className="flex items-center justify-center w-8 h-8 rounded-full bg-accent/20">
                    <HelpCircle className="w-4 h-4 text-accent-foreground" />
                  </div>
                </div>
                <span className="text-xs text-muted-foreground">
                  {formatTimestamp(suggestion.timestamp)}
                </span>
              </div>

              <div className="mb-4">
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-xs font-semibold text-primary uppercase tracking-wide">
                    Question
                  </span>
                </div>
                <p className="text-sm text-foreground/90 italic leading-relaxed">
                  {suggestion.question}
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-primary uppercase tracking-wide">
                    Suggested Response
                  </span>
                  <button
                    className={cn(
                      "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all",
                      "border border-border hover:bg-secondary",
                      copiedId === suggestion.id && "bg-primary/20 border-primary"
                    )}
                    onClick={() => handleCopy(suggestion.response, suggestion.id)}
                    title="Copy to clipboard"
                  >
                    {copiedId === suggestion.id ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Clipboard className="w-3.5 h-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
                <div className="bg-secondary/50 rounded-md p-3 border-l-4 border-l-primary">
                  <p className="text-sm text-foreground leading-relaxed whitespace-pre-wrap">
                    {suggestion.response}
                  </p>
                </div>
              </div>
            </div>
          ))}
          {/* Dummy element for auto-scrolling */}
          <div ref={suggestionsEndRef} />
        </div>
      )}
    </div>
  );
};

export default AISuggestionsPanel;

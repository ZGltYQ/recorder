import React, { useState, useEffect, useMemo } from 'react';
import { Search, Loader2, AlertCircle, RefreshCw } from 'lucide-react';
import { cn } from '../lib/utils';

interface OpenRouterModel {
  id: string;
  name: string;
  description?: string;
  pricing: {
    prompt: string;
    completion: string;
  };
  context_length: number;
  architecture?: {
    modality?: string;
  };
}

interface ModelSelectorProps {
  value: string;
  onChange: (modelId: string) => void;
  className?: string;
}

const CACHE_KEY = 'openrouter_models_cache';
const CACHE_EXPIRY_MS = 24 * 60 * 60 * 1000; // 24 hours

const ModelSelector: React.FC<ModelSelectorProps> = ({ value, onChange, className }) => {
  const [models, setModels] = useState<OpenRouterModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    loadModels();
  }, []);

  const loadModels = async () => {
    try {
      setLoading(true);
      setError(null);

      // Try to load from cache first
      const cached = localStorage.getItem(CACHE_KEY);
      if (cached) {
        const { data, timestamp } = JSON.parse(cached);
        const age = Date.now() - timestamp;
        if (age < CACHE_EXPIRY_MS) {
          setModels(data);
          setLoading(false);
          return;
        }
      }

      // Fetch from API
      const response = await fetch('https://openrouter.ai/api/v1/models');
      if (!response.ok) {
        throw new Error(`Failed to fetch models: ${response.statusText}`);
      }

      const result = await response.json();
      const modelList = result.data || [];

      // Cache the results
      localStorage.setItem(
        CACHE_KEY,
        JSON.stringify({
          data: modelList,
          timestamp: Date.now()
        })
      );

      setModels(modelList);
    } catch (err) {
      console.error('Failed to load models:', err);
      setError(err instanceof Error ? err.message : 'Failed to load models');

      // Fallback to default models if API fails
      const fallbackModels: OpenRouterModel[] = [
        {
          id: 'anthropic/claude-3.5-sonnet',
          name: 'Claude 3.5 Sonnet',
          pricing: { prompt: '0', completion: '0' },
          context_length: 200000
        },
        {
          id: 'anthropic/claude-3-opus',
          name: 'Claude 3 Opus',
          pricing: { prompt: '0', completion: '0' },
          context_length: 200000
        },
        {
          id: 'anthropic/claude-3-haiku',
          name: 'Claude 3 Haiku',
          pricing: { prompt: '0', completion: '0' },
          context_length: 200000
        },
        {
          id: 'openai/gpt-4-turbo',
          name: 'GPT-4 Turbo',
          pricing: { prompt: '0', completion: '0' },
          context_length: 128000
        },
        {
          id: 'openai/gpt-3.5-turbo',
          name: 'GPT-3.5 Turbo',
          pricing: { prompt: '0', completion: '0' },
          context_length: 16385
        },
        {
          id: 'google/gemini-pro',
          name: 'Gemini Pro',
          pricing: { prompt: '0', completion: '0' },
          context_length: 32768
        }
      ];
      setModels(fallbackModels);
    } finally {
      setLoading(false);
    }
  };

  const handleRefresh = () => {
    localStorage.removeItem(CACHE_KEY);
    loadModels();
  };

  const filteredModels = useMemo(() => {
    if (!searchTerm.trim()) {
      return models;
    }

    const term = searchTerm.toLowerCase();
    return models.filter(
      (model) =>
        model.id.toLowerCase().includes(term) ||
        model.name.toLowerCase().includes(term) ||
        model.description?.toLowerCase().includes(term)
    );
  }, [models, searchTerm]);

  const selectedModel = models.find((m) => m.id === value);

  const formatPrice = (price: string) => {
    const num = parseFloat(price);
    if (num === 0) return 'Free';
    if (num < 0.001) return `$${(num * 1000000).toFixed(2)}/1M`;
    return `$${num.toFixed(6)}`;
  };

  if (loading) {
    return (
      <div className={cn("flex items-center gap-2 text-muted-foreground text-sm", className)}>
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Loading models...</span>
      </div>
    );
  }

  return (
    <div className={cn("space-y-2", className)}>
      <div className="relative">
        <button
          onClick={() => setIsOpen(!isOpen)}
          className={cn(
            "w-full px-4 py-2.5 rounded-lg border border-border bg-background text-foreground",
            "text-sm transition-colors text-left flex items-center justify-between",
            "focus:outline-none focus:ring-2 focus:ring-ring"
          )}
        >
          <div className="flex-1 min-w-0">
            <div className="font-medium truncate">{selectedModel?.name || value}</div>
            {selectedModel && (
              <div className="text-xs text-muted-foreground mt-0.5">
                {selectedModel.id} • {selectedModel.context_length.toLocaleString()} tokens
              </div>
            )}
          </div>
          <div className="ml-2 flex items-center gap-1">
            <button
              onClick={(e) => {
                e.stopPropagation();
                handleRefresh();
              }}
              className="p-1 hover:bg-secondary rounded transition-colors"
              title="Refresh models"
            >
              <RefreshCw className="w-3.5 h-3.5 text-muted-foreground" />
            </button>
          </div>
        </button>

        {error && (
          <div className="flex items-center gap-2 mt-2 text-xs text-amber-500">
            <AlertCircle className="w-3.5 h-3.5" />
            <span>{error} (using fallback models)</span>
          </div>
        )}

        {isOpen && (
          <div className="absolute z-10 w-full mt-1 bg-card border border-border rounded-lg shadow-lg max-h-80 flex flex-col">
            <div className="p-2 border-b border-border">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search models..."
                  className={cn(
                    "w-full pl-9 pr-3 py-2 rounded-md border border-border bg-background",
                    "text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  )}
                  autoFocus
                />
              </div>
            </div>

            <div className="overflow-y-auto flex-1">
              {filteredModels.length === 0 ? (
                <div className="p-4 text-center text-sm text-muted-foreground">
                  No models found
                </div>
              ) : (
                filteredModels.map((model) => (
                  <button
                    key={model.id}
                    onClick={() => {
                      onChange(model.id);
                      setIsOpen(false);
                      setSearchTerm('');
                    }}
                    className={cn(
                      "w-full px-3 py-2.5 text-left hover:bg-secondary transition-colors",
                      "border-b border-border last:border-b-0",
                      model.id === value && "bg-secondary"
                    )}
                  >
                    <div className="font-medium text-sm text-foreground">{model.name}</div>
                    <div className="text-xs text-muted-foreground mt-0.5">{model.id}</div>
                    <div className="flex items-center gap-3 mt-1 text-xs text-muted-foreground">
                      <span>{model.context_length.toLocaleString()} tokens</span>
                      {model.pricing && (
                        <span>
                          {formatPrice(model.pricing.prompt)} → {formatPrice(model.pricing.completion)}
                        </span>
                      )}
                    </div>
                  </button>
                ))
              )}
            </div>

            <div className="p-2 border-t border-border text-xs text-muted-foreground text-center">
              {filteredModels.length} of {models.length} models
            </div>
          </div>
        )}
      </div>

      {/* Click outside to close */}
      {isOpen && (
        <div className="fixed inset-0 z-0" onClick={() => setIsOpen(false)} />
      )}
    </div>
  );
};

export default ModelSelector;

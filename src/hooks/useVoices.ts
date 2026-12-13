import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { tauriApi, type VoiceInfo } from '../lib/tauri';
import {
  filterAndSortVoices,
  pickInitialVoice,
  type VoiceLanguageFilter,
} from '../lib/voices';

export interface UseVoicesOptions {
  selectedVoice: string;
  favoriteVoices: readonly string[];
  onSelectVoice: (shortName: string) => void;
}

export interface UseVoicesResult {
  voices: VoiceInfo[];
  filteredVoices: VoiceInfo[];
  selectedVoiceInfo: VoiceInfo | null;
  isLoading: boolean;
  error: string | null;
  query: string;
  setQuery: (value: string) => void;
  languageFilter: VoiceLanguageFilter;
  setLanguageFilter: (filter: VoiceLanguageFilter) => void;
  refreshVoices: (forceRefresh?: boolean) => Promise<void>;
}

export function useVoices({
  selectedVoice,
  favoriteVoices,
  onSelectVoice,
}: UseVoicesOptions): UseVoicesResult {
  const [voices, setVoices] = useState<VoiceInfo[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [languageFilter, setLanguageFilter] = useState<VoiceLanguageFilter>('all');

  const selectedVoiceRef = useRef(selectedVoice);
  const onSelectVoiceRef = useRef(onSelectVoice);

  useEffect(() => {
    selectedVoiceRef.current = selectedVoice;
  }, [selectedVoice]);

  useEffect(() => {
    onSelectVoiceRef.current = onSelectVoice;
  }, [onSelectVoice]);

  const refreshVoices = useCallback(async (forceRefresh = false) => {
    setIsLoading(true);
    setError(null);
    try {
      const catalog = await tauriApi.listVoices(forceRefresh);
      setVoices(catalog);

      if (catalog.length > 0) {
        const current = selectedVoiceRef.current;
        const exists = catalog.some((voice) => voice.shortName === current);
        if (!exists) {
          const fallback = pickInitialVoice(catalog, current);
          onSelectVoiceRef.current(fallback);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshVoices(false);
  }, [refreshVoices]);

  const filteredVoices = useMemo(
    () =>
      filterAndSortVoices(voices, {
        query,
        languageFilter,
        favoriteShortNames: favoriteVoices,
      }),
    [voices, query, languageFilter, favoriteVoices],
  );

  const selectedVoiceInfo = useMemo(
    () => voices.find((voice) => voice.shortName === selectedVoice) ?? null,
    [voices, selectedVoice],
  );

  return {
    voices,
    filteredVoices,
    selectedVoiceInfo,
    isLoading,
    error,
    query,
    setQuery,
    languageFilter,
    setLanguageFilter,
    refreshVoices,
  };
}

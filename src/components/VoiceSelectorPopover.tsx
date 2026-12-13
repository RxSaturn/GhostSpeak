import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { Check, RefreshCw, Search, Star, X } from 'lucide-react';
import { useModalFocusTrap } from '../hooks/useModalFocusTrap';
import { useI18n } from '../i18n';
import type { VoiceInfo } from '../lib/tauri';
import { formatVoiceDisplayName, type VoiceLanguageFilter } from '../lib/voices';
import { ShortcutBadge } from './ShortcutBadge';

export interface VoiceSelectorPopoverProps {
  isOpen: boolean;
  onClose: () => void;
  voices: VoiceInfo[];
  selectedVoice: string;
  favoriteVoices: readonly string[];
  query: string;
  onQueryChange: (value: string) => void;
  languageFilter: VoiceLanguageFilter;
  onLanguageFilterChange: (filter: VoiceLanguageFilter) => void;
  isLoading: boolean;
  error: string | null;
  showShortcuts: boolean;
  triggerRef?: RefObject<HTMLElement | null>;
  returnFocusRef: RefObject<HTMLElement | null>;
  onSelectVoice: (shortName: string) => void;
  onToggleFavorite: (shortName: string, displayName: string, willBeFavorite: boolean) => void;
  onRefreshVoices: () => void;
}

export function VoiceSelectorPopover({
  isOpen,
  onClose,
  voices,
  selectedVoice,
  favoriteVoices,
  query,
  onQueryChange,
  languageFilter,
  onLanguageFilterChange,
  isLoading,
  error,
  showShortcuts,
  triggerRef,
  returnFocusRef,
  onSelectVoice,
  onToggleFavorite,
  onRefreshVoices,
}: VoiceSelectorPopoverProps) {
  const { tr } = useI18n();
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useModalFocusTrap({
    isOpen,
    containerRef: popoverRef,
    initialFocusRef: searchInputRef,
    returnFocusRef,
    onClose,
  });

  const filterTabs = useMemo<ReadonlyArray<{ id: VoiceLanguageFilter; label: string }>>(
    () => [
      { id: 'all', label: tr('Todas', 'All') },
      { id: 'pt-BR', label: 'pt-BR' },
      { id: 'en-US', label: 'en-US' },
      { id: 'multilingual', label: 'Multilingual' },
    ],
    [tr],
  );

  // Split favorites to the top visually while keeping a single flat index for keyboard nav.
  const favoriteSet = useMemo(() => new Set(favoriteVoices), [favoriteVoices]);
  const favoriteCount = useMemo(
    () => voices.filter((v) => favoriteSet.has(v.shortName)).length,
    [voices, favoriteSet],
  );

  useEffect(() => {
    if (!isOpen) return;
    const selectedIdx = voices.findIndex((v) => v.shortName === selectedVoice);
    setHighlightedIndex(selectedIdx >= 0 ? selectedIdx : 0);
  }, [isOpen, selectedVoice]);

  useEffect(() => {
    if (voices.length === 0) {
      setHighlightedIndex(0);
    } else if (highlightedIndex >= voices.length) {
      setHighlightedIndex(0);
    }
  }, [voices.length, highlightedIndex]);

  useEffect(() => {
    if (!isOpen || !listRef.current) return;
    const item = listRef.current.querySelector<HTMLElement>(
      `[data-voice-index="${highlightedIndex}"]`,
    );
    item?.scrollIntoView({ block: 'nearest' });
  }, [highlightedIndex, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (popoverRef.current?.contains(target)) return;
      if (triggerRef?.current?.contains(target)) return;
      onClose();
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [isOpen, onClose, triggerRef]);

  if (!isOpen) return null;

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (voices.length > 0) {
        setHighlightedIndex((prev) => (prev + 1) % voices.length);
      }
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (voices.length > 0) {
        setHighlightedIndex((prev) => (prev - 1 + voices.length) % voices.length);
      }
      return;
    }

    if (event.key === 'Enter' && voices.length > 0) {
      const target = voices[highlightedIndex];
      if (target) {
        event.preventDefault();
        onSelectVoice(target.shortName);
        onClose();
      }
    }
  };

  return (
    <div
      ref={popoverRef}
      role="dialog"
      aria-modal="true"
      aria-label={tr('Paleta de seleção de vozes', 'Voice command palette')}
      onKeyDown={handleKeyDown}
      className="absolute inset-x-2 top-11 z-40 flex max-h-[calc(100%-3.25rem)] flex-col overflow-hidden rounded-xl border border-studio-border-strong bg-studio-surface/92 backdrop-blur-[12px] shadow-2xl"
    >
      {/* Search bar */}
      <div className="flex items-center gap-1.5 border-b border-studio-border px-2.5 py-2">
        <Search className="h-3.5 w-3.5 shrink-0 text-studio-muted" aria-hidden="true" />
        <input
          ref={searchInputRef}
          type="search"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder={tr(
            'Buscar voz, idioma ou estilo...',
            'Search voice, locale, or style...',
          )}
          aria-label={tr('Buscar voz', 'Search voice')}
          className="min-w-0 flex-1 bg-transparent text-xs text-studio-ink placeholder:text-studio-subtle focus:outline-none"
        />
        {query && (
          <button
            type="button"
            onClick={() => onQueryChange('')}
            aria-label={tr('Limpar busca de voz', 'Clear voice search')}
            className="flex h-6 w-6 items-center justify-center rounded-md text-studio-muted hover:bg-studio-elevated hover:text-studio-ink"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={onRefreshVoices}
          disabled={isLoading}
          aria-label={tr('Atualizar catálogo de vozes', 'Refresh voice catalog')}
          title={tr('Atualizar catálogo de vozes da Microsoft', 'Refresh Microsoft voice catalog')}
          className="flex h-6 w-6 items-center justify-center rounded-md text-studio-muted transition-colors hover:bg-studio-elevated hover:text-studio-ink disabled:opacity-45"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Filter tabs */}
      <div
        role="tablist"
        aria-label={tr('Filtrar vozes por idioma', 'Filter voices by language')}
        className="flex items-center gap-1 overflow-x-auto border-b border-studio-border bg-studio-elevated/70 px-2 py-1.5"
      >
        {filterTabs.map((tab) => {
          const isActive = languageFilter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onLanguageFilterChange(tab.id)}
              className={`whitespace-nowrap shrink-0 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                isActive
                  ? 'bg-signal-cta text-white'
                  : 'text-studio-muted hover:bg-studio-surface hover:text-studio-ink'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Results list */}
      <div
        ref={listRef}
        role="listbox"
        aria-label={tr('Vozes disponíveis', 'Available voices')}
        className="hud-scroll min-h-[124px] flex-1 overflow-y-auto p-1.5"
      >
        {isLoading && voices.length === 0 ? (
          <div className="flex items-center justify-center py-8 text-xs text-studio-muted">
            {tr('Carregando catálogo de vozes...', 'Loading voice catalog...')}
          </div>
        ) : error && voices.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 px-3 py-6 text-center text-xs text-crimson">
            <span>{error}</span>
            <button
              type="button"
              onClick={onRefreshVoices}
              className="rounded-md border border-studio-border-strong bg-studio-elevated px-2.5 py-1 text-studio-ink hover:bg-studio-surface"
            >
              {tr('Tentar novamente', 'Try again')}
            </button>
          </div>
        ) : voices.length === 0 ? (
          <div className="flex items-center justify-center py-8 text-xs text-studio-muted">
            {tr('Nenhuma voz encontrada para este filtro.', 'No voices match this filter.')}
          </div>
        ) : (
          voices.map((voice, index) => {
            const isSelected = voice.shortName === selectedVoice;
            const isHighlighted = index === highlightedIndex;
            const isFavorite = favoriteSet.has(voice.shortName);
            const displayName = formatVoiceDisplayName(voice);

            const showFavoritesHeader = index === 0 && favoriteCount > 0;
            const showOthersHeader =
              favoriteCount > 0 && favoriteCount < voices.length && index === favoriteCount;

            return (
              <div key={voice.shortName}>
                {showFavoritesHeader && (
                  <div className="px-2 pt-0.5 pb-1 text-[10px] font-semibold tracking-wide text-ochre">
                    {tr('Favoritas', 'Favorites')}
                  </div>
                )}
                {showOthersHeader && (
                  <div className="mt-1 border-t border-studio-border px-2 pt-1.5 pb-1 text-[10px] font-semibold tracking-wide text-studio-subtle">
                    {tr('Catálogo', 'Catalog')}
                  </div>
                )}

                <div
                  data-voice-index={index}
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setHighlightedIndex(index)}
                  className={`flex items-center gap-1.5 rounded-lg px-1.5 py-1 transition-colors ${
                    isHighlighted ? 'bg-studio-elevated' : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleFavorite(voice.shortName, displayName, !isFavorite);
                    }}
                    aria-pressed={isFavorite}
                    aria-label={
                      isFavorite
                        ? tr(
                            `Remover ${displayName} dos favoritos`,
                            `Remove ${displayName} from favorites`,
                          )
                        : tr(`Favoritar ${displayName}`, `Favorite ${displayName}`)
                    }
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-studio-surface ${
                      isFavorite ? 'text-ochre' : 'text-studio-subtle hover:text-studio-ink'
                    }`}
                  >
                    <Star className={`h-3.5 w-3.5 ${isFavorite ? 'fill-current' : ''}`} />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onSelectVoice(voice.shortName);
                      onClose();
                    }}
                    className="flex min-w-0 flex-1 items-center justify-between gap-2 py-0.5 text-left"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-studio-ink">
                        {displayName}
                      </div>
                      <div className="flex items-center gap-1.5 truncate text-[11px] text-studio-muted">
                        <span className="font-mono tabular-nums">{voice.locale}</span>
                        <span aria-hidden="true">·</span>
                        <span>{voice.gender}</span>
                        {voice.isMultilingual && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-medium text-signal">Multilingual</span>
                          </>
                        )}
                      </div>
                    </div>
                    {isSelected && (
                      <Check className="h-3.5 w-3.5 shrink-0 text-signal" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Footer keyboard guide */}
      <div className="flex items-center justify-between border-t border-studio-border bg-studio-elevated/70 px-2.5 py-1.5 text-[11px] text-studio-muted">
        <span className="font-mono tabular-nums">
          {voices.length} {tr('vozes', 'voices')}
        </span>
        <div className="flex items-center gap-1.5">
          <ShortcutBadge variant="micro" staggerIndex={0} visible={showShortcuts}>
            ↑↓
          </ShortcutBadge>
          <span>{tr('navegar', 'navigate')}</span>
          <ShortcutBadge variant="micro" staggerIndex={1} visible={showShortcuts}>
            Enter
          </ShortcutBadge>
          <ShortcutBadge variant="micro" staggerIndex={2} visible={showShortcuts}>
            Esc
          </ShortcutBadge>
        </div>
      </div>
    </div>
  );
}

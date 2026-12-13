import { useState, type FormEvent } from 'react';
import {
  BookmarkPlus,
  Check,
  Copy,
  History,
  Pencil,
  Play,
  Plus,
  Trash2,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import { useI18n } from '../i18n';
import type { HistoryEntry, PinnedPhrase } from '../lib/store';

export interface HistorySoundboardProps {
  history: HistoryEntry[];
  pinnedPhrases: PinnedPhrase[];
  onSpeakPhrase: (text: string, voiceOverride?: string) => void;
  onPinFromHistory: (entry: HistoryEntry) => void;
  onCopyPhrase: (text: string) => void;
  onAddPinnedPhrase: (label: string, text: string) => void;
  onUpdatePinnedPhrase: (id: string, label: string, text: string) => void;
  onRemovePinnedPhrase: (id: string, label: string) => void;
  onClearHistory: () => void;
}

type PanelTab = 'recent' | 'pinned';

export function HistorySoundboard({
  history,
  pinnedPhrases,
  onSpeakPhrase,
  onPinFromHistory,
  onCopyPhrase,
  onAddPinnedPhrase,
  onUpdatePinnedPhrase,
  onRemovePinnedPhrase,
  onClearHistory,
}: HistorySoundboardProps) {
  const { tr } = useI18n();
  const [activeTab, setActiveTab] = useState<PanelTab>('pinned');
  const [isAdding, setIsAdding] = useState(false);
  const [draftLabel, setDraftLabel] = useState('');
  const [draftText, setDraftText] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editText, setEditText] = useState('');

  const handleAddSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!draftText.trim()) return;
    onAddPinnedPhrase(draftLabel, draftText);
    setDraftLabel('');
    setDraftText('');
    setIsAdding(false);
  };

  const startEditing = (phrase: PinnedPhrase) => {
    setEditingId(phrase.id);
    setEditLabel(phrase.label);
    setEditText(phrase.text);
  };

  const handleEditSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!editingId || !editText.trim()) return;
    onUpdatePinnedPhrase(editingId, editLabel, editText);
    setEditingId(null);
  };

  return (
    <section
      aria-label={tr('Histórico recente e Soundboard', 'Recent history and Soundboard')}
      className="flex min-h-0 flex-1 flex-col border-t border-studio-border bg-studio-canvas/55"
    >
      {/* Tabs bar */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-studio-border px-2.5 py-1.5">
        <div
          role="tablist"
          aria-label={tr('Alternar entre Recentes e Fixadas', 'Switch between Recent and Pinned')}
          className="flex gap-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'recent'}
            onClick={() => setActiveTab('recent')}
            className={`flex h-6 items-center gap-1.5 rounded-md px-2 text-[11px] font-medium transition-colors ${
              activeTab === 'recent'
                ? 'bg-studio-surface text-studio-ink ring-1 ring-studio-border-strong'
                : 'text-studio-muted hover:text-studio-ink'
            }`}
          >
            <History className="h-3 w-3" aria-hidden="true" />
            <span>{tr('Recentes', 'Recent')}</span>
            <span className="font-mono text-[10px] text-studio-subtle tabular-nums">
              {history.length}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'pinned'}
            onClick={() => setActiveTab('pinned')}
            className={`flex h-6 items-center gap-1.5 rounded-md px-2 text-[11px] font-medium transition-colors ${
              activeTab === 'pinned'
                ? 'bg-studio-surface text-studio-ink ring-1 ring-studio-border-strong'
                : 'text-studio-muted hover:text-studio-ink'
            }`}
          >
            <Zap className="h-3 w-3 text-signal" aria-hidden="true" />
            <span>{tr('Fixadas (Soundboard)', 'Pinned (Soundboard)')}</span>
            <span className="font-mono text-[10px] text-studio-subtle tabular-nums">
              {pinnedPhrases.length}
            </span>
          </button>
        </div>

        {activeTab === 'pinned' ? (
          <button
            type="button"
            onClick={() => {
              setEditingId(null);
              setIsAdding((prev) => !prev);
            }}
            aria-expanded={isAdding}
            className="flex h-6 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-signal transition-colors hover:bg-signal/12"
          >
            <Plus className="h-3 w-3" />
            <span>{isAdding ? tr('Cancelar', 'Cancel') : tr('Nova frase', 'New phrase')}</span>
          </button>
        ) : (
          history.length > 0 && (
            <button
              type="button"
              onClick={onClearHistory}
              title={tr('Limpar histórico de falas', 'Clear recent speech history')}
              className="flex h-6 items-center rounded-md px-2 text-[11px] text-studio-muted transition-colors hover:bg-crimson/14 hover:text-crimson"
            >
              {tr('Limpar', 'Clear')}
            </button>
          )
        )}
      </div>

      {/* Content */}
      <div className="hud-scroll min-h-0 flex-1 overflow-y-auto p-2.5">
        {activeTab === 'pinned' ? (
          <div className="flex flex-col gap-2">
            {isAdding && (
              <form
                onSubmit={handleAddSubmit}
                className="flex flex-col gap-1.5 rounded-lg border border-studio-border-strong bg-studio-surface p-2"
              >
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={draftLabel}
                    onChange={(e) => setDraftLabel(e.target.value)}
                    placeholder={tr('Rótulo (ex: GG)', 'Label (e.g. GG)')}
                    aria-label={tr('Rótulo da frase fixada', 'Pinned phrase label')}
                    className="w-28 shrink-0 rounded-md border border-studio-border bg-studio-canvas px-2 py-1 text-xs text-studio-ink placeholder:text-studio-subtle focus:border-signal focus:outline-none"
                  />
                  <input
                    type="text"
                    value={draftText}
                    onChange={(e) => setDraftText(e.target.value)}
                    placeholder={tr(
                      'Texto completo que será falado...',
                      'Full phrase to speak...',
                    )}
                    aria-label={tr('Texto da frase fixada', 'Pinned phrase text')}
                    className="min-w-0 flex-1 rounded-md border border-studio-border bg-studio-canvas px-2 py-1 text-xs text-studio-ink placeholder:text-studio-subtle focus:border-signal focus:outline-none"
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={!draftText.trim()}
                    className="rounded-md bg-signal-cta px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-signal-cta-hover disabled:opacity-45"
                  >
                    {tr('Salvar no Soundboard', 'Save to Soundboard')}
                  </button>
                </div>
              </form>
            )}

            {pinnedPhrases.length === 0 ? (
              <p className="py-4 text-center text-xs text-studio-muted">
                {tr(
                  'Nenhuma frase fixada. Clique em "Nova frase" ou fixe itens do histórico.',
                  'No pinned phrases yet. Click "New phrase" or pin items from history.',
                )}
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {pinnedPhrases.map((phrase) =>
                  editingId === phrase.id ? (
                    <form
                      key={phrase.id}
                      onSubmit={handleEditSubmit}
                      className="flex flex-col gap-1.5 rounded-lg border border-signal bg-studio-surface p-2 shadow-xs"
                    >
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={editLabel}
                          onChange={(e) => setEditLabel(e.target.value)}
                          aria-label={tr('Editar rótulo da frase', 'Edit phrase label')}
                          className="w-24 shrink-0 rounded-md border border-studio-border bg-studio-canvas px-2 py-1 text-xs text-studio-ink focus:border-signal focus:outline-none"
                        />
                        <input
                          type="text"
                          value={editText}
                          onChange={(e) => setEditText(e.target.value)}
                          aria-label={tr('Editar texto da frase', 'Edit phrase text')}
                          className="min-w-0 flex-1 rounded-md border border-studio-border bg-studio-canvas px-2 py-1 text-xs text-studio-ink focus:border-signal focus:outline-none"
                        />
                      </div>
                      <div className="flex justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          title={tr('Cancelar edição', 'Cancel edit')}
                          aria-label={tr('Cancelar edição', 'Cancel edit')}
                          className="flex h-6 items-center gap-1 rounded-md px-2 text-[11px] text-studio-muted hover:bg-studio-elevated hover:text-studio-ink"
                        >
                          <X className="h-3 w-3" />
                          <span>{tr('Cancelar', 'Cancel')}</span>
                        </button>
                        <button
                          type="submit"
                          disabled={!editText.trim()}
                          title={tr('Salvar alterações', 'Save changes')}
                          className="flex h-6 items-center gap-1 rounded-md bg-signal-cta px-2 text-[11px] font-semibold text-white hover:bg-signal-cta-hover disabled:opacity-45"
                        >
                          <Check className="h-3 w-3" />
                          <span>{tr('Salvar', 'Save')}</span>
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div
                      key={phrase.id}
                      className="group flex items-stretch rounded-lg border border-studio-border bg-studio-surface transition-all duration-150 hover:-translate-y-[1px] hover:border-signal/50 hover:bg-studio-elevated/60 hover:shadow-xs"
                    >
                      <button
                        type="button"
                        onClick={() => onSpeakPhrase(phrase.text, phrase.voice)}
                        title={tr(
                          `Clique para falar: "${phrase.text}"`,
                          `Click to speak: "${phrase.text}"`,
                        )}
                        className="flex min-w-0 flex-1 items-center gap-2 px-2.5 py-2 text-left"
                      >
                        <span
                          aria-hidden="true"
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-studio-elevated text-studio-muted transition-colors group-hover:bg-signal/15 group-hover:text-signal"
                        >
                          <Play className="h-3 w-3 fill-current" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-display text-xs font-semibold text-studio-ink">
                            {phrase.label}
                          </div>
                          <div className="truncate text-[11px] text-studio-muted">
                            {phrase.text}
                          </div>
                        </div>
                      </button>

                      <div className="flex shrink-0 items-center border-l border-studio-border/80">
                        <button
                          type="button"
                          onClick={() => onCopyPhrase(phrase.text)}
                          aria-label={tr(`Copiar frase ${phrase.label}`, `Copy phrase ${phrase.label}`)}
                          title={tr('Copiar para o compositor', 'Copy to composer')}
                          className="flex h-full w-6 items-center justify-center text-studio-subtle transition-colors hover:bg-studio-elevated hover:text-studio-ink"
                        >
                          <Copy className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => startEditing(phrase)}
                          aria-label={tr(`Editar frase ${phrase.label}`, `Edit phrase ${phrase.label}`)}
                          title={tr('Editar frase fixada', 'Edit pinned phrase')}
                          className="flex h-full w-6 items-center justify-center border-l border-studio-border/80 text-studio-subtle transition-colors hover:bg-studio-elevated hover:text-signal"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemovePinnedPhrase(phrase.id, phrase.label)}
                          aria-label={tr(
                            `Desafixar e remover frase ${phrase.label}`,
                            `Unpin and remove phrase ${phrase.label}`,
                          )}
                          title={tr('Desafixar / excluir frase', 'Unpin / delete phrase')}
                          className="flex h-full w-6 items-center justify-center rounded-r-lg border-l border-studio-border/80 text-studio-subtle transition-colors hover:bg-crimson/14 hover:text-crimson"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  ),
                )}
              </div>
            )}
          </div>
        ) : history.length === 0 ? (
          <p className="py-4 text-center text-xs text-studio-muted">
            {tr(
              'Suas falas recentes aparecerão aqui para repetir em 1 clique.',
              'Your recent phrases will appear here for 1-click replay.',
            )}
          </p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {history.map((entry) => (
              <li
                key={entry.id}
                className="group flex items-center gap-1 rounded-lg border border-studio-border bg-studio-surface px-2 py-1.5 transition-all duration-150 hover:-translate-y-[1px] hover:border-signal/50 hover:bg-studio-elevated/60 hover:shadow-xs"
              >
                <button
                  type="button"
                  onClick={() => onSpeakPhrase(entry.text, entry.voice)}
                  title={tr(`Clique para falar novamente`, `Click to speak again`)}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                >
                  <Volume2
                    className="h-3.5 w-3.5 shrink-0 text-studio-muted transition-colors group-hover:text-signal"
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1 truncate text-xs text-studio-ink">
                    {entry.text}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onCopyPhrase(entry.text)}
                  aria-label={tr(`Copiar "${entry.text}"`, `Copy "${entry.text}"`)}
                  title={tr('Copiar para o compositor', 'Copy to composer')}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-studio-subtle transition-colors hover:bg-studio-elevated hover:text-studio-ink"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onPinFromHistory(entry)}
                  aria-label={tr(
                    `Fixar "${entry.text}" no Soundboard`,
                    `Pin "${entry.text}" to Soundboard`,
                  )}
                  title={tr('Fixar no Soundboard', 'Pin to Soundboard')}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-studio-subtle transition-colors hover:bg-signal/12 hover:text-signal"
                >
                  <BookmarkPlus className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

import {
  forwardRef,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { Loader2, SpellCheck, Square, X } from 'lucide-react';
import { useI18n } from '../i18n';
import {
  adjustIssuesAfterReplacement,
  applyGrammarReplacement,
  buildHighlightedSegments,
  checkGrammarHttps,
  findIssueAtOffset,
  type GrammarIssue,
} from '../lib/grammar';
import { matchesKeyboardEvent, type LocalShortcuts } from '../lib/shortcuts';
import type { GrammarLanguageMode } from '../lib/store';
import type { QueueSnapshot } from '../lib/tauri';
import { ShortcutBadge, ShortcutKeySequence } from './ShortcutBadge';

export interface SpeechComposerProps {
  text: string;
  onTextChange: (next: string) => void;
  onSpeak: (text: string) => Promise<void>;
  onStop: () => Promise<void>;
  onEscapeWhenIdle: () => void;
  onTypingActivity: () => void;
  onNotifyError: (message: string) => void;
  queue: QueueSnapshot;
  isBusy: boolean;
  isCompact?: boolean;
  showShortcuts: boolean;
  localShortcuts: LocalShortcuts;
  summonPulseId: number;
  grammarCheckTriggerId: number;
  grammarLanguageMode: GrammarLanguageMode;
  voiceLocale?: string;
}

function ReturnKeySvg() {
  return (
    <svg
      viewBox="0 0 12 12"
      className="h-2.5 w-2.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9.5 2.5v3.2a1.3 1.3 0 0 1-1.3 1.3H2.8" />
      <path d="M5 4.8 2.8 7 5 9.2" />
    </svg>
  );
}

export const SpeechComposer = forwardRef<HTMLTextAreaElement, SpeechComposerProps>(
  function SpeechComposer(
    {
      text,
      onTextChange,
      onSpeak,
      onStop,
      onEscapeWhenIdle,
      onTypingActivity,
      onNotifyError,
      queue,
      isBusy,
      isCompact = false,
      showShortcuts,
      localShortcuts,
      summonPulseId,
      grammarCheckTriggerId,
      grammarLanguageMode,
      voiceLocale,
    },
    forwardedRef,
  ) {
    const { tr } = useI18n();
    const internalRef = useRef<HTMLTextAreaElement | null>(null);
    const grammarAbortRef = useRef<AbortController | null>(null);

    const [grammarIssues, setGrammarIssues] = useState<GrammarIssue[]>([]);
    const [isCheckingGrammar, setIsCheckingGrammar] = useState(false);
    const [grammarStatus, setGrammarStatus] = useState<string | null>(null);
    const [activeIssue, setActiveIssue] = useState<GrammarIssue | null>(null);
    const [activeSuggestionIdx, setActiveSuggestionIdx] = useState(0);
    const [showSummonEffect, setShowSummonEffect] = useState(false);
    const [showPipelineShimmer, setShowPipelineShimmer] = useState(false);

    const setRefs = useCallback(
      (node: HTMLTextAreaElement | null) => {
        internalRef.current = node;
        if (typeof forwardedRef === 'function') {
          forwardedRef(node);
        } else if (forwardedRef) {
          forwardedRef.current = node;
        }
      },
      [forwardedRef],
    );

    // 680ms iridescent diagonal shimmer + soft external halo when summoned or focused via shortcut.
    useEffect(() => {
      if (summonPulseId === 0) return;
      setShowSummonEffect(true);
      const timer = setTimeout(() => setShowSummonEffect(false), 690);
      return () => clearTimeout(timer);
    }, [summonPulseId]);

    // 70ms anti-flicker debounce for pipeline shimmer bar (synthesizing / grammar check).
    const isPipelinePending = queue.phase === 'synthesizing' || isCheckingGrammar;
    useEffect(() => {
      if (!isPipelinePending) {
        setShowPipelineShimmer(false);
        return;
      }
      const timer = setTimeout(() => {
        setShowPipelineShimmer(true);
      }, 70);
      return () => clearTimeout(timer);
    }, [isPipelinePending]);

    // Auto-resize textarea in expanded mode; fill available height cleanly in compact mode.
    useEffect(() => {
      const el = internalRef.current;
      if (!el) return;
      if (isCompact) {
        el.style.height = '';
        return;
      }
      el.style.height = 'auto';
      const nextHeight = Math.min(132, Math.max(54, el.scrollHeight));
      el.style.height = `${nextHeight}px`;
    }, [text, isCompact]);

    useEffect(() => {
      if (!text.trim()) {
        setGrammarIssues([]);
        setActiveIssue(null);
        setGrammarStatus(null);
      }
    }, [text]);

    useEffect(() => {
      return () => {
        grammarAbortRef.current?.abort();
      };
    }, []);

    const runGrammarCheck = useCallback(async () => {
      const trimmed = text.trim();
      if (!trimmed) {
        setGrammarIssues([]);
        setActiveIssue(null);
        setGrammarStatus(null);
        return;
      }

      grammarAbortRef.current?.abort();
      const controller = new AbortController();
      grammarAbortRef.current = controller;

      setIsCheckingGrammar(true);
      setGrammarStatus(tr('Verificando gramática...', 'Checking grammar...'));
      setActiveIssue(null);

      try {
        const result = await checkGrammarHttps(text, {
          languageMode: grammarLanguageMode,
          voiceLocale,
          signal: controller.signal,
        });
        setGrammarIssues(result.issues);
        if (result.issues.length === 0) {
          setGrammarStatus(tr('Nenhum erro encontrado', 'No issues found'));
        } else {
          setGrammarStatus(
            tr(
              `${result.issues.length} ${
                result.issues.length === 1 ? 'sugestão encontrada' : 'sugestões encontradas'
              }`,
              `${result.issues.length} ${
                result.issues.length === 1 ? 'suggestion found' : 'suggestions found'
              }`,
            ),
          );
        }
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        const message = err instanceof Error ? err.message : String(err);
        setGrammarStatus(message);
        onNotifyError(message);
      } finally {
        setIsCheckingGrammar(false);
      }
    }, [text, grammarLanguageMode, voiceLocale, tr, onNotifyError]);

    // Trigger grammar check from global window custom shortcut
    const lastGrammarTriggerRef = useRef(0);
    useEffect(() => {
      if (grammarCheckTriggerId > 0 && grammarCheckTriggerId !== lastGrammarTriggerRef.current) {
        lastGrammarTriggerRef.current = grammarCheckTriggerId;
        void runGrammarCheck();
      }
    }, [grammarCheckTriggerId, runGrammarCheck]);

    const handleSubmitSpeak = useCallback(async () => {
      const clean = text.trim();
      if (!clean) return;
      onTextChange('');
      setGrammarIssues([]);
      setActiveIssue(null);
      setGrammarStatus(null);
      await onSpeak(clean);
    }, [text, onTextChange, onSpeak]);

    const applyCorrection = useCallback(
      (issue: GrammarIssue, replacement: string) => {
        const nextText = applyGrammarReplacement(text, issue, replacement);
        const remaining = adjustIssuesAfterReplacement(grammarIssues, issue, replacement);
        onTextChange(nextText);
        setGrammarIssues(remaining);
        setActiveIssue(null);
        setGrammarStatus(
          remaining.length === 0
            ? tr('Texto corrigido', 'Text corrected')
            : tr(
                `${remaining.length} ${
                  remaining.length === 1 ? 'sugestão restante' : 'sugestões restantes'
                }`,
                `${remaining.length} ${
                  remaining.length === 1 ? 'suggestion left' : 'suggestions left'
                }`,
              ),
        );
        requestAnimationFrame(() => {
          internalRef.current?.focus();
        });
      },
      [text, grammarIssues, onTextChange, tr],
    );

    const dismissIssue = useCallback((issueId: string) => {
      setGrammarIssues((prev) => prev.filter((item) => item.id !== issueId));
      setActiveIssue(null);
      requestAnimationFrame(() => {
        internalRef.current?.focus();
      });
    }, []);

    const openIssueMenu = useCallback((issue: GrammarIssue) => {
      setActiveIssue(issue);
      setActiveSuggestionIdx(0);
    }, []);

    const handleTextareaKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
      onTypingActivity();

      if (matchesKeyboardEvent(event, localShortcuts.checkGrammar)) {
        event.preventDefault();
        event.stopPropagation();
        void runGrammarCheck();
        return;
      }

      if (event.altKey && event.key === 'Enter' && grammarIssues.length > 0) {
        event.preventDefault();
        const cursor = event.currentTarget.selectionStart ?? 0;
        const match = findIssueAtOffset(grammarIssues, cursor) ?? grammarIssues[0];
        if (match) openIssueMenu(match);
        return;
      }

      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        void handleSubmitSpeak();
        return;
      }

      if (matchesKeyboardEvent(event, localShortcuts.stopAudio)) {
        event.preventDefault();
        event.stopPropagation();
        if (activeIssue) {
          setActiveIssue(null);
          return;
        }
        if (isBusy) {
          void onStop();
          return;
        }
        onEscapeWhenIdle();
      }
    };

    const handleTextareaContextMenu = (event: MouseEvent<HTMLTextAreaElement>) => {
      if (grammarIssues.length === 0) return;
      const cursor = event.currentTarget.selectionStart ?? 0;
      const issue = findIssueAtOffset(grammarIssues, cursor);
      if (issue) {
        event.preventDefault();
        openIssueMenu(issue);
      }
    };

    const handleCorrectionMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
      if (!activeIssue) return;
      const count = activeIssue.replacements.length;

      if (event.key === 'Escape') {
        event.preventDefault();
        setActiveIssue(null);
        internalRef.current?.focus();
        return;
      }

      if (event.key === 'ArrowDown' && count > 0) {
        event.preventDefault();
        setActiveSuggestionIdx((prev) => (prev + 1) % count);
        return;
      }

      if (event.key === 'ArrowUp' && count > 0) {
        event.preventDefault();
        setActiveSuggestionIdx((prev) => (prev - 1 + count) % count);
        return;
      }

      if (event.key === 'Enter' && count > 0) {
        event.preventDefault();
        const chosen = activeIssue.replacements[activeSuggestionIdx];
        if (chosen) applyCorrection(activeIssue, chosen);
      }
    };

    const highlightedSegments = useMemo(
      () => buildHighlightedSegments(text, grammarIssues),
      [text, grammarIssues],
    );

    const totalQueueCount = (queue.current ? 1 : 0) + queue.pendingCount;

    return (
      <section
        aria-label={tr('Compositor de fala', 'Speech composer')}
        className={`relative flex flex-col px-2.5 pt-2 pb-2 ${
          isCompact ? 'min-h-0 flex-1' : 'shrink-0'
        }`}
      >
        <div
          data-summon-shimmer={showSummonEffect ? 'active' : 'idle'}
          className={`relative flex flex-col overflow-hidden rounded-xl border border-studio-border bg-studio-canvas/85 transition-colors duration-150 focus-within:border-signal ${
            showSummonEffect ? 'composer-summon-halo border-signal ring-2 ring-signal/70' : ''
          } ${isCompact ? 'min-h-0 flex-1' : ''}`}
        >
          {/* GPU-only 680ms Diagonal Iridescent Shimmer Overlay on Summon / Focus Shortcut */}
          {showSummonEffect && (
            <div
              key={summonPulseId}
              aria-hidden="true"
              className="composer-summon-shimmer"
            />
          )}

          <textarea
            ref={setRefs}
            value={text}
            onChange={(e) => {
              onTypingActivity();
              onTextChange(e.target.value);
              if (grammarIssues.length > 0) {
                setGrammarIssues([]);
                setActiveIssue(null);
              }
            }}
            onKeyDown={handleTextareaKeyDown}
            onContextMenu={handleTextareaContextMenu}
            spellCheck
            rows={2}
            placeholder={tr(
              'Digite para falar... (Enter envia · Shift+Enter nova linha)',
              'Type to speak... (Enter sends · Shift+Enter new line)',
            )}
            aria-label={tr('Texto para sintetizar em voz', 'Text to synthesize into speech')}
            className={`hud-scroll block w-full resize-none bg-transparent px-3 py-2 text-sm leading-snug text-studio-ink placeholder:text-studio-subtle focus:outline-none ${
              isCompact ? 'min-h-0 flex-1' : ''
            }`}
          />

          {/* Interactive Grammar Highlight Strip (safe React spans, zero raw HTML) */}
          {grammarIssues.length > 0 && (
            <div className="border-t border-studio-border bg-studio-elevated/75 px-3 py-1.5">
              <div className="mb-1 flex items-center justify-between text-[11px] text-studio-muted">
                <span>
                  {tr(
                    'Clique no trecho destacado (ou Alt+Enter) para corrigir:',
                    'Click highlighted span (or Alt+Enter) to fix:',
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setGrammarIssues([]);
                    setActiveIssue(null);
                    setGrammarStatus(null);
                  }}
                  aria-label={tr('Limpar destaques de gramática', 'Clear grammar highlights')}
                  className="flex h-5 w-5 items-center justify-center rounded text-studio-muted hover:text-studio-ink"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
              <div className="hud-scroll max-h-16 overflow-y-auto whitespace-pre-wrap break-words text-xs leading-relaxed text-studio-muted">
                {highlightedSegments.map((seg, idx) =>
                  seg.issue ? (
                    <button
                      key={`${seg.issue.id}-${idx}`}
                      type="button"
                      onClick={() => openIssueMenu(seg.issue!)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        openIssueMenu(seg.issue!);
                      }}
                      title={seg.issue.message}
                      className={`inline cursor-pointer px-0.5 text-studio-ink ${
                        seg.issue.severity === 'warning'
                          ? 'grammar-warning-mark'
                          : 'grammar-error-mark'
                      }`}
                    >
                      {seg.text}
                    </button>
                  ) : (
                    <span key={`plain-${idx}`}>{seg.text}</span>
                  ),
                )}
              </div>
            </div>
          )}

          {/* Keyboard & Click Accessible Correction Menu */}
          {activeIssue && (
            <div
              role="menu"
              aria-label={tr('Sugestões de correção gramatical', 'Grammar correction suggestions')}
              tabIndex={-1}
              onKeyDown={handleCorrectionMenuKeyDown}
              className="absolute inset-x-2 bottom-2 z-30 rounded-lg border border-studio-border-strong bg-studio-surface p-2.5 shadow-2xl"
            >
              <div className="mb-1.5 flex items-start justify-between gap-2">
                <p className="text-[11px] leading-snug text-studio-muted">{activeIssue.message}</p>
                <button
                  type="button"
                  onClick={() => setActiveIssue(null)}
                  aria-label={tr('Fechar sugestões', 'Close suggestions')}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-studio-muted hover:bg-studio-elevated hover:text-studio-ink"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              {activeIssue.replacements.length > 0 ? (
                <div className="flex flex-wrap gap-1">
                  {activeIssue.replacements.map((suggestion, idx) => (
                    <button
                      key={suggestion}
                      type="button"
                      role="menuitem"
                      autoFocus={idx === activeSuggestionIdx}
                      onClick={() => applyCorrection(activeIssue, suggestion)}
                      className={`rounded-md border px-2 py-1 text-xs font-medium transition-colors ${
                        idx === activeSuggestionIdx
                          ? 'border-signal-cta bg-signal-cta text-white'
                          : 'border-studio-border bg-studio-elevated text-studio-ink hover:border-signal'
                      }`}
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-studio-muted">
                  {tr('Nenhuma substituição sugerida.', 'No replacements suggested.')}
                </p>
              )}

              <div className="mt-1.5 flex justify-end border-t border-studio-border pt-1">
                <button
                  type="button"
                  onClick={() => dismissIssue(activeIssue.id)}
                  className="text-[11px] text-studio-muted hover:text-studio-ink"
                >
                  {tr('Ignorar aviso', 'Ignore issue')}
                </button>
              </div>
            </div>
          )}

          {/* Anti-flicker 70ms GPU Shimmer Bar */}
          {showPipelineShimmer && (
            <div className="pipeline-shimmer-bar" aria-hidden="true" />
          )}
        </div>

        {/* Pipeline & Queue Status Bar + Action Controls */}
        <div className="mt-2 flex items-center justify-between gap-2">
          <div
            role="status"
            aria-live="polite"
            className="flex min-w-0 flex-1 items-center gap-1.5 text-[11px]"
          >
            {queue.phase === 'playing' ? (
              <>
                <span
                  aria-hidden="true"
                  className="h-2 w-2 shrink-0 rounded-full bg-viridian animate-pulse"
                />
                <span className="truncate font-medium text-viridian">
                  {tr('Falando', 'Speaking')}
                </span>
                <span className="font-mono text-[10px] text-studio-muted tabular-nums">
                  1/{Math.max(1, totalQueueCount)}
                </span>
              </>
            ) : showPipelineShimmer ? (
              <span className="truncate font-medium text-signal">
                {isCheckingGrammar
                  ? tr('Verificando gramática...', 'Checking grammar...')
                  : tr('Sintetizando...', 'Synthesizing...')}
              </span>
            ) : queue.lastError ? (
              <span className="truncate text-crimson">{queue.lastError}</span>
            ) : grammarStatus ? (
              <span
                className={`truncate ${
                  grammarIssues.length > 0 ? 'font-medium text-ochre' : 'text-studio-muted'
                }`}
              >
                {grammarStatus}
              </span>
            ) : (
              <span className="truncate font-mono text-[10px] text-studio-muted tabular-nums">
                {text.length > 0
                  ? `${text.length} ${tr('chars', 'chars')}`
                  : tr('Pronto', 'Ready')}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => void runGrammarCheck()}
              disabled={isCheckingGrammar || !text.trim()}
              aria-label={tr(
                `Verificar gramática (${localShortcuts.checkGrammar})`,
                `Check grammar (${localShortcuts.checkGrammar})`,
              )}
              title={tr(
                `Verificar gramática via LanguageTool HTTPS (${localShortcuts.checkGrammar})`,
                `Check grammar via LanguageTool HTTPS (${localShortcuts.checkGrammar})`,
              )}
              className="flex h-7 items-center gap-1.5 rounded-lg border border-studio-border bg-studio-elevated/80 px-2.5 text-[11px] font-medium text-studio-ink transition-colors hover:border-studio-border-strong hover:bg-studio-elevated disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isCheckingGrammar ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-signal" />
              ) : (
                <SpellCheck className="h-3.5 w-3.5 text-studio-muted" />
              )}
              <span className="hidden min-[440px]:inline">{tr('Gramática', 'Grammar')}</span>
              <ShortcutKeySequence
                shortcut={localShortcuts.checkGrammar}
                variant="micro"
                staggerStart={0}
                visible={showShortcuts}
              />
            </button>

            {isBusy && (
              <button
                type="button"
                onClick={() => void onStop()}
                aria-label={tr(
                  `Parar áudio (${localShortcuts.stopAudio})`,
                  `Stop audio (${localShortcuts.stopAudio})`,
                )}
                title={tr(
                  `Interromper fala atual e fila (${localShortcuts.stopAudio})`,
                  `Stop current speech & queue (${localShortcuts.stopAudio})`,
                )}
                className="flex h-7 min-w-7 items-center gap-1.5 rounded-lg border border-crimson/40 bg-crimson/14 px-2.5 text-[11px] font-semibold text-crimson transition-colors hover:bg-crimson/22"
              >
                <Square className="h-2.5 w-2.5 fill-current" />
                <span>{tr('Parar', 'Stop')}</span>
                <ShortcutKeySequence
                  shortcut={localShortcuts.stopAudio}
                  variant="micro"
                  staggerStart={1}
                  visible={showShortcuts}
                />
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleSubmitSpeak()}
              disabled={!text.trim()}
              aria-label={tr('Falar texto (Enter)', 'Speak text (Enter)')}
              title={tr('Enviar texto para fila TTS (Enter)', 'Send text to TTS queue (Enter)')}
              className="flex h-7 items-center gap-1.5 rounded-lg bg-signal-cta px-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-signal-cta-hover disabled:cursor-not-allowed disabled:opacity-55"
            >
              <span>{tr('Falar', 'Speak')}</span>
              <ShortcutBadge variant="symbol" staggerIndex={2} visible={showShortcuts}>
                <ReturnKeySvg />
              </ShortcutBadge>
            </button>
          </div>
        </div>
      </section>
    );
  },
);

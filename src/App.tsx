import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { BrandFooter } from './components/BrandFooter';
import { HistorySoundboard } from './components/HistorySoundboard';
import { SettingsDrawer, type HudTheme } from './components/SettingsDrawer';
import { SpeechComposer } from './components/SpeechComposer';
import { ToastHost, type ToastMessage, type ToastTone } from './components/ToastHost';
import { Topbar } from './components/Topbar';
import { VirtualCableBanner } from './components/VirtualCableBanner';
import { VoiceSelectorPopover } from './components/VoiceSelectorPopover';
import { useAudioQueue } from './hooks/useAudioQueue';
import { useGhostFade } from './hooks/useGhostFade';
import { useSettings } from './hooks/useSettings';
import { useVoices } from './hooks/useVoices';
import { useI18n } from './i18n';
import { matchesKeyboardEvent, type LocalShortcutAction } from './lib/shortcuts';
import type { AppSettings, HistoryEntry } from './lib/store';
import { isTauriRuntime, tauriApi } from './lib/tauri';

const EXPANDED_HEIGHT_THRESHOLD_PX = 240;
const BRAND_FOOTER_HEIGHT_THRESHOLD_PX = 260;
const THEME_STORAGE_KEY = 'ghostspeak-theme';

function readInitialTheme(): HudTheme {
  if (typeof document !== 'undefined') {
    return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
  }
  return 'dark';
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export default function App() {
  const { tr } = useI18n();

  const {
    settings,
    autostartEnabled,
    shortcutError,
    updateSettings,
    updateProsody,
    toggleAlwaysOnTop,
    toggleReturnFocus,
    toggleMonitorMuted,
    toggleFavoriteVoice,
    updateGlobalShortcut,
    updateLocalShortcut,
    resetShortcuts,
    setAutostart,
    addHistoryEntry,
    clearHistory,
    addPinnedPhrase,
    updatePinnedPhrase,
    removePinnedPhrase,
    dismissCableBanner,
  } = useSettings();

  const {
    queue,
    devices,
    devicesLoading,
    hasVirtualCable,
    isBusy,
    speak,
    stop,
    refreshDevices,
  } = useAudioQueue();

  // Ephemeral single-slot toast (auto-dismiss 3200ms, replaces previous without stacking)
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastIdRef = useRef(1);

  const showToast = useCallback((text: string, tone: ToastTone = 'neutral') => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    const nextId = toastIdRef.current++;
    setToast({ id: nextId, text, tone });
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Dual-Theme (Darkroom OLED default / Warm Paper light)
  const [theme, setTheme] = useState<HudTheme>(readInitialTheme);
  const handleThemeChange = useCallback(
    (next: HudTheme) => {
      setTheme(next);
      if (typeof document !== 'undefined') {
        document.documentElement.classList.toggle('dark', next === 'dark');
        document.documentElement.style.colorScheme = next;
      }
      if (typeof window !== 'undefined' && window.localStorage) {
        try {
          window.localStorage.setItem(THEME_STORAGE_KEY, next);
        } catch {
          // Ignore storage restrictions.
        }
      }
      showToast(
        next === 'dark'
          ? tr('Tema Escuro OLED ativado', 'Darkroom OLED theme enabled')
          : tr('Tema Claro Papel ativado', 'Warm Paper light theme enabled'),
      );
    },
    [showToast, tr],
  );

  // Toast on Rust synthesis/audio runtime errors
  const lastReportedErrorRef = useRef<string | null>(null);
  useEffect(() => {
    if (queue.lastError && queue.lastError !== lastReportedErrorRef.current) {
      lastReportedErrorRef.current = queue.lastError;
      showToast(queue.lastError, 'danger');
    } else if (!queue.lastError) {
      lastReportedErrorRef.current = null;
    }
  }, [queue.lastError, showToast]);

  const handleSelectVoice = useCallback(
    (shortName: string) => {
      updateSettings({ selectedVoice: shortName });
    },
    [updateSettings],
  );

  const {
    filteredVoices,
    selectedVoiceInfo,
    isLoading: voicesLoading,
    error: voicesError,
    query: voiceQuery,
    setQuery: setVoiceQuery,
    languageFilter,
    setLanguageFilter,
    refreshVoices,
  } = useVoices({
    selectedVoice: settings.selectedVoice,
    favoriteVoices: settings.favoriteVoices,
    onSelectVoice: handleSelectVoice,
  });

  const [composerText, setComposerText] = useState('');
  const [isVoicePopoverOpen, setIsVoicePopoverOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isDraggingSlider, setIsDraggingSlider] = useState(false);
  const [isRecordingShortcut, setIsRecordingShortcut] = useState(false);
  const [isTypingActive, setIsTypingActive] = useState(false);
  const [summonPulseId, setSummonPulseId] = useState(0);
  const [grammarCheckTriggerId, setGrammarCheckTriggerId] = useState(0);
  const [windowHeight, setWindowHeight] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerHeight : 196,
  );

  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const voiceTriggerRef = useRef<HTMLButtonElement | null>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearOnSummonRef = useRef(settings.clearOnSummon);
  const selectAllOnSummonRef = useRef(settings.selectAllOnSummon);

  useEffect(() => {
    clearOnSummonRef.current = settings.clearOnSummon;
    selectAllOnSummonRef.current = settings.selectAllOnSummon;
  }, [settings.clearOnSummon, settings.selectAllOnSummon]);

  useEffect(() => {
    return () => {
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    };
  }, []);

  const handleTypingActivity = useCallback(() => {
    setIsTypingActive((prev) => {
      if (!prev) {
        // Keep the Edge TTS TLS/WebSocket connection warm while the user begins typing.
        void tauriApi.warmupTts().catch(() => {});
      }
      return true;
    });
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => {
      setIsTypingActive(false);
    }, 1500);
  }, []);

  // Summon focus + 680ms shimmer & halo triggered by Global Shortcut, System Tray, or Local Focus Shortcut
  const handleSummon = useCallback(() => {
    setIsVoicePopoverOpen(false);
    setIsSettingsOpen(false);
    setSummonPulseId((prev) => prev + 1);
    void tauriApi.warmupTts().catch(() => {});
    if (clearOnSummonRef.current) {
      setComposerText('');
    }
    requestAnimationFrame(() => {
      const textarea = composerRef.current;
      if (!textarea) return;
      textarea.focus();
      if (!clearOnSummonRef.current && selectAllOnSummonRef.current) {
        textarea.select();
      }
    });
  }, []);

  const { opacity, transitionMs, isFaded, setInteractionLock, containerHandlers } = useGhostFade({
    enabled: settings.ghostFadeEnabled,
    delaySec: settings.ghostFadeDelaySec,
    inactiveOpacity: settings.ghostFadeOpacity,
    onSummon: handleSummon,
  });

  // Block Ghost Fade while modal/popover is open, user is typing, or dragging any slider.
  useEffect(() => {
    setInteractionLock(
      isVoicePopoverOpen || isSettingsOpen || isTypingActive || isDraggingSlider,
    );
  }, [isVoicePopoverOpen, isSettingsOpen, isTypingActive, isDraggingSlider, setInteractionLock]);

  useEffect(() => {
    const handleResize = () => {
      setWindowHeight(window.innerHeight);
    };
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  // Auto-select detected VB-Cable on first run if primaryDevice isn't set yet.
  useEffect(() => {
    if (devicesLoading || settings.primaryDevice !== null) return;
    const cable = devices.find((d) => d.isVirtualCable);
    if (cable) {
      updateSettings({ primaryDevice: cable.name });
    }
  }, [devices, devicesLoading, settings.primaryDevice, updateSettings]);

  const handleSpeak = useCallback(
    async (text: string, voiceOverride?: string) => {
      const activeVoice = voiceOverride || settings.selectedVoice;
      const result = await speak(text, activeVoice, settings.prosody, settings.returnFocusToGame);
      if (result) {
        addHistoryEntry(text, activeVoice);
      }
    },
    [speak, settings.selectedVoice, settings.prosody, settings.returnFocusToGame, addHistoryEntry],
  );

  const handleTestAudio = useCallback(async () => {
    const isPortuguese = (selectedVoiceInfo?.locale ?? settings.selectedVoice)
      .toLowerCase()
      .startsWith('pt');
    const phrase = isPortuguese
      ? 'Teste de roteamento de áudio do GhostSpeak HUD.'
      : 'GhostSpeak HUD dual-sink audio routing check.';
    showToast(tr('Enviando áudio de teste...', 'Sending test audio...'), 'neutral');
    await speak(phrase, settings.selectedVoice, settings.prosody, false);
  }, [speak, selectedVoiceInfo?.locale, settings.selectedVoice, settings.prosody, showToast, tr]);

  const handleTogglePin = useCallback(async () => {
    const nextPinned = !settings.alwaysOnTop;
    await toggleAlwaysOnTop();
    showToast(
      nextPinned
        ? tr('HUD fixado no topo', 'HUD pinned on top')
        : tr('HUD desafixado do topo', 'HUD unpinned from top'),
    );
  }, [settings.alwaysOnTop, toggleAlwaysOnTop, showToast, tr]);

  const handleToggleMonitorMuted = useCallback(() => {
    const nextMuted = !settings.monitorMuted;
    toggleMonitorMuted();
    showToast(
      nextMuted
        ? tr('Monitoramento no fone silenciado', 'Headset monitor muted')
        : tr('Monitoramento no fone reativado', 'Headset monitor active'),
      nextMuted ? 'warning' : 'success',
    );
  }, [settings.monitorMuted, toggleMonitorMuted, showToast, tr]);

  const handleToggleReturnFocus = useCallback(async () => {
    const next = !settings.returnFocusToGame;
    await toggleReturnFocus();
    showToast(
      next
        ? tr('Retorno de foco ao jogo ativado', 'Return focus to game enabled')
        : tr('Retorno de foco ao jogo desativado', 'Return focus to game disabled'),
    );
  }, [settings.returnFocusToGame, toggleReturnFocus, showToast, tr]);

  const handleUpdateShortcutWithToast = useCallback(
    async (shortcut: string): Promise<boolean> => {
      const ok = await updateGlobalShortcut(shortcut);
      if (ok) {
        showToast(
          tr(`Atalho global alterado para ${shortcut}`, `Global shortcut set to ${shortcut}`),
          'success',
        );
      } else {
        showToast(tr('Falha ao registrar atalho global', 'Failed to register global shortcut'), 'danger');
      }
      return ok;
    },
    [updateGlobalShortcut, showToast, tr],
  );

  const handleUpdateLocalShortcutWithToast = useCallback(
    (action: LocalShortcutAction, shortcut: string) => {
      updateLocalShortcut(action, shortcut);
      showToast(tr(`Atalho salvo: ${shortcut}`, `Shortcut saved: ${shortcut}`), 'success');
    },
    [updateLocalShortcut, showToast, tr],
  );

  const handleResetShortcutsWithToast = useCallback(async (): Promise<boolean> => {
    const ok = await resetShortcuts();
    showToast(
      ok
        ? tr('Atalhos restaurados para o padrão', 'Shortcuts reset to defaults')
        : tr('Atalhos locais restaurados (erro no atalho global)', 'Local shortcuts reset (global error)'),
      ok ? 'success' : 'warning',
    );
    return ok;
  }, [resetShortcuts, showToast, tr]);

  // Global window keyboard dispatcher for customizable local shortcuts (+ browser-preview summon test)
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isRecordingShortcut) return;

      // In browser preview (outside Tauri), allow testing the configured global summon shortcut directly.
      if (!isTauriRuntime() && matchesKeyboardEvent(event, settings.globalShortcut)) {
        event.preventDefault();
        handleSummon();
        return;
      }

      // Focus composer shortcut (triggers 680ms shimmer + halo)
      if (matchesKeyboardEvent(event, settings.localShortcuts.focusComposer)) {
        const isSlashWithoutMods =
          settings.localShortcuts.focusComposer.trim() === '/' && isEditableTarget(event.target);
        if (!isSlashWithoutMods) {
          event.preventDefault();
          handleSummon();
          return;
        }
      }

      if (isSettingsOpen || isVoicePopoverOpen) return;

      if (matchesKeyboardEvent(event, settings.localShortcuts.togglePin)) {
        event.preventDefault();
        void handleTogglePin();
        return;
      }

      if (matchesKeyboardEvent(event, settings.localShortcuts.toggleMonitorMute)) {
        event.preventDefault();
        handleToggleMonitorMuted();
        return;
      }

      if (matchesKeyboardEvent(event, settings.localShortcuts.checkGrammar)) {
        event.preventDefault();
        setGrammarCheckTriggerId((prev) => prev + 1);
        return;
      }

      if (matchesKeyboardEvent(event, settings.localShortcuts.stopAudio) && isBusy) {
        event.preventDefault();
        void stop();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    isRecordingShortcut,
    isSettingsOpen,
    isVoicePopoverOpen,
    isBusy,
    settings.globalShortcut,
    settings.localShortcuts,
    handleSummon,
    handleTogglePin,
    handleToggleMonitorMuted,
    stop,
  ]);

  const handleSettingsPatch = useCallback(
    (patch: Partial<AppSettings>, toastText?: string) => {
      updateSettings(patch);
      if (toastText) {
        showToast(toastText, 'success');
      }
    },
    [updateSettings, showToast],
  );

  const handleCopyPhrase = useCallback(
    (phraseText: string) => {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(phraseText).catch(() => {});
      }
      setComposerText(phraseText);
      showToast(tr('Frase copiada para o compositor', 'Phrase copied to composer'), 'success');
      requestAnimationFrame(() => composerRef.current?.focus());
    },
    [showToast, tr],
  );

  const handlePinFromHistory = useCallback(
    (entry: HistoryEntry) => {
      addPinnedPhrase(entry.text.slice(0, 18), entry.text, entry.voice);
      showToast(tr('Frase fixada no Soundboard', 'Phrase pinned to Soundboard'), 'success');
    },
    [addPinnedPhrase, showToast, tr],
  );

  const handleAddPinnedPhrase = useCallback(
    (label: string, text: string) => {
      addPinnedPhrase(label, text);
      showToast(tr('Frase salva no Soundboard', 'Phrase saved to Soundboard'), 'success');
    },
    [addPinnedPhrase, showToast, tr],
  );

  const handleUpdatePinnedPhrase = useCallback(
    (id: string, label: string, text: string) => {
      updatePinnedPhrase(id, label, text);
      showToast(tr('Frase atualizada no Soundboard', 'Soundboard phrase updated'), 'success');
    },
    [updatePinnedPhrase, showToast, tr],
  );

  const handleRemovePinnedPhrase = useCallback(
    (id: string, label: string) => {
      removePinnedPhrase(id);
      showToast(tr(`"${label}" removida do Soundboard`, `"${label}" removed from Soundboard`));
    },
    [removePinnedPhrase, showToast, tr],
  );

  const handleEscapeWhenIdle = useCallback(() => {
    if (settings.returnFocusToGame) {
      void tauriApi.restorePreviousFocus().catch(() => {});
    }
    composerRef.current?.blur();
  }, [settings.returnFocusToGame]);

  const handleHideToTray = useCallback(() => {
    void tauriApi.hideToTray().catch(() => {});
  }, []);

  const showExpandedPanel = windowHeight >= EXPANDED_HEIGHT_THRESHOLD_PX;
  const showBrandFooter = windowHeight >= BRAND_FOOTER_HEIGHT_THRESHOLD_PX;
  const showCableBanner = !devicesLoading && !hasVirtualCable && !settings.dismissedCableBanner;

  const rootStyle = {
    opacity,
    '--ghost-fade-duration': `${transitionMs}ms`,
  } as CSSProperties;

  return (
    <main
      style={rootStyle}
      data-ghost-faded={isFaded ? 'true' : 'false'}
      data-expanded={showExpandedPanel ? 'true' : 'false'}
      onMouseEnter={containerHandlers.onMouseEnter}
      onMouseLeave={containerHandlers.onMouseLeave}
      className="ghost-hud-root relative flex h-screen w-screen flex-col overflow-hidden rounded-2xl border border-studio-border-strong bg-studio-surface/94 text-studio-ink backdrop-blur-md shadow-2xl"
    >
      <Topbar
        selectedVoice={selectedVoiceInfo}
        selectedVoiceFallbackName={settings.selectedVoice}
        isSpeaking={queue.phase === 'playing'}
        isVoicePopoverOpen={isVoicePopoverOpen}
        voiceTriggerRef={voiceTriggerRef}
        onToggleVoicePopover={() => {
          setIsSettingsOpen(false);
          setIsVoicePopoverOpen((prev) => !prev);
        }}
        alwaysOnTop={settings.alwaysOnTop}
        onToggleAlwaysOnTop={() => void handleTogglePin()}
        monitorMuted={settings.monitorMuted}
        onToggleMonitorMuted={handleToggleMonitorMuted}
        returnFocusToGame={settings.returnFocusToGame}
        onToggleReturnFocus={() => void handleToggleReturnFocus()}
        isSettingsOpen={isSettingsOpen}
        onToggleSettings={() => {
          setIsVoicePopoverOpen(false);
          setIsSettingsOpen((prev) => !prev);
        }}
        onHideToTray={handleHideToTray}
        globalShortcut={settings.globalShortcut}
        localShortcuts={settings.localShortcuts}
      />

      <VirtualCableBanner
        visible={showCableBanner}
        onDismiss={dismissCableBanner}
        onOpenSettings={() => setIsSettingsOpen(true)}
      />

      <SpeechComposer
        ref={composerRef}
        text={composerText}
        onTextChange={setComposerText}
        onSpeak={(text) => handleSpeak(text)}
        onStop={stop}
        onEscapeWhenIdle={handleEscapeWhenIdle}
        onTypingActivity={handleTypingActivity}
        onNotifyError={(msg) => showToast(msg, 'danger')}
        queue={queue}
        isBusy={isBusy}
        isCompact={!showExpandedPanel}
        showShortcuts={settings.showShortcuts}
        localShortcuts={settings.localShortcuts}
        summonPulseId={summonPulseId}
        grammarCheckTriggerId={grammarCheckTriggerId}
        grammarLanguageMode={settings.grammarLanguage}
        voiceLocale={selectedVoiceInfo?.locale}
      />

      {showExpandedPanel && (
        <HistorySoundboard
          history={settings.history}
          pinnedPhrases={settings.pinnedPhrases}
          onSpeakPhrase={(text, voiceOverride) => void handleSpeak(text, voiceOverride)}
          onPinFromHistory={handlePinFromHistory}
          onCopyPhrase={handleCopyPhrase}
          onAddPinnedPhrase={handleAddPinnedPhrase}
          onUpdatePinnedPhrase={handleUpdatePinnedPhrase}
          onRemovePinnedPhrase={handleRemovePinnedPhrase}
          onClearHistory={clearHistory}
        />
      )}

      {showBrandFooter && <BrandFooter />}

      <VoiceSelectorPopover
        isOpen={isVoicePopoverOpen}
        onClose={() => setIsVoicePopoverOpen(false)}
        voices={filteredVoices}
        selectedVoice={settings.selectedVoice}
        favoriteVoices={settings.favoriteVoices}
        query={voiceQuery}
        onQueryChange={setVoiceQuery}
        languageFilter={languageFilter}
        onLanguageFilterChange={setLanguageFilter}
        isLoading={voicesLoading}
        error={voicesError}
        showShortcuts={settings.showShortcuts}
        triggerRef={voiceTriggerRef}
        returnFocusRef={composerRef}
        onSelectVoice={handleSelectVoice}
        onToggleFavorite={(shortName, displayName, willBeFav) => {
          toggleFavoriteVoice(shortName);
          showToast(
            willBeFav
              ? tr(`${displayName} adicionada aos favoritos`, `${displayName} added to favorites`)
              : tr(`${displayName} removida dos favoritos`, `${displayName} removed from favorites`),
          );
        }}
        onRefreshVoices={() => void refreshVoices(true)}
      />

      <SettingsDrawer
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        theme={theme}
        onThemeChange={handleThemeChange}
        settings={settings}
        devices={devices}
        devicesLoading={devicesLoading}
        autostartEnabled={autostartEnabled}
        shortcutError={shortcutError}
        returnFocusRef={composerRef}
        onSliderDragChange={setIsDraggingSlider}
        onShortcutRecordingChange={setIsRecordingShortcut}
        onUpdateSettings={handleSettingsPatch}
        onUpdateProsody={updateProsody}
        onUpdateShortcut={handleUpdateShortcutWithToast}
        onUpdateLocalShortcut={handleUpdateLocalShortcutWithToast}
        onResetShortcuts={handleResetShortcutsWithToast}
        onToggleReturnFocus={handleToggleReturnFocus}
        onToggleAutostart={async (enabled) => {
          await setAutostart(enabled);
          showToast(
            enabled
              ? tr('Iniciar com o Windows ativado', 'Start with Windows enabled')
              : tr('Iniciar com o Windows desativado', 'Start with Windows disabled'),
          );
        }}
        onRefreshDevices={refreshDevices}
        onTestAudio={handleTestAudio}
      />

      <ToastHost toast={toast} />
    </main>
  );
}

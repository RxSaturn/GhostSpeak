import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_SETTINGS,
  MAX_HISTORY_ITEMS,
  extractAudioRouting,
  loadPersistedSettings,
  mergeSettings,
  savePersistedSettings,
  type AppSettings,
  type HistoryEntry,
  type PinnedPhrase,
} from '../lib/store';
import {
  DEFAULT_GLOBAL_SHORTCUT,
  DEFAULT_LOCAL_SHORTCUTS,
  type LocalShortcutAction,
} from '../lib/shortcuts';
import { tauriApi, type ProsodyOptions } from '../lib/tauri';

export interface UseSettingsResult {
  settings: AppSettings;
  isLoaded: boolean;
  autostartEnabled: boolean;
  shortcutError: string | null;
  updateSettings: (
    patch: Partial<AppSettings> | ((previous: AppSettings) => AppSettings),
  ) => void;
  updateProsody: (patch: Partial<ProsodyOptions>) => void;
  toggleAlwaysOnTop: () => Promise<void>;
  toggleReturnFocus: () => Promise<void>;
  toggleMonitorMuted: () => void;
  toggleFavoriteVoice: (shortName: string) => void;
  updateGlobalShortcut: (shortcut: string) => Promise<boolean>;
  updateLocalShortcut: (action: LocalShortcutAction, shortcut: string) => void;
  resetShortcuts: () => Promise<boolean>;
  setAutostart: (enabled: boolean) => Promise<void>;
  addHistoryEntry: (text: string, voice: string) => void;
  clearHistory: () => void;
  addPinnedPhrase: (label: string, text: string, voice?: string) => void;
  updatePinnedPhrase: (id: string, label: string, text: string) => void;
  removePinnedPhrase: (id: string) => void;
  dismissCableBanner: () => void;
}

function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function useSettings(): UseSettingsResult {
  const [settings, setSettings] = useState<AppSettings>(() => mergeSettings(DEFAULT_SETTINGS));
  const [isLoaded, setIsLoaded] = useState(false);
  const [autostartEnabled, setAutostartEnabled] = useState(false);
  const [shortcutError, setShortcutError] = useState<string | null>(null);

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasHydratedRef = useRef(false);

  // Hydrate persisted settings and synchronize native Rust backend state on mount.
  useEffect(() => {
    let active = true;

    async function hydrate() {
      const loaded = await loadPersistedSettings();
      let currentShortcut = loaded.globalShortcut;
      let currentAutostart = false;

      try {
        currentShortcut = await tauriApi.getGlobalShortcut();
      } catch {
        // Keep persisted shortcut if backend call is unavailable.
      }

      try {
        currentAutostart = await tauriApi.getAutostartEnabled();
      } catch {
        currentAutostart = false;
      }

      const hydrated = mergeSettings({
        ...loaded,
        globalShortcut: currentShortcut || loaded.globalShortcut,
      });

      if (!active) return;

      hasHydratedRef.current = true;
      setSettings(hydrated);
      setAutostartEnabled(currentAutostart);
      setIsLoaded(true);

      // Push loaded routing, pin, and return-focus preferences to Rust backend.
      void tauriApi.updateAudioRouting(extractAudioRouting(hydrated)).catch(() => {});
      void tauriApi.setAlwaysOnTop(hydrated.alwaysOnTop).catch(() => {});
      void tauriApi.setReturnFocus(hydrated.returnFocusToGame).catch(() => {});
    }

    void hydrate();

    return () => {
      active = false;
    };
  }, []);

  // Keep React state in sync when System Tray toggles Pin or Autostart.
  useEffect(() => {
    let unlistenPin: (() => void) | null = null;
    let unlistenAutostart: (() => void) | null = null;
    let disposed = false;

    void (async () => {
      try {
        const stopPin = await tauriApi.listenEvent('pin-changed', (enabled) => {
          setSettings((prev) =>
            prev.alwaysOnTop === enabled ? prev : { ...prev, alwaysOnTop: enabled },
          );
        });
        if (disposed) {
          stopPin();
        } else {
          unlistenPin = stopPin;
        }
      } catch {
        // Ignore outside Tauri runtime.
      }

      try {
        const stopAutostart = await tauriApi.listenEvent('autostart-changed', (enabled) => {
          setAutostartEnabled(enabled);
        });
        if (disposed) {
          stopAutostart();
        } else {
          unlistenAutostart = stopAutostart;
        }
      } catch {
        // Ignore outside Tauri runtime.
      }
    })();

    return () => {
      disposed = true;
      unlistenPin?.();
      unlistenAutostart?.();
    };
  }, []);

  // Persist changes with a short debounce and push audio routing live to Rust.
  useEffect(() => {
    if (!hasHydratedRef.current) return;

    void tauriApi.updateAudioRouting(extractAudioRouting(settings)).catch(() => {});

    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
    }

    saveTimerRef.current = setTimeout(() => {
      void savePersistedSettings(settings);
    }, 200);

    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
    };
  }, [settings]);

  const updateSettings = useCallback(
    (patch: Partial<AppSettings> | ((previous: AppSettings) => AppSettings)) => {
      setSettings((prev) => {
        const next = typeof patch === 'function' ? patch(prev) : { ...prev, ...patch };
        return mergeSettings(next);
      });
    },
    [],
  );

  const updateProsody = useCallback((patch: Partial<ProsodyOptions>) => {
    setSettings((prev) =>
      mergeSettings({
        ...prev,
        prosody: { ...prev.prosody, ...patch },
      }),
    );
  }, []);

  const toggleAlwaysOnTop = useCallback(async () => {
    const nextValue = !settings.alwaysOnTop;
    setSettings((prev) => ({ ...prev, alwaysOnTop: nextValue }));
    try {
      const confirmed = await tauriApi.setAlwaysOnTop(nextValue);
      setSettings((prev) => ({ ...prev, alwaysOnTop: confirmed }));
    } catch {
      setSettings((prev) => ({ ...prev, alwaysOnTop: !nextValue }));
    }
  }, [settings.alwaysOnTop]);

  const toggleReturnFocus = useCallback(async () => {
    const nextValue = !settings.returnFocusToGame;
    setSettings((prev) => ({ ...prev, returnFocusToGame: nextValue }));
    try {
      const confirmed = await tauriApi.setReturnFocus(nextValue);
      setSettings((prev) => ({ ...prev, returnFocusToGame: confirmed }));
    } catch {
      setSettings((prev) => ({ ...prev, returnFocusToGame: !nextValue }));
    }
  }, [settings.returnFocusToGame]);

  const toggleMonitorMuted = useCallback(() => {
    setSettings((prev) => ({ ...prev, monitorMuted: !prev.monitorMuted }));
  }, []);

  const toggleFavoriteVoice = useCallback((shortName: string) => {
    setSettings((prev) => {
      const exists = prev.favoriteVoices.includes(shortName);
      const favoriteVoices = exists
        ? prev.favoriteVoices.filter((v) => v !== shortName)
        : [shortName, ...prev.favoriteVoices];
      return { ...prev, favoriteVoices };
    });
  }, []);

  const updateGlobalShortcut = useCallback(async (shortcut: string): Promise<boolean> => {
    setShortcutError(null);
    try {
      const registered = await tauriApi.updateGlobalShortcut(shortcut);
      setSettings((prev) => ({ ...prev, globalShortcut: registered }));
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setShortcutError(message);
      return false;
    }
  }, []);

  const updateLocalShortcut = useCallback((action: LocalShortcutAction, shortcut: string) => {
    setSettings((prev) =>
      mergeSettings({
        ...prev,
        localShortcuts: {
          ...prev.localShortcuts,
          [action]: shortcut,
        },
      }),
    );
  }, []);

  const resetShortcuts = useCallback(async (): Promise<boolean> => {
    setShortcutError(null);
    setSettings((prev) =>
      mergeSettings({
        ...prev,
        localShortcuts: { ...DEFAULT_LOCAL_SHORTCUTS },
      }),
    );
    try {
      const registered = await tauriApi.updateGlobalShortcut(DEFAULT_GLOBAL_SHORTCUT);
      setSettings((prev) => ({ ...prev, globalShortcut: registered }));
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setShortcutError(message);
      return false;
    }
  }, []);

  const setAutostart = useCallback(async (enabled: boolean) => {
    try {
      const confirmed = await tauriApi.setAutostartEnabled(enabled);
      setAutostartEnabled(confirmed);
    } catch {
      // Keep previous autostart state on failure.
    }
  }, []);

  const addHistoryEntry = useCallback((text: string, voice: string) => {
    const clean = text.trim();
    if (!clean) return;

    setSettings((prev) => {
      const deduped = prev.history.filter(
        (item) => !(item.text === clean && item.voice === voice),
      );
      const entry: HistoryEntry = {
        id: createId('hist'),
        text: clean,
        voice,
        createdAt: Date.now(),
      };
      return {
        ...prev,
        history: [entry, ...deduped].slice(0, MAX_HISTORY_ITEMS),
      };
    });
  }, []);

  const clearHistory = useCallback(() => {
    setSettings((prev) => ({ ...prev, history: [] }));
  }, []);

  const addPinnedPhrase = useCallback((label: string, text: string, voice?: string) => {
    const cleanText = text.trim();
    if (!cleanText) return;
    const cleanLabel = label.trim() || cleanText.slice(0, 20);

    setSettings((prev) => {
      const nextPhrase: PinnedPhrase = {
        id: createId('pin'),
        label: cleanLabel,
        text: cleanText,
        voice,
      };
      return {
        ...prev,
        pinnedPhrases: [...prev.pinnedPhrases, nextPhrase],
      };
    });
  }, []);

  const updatePinnedPhrase = useCallback((id: string, label: string, text: string) => {
    const cleanText = text.trim();
    if (!cleanText) return;
    const cleanLabel = label.trim() || cleanText.slice(0, 20);
    setSettings((prev) => ({
      ...prev,
      pinnedPhrases: prev.pinnedPhrases.map((p) =>
        p.id === id ? { ...p, label: cleanLabel, text: cleanText } : p,
      ),
    }));
  }, []);

  const removePinnedPhrase = useCallback((id: string) => {
    setSettings((prev) => ({
      ...prev,
      pinnedPhrases: prev.pinnedPhrases.filter((p) => p.id !== id),
    }));
  }, []);

  const dismissCableBanner = useCallback(() => {
    setSettings((prev) => ({ ...prev, dismissedCableBanner: true }));
  }, []);

  return {
    settings,
    isLoaded,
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
  };
}

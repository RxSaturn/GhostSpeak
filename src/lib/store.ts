import { load, type Store } from '@tauri-apps/plugin-store';
import {
  DEFAULT_GLOBAL_SHORTCUT,
  DEFAULT_LOCAL_SHORTCUTS,
  sanitizeLocalShortcuts,
  type LocalShortcuts,
} from './shortcuts';
import { isTauriRuntime, type AudioRoutingConfig, type ProsodyOptions } from './tauri';

export interface HistoryEntry {
  id: string;
  text: string;
  voice: string;
  createdAt: number;
}

export interface PinnedPhrase {
  id: string;
  label: string;
  text: string;
  voice?: string;
}

export type GrammarLanguageMode = 'auto' | 'voice' | 'pt-BR' | 'en-US';

export interface AppSettings {
  selectedVoice: string;
  favoriteVoices: string[];
  globalShortcut: string;
  localShortcuts: LocalShortcuts;
  alwaysOnTop: boolean;
  returnFocusToGame: boolean;
  clearOnSummon: boolean;
  selectAllOnSummon: boolean;
  ghostFadeEnabled: boolean;
  ghostFadeDelaySec: number;
  ghostFadeOpacity: number;
  primaryDevice: string | null;
  monitorDevice: string | null;
  primaryVolume: number;
  monitorVolume: number;
  monitorMuted: boolean;
  prosody: ProsodyOptions;
  grammarLanguage: GrammarLanguageMode;
  history: HistoryEntry[];
  pinnedPhrases: PinnedPhrase[];
  dismissedCableBanner: boolean;
  showShortcuts: boolean;
}

export const SETTINGS_FILE = 'settings.json';
const LOCAL_STORAGE_KEY = 'ghostspeak-hud:settings:v1';
export const MAX_HISTORY_ITEMS = 30;

export const DEFAULT_SETTINGS: AppSettings = {
  selectedVoice: 'en-US-AndrewMultilingualNeural',
  favoriteVoices: ['en-US-AndrewMultilingualNeural', 'pt-BR-AntonioNeural'],
  globalShortcut: DEFAULT_GLOBAL_SHORTCUT,
  localShortcuts: { ...DEFAULT_LOCAL_SHORTCUTS },
  alwaysOnTop: true,
  returnFocusToGame: true,
  clearOnSummon: false,
  selectAllOnSummon: true,
  ghostFadeEnabled: true,
  ghostFadeDelaySec: 4,
  ghostFadeOpacity: 0.25,
  primaryDevice: null,
  monitorDevice: null,
  primaryVolume: 1.0,
  monitorVolume: 0.85,
  monitorMuted: false,
  prosody: {
    ratePercent: 0,
    pitchHz: 0,
    volumePercent: 0,
  },
  grammarLanguage: 'voice',
  history: [],
  pinnedPhrases: [
    { id: 'pin-gg', label: 'GG', text: 'Good game everyone!' },
    { id: 'pin-brb', label: 'BRB', text: 'Já volto em um minuto.' },
  ],
  dismissedCableBanner: false,
  showShortcuts: true,
};

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || Number.isNaN(value) || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, value));
}

function sanitizeStringArray(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return [...fallback];
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const item of value) {
    if (typeof item === 'string') {
      const trimmed = item.trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        clean.push(trimmed);
      }
    }
  }
  return clean;
}

function sanitizeHistory(value: unknown): HistoryEntry[] {
  if (!Array.isArray(value)) return [];
  const result: HistoryEntry[] = [];
  for (const entry of value) {
    if (
      entry &&
      typeof entry === 'object' &&
      typeof (entry as HistoryEntry).id === 'string' &&
      typeof (entry as HistoryEntry).text === 'string' &&
      typeof (entry as HistoryEntry).voice === 'string'
    ) {
      result.push({
        id: (entry as HistoryEntry).id,
        text: (entry as HistoryEntry).text,
        voice: (entry as HistoryEntry).voice,
        createdAt:
          typeof (entry as HistoryEntry).createdAt === 'number'
            ? (entry as HistoryEntry).createdAt
            : Date.now(),
      });
    }
  }
  return result.slice(0, MAX_HISTORY_ITEMS);
}

function sanitizePinnedPhrases(value: unknown): PinnedPhrase[] {
  if (!Array.isArray(value)) return [...DEFAULT_SETTINGS.pinnedPhrases];
  const result: PinnedPhrase[] = [];
  for (const entry of value) {
    if (
      entry &&
      typeof entry === 'object' &&
      typeof (entry as PinnedPhrase).id === 'string' &&
      typeof (entry as PinnedPhrase).label === 'string' &&
      typeof (entry as PinnedPhrase).text === 'string'
    ) {
      const phrase = entry as PinnedPhrase;
      result.push({
        id: phrase.id,
        label: phrase.label.trim() || phrase.text.slice(0, 18),
        text: phrase.text,
        voice: typeof phrase.voice === 'string' ? phrase.voice : undefined,
      });
    }
  }
  return result;
}

function sanitizeGrammarMode(value: unknown): GrammarLanguageMode {
  if (value === 'auto' || value === 'voice' || value === 'pt-BR' || value === 'en-US') {
    return value;
  }
  return DEFAULT_SETTINGS.grammarLanguage;
}

export function mergeSettings(raw: Partial<AppSettings> | null | undefined): AppSettings {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_SETTINGS,
      favoriteVoices: [...DEFAULT_SETTINGS.favoriteVoices],
      localShortcuts: { ...DEFAULT_SETTINGS.localShortcuts },
      prosody: { ...DEFAULT_SETTINGS.prosody },
      history: [...DEFAULT_SETTINGS.history],
      pinnedPhrases: [...DEFAULT_SETTINGS.pinnedPhrases],
    };
  }

  const rawProsody = raw.prosody ?? DEFAULT_SETTINGS.prosody;

  return {
    selectedVoice:
      typeof raw.selectedVoice === 'string' && raw.selectedVoice.trim()
        ? raw.selectedVoice.trim()
        : DEFAULT_SETTINGS.selectedVoice,
    favoriteVoices: sanitizeStringArray(raw.favoriteVoices, DEFAULT_SETTINGS.favoriteVoices),
    globalShortcut:
      typeof raw.globalShortcut === 'string' && raw.globalShortcut.trim()
        ? raw.globalShortcut.trim()
        : DEFAULT_SETTINGS.globalShortcut,
    localShortcuts: sanitizeLocalShortcuts(raw.localShortcuts),
    alwaysOnTop:
      typeof raw.alwaysOnTop === 'boolean' ? raw.alwaysOnTop : DEFAULT_SETTINGS.alwaysOnTop,
    returnFocusToGame:
      typeof raw.returnFocusToGame === 'boolean'
        ? raw.returnFocusToGame
        : DEFAULT_SETTINGS.returnFocusToGame,
    clearOnSummon:
      typeof raw.clearOnSummon === 'boolean'
        ? raw.clearOnSummon
        : DEFAULT_SETTINGS.clearOnSummon,
    selectAllOnSummon:
      typeof raw.selectAllOnSummon === 'boolean'
        ? raw.selectAllOnSummon
        : DEFAULT_SETTINGS.selectAllOnSummon,
    ghostFadeEnabled:
      typeof raw.ghostFadeEnabled === 'boolean'
        ? raw.ghostFadeEnabled
        : DEFAULT_SETTINGS.ghostFadeEnabled,
    ghostFadeDelaySec: Math.round(
      clampNumber(raw.ghostFadeDelaySec, 1, 30, DEFAULT_SETTINGS.ghostFadeDelaySec),
    ),
    ghostFadeOpacity: Number(
      clampNumber(raw.ghostFadeOpacity, 0.1, 0.95, DEFAULT_SETTINGS.ghostFadeOpacity).toFixed(2),
    ),
    primaryDevice:
      typeof raw.primaryDevice === 'string' && raw.primaryDevice.trim()
        ? raw.primaryDevice.trim()
        : null,
    monitorDevice:
      typeof raw.monitorDevice === 'string' && raw.monitorDevice.trim()
        ? raw.monitorDevice.trim()
        : null,
    primaryVolume: Number(
      clampNumber(raw.primaryVolume, 0, 2, DEFAULT_SETTINGS.primaryVolume).toFixed(2),
    ),
    monitorVolume: Number(
      clampNumber(raw.monitorVolume, 0, 2, DEFAULT_SETTINGS.monitorVolume).toFixed(2),
    ),
    monitorMuted:
      typeof raw.monitorMuted === 'boolean' ? raw.monitorMuted : DEFAULT_SETTINGS.monitorMuted,
    prosody: {
      ratePercent: Math.round(
        clampNumber(rawProsody.ratePercent, -50, 100, DEFAULT_SETTINGS.prosody.ratePercent),
      ),
      pitchHz: Math.round(
        clampNumber(rawProsody.pitchHz, -50, 50, DEFAULT_SETTINGS.prosody.pitchHz),
      ),
      volumePercent: Math.round(
        clampNumber(rawProsody.volumePercent, -100, 100, DEFAULT_SETTINGS.prosody.volumePercent),
      ),
    },
    grammarLanguage: sanitizeGrammarMode(raw.grammarLanguage),
    history: sanitizeHistory(raw.history),
    pinnedPhrases: sanitizePinnedPhrases(raw.pinnedPhrases),
    dismissedCableBanner:
      typeof raw.dismissedCableBanner === 'boolean'
        ? raw.dismissedCableBanner
        : DEFAULT_SETTINGS.dismissedCableBanner,
    showShortcuts:
      typeof raw.showShortcuts === 'boolean'
        ? raw.showShortcuts
        : DEFAULT_SETTINGS.showShortcuts,
  };
}

export function extractAudioRouting(settings: AppSettings): AudioRoutingConfig {
  return {
    primaryDevice: settings.primaryDevice,
    monitorDevice: settings.monitorDevice,
    primaryVolume: settings.primaryVolume,
    monitorVolume: settings.monitorVolume,
    monitorMuted: settings.monitorMuted,
  };
}

let tauriStorePromise: Promise<Store> | null = null;

async function getTauriStore(): Promise<Store> {
  if (!tauriStorePromise) {
    tauriStorePromise = load(SETTINGS_FILE, {
      autoSave: false,
      defaults: { ...DEFAULT_SETTINGS },
    });
  }
  return tauriStorePromise;
}

export async function loadPersistedSettings(): Promise<AppSettings> {
  if (isTauriRuntime()) {
    try {
      const store = await getTauriStore();
      const entries = await store.entries();
      const raw: Record<string, unknown> = {};
      for (const [key, value] of entries) {
        raw[key] = value;
      }
      return mergeSettings(raw as Partial<AppSettings>);
    } catch {
      return mergeSettings(null);
    }
  }

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const serialized = window.localStorage.getItem(LOCAL_STORAGE_KEY);
      if (!serialized) return mergeSettings(null);
      return mergeSettings(JSON.parse(serialized) as Partial<AppSettings>);
    } catch {
      return mergeSettings(null);
    }
  }

  return mergeSettings(null);
}

export async function savePersistedSettings(settings: AppSettings): Promise<void> {
  const sanitized = mergeSettings(settings);

  if (isTauriRuntime()) {
    const store = await getTauriStore();
    const keys = Object.keys(sanitized) as Array<keyof AppSettings>;
    for (const key of keys) {
      await store.set(key, sanitized[key]);
    }
    await store.save();
    return;
  }

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(sanitized));
    } catch {
      // Ignore quota errors in restricted browser sandboxes.
    }
  }
}

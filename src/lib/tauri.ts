import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';

export interface ProsodyOptions {
  ratePercent: number;
  pitchHz: number;
  volumePercent: number;
}

export interface VoiceInfo {
  shortName: string;
  friendlyName: string;
  locale: string;
  gender: string;
  isMultilingual: boolean;
  personalities: string[];
}

export interface AudioDeviceInfo {
  name: string;
  isDefault: boolean;
  isVirtualCable: boolean;
}

export interface AudioRoutingConfig {
  primaryDevice: string | null;
  monitorDevice: string | null;
  primaryVolume: number;
  monitorVolume: number;
  monitorMuted: boolean;
}

export type PlaybackPhase = 'idle' | 'synthesizing' | 'playing';

export interface QueueItemPreview {
  id: number;
  text: string;
  voice: string;
}

export interface QueueSnapshot {
  phase: PlaybackPhase;
  current: QueueItemPreview | null;
  pendingCount: number;
  pendingItems: QueueItemPreview[];
  lastError: string | null;
}

export interface SpeakRequest {
  text: string;
  voice: string;
  prosody: ProsodyOptions;
  returnFocus?: boolean;
}

export interface TauriEventMap {
  'hud-summoned': null;
  'queue-updated': QueueSnapshot;
  'pin-changed': boolean;
  'autostart-changed': boolean;
}

export interface TauriCommandAdapter {
  listVoices: (forceRefresh?: boolean) => Promise<VoiceInfo[]>;
  listAudioDevices: () => Promise<AudioDeviceInfo[]>;
  warmupTts: () => Promise<void>;
  speakText: (request: SpeakRequest) => Promise<QueueSnapshot>;
  stopSpeech: () => Promise<QueueSnapshot>;
  getQueueStatus: () => Promise<QueueSnapshot>;
  updateAudioRouting: (config: AudioRoutingConfig) => Promise<void>;
  setAlwaysOnTop: (enabled: boolean) => Promise<boolean>;
  setReturnFocus: (enabled: boolean) => Promise<boolean>;
  restorePreviousFocus: () => Promise<boolean>;
  summonWindow: () => Promise<void>;
  hideToTray: () => Promise<void>;
  updateGlobalShortcut: (shortcut: string) => Promise<string>;
  getGlobalShortcut: () => Promise<string>;
  getAutostartEnabled: () => Promise<boolean>;
  setAutostartEnabled: (enabled: boolean) => Promise<boolean>;
  openExternalUrl: (url: string) => Promise<void>;
  listenEvent: <K extends keyof TauriEventMap>(
    event: K,
    handler: (payload: TauriEventMap[K]) => void,
  ) => Promise<UnlistenFn>;
  onWindowFocusChanged: (handler: (focused: boolean) => void) => Promise<UnlistenFn>;
  startDragging: () => Promise<void>;
}

export const EMPTY_QUEUE_SNAPSHOT: QueueSnapshot = {
  phase: 'idle',
  current: null,
  pendingCount: 0,
  pendingItems: [],
  lastError: null,
};

export const FALLBACK_VOICES: VoiceInfo[] = [
  {
    shortName: 'en-US-AndrewMultilingualNeural',
    friendlyName: 'Microsoft AndrewMultilingual Online (Natural) - English (United States)',
    locale: 'en-US',
    gender: 'Male',
    isMultilingual: true,
    personalities: ['Warm', 'Confident', 'Authentic'],
  },
  {
    shortName: 'pt-BR-AntonioNeural',
    friendlyName: 'Microsoft Antonio Online (Natural) - Portuguese (Brazil)',
    locale: 'pt-BR',
    gender: 'Male',
    isMultilingual: false,
    personalities: ['Friendly', 'Positive'],
  },
  {
    shortName: 'pt-BR-FranciscaNeural',
    friendlyName: 'Microsoft Francisca Online (Natural) - Portuguese (Brazil)',
    locale: 'pt-BR',
    gender: 'Female',
    isMultilingual: false,
    personalities: ['Friendly', 'Positive'],
  },
  {
    shortName: 'pt-BR-ThalitaMultilingualNeural',
    friendlyName: 'Microsoft ThalitaMultilingual Online (Natural) - Portuguese (Brazil)',
    locale: 'pt-BR',
    gender: 'Female',
    isMultilingual: true,
    personalities: ['Bright', 'Warm'],
  },
  {
    shortName: 'en-US-ChristopherNeural',
    friendlyName: 'Microsoft Christopher Online (Natural) - English (United States)',
    locale: 'en-US',
    gender: 'Male',
    isMultilingual: false,
    personalities: ['Reliable', 'Authority'],
  },
  {
    shortName: 'en-US-EmmaMultilingualNeural',
    friendlyName: 'Microsoft EmmaMultilingual Online (Natural) - English (United States)',
    locale: 'en-US',
    gender: 'Female',
    isMultilingual: true,
    personalities: ['Cheerful', 'Clear'],
  },
];

export const FALLBACK_AUDIO_DEVICES: AudioDeviceInfo[] = [
  {
    name: 'CABLE Input (VB-Audio Virtual Cable)',
    isDefault: false,
    isVirtualCable: true,
  },
  {
    name: 'Headset (Default Audio Output)',
    isDefault: true,
    isVirtualCable: false,
  },
];

export function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ !== 'undefined'
  );
}

const nativeTauriAdapter: TauriCommandAdapter = {
  listVoices: (forceRefresh = false) => invoke<VoiceInfo[]>('list_voices', { forceRefresh }),
  listAudioDevices: () => invoke<AudioDeviceInfo[]>('list_audio_devices'),
  warmupTts: () => invoke<void>('warmup_tts'),
  speakText: (request) => invoke<QueueSnapshot>('speak_text', { request }),
  stopSpeech: () => invoke<QueueSnapshot>('stop_speech'),
  getQueueStatus: () => invoke<QueueSnapshot>('get_queue_status'),
  updateAudioRouting: (config) => invoke<void>('update_audio_routing', { config }),
  setAlwaysOnTop: (enabled) => invoke<boolean>('set_always_on_top', { enabled }),
  setReturnFocus: (enabled) => invoke<boolean>('set_return_focus', { enabled }),
  restorePreviousFocus: () => invoke<boolean>('restore_previous_focus'),
  summonWindow: () => invoke<void>('summon_window'),
  hideToTray: () => invoke<void>('hide_to_tray'),
  updateGlobalShortcut: (shortcut) => invoke<string>('update_global_shortcut', { shortcut }),
  getGlobalShortcut: () => invoke<string>('get_global_shortcut'),
  getAutostartEnabled: () => invoke<boolean>('get_autostart_enabled'),
  setAutostartEnabled: (enabled) => invoke<boolean>('set_autostart_enabled', { enabled }),
  openExternalUrl: (url) => invoke<void>('open_external_url', { url }),
  listenEvent: (event, handler) =>
    listen<TauriEventMap[typeof event]>(event, (ev) => {
      handler(ev.payload);
    }),
  onWindowFocusChanged: (handler) =>
    getCurrentWindow().onFocusChanged(({ payload }) => {
      handler(payload);
    }),
  startDragging: () => getCurrentWindow().startDragging(),
};

function createBrowserFallbackAdapter(): TauriCommandAdapter {
  let nextId = 1;
  let shortcut = 'Alt+Space';
  let autostart = false;
  let alwaysOnTop = true;
  let returnFocus = true;
  let queueSnapshot: QueueSnapshot = { ...EMPTY_QUEUE_SNAPSHOT };
  let activeTimer: ReturnType<typeof setTimeout> | null = null;
  const listeners = new Map<keyof TauriEventMap, Set<(payload: unknown) => void>>();

  const emitLocal = <K extends keyof TauriEventMap>(event: K, payload: TauriEventMap[K]) => {
    const set = listeners.get(event);
    if (!set) return;
    for (const cb of set) {
      cb(payload);
    }
  };

  return {
    listVoices: async () => [...FALLBACK_VOICES],
    listAudioDevices: async () => [...FALLBACK_AUDIO_DEVICES],
    warmupTts: async () => {},
    speakText: async (request) => {
      const text = request.text.trim();
      const voice = request.voice.trim();
      if (!text) throw new Error('Digite algum texto para falar');
      if (!voice) throw new Error('Selecione uma voz antes de sintetizar');

      const item: QueueItemPreview = { id: nextId++, text, voice };
      queueSnapshot = {
        phase: 'playing',
        current: item,
        pendingCount: 0,
        pendingItems: [],
        lastError: null,
      };
      emitLocal('queue-updated', queueSnapshot);

      if (activeTimer) clearTimeout(activeTimer);
      activeTimer = setTimeout(() => {
        queueSnapshot = { ...EMPTY_QUEUE_SNAPSHOT };
        emitLocal('queue-updated', queueSnapshot);
      }, 900);

      return queueSnapshot;
    },
    stopSpeech: async () => {
      if (activeTimer) {
        clearTimeout(activeTimer);
        activeTimer = null;
      }
      queueSnapshot = { ...EMPTY_QUEUE_SNAPSHOT };
      emitLocal('queue-updated', queueSnapshot);
      return queueSnapshot;
    },
    getQueueStatus: async () => ({ ...queueSnapshot }),
    updateAudioRouting: async () => {},
    setAlwaysOnTop: async (enabled) => {
      alwaysOnTop = enabled;
      emitLocal('pin-changed', alwaysOnTop);
      return alwaysOnTop;
    },
    setReturnFocus: async (enabled) => {
      returnFocus = enabled;
      return returnFocus;
    },
    restorePreviousFocus: async () => false,
    summonWindow: async () => {
      emitLocal('hud-summoned', null);
    },
    hideToTray: async () => {},
    updateGlobalShortcut: async (next) => {
      const trimmed = next.trim();
      if (!trimmed) throw new Error('O atalho global não pode estar vazio');
      shortcut = trimmed;
      return shortcut;
    },
    getGlobalShortcut: async () => shortcut,
    getAutostartEnabled: async () => autostart,
    setAutostartEnabled: async (enabled) => {
      autostart = enabled;
      emitLocal('autostart-changed', autostart);
      return autostart;
    },
    openExternalUrl: async (url) => {
      const trimmed = url.trim();
      const allowed =
        trimmed === 'https://github.com/RxSaturn' ||
        trimmed.startsWith('https://github.com/RxSaturn/');
      if (!allowed) {
        throw new Error(`URL externa não autorizada: ${trimmed}`);
      }
      if (typeof window !== 'undefined' && typeof window.open === 'function') {
        window.open(trimmed, '_blank', 'noopener,noreferrer');
      }
    },
    listenEvent: async (event, handler) => {
      const set = listeners.get(event) ?? new Set();
      const wrapped = handler as (payload: unknown) => void;
      set.add(wrapped);
      listeners.set(event, set);
      return () => {
        set.delete(wrapped);
      };
    },
    onWindowFocusChanged: async (handler) => {
      if (typeof window === 'undefined') return () => {};
      const onFocus = () => handler(true);
      const onBlur = () => handler(false);
      window.addEventListener('focus', onFocus);
      window.addEventListener('blur', onBlur);
      return () => {
        window.removeEventListener('focus', onFocus);
        window.removeEventListener('blur', onBlur);
      };
    },
    startDragging: async () => {},
  };
}

let activeAdapterOverride: TauriCommandAdapter | null = null;
const fallbackAdapter = createBrowserFallbackAdapter();

export function setTauriAdapterForTests(adapter: TauriCommandAdapter | null): void {
  activeAdapterOverride = adapter;
}

export function getTauriAdapter(): TauriCommandAdapter {
  if (activeAdapterOverride) return activeAdapterOverride;
  return isTauriRuntime() ? nativeTauriAdapter : fallbackAdapter;
}

export const tauriApi = {
  listVoices: (forceRefresh = false) => getTauriAdapter().listVoices(forceRefresh),
  listAudioDevices: () => getTauriAdapter().listAudioDevices(),
  warmupTts: () => getTauriAdapter().warmupTts(),
  speakText: (request: SpeakRequest) => getTauriAdapter().speakText(request),
  stopSpeech: () => getTauriAdapter().stopSpeech(),
  getQueueStatus: () => getTauriAdapter().getQueueStatus(),
  updateAudioRouting: (config: AudioRoutingConfig) =>
    getTauriAdapter().updateAudioRouting(config),
  setAlwaysOnTop: (enabled: boolean) => getTauriAdapter().setAlwaysOnTop(enabled),
  setReturnFocus: (enabled: boolean) => getTauriAdapter().setReturnFocus(enabled),
  restorePreviousFocus: () => getTauriAdapter().restorePreviousFocus(),
  summonWindow: () => getTauriAdapter().summonWindow(),
  hideToTray: () => getTauriAdapter().hideToTray(),
  updateGlobalShortcut: (shortcut: string) => getTauriAdapter().updateGlobalShortcut(shortcut),
  getGlobalShortcut: () => getTauriAdapter().getGlobalShortcut(),
  getAutostartEnabled: () => getTauriAdapter().getAutostartEnabled(),
  setAutostartEnabled: (enabled: boolean) => getTauriAdapter().setAutostartEnabled(enabled),
  openExternalUrl: (url: string) => getTauriAdapter().openExternalUrl(url),
  listenEvent: <K extends keyof TauriEventMap>(
    event: K,
    handler: (payload: TauriEventMap[K]) => void,
  ) => getTauriAdapter().listenEvent(event, handler),
  onWindowFocusChanged: (handler: (focused: boolean) => void) =>
    getTauriAdapter().onWindowFocusChanged(handler),
  startDragging: () => getTauriAdapter().startDragging(),
};

export function openExternalUrl(url: string): Promise<void> {
  return tauriApi.openExternalUrl(url);
}

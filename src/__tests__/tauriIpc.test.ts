import { afterEach, describe, expect, it, vi } from 'vitest';

const { invokeMock, listenMock, onFocusChangedMock, startDraggingMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  listenMock: vi.fn(),
  onFocusChangedMock: vi.fn(),
  startDraggingMock: vi.fn(),
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: invokeMock,
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: listenMock,
}));

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    onFocusChanged: onFocusChangedMock,
    startDragging: startDraggingMock,
  }),
}));

import {
  DEFAULT_GLOBAL_SHORTCUT,
  DEFAULT_LOCAL_SHORTCUTS,
  canonicalizeShortcut,
  findShortcutConflict,
  formatEventToShortcut,
  matchesKeyboardEvent,
  sanitizeLocalShortcuts,
  splitShortcutTokens,
} from '../lib/shortcuts';
import {
  EMPTY_QUEUE_SNAPSHOT,
  isTauriRuntime,
  openExternalUrl,
  setTauriAdapterForTests,
  tauriApi,
} from '../lib/tauri';

describe('Tauri IPC typed contracts (src/lib/tauri.ts)', () => {
  afterEach(() => {
    setTauriAdapterForTests(null);
    vi.unstubAllGlobals();
  });

  it('invokes exact Rust Tauri command names and camelCase payloads when inside WebView runtime', async () => {
    vi.stubGlobal('window', { __TAURI_INTERNALS__: {} });
    expect(isTauriRuntime()).toBe(true);

    invokeMock.mockResolvedValueOnce([]);
    await tauriApi.listVoices(true);
    expect(invokeMock).toHaveBeenLastCalledWith('list_voices', { forceRefresh: true });

    invokeMock.mockResolvedValueOnce([]);
    await tauriApi.listAudioDevices();
    expect(invokeMock).toHaveBeenLastCalledWith('list_audio_devices');

    invokeMock.mockResolvedValueOnce(undefined);
    await tauriApi.warmupTts();
    expect(invokeMock).toHaveBeenLastCalledWith('warmup_tts');

    const speakReq = {
      text: 'GG pessoal!',
      voice: 'pt-BR-AntonioNeural',
      prosody: { ratePercent: 10, pitchHz: 0, volumePercent: 0 },
      returnFocus: true,
    };
    invokeMock.mockResolvedValueOnce(EMPTY_QUEUE_SNAPSHOT);
    await tauriApi.speakText(speakReq);
    expect(invokeMock).toHaveBeenLastCalledWith('speak_text', { request: speakReq });

    const routing = {
      primaryDevice: 'CABLE Input (VB-Audio Virtual Cable)',
      monitorDevice: 'Headset',
      primaryVolume: 1.0,
      monitorVolume: 0.85,
      monitorMuted: false,
    };
    invokeMock.mockResolvedValueOnce(undefined);
    await tauriApi.updateAudioRouting(routing);
    expect(invokeMock).toHaveBeenLastCalledWith('update_audio_routing', { config: routing });

    invokeMock.mockResolvedValueOnce('CommandOrControl+Shift+S');
    await tauriApi.updateGlobalShortcut('CommandOrControl+Shift+S');
    expect(invokeMock).toHaveBeenLastCalledWith('update_global_shortcut', {
      shortcut: 'CommandOrControl+Shift+S',
    });

    invokeMock.mockResolvedValueOnce(undefined);
    await openExternalUrl('https://github.com/RxSaturn');
    expect(invokeMock).toHaveBeenLastCalledWith('open_external_url', {
      url: 'https://github.com/RxSaturn',
    });

    const unlistenSpy = vi.fn();
    listenMock.mockResolvedValueOnce(unlistenSpy);
    const received: boolean[] = [];
    const unlisten = await tauriApi.listenEvent('pin-changed', (val) => received.push(val));
    expect(listenMock).toHaveBeenCalledWith('pin-changed', expect.any(Function));
    const registeredCb = listenMock.mock.calls[0][1] as (ev: { payload: boolean }) => void;
    registeredCb({ payload: true });
    expect(received).toEqual([true]);
    unlisten();
    expect(unlistenSpy).toHaveBeenCalledTimes(1);

    startDraggingMock.mockResolvedValueOnce(undefined);
    await tauriApi.startDragging();
    expect(startDraggingMock).toHaveBeenCalledTimes(1);
  });

  it('enforces fallback adapter validation and strict RxSaturn HTTPS external URL allowlist outside Tauri', async () => {
    expect(isTauriRuntime()).toBe(false);

    const openSpy = vi.fn();
    vi.stubGlobal('window', { open: openSpy });

    await openExternalUrl('https://github.com/RxSaturn');
    expect(openSpy).toHaveBeenCalledWith(
      'https://github.com/RxSaturn',
      '_blank',
      'noopener,noreferrer',
    );

    await expect(openExternalUrl('http://github.com/RxSaturn')).rejects.toThrow(
      /URL externa não autorizada/i,
    );
    await expect(openExternalUrl('https://github.com/RxSaturnEvil')).rejects.toThrow(
      /URL externa não autorizada/i,
    );
    await expect(openExternalUrl('https://example.com')).rejects.toThrow(
      /URL externa não autorizada/i,
    );

    await expect(
      tauriApi.speakText({
        text: '   ',
        voice: 'pt-BR-AntonioNeural',
        prosody: { ratePercent: 0, pitchHz: 0, volumePercent: 0 },
      }),
    ).rejects.toThrow(/Digite algum texto/i);

    const voices = await tauriApi.listVoices();
    expect(voices.length).toBeGreaterThan(0);

    const devices = await tauriApi.listAudioDevices();
    expect(devices.some((d) => d.isVirtualCable)).toBe(true);
  });
});

describe('Keyboard shortcut normalization, recording & conflict detection', () => {
  it('normalizes CommandOrControl, Space, and Escape into canonical forms and keycap tokens', () => {
    expect(canonicalizeShortcut('CommandOrControl+Shift+g')).toBe('Ctrl+Shift+G');
    expect(canonicalizeShortcut('alt+spacebar')).toBe('Alt+Space');
    expect(splitShortcutTokens('CommandOrControl+Shift+G')).toEqual(['Ctrl', 'Shift', 'G']);
    expect(splitShortcutTokens('Escape')).toEqual(['Esc']);
    expect(splitShortcutTokens('Alt+Space')).toEqual(['Alt', 'Space']);
  });

  it('formats global and local shortcut recordings with proper modifier constraints', () => {
    // Global shortcuts require a modifier and emit CommandOrControl for Ctrl/Meta.
    expect(
      formatEventToShortcut(
        { key: ' ', ctrlKey: false, metaKey: false, altKey: true, shiftKey: false },
        'global',
      ),
    ).toBe('Alt+Space');

    expect(
      formatEventToShortcut(
        { key: 'k', ctrlKey: true, metaKey: false, altKey: false, shiftKey: true },
        'global',
      ),
    ).toBe('CommandOrControl+Shift+K');

    expect(
      formatEventToShortcut(
        { key: 'k', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false },
        'global',
      ),
    ).toBeNull();

    // Pure modifier key press must not record.
    expect(
      formatEventToShortcut(
        { key: 'Control', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false },
        'local',
      ),
    ).toBeNull();

    // Local shortcuts permit standalone Escape, '/', and F1-F12.
    expect(
      formatEventToShortcut(
        { key: 'F8', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false },
        'local',
      ),
    ).toBe('F8');
    expect(
      formatEventToShortcut(
        { key: 'Escape', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false },
        'local',
      ),
    ).toBe('Escape');
    expect(
      formatEventToShortcut(
        { key: '/', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false },
        'local',
      ),
    ).toBe('/');
    expect(
      formatEventToShortcut(
        { key: 'a', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false },
        'local',
      ),
    ).toBeNull();
  });

  it('detects canonical collisions across global and local shortcuts while ignoring self', () => {
    expect(
      findShortcutConflict(
        'togglePin',
        'CommandOrControl+G',
        DEFAULT_GLOBAL_SHORTCUT,
        DEFAULT_LOCAL_SHORTCUTS,
      ),
    ).toBe('checkGrammar');

    expect(
      findShortcutConflict(
        'focusComposer',
        'Alt+Space',
        DEFAULT_GLOBAL_SHORTCUT,
        DEFAULT_LOCAL_SHORTCUTS,
      ),
    ).toBe('globalSummon');

    // Reassigning the same key to the same action is not a conflict.
    expect(
      findShortcutConflict(
        'checkGrammar',
        'Ctrl+G',
        DEFAULT_GLOBAL_SHORTCUT,
        DEFAULT_LOCAL_SHORTCUTS,
      ),
    ).toBeNull();
  });

  it('matches KeyboardEvent payloads accurately and sanitizes persisted local shortcuts', () => {
    expect(
      matchesKeyboardEvent(
        { key: 'm', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false },
        'Ctrl+M',
      ),
    ).toBe(true);
    expect(
      matchesKeyboardEvent(
        { key: 'm', ctrlKey: true, metaKey: false, altKey: true, shiftKey: false },
        'Ctrl+M',
      ),
    ).toBe(false);
    expect(
      matchesKeyboardEvent(
        { key: ' ', ctrlKey: false, metaKey: false, altKey: true, shiftKey: false },
        'Alt+Space',
      ),
    ).toBe(true);

    const sanitized = sanitizeLocalShortcuts({
      checkGrammar: '  ',
      togglePin: 'ctrl+shift+p',
    });
    expect(sanitized.checkGrammar).toBe(DEFAULT_LOCAL_SHORTCUTS.checkGrammar);
    expect(sanitized.togglePin).toBe('Ctrl+Shift+P');
    expect(sanitized.stopAudio).toBe(DEFAULT_LOCAL_SHORTCUTS.stopAudio);
  });
});

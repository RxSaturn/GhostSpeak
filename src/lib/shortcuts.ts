export type LocalShortcutAction =
  | 'checkGrammar'
  | 'stopAudio'
  | 'togglePin'
  | 'toggleMonitorMute'
  | 'focusComposer';

export type ShortcutActionId = 'globalSummon' | LocalShortcutAction;

export interface LocalShortcuts {
  checkGrammar: string;
  stopAudio: string;
  togglePin: string;
  toggleMonitorMute: string;
  focusComposer: string;
}

export const DEFAULT_GLOBAL_SHORTCUT = 'Alt+Space';

export const DEFAULT_LOCAL_SHORTCUTS: LocalShortcuts = {
  checkGrammar: 'Ctrl+G',
  stopAudio: 'Escape',
  togglePin: 'Ctrl+P',
  toggleMonitorMute: 'Ctrl+M',
  focusComposer: 'Ctrl+L',
};

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'OS']);

export interface KeyEventLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/**
 * Normalizes a raw shortcut key token to a consistent internal representation.
 */
function normalizeKeyToken(raw: string): string {
  if (raw === ' ') return 'Space';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();

  if (lower === 'commandorcontrol' || lower === 'cmdorctrl' || lower === 'ctrl' || lower === 'control') {
    return 'Ctrl';
  }
  if (lower === 'alt' || lower === 'option') return 'Alt';
  if (lower === 'shift') return 'Shift';
  if (lower === 'meta' || lower === 'super' || lower === 'cmd' || lower === 'command') return 'Meta';
  if (lower === 'space' || lower === 'spacebar') return 'Space';
  if (lower === 'esc' || lower === 'escape') return 'Escape';
  if (lower === 'enter' || lower === 'return') return 'Enter';
  if (lower === 'backspace') return 'Backspace';
  if (lower === 'delete' || lower === 'del') return 'Delete';
  if (lower === 'tab') return 'Tab';
  if (lower.startsWith('arrow')) {
    return trimmed.slice(5);
  }
  if (/^f([1-9]|1[0-2])$/i.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  if (trimmed.length === 1) {
    return trimmed.toUpperCase();
  }
  return trimmed;
}

/**
 * Produces a canonical signature for conflict detection (e.g., CommandOrControl+Space === Ctrl+Space).
 */
export function canonicalizeShortcut(shortcut: string): string {
  if (!shortcut || !shortcut.trim()) return '';
  const tokens = shortcut
    .split('+')
    .map((part) => normalizeKeyToken(part))
    .filter(Boolean);

  const modifiers: string[] = [];
  const keys: string[] = [];

  for (const token of tokens) {
    if (token === 'Ctrl' || token === 'Alt' || token === 'Shift' || token === 'Meta') {
      if (!modifiers.includes(token)) modifiers.push(token);
    } else {
      keys.push(token);
    }
  }

  const orderedMods = ['Ctrl', 'Alt', 'Shift', 'Meta'].filter((mod) => modifiers.includes(mod));
  return [...orderedMods, ...keys].join('+');
}

/**
 * Converts a shortcut string into display keycap tokens (e.g. "CommandOrControl+Shift+G" -> ["Ctrl", "Shift", "G"]).
 */
export function splitShortcutTokens(shortcut: string): string[] {
  const canonical = canonicalizeShortcut(shortcut);
  if (!canonical) return [];
  return canonical.split('+').map((token) => {
    if (token === 'Escape') return 'Esc';
    return token;
  });
}

/**
 * Converts a keyboard event into a recorded shortcut string.
 * - For global Tauri shortcuts (`mode: 'global'`), requires at least one modifier and emits `CommandOrControl` for Ctrl/Meta.
 * - For local HUD shortcuts (`mode: 'local'`), allows modifier+key, `F1`-`F12`, `Escape`, or `/`.
 */
export function formatEventToShortcut(
  event: KeyEventLike,
  mode: 'global' | 'local',
): string | null {
  if (MODIFIER_KEYS.has(event.key)) {
    return null;
  }

  const mods: string[] = [];
  if (event.ctrlKey || event.metaKey) {
    mods.push(mode === 'global' ? 'CommandOrControl' : 'Ctrl');
  }
  if (event.altKey) {
    mods.push('Alt');
  }
  if (event.shiftKey) {
    mods.push('Shift');
  }

  const keyToken = normalizeKeyToken(event.key);
  if (!keyToken) return null;

  if (mode === 'global') {
    if (mods.length === 0) return null;
    if (keyToken === 'Escape') return null;
    return [...mods, keyToken].join('+');
  }

  // Local mode: allow standalone Escape, F1-F12, or '/' without modifiers; other keys require a modifier.
  const isStandaloneAllowed =
    keyToken === 'Escape' || keyToken === '/' || /^F([1-9]|1[0-2])$/.test(keyToken);

  if (mods.length === 0 && !isStandaloneAllowed) {
    return null;
  }

  return [...mods, keyToken].join('+');
}

/**
 * Checks whether a candidate shortcut conflicts with any OTHER configured action.
 */
export function findShortcutConflict(
  actionId: ShortcutActionId,
  candidate: string,
  globalShortcut: string,
  localShortcuts: LocalShortcuts,
): ShortcutActionId | null {
  const normalizedCandidate = canonicalizeShortcut(candidate);
  if (!normalizedCandidate) return null;

  const entries: Array<[ShortcutActionId, string]> = [
    ['globalSummon', globalShortcut],
    ['checkGrammar', localShortcuts.checkGrammar],
    ['stopAudio', localShortcuts.stopAudio],
    ['togglePin', localShortcuts.togglePin],
    ['toggleMonitorMute', localShortcuts.toggleMonitorMute],
    ['focusComposer', localShortcuts.focusComposer],
  ];

  for (const [id, existing] of entries) {
    if (id === actionId) continue;
    if (canonicalizeShortcut(existing) === normalizedCandidate) {
      return id;
    }
  }

  return null;
}

/**
 * Returns true if a browser KeyboardEvent matches the configured shortcut string.
 */
export function matchesKeyboardEvent(event: KeyEventLike, shortcut: string): boolean {
  const canonical = canonicalizeShortcut(shortcut);
  if (!canonical) return false;

  const parts = canonical.split('+');
  const expectCtrl = parts.includes('Ctrl');
  const expectAlt = parts.includes('Alt');
  const expectShift = parts.includes('Shift');
  const expectedKey = parts.find(
    (token) => token !== 'Ctrl' && token !== 'Alt' && token !== 'Shift' && token !== 'Meta',
  );

  if (!expectedKey) return false;

  const hasCtrl = event.ctrlKey || event.metaKey;
  if (hasCtrl !== expectCtrl) return false;
  if (event.altKey !== expectAlt) return false;
  // Allow Shift for '/' on layouts where '/' requires Shift, only if no modifiers are expected.
  if (expectedKey === '/' && !expectCtrl && !expectAlt && !expectShift) {
    return event.key === '/';
  }
  if (event.shiftKey !== expectShift) return false;

  return normalizeKeyToken(event.key) === expectedKey;
}

export function sanitizeLocalShortcuts(
  raw: Partial<LocalShortcuts> | null | undefined,
): LocalShortcuts {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_LOCAL_SHORTCUTS };
  }

  const pick = (value: unknown, fallback: string): string => {
    if (typeof value !== 'string') return fallback;
    const canonical = canonicalizeShortcut(value);
    return canonical || fallback;
  };

  return {
    checkGrammar: pick(raw.checkGrammar, DEFAULT_LOCAL_SHORTCUTS.checkGrammar),
    stopAudio: pick(raw.stopAudio, DEFAULT_LOCAL_SHORTCUTS.stopAudio),
    togglePin: pick(raw.togglePin, DEFAULT_LOCAL_SHORTCUTS.togglePin),
    toggleMonitorMute: pick(raw.toggleMonitorMute, DEFAULT_LOCAL_SHORTCUTS.toggleMonitorMute),
    focusComposer: pick(raw.focusComposer, DEFAULT_LOCAL_SHORTCUTS.focusComposer),
  };
}

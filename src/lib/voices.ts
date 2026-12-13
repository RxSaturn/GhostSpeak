import type { VoiceInfo } from './tauri';

export type VoiceLanguageFilter = 'all' | 'pt-BR' | 'en-US' | 'multilingual' | 'favorites';

export interface VoiceFilterOptions {
  query: string;
  languageFilter: VoiceLanguageFilter;
  favoriteShortNames: readonly string[];
}

/**
 * Produces a concise human-readable label for a Microsoft Edge neural voice.
 * Example: `pt-BR-AntonioNeural` -> `Antonio`
 * Example: `en-US-AndrewMultilingualNeural` -> `Andrew Multilingual`
 */
export function formatVoiceDisplayName(voice: VoiceInfo): string {
  const parts = voice.shortName.split('-');
  const rawName = parts.length >= 3 ? parts.slice(2).join('-') : voice.shortName;
  const withoutNeural = rawName.replace(/Neural$/i, '');
  const spaced = withoutNeural.replace(/([a-z])([A-Z])/g, '$1 $2').trim();
  return spaced || voice.shortName;
}

/**
 * Filters voices by language tab + multi-token search query, always sorting favorites first.
 */
export function filterAndSortVoices(
  voices: readonly VoiceInfo[],
  options: VoiceFilterOptions,
): VoiceInfo[] {
  const favorites = new Set(options.favoriteShortNames);
  const tokens = options.query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token.length > 0);

  const filtered = voices.filter((voice) => {
    if (options.languageFilter === 'favorites' && !favorites.has(voice.shortName)) {
      return false;
    }
    if (options.languageFilter === 'pt-BR' && voice.locale.toLowerCase() !== 'pt-br') {
      return false;
    }
    if (options.languageFilter === 'en-US' && voice.locale.toLowerCase() !== 'en-us') {
      return false;
    }
    if (options.languageFilter === 'multilingual' && !voice.isMultilingual) {
      return false;
    }

    if (tokens.length === 0) return true;

    const haystack = [
      voice.shortName,
      formatVoiceDisplayName(voice),
      voice.friendlyName,
      voice.locale,
      voice.gender,
      voice.isMultilingual ? 'multilingual' : '',
      ...voice.personalities,
    ]
      .join(' ')
      .toLowerCase();

    return tokens.every((token) => haystack.includes(token));
  });

  return [...filtered].sort((a, b) => {
    const aFav = favorites.has(a.shortName) ? 1 : 0;
    const bFav = favorites.has(b.shortName) ? 1 : 0;
    if (aFav !== bFav) return bFav - aFav;

    // Prefer Brazilian Portuguese and US English near top when browsing "all".
    if (options.languageFilter === 'all') {
      const rank = (v: VoiceInfo) => {
        if (v.locale === 'pt-BR') return 0;
        if (v.locale === 'en-US' && v.isMultilingual) return 1;
        if (v.locale === 'en-US') return 2;
        return 3;
      };
      const rankDiff = rank(a) - rank(b);
      if (rankDiff !== 0) return rankDiff;
    }

    return a.shortName.localeCompare(b.shortName);
  });
}

/**
 * Picks the best available voice shortName given a saved preference.
 */
export function pickInitialVoice(
  voices: readonly VoiceInfo[],
  savedVoice: string | null | undefined,
): string {
  if (voices.length === 0) {
    return savedVoice?.trim() || 'en-US-AndrewMultilingualNeural';
  }

  if (savedVoice) {
    const exact = voices.find((v) => v.shortName === savedVoice);
    if (exact) return exact.shortName;
  }

  const preferredOrder = [
    'en-US-AndrewMultilingualNeural',
    'pt-BR-AntonioNeural',
    'en-US-ChristopherNeural',
  ];

  for (const preferred of preferredOrder) {
    const match = voices.find((v) => v.shortName === preferred);
    if (match) return match.shortName;
  }

  return voices[0].shortName;
}

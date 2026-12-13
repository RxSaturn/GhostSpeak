import { describe, expect, it } from 'vitest';
import type { VoiceInfo } from '../lib/tauri';
import {
  filterAndSortVoices,
  formatVoiceDisplayName,
  pickInitialVoice,
} from '../lib/voices';

const SAMPLE_VOICES: VoiceInfo[] = [
  {
    shortName: 'es-ES-AlvaroNeural',
    friendlyName: 'Microsoft Alvaro Online (Natural) - Spanish (Spain)',
    locale: 'es-ES',
    gender: 'Male',
    isMultilingual: false,
    personalities: ['Direct'],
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
    shortName: 'pt-BR-FranciscaNeural',
    friendlyName: 'Microsoft Francisca Online (Natural) - Portuguese (Brazil)',
    locale: 'pt-BR',
    gender: 'Female',
    isMultilingual: false,
    personalities: ['Friendly', 'Positive'],
  },
  {
    shortName: 'en-US-AndrewMultilingualNeural',
    friendlyName: 'Microsoft AndrewMultilingual Online (Natural) - English (United States)',
    locale: 'en-US',
    gender: 'Male',
    isMultilingual: true,
    personalities: ['Warm', 'Confident'],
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
    shortName: 'pt-BR-ThalitaMultilingualNeural',
    friendlyName: 'Microsoft ThalitaMultilingual Online (Natural) - Portuguese (Brazil)',
    locale: 'pt-BR',
    gender: 'Female',
    isMultilingual: true,
    personalities: ['Bright', 'Warm'],
  },
];

describe('voices catalog filtering, sorting & fallback', () => {
  it('formats concise display names from Microsoft Edge short names', () => {
    expect(formatVoiceDisplayName(SAMPLE_VOICES[4])).toBe('Antonio');
    expect(formatVoiceDisplayName(SAMPLE_VOICES[3])).toBe('Andrew Multilingual');
    expect(formatVoiceDisplayName(SAMPLE_VOICES[5])).toBe('Thalita Multilingual');
  });

  it('filters strictly by language tabs (all, pt-BR, en-US, multilingual, favorites)', () => {
    const ptOnly = filterAndSortVoices(SAMPLE_VOICES, {
      query: '',
      languageFilter: 'pt-BR',
      favoriteShortNames: [],
    });
    expect(ptOnly.every((v) => v.locale === 'pt-BR')).toBe(true);
    expect(ptOnly).toHaveLength(3);

    const enOnly = filterAndSortVoices(SAMPLE_VOICES, {
      query: '',
      languageFilter: 'en-US',
      favoriteShortNames: [],
    });
    expect(enOnly.every((v) => v.locale === 'en-US')).toBe(true);
    expect(enOnly).toHaveLength(2);

    const multilingualOnly = filterAndSortVoices(SAMPLE_VOICES, {
      query: '',
      languageFilter: 'multilingual',
      favoriteShortNames: [],
    });
    expect(multilingualOnly.map((v) => v.shortName)).toEqual([
      'en-US-AndrewMultilingualNeural',
      'pt-BR-ThalitaMultilingualNeural',
    ]);

    const favoritesOnly = filterAndSortVoices(SAMPLE_VOICES, {
      query: '',
      languageFilter: 'favorites',
      favoriteShortNames: ['es-ES-AlvaroNeural'],
    });
    expect(favoritesOnly.map((v) => v.shortName)).toEqual(['es-ES-AlvaroNeural']);
  });

  it('performs case-insensitive multi-token search across name, locale, gender and personalities', () => {
    const warmFemale = filterAndSortVoices(SAMPLE_VOICES, {
      query: '  WARM   female  ',
      languageFilter: 'all',
      favoriteShortNames: [],
    });
    expect(warmFemale.map((v) => v.shortName)).toEqual(['pt-BR-ThalitaMultilingualNeural']);

    const brazilFriendly = filterAndSortVoices(SAMPLE_VOICES, {
      query: 'BRAZIL friendly',
      languageFilter: 'all',
      favoriteShortNames: [],
    });
    expect(brazilFriendly.map((v) => v.shortName)).toEqual([
      'pt-BR-AntonioNeural',
      'pt-BR-FranciscaNeural',
    ]);

    const noMatch = filterAndSortVoices(SAMPLE_VOICES, {
      query: 'japanese robot',
      languageFilter: 'all',
      favoriteShortNames: [],
    });
    expect(noMatch).toEqual([]);
  });

  it('pins favorite voices at the very top while preserving locale priority for remaining voices', () => {
    const sorted = filterAndSortVoices(SAMPLE_VOICES, {
      query: '',
      languageFilter: 'all',
      favoriteShortNames: ['es-ES-AlvaroNeural', 'en-US-ChristopherNeural'],
    });

    // Favorites must occupy the first 2 positions even if es-ES would normally rank last.
    expect(sorted.slice(0, 2).map((v) => v.shortName)).toEqual([
      'en-US-ChristopherNeural',
      'es-ES-AlvaroNeural',
    ]);

    // Among non-favorites on "all", pt-BR ranks before en-US Multilingual.
    expect(sorted[2].locale).toBe('pt-BR');
    expect(sorted[sorted.length - 1].shortName).toBe('en-US-AndrewMultilingualNeural');
  });

  it('picks saved voice when present or falls back through preferred defaults safely', () => {
    expect(pickInitialVoice(SAMPLE_VOICES, 'pt-BR-FranciscaNeural')).toBe('pt-BR-FranciscaNeural');

    // Missing saved voice falls back to en-US-AndrewMultilingualNeural first.
    expect(pickInitialVoice(SAMPLE_VOICES, 'non-existent-Voice')).toBe(
      'en-US-AndrewMultilingualNeural',
    );

    // Without Andrew, prefers pt-BR-AntonioNeural.
    const withoutAndrew = SAMPLE_VOICES.filter(
      (v) => v.shortName !== 'en-US-AndrewMultilingualNeural',
    );
    expect(pickInitialVoice(withoutAndrew, null)).toBe('pt-BR-AntonioNeural');

    // Without any preferred voice, falls back to first catalog entry.
    expect(pickInitialVoice([SAMPLE_VOICES[0]], undefined)).toBe('es-ES-AlvaroNeural');

    // Empty catalog preserves trimmed saved voice or falls back to default constant.
    expect(pickInitialVoice([], '  pt-BR-AntonioNeural  ')).toBe('pt-BR-AntonioNeural');
    expect(pickInitialVoice([], '')).toBe('en-US-AndrewMultilingualNeural');
  });
});

import { describe, expect, it, vi } from 'vitest';
import {
  LANGUAGETOOL_API_URL,
  adjustIssuesAfterReplacement,
  applyGrammarReplacement,
  buildHighlightedSegments,
  checkGrammarHttps,
  findIssueAtOffset,
  parseLanguageToolResponse,
  resolveGrammarLanguage,
} from '../lib/grammar';

describe('LanguageTool HTTPS grammar engine & UTF-16 offset handling', () => {
  it('resolves language parameter from mode or active voice BCP-47 locale', () => {
    expect(resolveGrammarLanguage('auto', 'pt-BR')).toBe('auto');
    expect(resolveGrammarLanguage('pt-BR', 'en-US')).toBe('pt-BR');
    expect(resolveGrammarLanguage('en-US', 'pt-BR')).toBe('en-US');

    expect(resolveGrammarLanguage('voice', 'pt-BR')).toBe('pt-BR');
    expect(resolveGrammarLanguage('voice', ' en-US ')).toBe('en-US');
    expect(resolveGrammarLanguage('voice', 'invalid_locale_999')).toBe('auto');
    expect(resolveGrammarLanguage('voice', undefined)).toBe('auto');
  });

  it('parses LanguageTool UTF-16 offsets, classifies severity, and clamps/deduplicates safely', () => {
    // Includes emoji (2 UTF-16 code units) and accented characters.
    const text = '🔥 Nós vai joga hoje';
    const vaiOffset = text.indexOf('vai');
    const jogaOffset = text.indexOf('joga');

    const parsed = parseLanguageToolResponse(
      {
        language: {
          code: 'pt-BR',
          detectedLanguage: { code: 'pt-BR' },
        },
        matches: [
          {
            offset: jogaOffset,
            length: 4,
            message: 'Verbo no infinitivo esperado.',
            shortMessage: 'Conjugação',
            replacements: [{ value: 'jogar' }, { value: 'jogar' }, { value: '' }],
            rule: { id: 'PT_VERB', issueType: 'grammar', category: { id: 'GRAMMAR' } },
          },
          {
            offset: vaiOffset,
            length: 3,
            message: 'Concordância verbal.',
            replacements: [{ value: 'vamos' }],
            rule: { id: 'PT_AGREE', issueType: 'style', category: { id: 'STYLE' } },
          },
          // Invalid out-of-bounds match should be skipped cleanly.
          {
            offset: 999,
            length: 5,
            message: 'Out of range',
            replacements: [{ value: 'x' }],
          },
        ],
      },
      text.length,
    );

    expect(parsed.detectedLanguage).toBe('pt-BR');
    expect(parsed.issues).toHaveLength(2);

    // Issues must be sorted by ascending UTF-16 offset.
    expect(parsed.issues[0].offset).toBe(vaiOffset);
    expect(parsed.issues[0].severity).toBe('warning');
    expect(parsed.issues[1].offset).toBe(jogaOffset);
    expect(parsed.issues[1].severity).toBe('error');
    expect(parsed.issues[1].replacements).toEqual(['jogar']);
  });

  it('applies sequential replacements without corrupting adjacent issue offsets', () => {
    const initialText = '🔥 Nós vai joga rapido demais';
    const parsed = parseLanguageToolResponse(
      {
        language: { code: 'pt-BR' },
        matches: [
          {
            offset: initialText.indexOf('vai'),
            length: 3,
            message: 'Concordância',
            replacements: [{ value: 'vamos' }],
            rule: { id: 'R1' },
          },
          {
            offset: initialText.indexOf('joga'),
            length: 4,
            message: 'Infinitivo',
            replacements: [{ value: 'jogar' }],
            rule: { id: 'R2' },
          },
          {
            offset: initialText.indexOf('rapido'),
            length: 6,
            message: 'Acentuação',
            replacements: [{ value: 'rápido' }],
            rule: { id: 'R3' },
          },
        ],
      },
      initialText.length,
    );

    // 1) Replace "vai" (3 chars) -> "vamos" (5 chars, delta +2)
    const issue1 = parsed.issues[0];
    const text1 = applyGrammarReplacement(initialText, issue1, 'vamos');
    const remaining1 = adjustIssuesAfterReplacement(parsed.issues, issue1, 'vamos');
    expect(text1).toBe('🔥 Nós vamos joga rapido demais');
    expect(remaining1).toHaveLength(2);
    expect(text1.slice(remaining1[0].offset, remaining1[0].offset + remaining1[0].length)).toBe(
      'joga',
    );
    expect(text1.slice(remaining1[1].offset, remaining1[1].offset + remaining1[1].length)).toBe(
      'rapido',
    );

    // 2) Replace "joga" (4 chars) -> "jogar" (5 chars, delta +1)
    const issue2 = remaining1[0];
    const text2 = applyGrammarReplacement(text1, issue2, 'jogar');
    const remaining2 = adjustIssuesAfterReplacement(remaining1, issue2, 'jogar');
    expect(text2).toBe('🔥 Nós vamos jogar rapido demais');
    expect(remaining2).toHaveLength(1);
    expect(text2.slice(remaining2[0].offset, remaining2[0].offset + remaining2[0].length)).toBe(
      'rapido',
    );

    // 3) Replace "rapido" (6 chars) -> "rápido" (6 chars, delta 0)
    const issue3 = remaining2[0];
    const text3 = applyGrammarReplacement(text2, issue3, 'rápido');
    const remaining3 = adjustIssuesAfterReplacement(remaining2, issue3, 'rápido');
    expect(text3).toBe('🔥 Nós vamos jogar rápido demais');
    expect(remaining3).toEqual([]);
  });

  it('builds non-overlapping highlighted segments and resolves cursor issue lookups', () => {
    const text = 'He go home now';
    const { issues } = parseLanguageToolResponse(
      {
        language: { code: 'en-US' },
        matches: [
          {
            offset: 3,
            length: 2,
            message: 'Subject-verb agreement',
            replacements: [{ value: 'goes' }],
            rule: { id: 'EN_AGR' },
          },
        ],
      },
      text.length,
    );

    const segments = buildHighlightedSegments(text, issues);
    expect(segments.map((s) => s.text)).toEqual(['He ', 'go', ' home now']);
    expect(segments[0].issue).toBeNull();
    expect(segments[1].issue?.ruleId).toBe('EN_AGR');
    expect(segments[2].issue).toBeNull();

    expect(findIssueAtOffset(issues, 2)).toBeNull();
    expect(findIssueAtOffset(issues, 3)?.ruleId).toBe('EN_AGR');
    expect(findIssueAtOffset(issues, 4)?.ruleId).toBe('EN_AGR');
    expect(findIssueAtOffset(issues, 5)).toBeNull();
  });

  it('posts form-encoded requests to LanguageTool HTTPS API and surfaces HTTP 429 cleanly', async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          language: { code: 'en-US' },
          matches: [
            {
              offset: 0,
              length: 4,
              message: 'Typo',
              replacements: [{ value: 'Test' }],
              rule: { id: 'TYPO' },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const res = await checkGrammarHttps('Tset message', {
      languageMode: 'voice',
      voiceLocale: 'en-US',
      fetchImpl: mockFetch,
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe(LANGUAGETOOL_API_URL);
    expect(init?.method).toBe('POST');
    expect(String(init?.body)).toContain('language=en-US');
    expect(res.issues).toHaveLength(1);

    // Blank text short-circuits without calling fetch.
    const empty = await checkGrammarHttps('   ', {
      languageMode: 'auto',
      fetchImpl: mockFetch,
    });
    expect(empty.issues).toEqual([]);
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // HTTP 429 rate-limit error message.
    const rateLimitedFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response('Too Many Requests', { status: 429 }),
    );
    await expect(
      checkGrammarHttps('Hello', {
        languageMode: 'en-US',
        fetchImpl: rateLimitedFetch,
      }),
    ).rejects.toThrow(/Limite temporário/i);
  });
});

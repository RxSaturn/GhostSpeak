import type { GrammarLanguageMode } from './store';

export const LANGUAGETOOL_API_URL = 'https://api.languagetool.org/v2/check';

export type GrammarSeverity = 'error' | 'warning';

export interface GrammarIssue {
  id: string;
  offset: number;
  length: number;
  message: string;
  shortMessage: string;
  replacements: string[];
  ruleId: string;
  categoryId: string;
  severity: GrammarSeverity;
}

export interface GrammarCheckResult {
  detectedLanguage: string;
  issues: GrammarIssue[];
}

export interface TextSegment {
  text: string;
  start: number;
  end: number;
  issue: GrammarIssue | null;
}

interface RawLanguageToolMatch {
  message?: string;
  shortMessage?: string;
  offset?: number;
  length?: number;
  replacements?: Array<{ value?: string }>;
  rule?: {
    id?: string;
    issueType?: string;
    category?: { id?: string };
  };
}

interface RawLanguageToolResponse {
  language?: {
    code?: string;
    detectedLanguage?: { code?: string };
  };
  matches?: RawLanguageToolMatch[];
}

export interface GrammarCheckOptions {
  languageMode: GrammarLanguageMode;
  voiceLocale?: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

/**
 * Resolves the `language` query param sent to LanguageTool's HTTPS v2 API.
 * Uses `auto` or maps the active voice's BCP-47 locale (e.g. `pt-BR`, `en-US`).
 */
export function resolveGrammarLanguage(
  mode: GrammarLanguageMode,
  voiceLocale?: string,
): string {
  if (mode === 'auto') return 'auto';
  if (mode === 'pt-BR' || mode === 'en-US') return mode;

  if (voiceLocale) {
    const clean = voiceLocale.trim();
    if (/^[a-z]{2,3}(-[A-Z]{2})?$/.test(clean)) {
      return clean;
    }
  }

  return 'auto';
}

export function parseLanguageToolResponse(
  payload: RawLanguageToolResponse,
  textLength: number,
): GrammarCheckResult {
  const detectedLanguage =
    payload.language?.detectedLanguage?.code ?? payload.language?.code ?? 'auto';
  const rawMatches = Array.isArray(payload.matches) ? payload.matches : [];

  const issues: GrammarIssue[] = [];
  rawMatches.forEach((match, index) => {
    const offset = typeof match.offset === 'number' ? Math.max(0, Math.floor(match.offset)) : -1;
    const length = typeof match.length === 'number' ? Math.max(0, Math.floor(match.length)) : 0;

    if (offset < 0 || length <= 0 || offset >= textLength) {
      return;
    }

    const clampedLength = Math.min(length, textLength - offset);
    const ruleId = match.rule?.id ?? `RULE_${index}`;
    const categoryId = match.rule?.category?.id ?? 'GRAMMAR';
    const issueType = match.rule?.issueType ?? '';
    const severity: GrammarSeverity =
      issueType === 'style' || categoryId === 'STYLE' || categoryId === 'TYPOGRAPHY'
        ? 'warning'
        : 'error';

    const replacements = (match.replacements ?? [])
      .map((r) => (typeof r.value === 'string' ? r.value : ''))
      .filter((v, idx, arr) => v.length > 0 && arr.indexOf(v) === idx)
      .slice(0, 6);

    issues.push({
      id: `${ruleId}:${offset}:${clampedLength}:${index}`,
      offset,
      length: clampedLength,
      message: match.message?.trim() || 'Possível erro gramatical ou ortográfico.',
      shortMessage: match.shortMessage?.trim() || '',
      replacements,
      ruleId,
      categoryId,
      severity,
    });
  });

  issues.sort((a, b) => a.offset - b.offset || b.length - a.length);
  return { detectedLanguage, issues };
}

/**
 * Checks grammar on-demand via LanguageTool's public HTTPS API (no local Java server).
 */
export async function checkGrammarHttps(
  text: string,
  options: GrammarCheckOptions,
): Promise<GrammarCheckResult> {
  const trimmed = text.trim();
  if (!trimmed) {
    return { detectedLanguage: 'auto', issues: [] };
  }

  const language = resolveGrammarLanguage(options.languageMode, options.voiceLocale);
  const body = new URLSearchParams({
    text,
    language,
    enabledOnly: 'false',
  });

  const fetcher = options.fetchImpl ?? fetch;
  const response = await fetcher(LANGUAGETOOL_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: body.toString(),
    signal: options.signal,
  });

  if (response.status === 429) {
    throw new Error('Limite temporário da API LanguageTool atingido. Aguarde alguns segundos.');
  }

  if (!response.ok) {
    throw new Error(`Falha ao verificar gramática (HTTP ${response.status}).`);
  }

  const data = (await response.json()) as RawLanguageToolResponse;
  return parseLanguageToolResponse(data, text.length);
}

/**
 * Replaces the substring described by `issue` with `replacement`.
 */
export function applyGrammarReplacement(
  text: string,
  issue: GrammarIssue,
  replacement: string,
): string {
  const start = Math.max(0, Math.min(issue.offset, text.length));
  const end = Math.max(start, Math.min(issue.offset + issue.length, text.length));
  return `${text.slice(0, start)}${replacement}${text.slice(end)}`;
}

/**
 * Re-indexes remaining grammar issues after applying a replacement so offsets stay accurate
 * without forcing an extra HTTP roundtrip.
 */
export function adjustIssuesAfterReplacement(
  issues: GrammarIssue[],
  applied: GrammarIssue,
  replacement: string,
): GrammarIssue[] {
  const appliedStart = applied.offset;
  const appliedEnd = applied.offset + applied.length;
  const delta = replacement.length - applied.length;

  const updated: GrammarIssue[] = [];
  for (const issue of issues) {
    if (issue.id === applied.id) continue;

    const start = issue.offset;
    const end = issue.offset + issue.length;

    // Drop issues overlapping the edited span.
    if (start < appliedEnd && end > appliedStart) {
      continue;
    }

    if (start >= appliedEnd) {
      updated.push({
        ...issue,
        offset: start + delta,
      });
    } else {
      updated.push(issue);
    }
  }

  return updated;
}

/**
 * Finds the first grammar issue containing `cursorOffset` (inclusive start, exclusive end).
 */
export function findIssueAtOffset(
  issues: GrammarIssue[],
  cursorOffset: number,
): GrammarIssue | null {
  for (const issue of issues) {
    if (cursorOffset >= issue.offset && cursorOffset < issue.offset + issue.length) {
      return issue;
    }
  }
  return null;
}

/**
 * Splits `text` into ordered non-overlapping segments for safe React highlighting
 * (no raw HTML injection).
 */
export function buildHighlightedSegments(text: string, issues: GrammarIssue[]): TextSegment[] {
  if (!text) return [];
  if (issues.length === 0) {
    return [{ text, start: 0, end: text.length, issue: null }];
  }

  const sorted = [...issues].sort((a, b) => a.offset - b.offset || b.length - a.length);
  const segments: TextSegment[] = [];
  let cursor = 0;

  for (const issue of sorted) {
    const start = Math.max(cursor, Math.min(issue.offset, text.length));
    const end = Math.max(start, Math.min(issue.offset + issue.length, text.length));
    if (end <= start) continue;

    if (start > cursor) {
      segments.push({
        text: text.slice(cursor, start),
        start: cursor,
        end: start,
        issue: null,
      });
    }

    segments.push({
      text: text.slice(start, end),
      start,
      end,
      issue,
    });
    cursor = end;
  }

  if (cursor < text.length) {
    segments.push({
      text: text.slice(cursor),
      start: cursor,
      end: text.length,
      issue: null,
    });
  }

  return segments;
}

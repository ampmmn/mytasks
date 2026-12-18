export type TagSuggestionMatch = {
  tokenStart: number;
  tokenEnd: number;
  query: string;
  suggestions: string[];
};

const normalizeTag = (value: string) => value.trim().toLocaleLowerCase("ja");

export function getTagSuggestionMatch(value: string, caret: number, tags: string[]): TagSuggestionMatch {
  const clampedCaret = Math.max(0, Math.min(caret, value.length));
  const previousComma = value.lastIndexOf(",", clampedCaret - 1);
  const tokenStart = previousComma < 0 ? 0 : previousComma + 1;
  const nextComma = value.indexOf(",", clampedCaret);
  const tokenEnd = nextComma < 0 ? value.length : nextComma;
  const query = value.slice(tokenStart, tokenEnd).trim();
  if (!query) return { tokenStart, tokenEnd, query, suggestions: [] };

  const normalizedQuery = normalizeTag(query);
  const seen = new Set<string>();
  const suggestions: string[] = [];
  for (const tag of tags) {
    const trimmed = tag.trim();
    if (!trimmed) continue;
    const normalized = normalizeTag(trimmed);
    if (normalized === normalizedQuery || !normalized.includes(normalizedQuery) || seen.has(normalized)) continue;
    seen.add(normalized);
    suggestions.push(trimmed);
  }
  return { tokenStart, tokenEnd, query, suggestions };
}

export function applyTagSuggestion(value: string, tokenStart: number, tokenEnd: number, tagName: string): { value: string; caret: number } {
  const start = Math.max(0, Math.min(tokenStart, value.length));
  const end = Math.max(start, Math.min(tokenEnd, value.length));
  const rawToken = value.slice(start, end);
  const leadingSpace = rawToken.match(/^\s*/)?.[0] ?? "";
  const remaining = rawToken.slice(leadingSpace.length);
  const trailingSpace = remaining.match(/\s*$/)?.[0] ?? "";
  const inserted = `${leadingSpace}${tagName}${trailingSpace}`;
  return {
    value: `${value.slice(0, start)}${inserted}${value.slice(end)}`,
    caret: start + leadingSpace.length + tagName.length,
  };
}

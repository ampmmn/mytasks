export type TextMatchRange = {
  start: number;
  end: number;
};

export type TextHighlightSegment = {
  text: string;
  highlighted: boolean;
};

function escapeRegularExpression(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function mergeMatchRanges(ranges: TextMatchRange[]): TextMatchRange[] {
  if (ranges.length === 0) return [];
  ranges.sort((left, right) => left.start - right.start || right.end - left.end);
  const merged: TextMatchRange[] = [];
  for (const range of ranges) {
    const last = merged[merged.length - 1];
    if (last && range.start <= last.end) {
      if (range.end > last.end) last.end = range.end;
      continue;
    }
    merged.push({ ...range });
  }
  return merged;
}

// 指定した語それぞれの出現範囲を求め、重なり・隣接する範囲を結合して返す。
export function getTermMatchRanges(text: string, terms: readonly string[]): TextMatchRange[] {
  if (text.length === 0) return [];
  const uniqueTerms = [...new Set(terms.filter((term) => term.length > 0))];
  if (uniqueTerms.length === 0) return [];

  const ranges: TextMatchRange[] = [];
  for (const term of uniqueTerms) {
    let pattern: RegExp;
    try {
      pattern = new RegExp(escapeRegularExpression(term), "giu");
    } catch {
      continue;
    }
    for (const match of text.matchAll(pattern)) {
      if (match.index === undefined || match[0].length === 0) continue;
      ranges.push({ start: match.index, end: match.index + match[0].length });
    }
  }
  return mergeMatchRanges(ranges);
}

export function getLiteralMatchRanges(text: string, query: string): TextMatchRange[] {
  return getTermMatchRanges(text, query.length > 0 ? [query] : []);
}

// インクリメンタル絞り込みと同じ、入力文字列全体の大文字小文字を無視した部分一致を判定する。
export function matchesLiteralQuery(text: string, query: string): boolean {
  if (query.length === 0) return true;
  return getLiteralMatchRanges(text, query).length > 0;
}

export function getHighlightSegments(text: string, ranges: readonly TextMatchRange[]): TextHighlightSegment[] {
  if (ranges.length === 0) return text.length === 0 ? [] : [{ text, highlighted: false }];

  const segments: TextHighlightSegment[] = [];
  let cursor = 0;
  for (const range of ranges) {
    if (range.start > cursor) {
      segments.push({ text: text.slice(cursor, range.start), highlighted: false });
    }
    segments.push({ text: text.slice(range.start, range.end), highlighted: true });
    cursor = range.end;
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), highlighted: false });
  }
  return segments;
}

export function getLiteralHighlightSegments(text: string, query: string): TextHighlightSegment[] {
  return getHighlightSegments(text, getLiteralMatchRanges(text, query));
}

export type NoteSearchEstimateFilter = "any" | "over" | "under";

export type NoteSearchFilters = {
  keyword: string;
  fromDate: string;
  toDate: string;
  projectId: number | null;
  tag: string | null;
  estimate: NoteSearchEstimateFilter;
};

export type NoteSearchTaskLike = {
  id: number;
  taskNumber?: number;
  name: string;
  note: string;
  comments?: readonly { text: string }[];
  projectId: number;
  tags: string[];
  estimate: number;
};

export type NoteSearchCandidate = {
  task: NoteSearchTaskLike;
  assignedDate: string | null;
  actualMilliseconds: number;
};

export type NoteSearchResult = NoteSearchCandidate & {
  rank: number;
};

export type NoteSearchTextRange = {
  start: number;
  end: number;
};

export type NoteSearchHighlightSegment = {
  text: string;
  highlighted: boolean;
};

export const emptyNoteSearchFilters: NoteSearchFilters = {
  keyword: "",
  fromDate: "",
  toDate: "",
  projectId: null,
  tag: null,
  estimate: "any",
};

// IME変換中のEscapeは変換取消に使うため、フォーカス解除の対象外とする。
export function shouldBlurNoteSearchKeywordOnEscape(key: string, isComposing: boolean): boolean {
  return key === "Escape" && !isComposing;
}

export function validateNoteSearchFilters(filters: NoteSearchFilters): string | null {
  if (filters.keyword.trim().length === 0) return "キーワードを入力してください。";
  if (filters.fromDate && filters.toDate && filters.fromDate > filters.toDate) {
    return "期間の開始日は終了日以前にしてください。";
  }
  return null;
}

export function getNoteSearchKeywordTerms(keyword: string): string[] {
  return keyword
    .split(/[\s\u3000]+/u)
    .map((term) => term.trim())
    .filter(Boolean);
}

export function localKeywordMatches(note: string, keyword: string): boolean {
  const normalizedNote = note.toLowerCase();
  return getNoteSearchKeywordTerms(keyword).every((term) => normalizedNote.includes(term.toLowerCase()));
}

// タスク名・メモ・コメントのいずれかに各キーワード語が含まれるかを判定する。
export function localTaskKeywordMatches(task: NoteSearchTaskLike, keyword: string): boolean {
  const fields = [task.name, task.note, ...(task.comments ?? []).map((comment) => comment.text)];
  const normalizedFields = fields.map((field) => field.toLowerCase());
  return getNoteSearchKeywordTerms(keyword).every((term) => {
    const normalizedTerm = term.toLowerCase();
    return normalizedFields.some((field) => field.includes(normalizedTerm));
  });
}

function getNotePreviewLines(note: string): string[] {
  return note
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trimEnd())
    .filter((line) => line.trim().length > 0);
}

export function getNotePreview(note: string, maxLines = 3, maxCharacters = 300): string {
  const lines = getNotePreviewLines(note).slice(0, maxLines);
  if (lines.length === 0) return "";

  const preview = lines.join("\n");
  const characters = Array.from(preview);
  if (characters.length <= maxCharacters) return preview;
  return `${characters.slice(0, maxCharacters).join("")}…`;
}

function escapeRegularExpression(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// キーワードに含まれる語の出現範囲を求め、重なり・隣接する範囲を結合して返す。
export function getNoteHighlightRanges(text: string, keyword: string): NoteSearchTextRange[] {
  if (text.length === 0) return [];
  const terms = [...new Set(getNoteSearchKeywordTerms(keyword))];
  if (terms.length === 0) return [];

  const ranges: NoteSearchTextRange[] = [];
  for (const term of terms) {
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
  if (ranges.length === 0) return [];

  ranges.sort((left, right) => left.start - right.start || right.end - left.end);
  const merged: NoteSearchTextRange[] = [];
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

export function getNoteHighlightSegments(text: string, keyword: string): NoteSearchHighlightSegment[] {
  const ranges = getNoteHighlightRanges(text, keyword);
  if (ranges.length === 0) return text.length === 0 ? [] : [{ text, highlighted: false }];

  const segments: NoteSearchHighlightSegment[] = [];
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

function getCodePointIndexForUtf16Offset(characters: string[], offset: number): number {
  let units = 0;
  for (let index = 0; index < characters.length; index += 1) {
    if (units >= offset) return index;
    units += characters[index].length;
  }
  return characters.length;
}

// 検索結果一覧には一致箇所を含む抜粋を表示し、一致がなければ従来の冒頭抜粋を返す。
export function getNoteSearchPreview(note: string, keyword: string, maxLines = 3, maxCharacters = 300): string {
  const lines = getNotePreviewLines(note);
  if (lines.length === 0) return "";

  const initialPreview = getNotePreview(note, maxLines, maxCharacters);
  if (maxLines <= 0 || maxCharacters <= 0 || getNoteSearchKeywordTerms(keyword).length === 0) {
    return initialPreview;
  }
  if (getNoteHighlightRanges(initialPreview, keyword).length > 0) return initialPreview;

  let matchLineIndex = -1;
  let matchRange: NoteSearchTextRange | null = null;
  for (let index = 0; index < lines.length; index += 1) {
    const ranges = getNoteHighlightRanges(lines[index], keyword);
    if (ranges.length > 0) {
      matchLineIndex = index;
      matchRange = ranges[0];
      break;
    }
  }
  if (matchLineIndex < 0 || matchRange === null) return initialPreview;

  const selectedStart = Math.max(0, Math.min(matchLineIndex - 1, lines.length - maxLines));
  const selectedEnd = Math.min(lines.length, selectedStart + maxLines);
  const selectedText = lines.slice(selectedStart, selectedEnd).join("\n");
  const hasOmittedLinesBefore = selectedStart > 0;
  const hasOmittedLinesAfter = selectedEnd < lines.length;

  const characters = Array.from(selectedText);
  if (characters.length <= maxCharacters) {
    return `${hasOmittedLinesBefore ? "…\n" : ""}${selectedText}${hasOmittedLinesAfter ? "\n…" : ""}`;
  }

  let lineOffset = 0;
  for (let index = selectedStart; index < matchLineIndex; index += 1) {
    lineOffset += lines[index].length + 1;
  }
  const hitStart = getCodePointIndexForUtf16Offset(characters, lineOffset + matchRange.start);
  const hitEnd = getCodePointIndexForUtf16Offset(characters, lineOffset + matchRange.end);
  const hitLength = hitEnd - hitStart;

  let windowStart: number;
  let windowEnd: number;
  if (hitLength >= maxCharacters) {
    windowStart = hitStart;
    windowEnd = Math.min(characters.length, windowStart + maxCharacters);
  } else {
    const contextCharacters = maxCharacters - hitLength;
    windowStart = hitStart - Math.floor(contextCharacters / 2);
    windowEnd = windowStart + maxCharacters;
    if (windowStart < 0) {
      windowStart = 0;
      windowEnd = Math.min(characters.length, maxCharacters);
    }
    if (windowEnd > characters.length) {
      windowEnd = characters.length;
      windowStart = Math.max(0, windowEnd - maxCharacters);
    }
  }

  const hasOmittedCharactersBefore = windowStart > 0;
  const hasOmittedCharactersAfter = windowEnd < characters.length;
  return `${hasOmittedLinesBefore || hasOmittedCharactersBefore ? "…" : ""}${characters.slice(windowStart, windowEnd).join("")}${hasOmittedLinesAfter || hasOmittedCharactersAfter ? "…" : ""}`;
}

export type TaskSearchPreview = {
  text: string;
  source: "note" | "comment" | "none";
};

// 検索結果の抜粋として、メモの一致箇所、コメントの一致箇所、従来のメモ冒頭の順に選ぶ。
export function getTaskSearchPreview(
  task: NoteSearchTaskLike,
  keyword: string,
  maxLines = 3,
  maxCharacters = 300,
): TaskSearchPreview {
  const note = task.note.trim().length > 0 ? task.note : "";
  if (note && getNoteHighlightRanges(note, keyword).length > 0) {
    return { text: getNoteSearchPreview(note, keyword, maxLines, maxCharacters), source: "note" };
  }
  const comments = (task.comments ?? []).filter((comment) => comment.text.trim().length > 0);
  for (const comment of comments) {
    if (getNoteHighlightRanges(comment.text, keyword).length > 0) {
      return { text: getNoteSearchPreview(comment.text, keyword, maxLines, maxCharacters), source: "comment" };
    }
  }
  if (note) {
    return { text: getNotePreview(note, maxLines, maxCharacters), source: "note" };
  }
  if (comments.length > 0) {
    return { text: getNotePreview(comments[0].text, maxLines, maxCharacters), source: "comment" };
  }
  return { text: "", source: "none" };
}

export function matchesNoteSearchFilters(candidate: NoteSearchCandidate, filters: NoteSearchFilters): boolean {
  if (filters.fromDate || filters.toDate) {
    if (!candidate.assignedDate) return false;
    if (filters.fromDate && candidate.assignedDate < filters.fromDate) return false;
    if (filters.toDate && candidate.assignedDate > filters.toDate) return false;
  }
  if (filters.projectId !== null && candidate.task.projectId !== filters.projectId) return false;
  if (filters.tag !== null && !candidate.task.tags.includes(filters.tag)) return false;

  if (filters.estimate !== "any") {
    const estimateMilliseconds = Math.max(0, candidate.task.estimate) * 60_000;
    const actualMilliseconds = Number.isFinite(candidate.actualMilliseconds) ? candidate.actualMilliseconds : 0;
    const isOver = actualMilliseconds > estimateMilliseconds;
    if (filters.estimate === "over" && !isOver) return false;
    if (filters.estimate === "under" && isOver) return false;
  }
  return true;
}

export function filterNoteSearchResults(
  candidates: NoteSearchResult[],
  filters: NoteSearchFilters,
): NoteSearchResult[] {
  return candidates.filter((candidate) => matchesNoteSearchFilters(candidate, filters));
}

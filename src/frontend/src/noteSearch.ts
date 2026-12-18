export type NoteSearchEstimateFilter = "any" | "over" | "under";

export type NoteSearchFilters = {
  keyword: string;
  projectId: number | null;
  tag: string | null;
  estimate: NoteSearchEstimateFilter;
};

export type NoteSearchTimelineRange = {
  fromDate: string;
  toDate: string;
};

export type NoteSearchTimelineMarkerProject = {
  projectId: number;
  taskCount: number;
};

export type NoteSearchTimelineDateMarker = {
  date: string;
  projects: NoteSearchTimelineMarkerProject[];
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
  projectId: null,
  tag: null,
  estimate: "any",
};

const NOTE_SEARCH_DAY_MILLISECONDS = 86_400_000;

// 日付キーをUTC基準の日番号に変換する。不正な日付はnullを返す。
function parseDateKeyToDayNumber(dateKey: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const milliseconds = Date.UTC(year, month - 1, day);
  const date = new Date(milliseconds);
  if (
    date.getUTCFullYear() !== year
    || date.getUTCMonth() !== month - 1
    || date.getUTCDate() !== day
  ) {
    return null;
  }
  return Math.floor(milliseconds / NOTE_SEARCH_DAY_MILLISECONDS);
}

// UTC基準の日番号をyyyy-mm-dd形式の日付キーに変換する。
function formatDayNumberToDateKey(dayNumber: number): string {
  const date = new Date(dayNumber * NOTE_SEARCH_DAY_MILLISECONDS);
  const year = String(date.getUTCFullYear()).padStart(4, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

// IME変換中のEscapeは変換取消に使うため、フォーカス解除の対象外とする。
export function shouldBlurNoteSearchKeywordOnEscape(key: string, isComposing: boolean): boolean {
  return key === "Escape" && !isComposing;
}

export function validateNoteSearchFilters(filters: NoteSearchFilters): string | null {
  if (filters.keyword.trim().length === 0) return "キーワードを入力してください。";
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

// 検索結果に含まれる割当日の最小日・最大日を求める。日付未割当は対象外とする。
export function getNoteSearchDateBounds(results: readonly NoteSearchCandidate[]): NoteSearchTimelineRange | null {
  let minDate: string | null = null;
  let maxDate: string | null = null;
  for (const result of results) {
    const assignedDate = result.assignedDate;
    if (!assignedDate || parseDateKeyToDayNumber(assignedDate) === null) continue;
    if (minDate === null || assignedDate < minDate) minDate = assignedDate;
    if (maxDate === null || assignedDate > maxDate) maxDate = assignedDate;
  }
  if (minDate === null || maxDate === null) return null;
  return { fromDate: minDate, toDate: maxDate };
}

// 検索結果を日付・プロジェクト単位で集計し、タイムライン表示用のマーカーを返す。
export function getNoteSearchTimelineDateMarkers(
  results: readonly NoteSearchCandidate[],
): NoteSearchTimelineDateMarker[] {
  const countsByDate = new Map<string, Map<number, number>>();
  for (const result of results) {
    const assignedDate = result.assignedDate;
    if (!assignedDate || parseDateKeyToDayNumber(assignedDate) === null) continue;
    let countsByProject = countsByDate.get(assignedDate);
    if (!countsByProject) {
      countsByProject = new Map<number, number>();
      countsByDate.set(assignedDate, countsByProject);
    }
    const projectId = result.task.projectId;
    countsByProject.set(projectId, (countsByProject.get(projectId) ?? 0) + 1);
  }

  return [...countsByDate.entries()]
    .sort(([leftDate], [rightDate]) => leftDate.localeCompare(rightDate))
    .map(([date, countsByProject]) => ({
      date,
      projects: [...countsByProject.entries()]
        .sort(([leftProjectId], [rightProjectId]) => leftProjectId - rightProjectId)
        .map(([projectId, taskCount]) => ({ projectId, taskCount })),
    }));
}

// 日付キーを0〜1のタイムライン位置に変換する。
export function getNoteSearchTimelinePosition(dateKey: string, bounds: NoteSearchTimelineRange): number {
  const dayNumber = parseDateKeyToDayNumber(dateKey);
  const minDay = parseDateKeyToDayNumber(bounds.fromDate);
  const maxDay = parseDateKeyToDayNumber(bounds.toDate);
  if (dayNumber === null || minDay === null || maxDay === null || maxDay <= minDay) return 0;
  const clampedDay = Math.max(minDay, Math.min(maxDay, dayNumber));
  return (clampedDay - minDay) / (maxDay - minDay);
}

// 0〜1のタイムライン位置に最も近い日付を返す。
export function getNoteSearchTimelineDateAtPosition(position: number, bounds: NoteSearchTimelineRange): string {
  const minDay = parseDateKeyToDayNumber(bounds.fromDate);
  const maxDay = parseDateKeyToDayNumber(bounds.toDate);
  if (minDay === null || maxDay === null) return bounds.fromDate;
  if (maxDay <= minDay) return formatDayNumberToDateKey(minDay);
  const clampedPosition = Number.isFinite(position) ? Math.max(0, Math.min(1, position)) : 0;
  const dayNumber = minDay + Math.round(clampedPosition * (maxDay - minDay));
  return formatDayNumberToDateKey(dayNumber);
}

// 連続した開始・終了位置から、その範囲に含まれる日付の最小・最大を返す。
export function getNoteSearchTimelineRangeAtPositions(
  startPosition: number,
  endPosition: number,
  bounds: NoteSearchTimelineRange,
): NoteSearchTimelineRange {
  const leftPosition = Math.min(startPosition, endPosition);
  const rightPosition = Math.max(startPosition, endPosition);
  const leftDate = getNoteSearchTimelineDateAtPosition(leftPosition, bounds);
  const rightDate = getNoteSearchTimelineDateAtPosition(rightPosition, bounds);
  return leftDate <= rightDate
    ? { fromDate: leftDate, toDate: rightDate }
    : { fromDate: rightDate, toDate: leftDate };
}

// マーカーを範囲外にも配置できるよう、クランプせずにタイムライン位置を返す。
export function getNoteSearchTimelineMarkerPosition(
  dateKey: string,
  bounds: NoteSearchTimelineRange,
): number | null {
  const dayNumber = parseDateKeyToDayNumber(dateKey);
  const minDay = parseDateKeyToDayNumber(bounds.fromDate);
  const maxDay = parseDateKeyToDayNumber(bounds.toDate);
  if (dayNumber === null || minDay === null || maxDay === null) return null;
  if (maxDay === minDay) {
    if (dayNumber === minDay) return 0.5;
    return dayNumber < minDay ? -1 : 2;
  }
  return (dayNumber - minDay) / (maxDay - minDay);
}

// 日付キーを指定日数だけ加減算する。
export function addNoteSearchDays(dateKey: string, days: number): string {
  const dayNumber = parseDateKeyToDayNumber(dateKey);
  if (dayNumber === null || !Number.isInteger(days)) return dateKey;
  return formatDayNumberToDateKey(dayNumber + days);
}

// タイムラインの選択期間内にある検索結果かを判定する。期間未選択時は対象外にしない。
export function matchesNoteSearchTimeline(
  candidate: NoteSearchCandidate,
  range: NoteSearchTimelineRange | null,
): boolean {
  if (!range) return true;
  if (!candidate.assignedDate) return false;
  return candidate.assignedDate >= range.fromDate && candidate.assignedDate <= range.toDate;
}

export function matchesNoteSearchFilters(candidate: NoteSearchCandidate, filters: NoteSearchFilters): boolean {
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
  timelineRange: NoteSearchTimelineRange | null = null,
): NoteSearchResult[] {
  return candidates.filter((candidate) =>
    matchesNoteSearchFilters(candidate, filters) && matchesNoteSearchTimeline(candidate, timelineRange));
}

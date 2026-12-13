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
  name: string;
  note: string;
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

export function getNotePreview(note: string, maxLines = 3, maxCharacters = 300): string {
  const lines = note
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trimEnd())
    .filter((line) => line.trim().length > 0)
    .slice(0, maxLines);
  if (lines.length === 0) return "";

  const preview = lines.join("\n");
  const characters = Array.from(preview);
  if (characters.length <= maxCharacters) return preview;
  return `${characters.slice(0, maxCharacters).join("")}…`;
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

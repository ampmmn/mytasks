import type { NoteSearchFilters } from "./noteSearch";

export type SearchOptionsCategory = "project" | "tag" | "estimate";
export type SearchOptionsMenuLevel = "categories" | "options";
export type SearchOptionsMenuKeyAction =
  | { type: "back" }
  | { type: "close" }
  | { type: "enter-category" }
  | { type: "move"; delta: 1 | -1 }
  | { type: "first" }
  | { type: "last" };

export function getActiveNoteSearchOptionCount(filters: NoteSearchFilters): number {
  let count = 0;
  if (filters.projectId !== null) count += 1;
  if (filters.tag !== null) count += 1;
  if (filters.estimate !== "any") count += 1;
  return count;
}

export function getSearchOptionsMenuKeyAction(
  key: string,
  level: SearchOptionsMenuLevel,
): SearchOptionsMenuKeyAction | null {
  if (key === "Escape") return level === "options" ? { type: "back" } : { type: "close" };
  if (level === "options" && (key === "ArrowLeft" || key === "Backspace")) return { type: "back" };
  if (key === "ArrowDown") return { type: "move", delta: 1 };
  if (key === "ArrowUp") return { type: "move", delta: -1 };
  if (key === "Home") return { type: "first" };
  if (key === "End") return { type: "last" };
  if (level === "categories" && key === "ArrowRight") return { type: "enter-category" };
  return null;
}

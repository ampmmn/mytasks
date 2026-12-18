import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import type { Project } from "./AdminViews";
import type { NoteSearchEstimateFilter, NoteSearchFilters } from "./noteSearch";
import {
  getActiveNoteSearchOptionCount,
  getSearchOptionsMenuKeyAction,
  type SearchOptionsCategory,
} from "./searchOptions";

const CATEGORIES: SearchOptionsCategory[] = ["project", "tag", "estimate"];

const CATEGORY_LABELS: Record<SearchOptionsCategory, string> = {
  project: "プロジェクト",
  tag: "タグ",
  estimate: "見積予実",
};

const ESTIMATE_OPTIONS: Array<{ value: NoteSearchEstimateFilter; label: string }> = [
  { value: "any", label: "両方" },
  { value: "over", label: "超過した" },
  { value: "under", label: "超過していない" },
];

type SearchOptionsMenuProps = {
  filters: NoteSearchFilters;
  projects: Project[];
  tags: string[];
  onChange: (next: Partial<NoteSearchFilters>) => void;
  onOpenChange: (open: boolean) => void;
};

type OptionItem = {
  value: number | string | null;
  label: string;
  selected: boolean;
};

type PendingFocus =
  | { kind: "trigger" }
  | { kind: "category"; index: number }
  | { kind: "option"; index: number };

const formatProjectLabel = (project: Project) => `${project.name}${project.isEnded ? "（終了）" : ""}`;

const getOptions = (
  category: SearchOptionsCategory,
  filters: NoteSearchFilters,
  projects: Project[],
  tags: string[],
): OptionItem[] => {
  if (category === "project") {
    return [
      { value: null, label: "すべてのプロジェクト", selected: filters.projectId === null },
      ...projects.map((project) => ({
        value: project.id,
        label: formatProjectLabel(project),
        selected: filters.projectId === project.id,
      })),
    ];
  }
  if (category === "tag") {
    return [
      { value: null, label: "すべてのタグ", selected: filters.tag === null },
      ...tags.map((tag) => ({
        value: tag,
        label: tag,
        selected: filters.tag === tag,
      })),
    ];
  }
  return ESTIMATE_OPTIONS.map((option) => ({
    value: option.value,
    label: option.label,
    selected: filters.estimate === option.value,
  }));
};

const getCategorySummary = (
  category: SearchOptionsCategory,
  filters: NoteSearchFilters,
  projects: Project[],
): string => {
  if (category === "project") {
    if (filters.projectId === null) return "すべてのプロジェクト";
    const project = projects.find((item) => item.id === filters.projectId);
    return project ? formatProjectLabel(project) : "不明なプロジェクト";
  }
  if (category === "tag") return filters.tag ?? "すべてのタグ";
  return ESTIMATE_OPTIONS.find((option) => option.value === filters.estimate)?.label ?? "両方";
};

const getSelectedOptionIndex = (options: OptionItem[]) => {
  const index = options.findIndex((option) => option.selected);
  return index < 0 ? 0 : index;
};

const focusElement = (element: HTMLButtonElement | null) => {
  if (!element) return;
  element.focus({ preventScroll: true });
  element.scrollIntoView({ block: "nearest", inline: "nearest" });
};

export function SearchOptionsMenu({
  filters,
  projects,
  tags,
  onChange,
  onOpenChange,
}: SearchOptionsMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [category, setCategory] = useState<SearchOptionsCategory | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const categoryRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const pendingFocusRef = useRef<PendingFocus | null>(null);
  const activeCount = getActiveNoteSearchOptionCount(filters);

  useEffect(() => {
    if (!pendingFocusRef.current) return;
    const frame = window.requestAnimationFrame(() => {
      const pending = pendingFocusRef.current;
      pendingFocusRef.current = null;
      if (!pending) return;
      if (pending.kind === "trigger") {
        focusElement(triggerRef.current);
        return;
      }
      if (pending.kind === "category") {
        focusElement(categoryRefs.current[pending.index] ?? categoryRefs.current[0] ?? null);
        return;
      }
      focusElement(optionRefs.current[pending.index] ?? optionRefs.current[0] ?? null);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isOpen, category]);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (containerRef.current?.contains(target)) return;
      pendingFocusRef.current = null;
      setCategory(null);
      setIsOpen(false);
      onOpenChange(false);
    };
    document.addEventListener("pointerdown", handlePointerDown, true);
    return () => document.removeEventListener("pointerdown", handlePointerDown, true);
  }, [isOpen, onOpenChange]);

  const openMenu = () => {
    pendingFocusRef.current = { kind: "category", index: 0 };
    setCategory(null);
    setIsOpen(true);
    onOpenChange(true);
  };

  const closeMenu = (restoreFocus: boolean) => {
    if (!isOpen) return;
    pendingFocusRef.current = restoreFocus ? { kind: "trigger" } : null;
    setCategory(null);
    setIsOpen(false);
    onOpenChange(false);
  };

  const openCategory = (nextCategory: SearchOptionsCategory) => {
    const options = getOptions(nextCategory, filters, projects, tags);
    pendingFocusRef.current = { kind: "option", index: getSelectedOptionIndex(options) };
    setCategory(nextCategory);
  };

  const goBackToCategories = () => {
    if (category === null) return;
    const index = CATEGORIES.indexOf(category);
    pendingFocusRef.current = { kind: "category", index: index < 0 ? 0 : index };
    setCategory(null);
  };

  const selectOption = (option: OptionItem) => {
    if (category === null) return;
    pendingFocusRef.current = null;
    triggerRef.current?.focus({ preventScroll: true });
    if (category === "project") {
      onChange({ projectId: option.value === null ? null : Number(option.value) });
    } else if (category === "tag") {
      onChange({ tag: option.value === null ? null : String(option.value) });
    } else {
      onChange({ estimate: option.value as NoteSearchEstimateFilter });
    }
    closeMenu(false);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!isOpen) {
      if (event.target === triggerRef.current && event.key === "ArrowDown") {
        event.preventDefault();
        event.stopPropagation();
        openMenu();
      }
      return;
    }
    if (event.key === "Tab") {
      closeMenu(false);
      return;
    }
    const level = category === null ? "categories" : "options";
    const action = getSearchOptionsMenuKeyAction(event.key, level);
    if (!action) return;

    if (action.type === "close") {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
      return;
    }
    if (action.type === "back") {
      event.preventDefault();
      event.stopPropagation();
      goBackToCategories();
      return;
    }
    if (action.type === "enter-category") {
      if (category !== null) return;
      const categoryIndex = categoryRefs.current.indexOf(event.target as HTMLButtonElement);
      const nextCategory = CATEGORIES[categoryIndex];
      if (!nextCategory) return;
      event.preventDefault();
      event.stopPropagation();
      openCategory(nextCategory);
      return;
    }

    const items = (category === null ? categoryRefs.current : optionRefs.current).filter(
      (item): item is HTMLButtonElement => item !== null,
    );
    if (items.length === 0) return;
    event.preventDefault();
    event.stopPropagation();
    if (action.type === "first") {
      focusElement(items[0]);
      return;
    }
    if (action.type === "last") {
      focusElement(items[items.length - 1]);
      return;
    }
    const currentIndex = items.indexOf(event.target as HTMLButtonElement);
    if (currentIndex < 0) {
      focusElement(action.delta > 0 ? items[0] : items[items.length - 1]);
      return;
    }
    const nextIndex = (currentIndex + action.delta + items.length) % items.length;
    focusElement(items[nextIndex]);
  };

  const options = category === null ? [] : getOptions(category, filters, projects, tags);

  return (
    <div ref={containerRef} className={`note-search-options${isOpen ? " is-open" : ""}`} onKeyDown={handleKeyDown}>
      <button
        ref={triggerRef}
        type="button"
        className={`note-search-options-button${isOpen ? " is-open" : ""}`}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls="note-search-options-menu"
        aria-label={activeCount > 0 ? `オプション（${activeCount}件の条件を選択中）` : undefined}
        onClick={() => {
          if (isOpen) closeMenu(false);
          else openMenu();
        }}
      >
        <span>オプション</span>
        {activeCount > 0 && (
          <span className="note-search-options-count" aria-hidden="true">{activeCount}</span>
        )}
      </button>
      {isOpen && (
        <div className="note-search-options-popup">
          {category === null ? (
            <div id="note-search-options-menu" className="note-search-options-menu" role="menu" aria-label="検索オプション">
              {CATEGORIES.map((item, index) => (
                <button
                  key={item}
                  ref={(element) => { categoryRefs.current[index] = element; }}
                  type="button"
                  role="menuitem"
                  className="note-search-options-item note-search-options-category"
                  onClick={() => openCategory(item)}
                >
                  <span className="note-search-options-category-label">{CATEGORY_LABELS[item]}</span>
                  <span className="note-search-options-category-summary">
                    {getCategorySummary(item, filters, projects)}
                  </span>
                  <span className="note-search-options-chevron" aria-hidden="true">›</span>
                </button>
              ))}
            </div>
          ) : (
            <>
              <div className="note-search-options-header">
                <button
                  type="button"
                  className="note-search-options-back"
                  aria-label="オプションのカテゴリ一覧へ戻る"
                  onClick={goBackToCategories}
                >
                  ‹
                </button>
                <span id="note-search-options-title" className="note-search-options-title">
                  {CATEGORY_LABELS[category]}
                </span>
              </div>
              <div
                id="note-search-options-menu"
                className="note-search-options-menu"
                role="menu"
                aria-labelledby="note-search-options-title"
              >
                {options.map((option, index) => (
                  <button
                    key={String(option.value)}
                    ref={(element) => { optionRefs.current[index] = element; }}
                    type="button"
                    role="menuitemradio"
                    aria-checked={option.selected}
                    className="note-search-options-item note-search-options-option"
                    onClick={() => selectOption(option)}
                  >
                    <span className="note-search-options-check" aria-hidden="true">
                      {option.selected ? "✓" : ""}
                    </span>
                    <span className="note-search-options-option-label">{option.label}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

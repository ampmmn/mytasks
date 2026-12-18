import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";

import type { Project } from "./AdminViews";
import { searchTaskNotes } from "./api";
import { projectColorHex, type BreakPeriod } from "./appSettings";
import { getTaskWorkedMilliseconds, type FixedScheduleExecution } from "./fixedSchedule";
import { HighlightedText } from "./HighlightedText";
import {
  emptyNoteSearchFilters,
  filterNoteSearchResults,
  getNoteSearchDateBounds,
  getNoteSearchTimelineDateMarkers,
  getTaskSearchPreview,
  localTaskKeywordMatches,
  shouldBlurNoteSearchKeywordOnEscape,
  validateNoteSearchFilters,
  type NoteSearchFilters,
  type NoteSearchResult,
  type NoteSearchTaskLike,
  type NoteSearchTimelineRange,
} from "./noteSearch";
import { getBoundaryCursorId, moveCursorId, normalizeCursorId } from "./rowCursor";
import { SearchDateTimeline, type SearchTimelineMarker } from "./SearchDateTimeline";
import { SearchOptionsMenu } from "./SearchOptionsMenu";
import { SearchTaskInfoPane } from "./SearchTaskInfoPane";
import { getSearchEscapeAction, getSearchResultAction } from "./searchTaskInfo";

import "./search.css";

type SearchViewProps = {
  isPersistentApplication: boolean;
  tasks: NoteSearchTaskLike[];
  assignedDateByTaskId: Record<number, string>;
  executions: FixedScheduleExecution[];
  breakPeriods: BreakPeriod[];
  projects: Project[];
  tags: string[];
  currentTime: Date;
  onOpenTask: (taskId: number) => void;
};

type SearchCandidate = {
  task: NoteSearchTaskLike;
  assignedDate: string | null;
  actualMilliseconds: number;
};

const formatDuration = (totalMinutes: number) => {
  const minutes = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  if (hours === 0) return `${remainingMinutes}分`;
  if (remainingMinutes === 0) return `${hours}時間`;
  return `${hours}時間${remainingMinutes}分`;
};

const getProjectLabel = (projects: Project[], projectId: number) => {
  const project = projects.find((item) => item.id === projectId);
  return project ? `${project.name}${project.isEnded ? "（終了）" : ""}` : "不明なプロジェクト";
};

export function SearchView({
  isPersistentApplication,
  tasks,
  assignedDateByTaskId,
  executions,
  breakPeriods,
  projects,
  tags,
  currentTime,
  onOpenTask,
}: SearchViewProps) {
  const [filters, setFilters] = useState<NoteSearchFilters>(emptyNoteSearchFilters);
  const [timelineRange, setTimelineRange] = useState<NoteSearchTimelineRange | null>(null);
  const [timelineZoomRange, setTimelineZoomRange] = useState<NoteSearchTimelineRange | null>(null);
  const [candidates, setCandidates] = useState<NoteSearchResult[] | null>(null);
  const [searchedKeyword, setSearchedKeyword] = useState("");
  const [searchError, setSearchError] = useState("");
  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(null);
  const [isTaskInfoPaneOpen, setIsTaskInfoPaneOpen] = useState(false);
  const [isOptionsMenuOpen, setIsOptionsMenuOpen] = useState(false);
  const keywordInputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLElement>(null);
  const selectedRowRef = useRef<HTMLButtonElement>(null);
  const taskInfoPaneRef = useRef<HTMLElement>(null);
  const pendingGRef = useRef<number | null>(null);
  const skipResultFocusRef = useRef(false);
  const scrollSelectedRowRef = useRef(false);
  const searchRequestRef = useRef(0);

  useEffect(() => {
    keywordInputRef.current?.focus({ preventScroll: true });
  }, []);

  const timelineBounds = useMemo(
    () => candidates === null ? null : getNoteSearchDateBounds(candidates),
    [candidates],
  );
  const timelineDisplayBounds = timelineZoomRange ?? timelineBounds;

  const timelineMarkers = useMemo<SearchTimelineMarker[]>(() => {
    if (candidates === null) return [];
    const projectById = new Map(projects.map((project) => [project.id, project]));
    const baseResults = filterNoteSearchResults(candidates, filters, null);
    return getNoteSearchTimelineDateMarkers(baseResults).map((marker) => ({
      date: marker.date,
      projects: marker.projects.map(({ projectId, taskCount }) => {
        const project = projectById.get(projectId);
        return {
          projectId,
          projectName: project ? `${project.name}${project.isEnded ? "（終了）" : ""}` : "不明なプロジェクト",
          color: project ? projectColorHex[project.color] ?? projectColorHex.gray : projectColorHex.gray,
          taskCount,
        };
      }),
    }));
  }, [candidates, filters, projects]);

  const visibleResults = useMemo(
    () => candidates === null ? null : filterNoteSearchResults(candidates, filters, timelineRange),
    [candidates, filters, timelineRange],
  );

  const visiblePreviews = useMemo(
    () => visibleResults?.map((candidate) => getTaskSearchPreview(candidate.task, searchedKeyword)) ?? null,
    [searchedKeyword, visibleResults],
  );

  const visibleResultIds = useMemo(
    () => visibleResults?.map((candidate) => candidate.task.id) ?? [],
    [visibleResults],
  );

  const selectedResult = useMemo(
    () => visibleResults?.find((candidate) => candidate.task.id === selectedTaskId) ?? null,
    [selectedTaskId, visibleResults],
  );

  useEffect(() => {
    if (visibleResults === null) {
      setSelectedTaskId(null);
      setIsTaskInfoPaneOpen(false);
      return;
    }
    setSelectedTaskId((current) => normalizeCursorId(visibleResultIds, current));
    if (skipResultFocusRef.current) {
      skipResultFocusRef.current = false;
      return;
    }
    const frame = window.requestAnimationFrame(() => resultsRef.current?.focus({ preventScroll: true }));
    return () => window.cancelAnimationFrame(frame);
  }, [visibleResultIds, visibleResults]);

  useEffect(() => {
    if (!selectedResult && isTaskInfoPaneOpen) setIsTaskInfoPaneOpen(false);
  }, [isTaskInfoPaneOpen, selectedResult]);

  useEffect(() => {
    if (selectedTaskId === null || !scrollSelectedRowRef.current) return;
    scrollSelectedRowRef.current = false;
    selectedRowRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selectedTaskId]);

  useEffect(() => () => {
    if (pendingGRef.current !== null) window.clearTimeout(pendingGRef.current);
  }, []);

  useEffect(() => {
    const clearPendingG = () => {
      if (pendingGRef.current !== null) {
        window.clearTimeout(pendingGRef.current);
        pendingGRef.current = null;
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      const isKeywordFocused = keywordInputRef.current === target;
      const isPaneFocused = taskInfoPaneRef.current?.contains(document.activeElement) ?? false;
      const isTextEntry = Boolean(target?.closest("input, textarea, select, [contenteditable='true']"));
      const isModalOpen = Boolean(document.querySelector(".modal-backdrop"));

      if (isOptionsMenuOpen) {
        clearPendingG();
        return;
      }

      if (event.key === "Escape") {
        if (!shouldBlurNoteSearchKeywordOnEscape(event.key, event.isComposing || event.keyCode === 229)) return;
        clearPendingG();
        if (isModalOpen) return;
        const escapeAction = getSearchEscapeAction(isTaskInfoPaneOpen, isKeywordFocused, isPaneFocused);
        if (escapeAction === "blur-keyword") {
          event.preventDefault();
          keywordInputRef.current?.blur();
          return;
        }
        if (escapeAction === "focus-results") {
          event.preventDefault();
          resultsRef.current?.focus();
          return;
        }
        if (escapeAction === "close-pane" && !isTextEntry) {
          event.preventDefault();
          setIsTaskInfoPaneOpen(false);
          resultsRef.current?.focus();
          return;
        }
        return;
      }

      if (isTextEntry || isModalOpen) {
        clearPendingG();
        return;
      }

      if (event.ctrlKey || event.metaKey || event.altKey) {
        clearPendingG();
        return;
      }

      const key = event.key.toLowerCase();

      if (pendingGRef.current !== null) {
        clearPendingG();
        if (key === "g" && !event.shiftKey) {
          const firstTaskId = getBoundaryCursorId(visibleResultIds, "first");
          if (firstTaskId !== null) {
            if (firstTaskId !== selectedTaskId) scrollSelectedRowRef.current = true;
            setSelectedTaskId(firstTaskId);
            event.preventDefault();
          }
          return;
        }
      }

      if (key === "g" && !event.shiftKey) {
        pendingGRef.current = window.setTimeout(() => { pendingGRef.current = null; }, 800);
        event.preventDefault();
        return;
      }

      const action = getSearchResultAction(event.key, event.shiftKey);
      if (!action) return;

      if (action.type === "move") {
        if (visibleResultIds.length === 0) return;
        const nextTaskId = moveCursorId(visibleResultIds, selectedTaskId, action.delta);
        if (nextTaskId !== null) {
          if (nextTaskId !== selectedTaskId) scrollSelectedRowRef.current = true;
          setSelectedTaskId(nextTaskId);
        }
        event.preventDefault();
        return;
      }
      if (action.type === "last") {
        const lastTaskId = getBoundaryCursorId(visibleResultIds, "last");
        if (lastTaskId !== null) {
          if (lastTaskId !== selectedTaskId) scrollSelectedRowRef.current = true;
          setSelectedTaskId(lastTaskId);
        }
        event.preventDefault();
        return;
      }
      if (action.type === "focus-keyword") {
        keywordInputRef.current?.focus();
        event.preventDefault();
        return;
      }
      if (action.type === "toggle-pane") {
        if (!selectedResult) return;
        if (isTaskInfoPaneOpen) {
          setIsTaskInfoPaneOpen(false);
          resultsRef.current?.focus({ preventScroll: true });
        } else {
          setIsTaskInfoPaneOpen(true);
          window.requestAnimationFrame(() => taskInfoPaneRef.current?.focus());
        }
        event.preventDefault();
        return;
      }
      if (action.type === "open-task") {
        if (!selectedResult) return;
        onOpenTask(selectedResult.task.id);
        event.preventDefault();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOptionsMenuOpen, isTaskInfoPaneOpen, onOpenTask, selectedResult, selectedTaskId, visibleResultIds]);

  const updateFilters = (next: Partial<NoteSearchFilters>) => {
    setFilters((current) => ({ ...current, ...next }));
    if (next.keyword !== undefined) {
      searchRequestRef.current += 1;
      setCandidates(null);
      setSearchedKeyword("");
      setTimelineRange(null);
      setTimelineZoomRange(null);
    }
    setSearchError("");
  };

  const previewTimelineRange = (next: NoteSearchTimelineRange | null) => {
    skipResultFocusRef.current = true;
    setTimelineRange(next);
  };

  const commitTimelineRange = (next: NoteSearchTimelineRange) => {
    skipResultFocusRef.current = true;
    setTimelineRange(next);
    setTimelineZoomRange(next);
  };

  const clearTimelineRange = () => {
    skipResultFocusRef.current = true;
    setTimelineRange(null);
    setTimelineZoomRange(null);
  };

  const runSearch = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const requestId = ++searchRequestRef.current;
    setTimelineRange(null);
    setTimelineZoomRange(null);
    const validationError = validateNoteSearchFilters(filters);
    if (validationError) {
      setSearchError(validationError);
      setCandidates(null);
      setSearchedKeyword("");
      return;
    }

    const keyword = filters.keyword;
    setSearchError("");
    try {
      const taskById = new Map(tasks.map((task) => [task.id, task]));
      let taskIds: number[];
      if (isPersistentApplication) {
        taskIds = (await searchTaskNotes(keyword)).taskIds;
      } else {
        taskIds = tasks.filter((task) => localTaskKeywordMatches(task, keyword)).map((task) => task.id);
      }
      if (requestId !== searchRequestRef.current) return;

      const next: NoteSearchResult[] = [];
      taskIds.forEach((taskId, rank) => {
        const task = taskById.get(taskId);
        if (!task) return;
        const actualMilliseconds = getTaskWorkedMilliseconds(task.id, executions, currentTime, breakPeriods);
        next.push({
          task,
          assignedDate: assignedDateByTaskId[task.id] ?? null,
          actualMilliseconds: Number.isFinite(actualMilliseconds) ? actualMilliseconds : 0,
          rank,
        });
      });
      setSearchedKeyword(keyword);
      setCandidates(next);
      setTimelineRange(null);
      setTimelineZoomRange(null);
    } catch (error) {
      if (requestId !== searchRequestRef.current) return;
      setSearchError(error instanceof Error ? error.message : "タスクを検索できませんでした。");
      setCandidates(null);
      setSearchedKeyword("");
      setTimelineRange(null);
      setTimelineZoomRange(null);
    }
  };

  const renderResultDetails = (candidate: SearchCandidate) => {
    const estimateMilliseconds = Math.max(0, candidate.task.estimate) * 60_000;
    const isOver = candidate.actualMilliseconds > estimateMilliseconds;
    return <>
      <span className="note-search-result-meta">
        <span className="note-search-result-id">ID {candidate.task.taskNumber ?? "—"}</span>
        <strong><HighlightedText text={candidate.task.name} query={searchedKeyword} /></strong>
        <span>{candidate.assignedDate ?? "日付未割当"}</span>
        <span>{getProjectLabel(projects, candidate.task.projectId)}</span>
        {candidate.task.tags.map((tag) => <span className="tag" key={tag}>{tag}</span>)}
      </span>
      <span className="note-search-result-stats">
        <span>見積 {formatDuration(candidate.task.estimate)}</span>
        <span>実績 {formatDuration(candidate.actualMilliseconds / 60_000)}</span>
        {isOver && <span className="note-search-over-badge">見積超過</span>}
      </span>
    </>;
  };

  return <section className="note-search-page" aria-label="タスク検索">
    <div className="page-heading note-search-heading">
      <div className="heading-copy">
        <h1>検索</h1>
        <p>タスク名・メモ・コメントを全文検索します。検索結果は j / k で選択でき、yキーで右側にタスク情報を表示します。ダブルクリックまたは e キーで読み取り専用の詳細を表示します。</p>
      </div>
    </div>

    <form className="note-search-panel" onSubmit={(event) => void runSearch(event)}>
      <div className="note-search-query-row">
        <label className="note-search-keyword">
          <span>キーワード</span>
          <span className="note-search-keyword-input">
            <svg className="note-search-keyword-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
              <circle cx="7" cy="7" r="4.25" fill="none" stroke="currentColor" strokeWidth="1.6" />
              <path d="M10.2 10.2 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
            <input
              ref={keywordInputRef}
              value={filters.keyword}
              onChange={(event) => updateFilters({ keyword: event.target.value })}
              onKeyDown={(event) => {
                if (
                  event.key === "Enter"
                  && !event.nativeEvent.isComposing
                  && event.keyCode !== 229
                  && !event.shiftKey
                  && !event.ctrlKey
                  && !event.altKey
                  && !event.metaKey
                ) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
              placeholder="タスク名・メモ・コメントに含まれる言葉を入力"
              maxLength={500}
              autoComplete="off"
            />
          </span>
        </label>
        <SearchOptionsMenu
          filters={filters}
          projects={projects}
          tags={tags}
          onChange={updateFilters}
          onOpenChange={setIsOptionsMenuOpen}
        />
      </div>
      {!isPersistentApplication && <p className="note-search-mock-note">Mockでは簡易的な部分一致検索です</p>}
      {searchError && <p className="note-search-error" role="alert">{searchError}</p>}
    </form>

    {visibleResults !== null && <>
      <SearchDateTimeline
        bounds={timelineDisplayBounds}
        range={timelineRange}
        markers={timelineMarkers}
        onRangePreviewChange={previewTimelineRange}
        onRangeCommit={commitTimelineRange}
        onClear={clearTimelineRange}
      />
      <div className={`note-search-layout${isTaskInfoPaneOpen && selectedResult ? " has-task-info-pane" : ""}`}>
      <section ref={resultsRef} className="note-search-results" aria-label="検索結果" tabIndex={-1}>
        <div className="note-search-results-heading">
          <h2>検索結果</h2>
          <span>{visibleResults.length} 件</span>
        </div>
        {visibleResults.length === 0
          ? <div className="note-search-empty"><strong>キーワードに一致するタスクはありません</strong><p>キーワードや検索条件を変更してください。</p></div>
          : <ul className="note-search-result-list">
            {visibleResults.map((candidate, index) => {
              const isSelected = candidate.task.id === selectedTaskId;
              const preview = visiblePreviews?.[index] ?? { text: "", source: "none" as const };
              return <li key={candidate.task.id}>
                <button
                  type="button"
                  ref={isSelected ? selectedRowRef : null}
                  className={`note-search-result${isSelected ? " is-selected" : ""}`}
                  aria-current={isSelected ? "true" : undefined}
                  onClick={() => {
                    setSelectedTaskId(candidate.task.id);
                    resultsRef.current?.focus({ preventScroll: true });
                  }}
                  onDoubleClick={() => onOpenTask(candidate.task.id)}
                >
                  <span className="note-search-result-preview">
                    {preview.text
                      ? <>
                        {preview.source === "comment" && <span className="note-search-preview-label">コメント: </span>}
                        <HighlightedText text={preview.text} query={searchedKeyword} />
                      </>
                      : "（メモ・コメントなし）"}
                  </span>
                  {renderResultDetails(candidate)}
                </button>
              </li>;
            })}
          </ul>}
      </section>
      {isTaskInfoPaneOpen && selectedResult && <SearchTaskInfoPane
        task={{ ...selectedResult.task, comments: selectedResult.task.comments ?? [] }}
        assignedDate={selectedResult.assignedDate}
        executions={executions}
        keyword={searchedKeyword}
        paneRef={taskInfoPaneRef}
        onClose={() => {
          setIsTaskInfoPaneOpen(false);
          resultsRef.current?.focus({ preventScroll: true });
        }}
      />}
      </div>
    </>}
  </section>;
}

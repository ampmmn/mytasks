import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";

import type { Project } from "./AdminViews";
import { searchTaskNotes } from "./api";
import type { BreakPeriod } from "./appSettings";
import { getTaskWorkedMilliseconds, type FixedScheduleExecution } from "./fixedSchedule";
import {
  emptyNoteSearchFilters,
  filterNoteSearchResults,
  getNotePreview,
  localKeywordMatches,
  shouldBlurNoteSearchKeywordOnEscape,
  validateNoteSearchFilters,
  type NoteSearchEstimateFilter,
  type NoteSearchFilters,
  type NoteSearchResult,
  type NoteSearchTaskLike,
} from "./noteSearch";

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
  const [candidates, setCandidates] = useState<NoteSearchResult[] | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const keywordInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    keywordInputRef.current?.focus();
  }, []);

  const visibleResults = useMemo(
    () => candidates === null ? null : filterNoteSearchResults(candidates, filters),
    [candidates, filters],
  );

  const updateFilters = (next: Partial<NoteSearchFilters>) => {
    setFilters((current) => ({ ...current, ...next }));
    if (next.keyword !== undefined) setCandidates(null);
    setSearchError("");
  };

  const runSearch = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validationError = validateNoteSearchFilters(filters);
    if (validationError) {
      setSearchError(validationError);
      setCandidates(null);
      return;
    }

    setIsSearching(true);
    setSearchError("");
    try {
      const taskById = new Map(tasks.map((task) => [task.id, task]));
      let taskIds: number[];
      if (isPersistentApplication) {
        taskIds = (await searchTaskNotes(filters.keyword)).taskIds;
      } else {
        taskIds = tasks.filter((task) => localKeywordMatches(task.note, filters.keyword)).map((task) => task.id);
      }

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
      setCandidates(next);
    } catch (error) {
      setSearchError(error instanceof Error ? error.message : "メモを検索できませんでした。");
      setCandidates(null);
    } finally {
      setIsSearching(false);
    }
  };

  const renderResultDetails = (candidate: SearchCandidate) => {
    const estimateMilliseconds = Math.max(0, candidate.task.estimate) * 60_000;
    const isOver = candidate.actualMilliseconds > estimateMilliseconds;
    return <>
      <span className="note-search-result-meta">
        <strong>{candidate.task.name}</strong>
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

  return <section className="note-search-page" aria-label="タスクメモ検索">
    <div className="page-heading note-search-heading">
      <div className="heading-copy">
        <h1>検索</h1>
        <p>タスクのメモを全文検索します。検索結果を選択すると、タスク情報を読み取り専用で表示します。</p>
      </div>
    </div>

    <form className="note-search-panel" onSubmit={(event) => void runSearch(event)}>
      <label className="note-search-keyword">
        <span>キーワード</span>
        <input
          ref={keywordInputRef}
          value={filters.keyword}
          onChange={(event) => updateFilters({ keyword: event.target.value })}
          onKeyDown={(event) => {
            if (shouldBlurNoteSearchKeywordOnEscape(event.key, event.nativeEvent.isComposing || event.keyCode === 229)) {
              event.currentTarget.blur();
            }
          }}
          placeholder="メモに含まれる言葉を入力"
          maxLength={500}
          autoComplete="off"
        />
      </label>
      <div className="note-search-filter-grid">
        <label className="note-search-field">
          <span>期間（開始）</span>
          <input type="date" value={filters.fromDate} onChange={(event) => updateFilters({ fromDate: event.target.value })} />
        </label>
        <label className="note-search-field">
          <span>期間（終了）</span>
          <input type="date" value={filters.toDate} onChange={(event) => updateFilters({ toDate: event.target.value })} />
        </label>
        <label className="note-search-field">
          <span>プロジェクト</span>
          <select value={filters.projectId ?? ""} onChange={(event) => updateFilters({ projectId: event.target.value === "" ? null : Number(event.target.value) })}>
            <option value="">すべてのプロジェクト</option>
            {projects.map((project) => <option key={project.id} value={project.id}>{project.name}{project.isEnded ? "（終了）" : ""}</option>)}
          </select>
        </label>
        <label className="note-search-field">
          <span>タグ</span>
          <select value={filters.tag ?? ""} onChange={(event) => updateFilters({ tag: event.target.value === "" ? null : event.target.value })}>
            <option value="">すべてのタグ</option>
            {tags.map((tag) => <option key={tag} value={tag}>{tag}</option>)}
          </select>
        </label>
        <label className="note-search-field">
          <span>見積予実</span>
          <select value={filters.estimate} onChange={(event) => updateFilters({ estimate: event.target.value as NoteSearchEstimateFilter })}>
            <option value="any">両方</option>
            <option value="over">超過した</option>
            <option value="under">超過していない</option>
          </select>
        </label>
      </div>
      <div className="note-search-actions">
        {!isPersistentApplication && <span className="note-search-mock-note">Mockでは簡易的な部分一致検索です</span>}
        <button type="submit" className="primary-button" disabled={isSearching}>{isSearching ? "検索中…" : "検索"}</button>
      </div>
      {searchError && <p className="note-search-error" role="alert">{searchError}</p>}
    </form>

    {visibleResults !== null && <section className="note-search-results" aria-label="検索結果">
      <div className="note-search-results-heading">
        <h2>検索結果</h2>
        <span>{visibleResults.length} 件</span>
      </div>
      {visibleResults.length === 0
        ? <div className="note-search-empty"><strong>メモに一致するタスクはありません</strong><p>キーワードや検索条件を変更してください。</p></div>
        : <ul className="note-search-result-list">
          {visibleResults.map((candidate) => <li key={candidate.task.id}>
            <button type="button" className="note-search-result" onClick={() => onOpenTask(candidate.task.id)}>
              <span className="note-search-result-preview">{getNotePreview(candidate.task.note) || "（メモなし）"}</span>
              {renderResultDetails(candidate)}
            </button>
          </li>)}
        </ul>}
    </section>}
  </section>;
}

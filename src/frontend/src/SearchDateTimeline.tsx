import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import {
  addNoteSearchDays,
  getNoteSearchTimelineDateAtPosition,
  getNoteSearchTimelineMarkerPosition,
  getNoteSearchTimelinePosition,
  getNoteSearchTimelineRangeAtPositions,
  type NoteSearchTimelineRange,
} from "./noteSearch";

export type SearchTimelineMarkerProject = {
  projectId: number;
  projectName: string;
  color: string;
  taskCount: number;
};

export type SearchTimelineMarker = {
  date: string;
  projects: SearchTimelineMarkerProject[];
};

type SearchDateTimelineProps = {
  bounds: NoteSearchTimelineRange | null;
  range: NoteSearchTimelineRange | null;
  markers: readonly SearchTimelineMarker[];
  onRangePreviewChange: (range: NoteSearchTimelineRange | null) => void;
  onRangeCommit: (range: NoteSearchTimelineRange) => void;
  onClear: () => void;
};

type DragMode = "new" | "start" | "end";
type HandleMode = "start" | "end";
type DraftSelection = {
  start: number;
  end: number;
};

const clampDate = (date: string, min: string, max: string) => {
  if (date < min) return min;
  if (date > max) return max;
  return date;
};

const formatRangeLabel = (range: NoteSearchTimelineRange) =>
  range.fromDate === range.toDate ? range.fromDate : `${range.fromDate} 〜 ${range.toDate}`;

export function SearchDateTimeline({
  bounds,
  range,
  markers,
  onRangePreviewChange,
  onRangeCommit,
  onClear,
}: SearchDateTimelineProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragModeRef = useRef<DragMode | null>(null);
  const dragAnchorPositionRef = useRef<number | null>(null);
  const initialRangeRef = useRef<NoteSearchTimelineRange | null>(null);
  const lastPreviewKeyRef = useRef("");
  const draftSelectionRef = useRef<DraftSelection | null>(null);
  const rangeRef = useRef<NoteSearchTimelineRange | null>(range);
  const [draftSelection, setDraftSelection] = useState<DraftSelection | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  rangeRef.current = range;

  if (!bounds) {
    return <section className="note-search-timeline is-empty" aria-label="検索結果の期間タイムライン">
      <div className="note-search-timeline-heading">
        <h2>期間で絞り込み</h2>
      </div>
      <p className="note-search-timeline-unavailable">日付が割り当てられた検索結果がありません。</p>
    </section>;
  }

  const isSingleBound = bounds.fromDate === bounds.toDate;

  const getPositionAtClientX = (clientX: number) => {
    const track = trackRef.current;
    if (!track) return 0;
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  };

  const getFractionsFromRange = (targetRange: NoteSearchTimelineRange): DraftSelection => {
    if (isSingleBound) return { start: 0, end: 1 };
    return {
      start: getNoteSearchTimelinePosition(targetRange.fromDate, bounds),
      end: getNoteSearchTimelinePosition(targetRange.toDate, bounds),
    };
  };

  const updateDraftSelection = (next: DraftSelection) => {
    draftSelectionRef.current = next;
    setDraftSelection(next);
    const nextRange = getNoteSearchTimelineRangeAtPositions(next.start, next.end, bounds);
    const key = `${nextRange.fromDate}|${nextRange.toDate}`;
    if (lastPreviewKeyRef.current === key) return;
    lastPreviewKeyRef.current = key;
    onRangePreviewChange(nextRange);
  };

  const handleTrackPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const position = getPositionAtClientX(event.clientX);
    dragModeRef.current = "new";
    dragAnchorPositionRef.current = position;
    initialRangeRef.current = rangeRef.current;
    lastPreviewKeyRef.current = "";
    const draft = { start: position, end: position };
    draftSelectionRef.current = draft;
    setDraftSelection(draft);
    setIsDragging(true);
    trackRef.current?.setPointerCapture(event.pointerId);
    updateDraftSelection(draft);
  };

  const handleHandlePointerDown = (mode: HandleMode) => (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || !rangeRef.current) return;
    event.stopPropagation();
    const current = getFractionsFromRange(rangeRef.current);
    dragModeRef.current = mode;
    initialRangeRef.current = rangeRef.current;
    lastPreviewKeyRef.current = `${rangeRef.current.fromDate}|${rangeRef.current.toDate}`;
    draftSelectionRef.current = current;
    setDraftSelection(current);
    setIsDragging(true);
    trackRef.current?.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const mode = dragModeRef.current;
    if (!mode) return;
    const position = getPositionAtClientX(event.clientX);
    const current = draftSelectionRef.current;
    if (!current) return;

    if (mode === "new") {
      const anchor = dragAnchorPositionRef.current ?? position;
      updateDraftSelection({
        start: Math.min(anchor, position),
        end: Math.max(anchor, position),
      });
      return;
    }
    if (mode === "start") {
      updateDraftSelection({ start: Math.min(position, current.end), end: current.end });
      return;
    }
    updateDraftSelection({ start: current.start, end: Math.max(position, current.start) });
  };

  const releasePointerCapture = (pointerId: number) => {
    const track = trackRef.current;
    if (track?.hasPointerCapture(pointerId)) track.releasePointerCapture(pointerId);
  };

  const handlePointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragModeRef.current) return;
    const draft = draftSelectionRef.current;
    dragModeRef.current = null;
    dragAnchorPositionRef.current = null;
    initialRangeRef.current = null;
    lastPreviewKeyRef.current = "";
    draftSelectionRef.current = null;
    setDraftSelection(null);
    setIsDragging(false);
    releasePointerCapture(event.pointerId);
    if (!draft) return;
    onRangeCommit(getNoteSearchTimelineRangeAtPositions(draft.start, draft.end, bounds));
  };

  const handlePointerCancel = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragModeRef.current) return;
    const initialRange = initialRangeRef.current;
    dragModeRef.current = null;
    dragAnchorPositionRef.current = null;
    initialRangeRef.current = null;
    lastPreviewKeyRef.current = "";
    draftSelectionRef.current = null;
    setDraftSelection(null);
    setIsDragging(false);
    releasePointerCapture(event.pointerId);
    onRangePreviewChange(initialRange);
  };

  const clearRange = () => {
    draftSelectionRef.current = null;
    setDraftSelection(null);
    setIsDragging(false);
    onClear();
    window.requestAnimationFrame(() => trackRef.current?.focus({ preventScroll: true }));
  };

  const handleTrackKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!rangeRef.current) return;
    if (event.key !== "Escape" && event.key !== "Delete" && event.key !== "Backspace") return;
    event.preventDefault();
    event.stopPropagation();
    clearRange();
  };

  const handleHandleKeyDown = (mode: HandleMode) => (event: KeyboardEvent<HTMLButtonElement>) => {
    const current = rangeRef.current;
    if (!current) return;

    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      clearRange();
      return;
    }

    let nextDate: string | null = null;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      const direction = event.key === "ArrowLeft" ? -1 : 1;
      const step = event.shiftKey ? 7 : 1;
      nextDate = addNoteSearchDays(mode === "start" ? current.fromDate : current.toDate, direction * step);
    } else if (event.key === "Home") {
      nextDate = mode === "start" ? bounds.fromDate : current.fromDate;
    } else if (event.key === "End") {
      nextDate = mode === "start" ? current.toDate : bounds.toDate;
    }
    if (nextDate === null) return;

    event.preventDefault();
    event.stopPropagation();
    const nextRange = mode === "start"
      ? { fromDate: clampDate(nextDate, bounds.fromDate, current.toDate), toDate: current.toDate }
      : { fromDate: current.fromDate, toDate: clampDate(nextDate, current.fromDate, bounds.toDate) };
    if (nextRange.fromDate === current.fromDate && nextRange.toDate === current.toDate) return;
    onRangeCommit(nextRange);
    if (nextRange.fromDate === nextRange.toDate) {
      window.requestAnimationFrame(() => trackRef.current?.focus({ preventScroll: true }));
    }
  };

  const committedSelection = range ? getFractionsFromRange(range) : null;
  const selection = draftSelection ?? committedSelection;
  const hasSelection = selection !== null;
  const startPercent = selection ? selection.start * 100 : 0;
  const endPercent = selection ? selection.end * 100 : 100;
  const bandStyle = selection
    ? isSingleBound
      ? { left: "0%", width: "100%" }
      : { left: `${startPercent}%`, width: `${Math.max(0, endPercent - startPercent)}%` }
    : { left: "0%", width: "100%" };
  const isPointSelection = hasSelection && !isSingleBound && endPercent - startPercent <= 0.0001;
  const rangeLabel = range ? formatRangeLabel(range) : null;
  const middleDate = getNoteSearchTimelineDateAtPosition(0.5, bounds);

  const legendProjectsById = new Map<number, SearchTimelineMarkerProject>();
  for (const marker of markers) {
    for (const project of marker.projects) {
      if (!legendProjectsById.has(project.projectId)) legendProjectsById.set(project.projectId, project);
    }
  }
  const legendProjects = [...legendProjectsById.values()].sort((left, right) => left.projectId - right.projectId);

  return <section className="note-search-timeline" aria-label="検索結果の期間タイムライン">
    <div className="note-search-timeline-heading">
      <h2>期間で絞り込み</h2>
      <span className={`note-search-timeline-summary${range ? " is-active" : ""}`}>
        {rangeLabel ?? (isSingleBound ? bounds.fromDate : `全体（${bounds.fromDate} 〜 ${bounds.toDate}）`)}
      </span>
    </div>
    {legendProjects.length > 0 && <div className="note-search-timeline-legend" role="group" aria-label="検索結果のプロジェクト色">
      {legendProjects.map((project) => <span key={project.projectId}>
        <i style={{ backgroundColor: project.color }} aria-hidden="true" />{project.projectName}
      </span>)}
    </div>}
    <div className="note-search-timeline-chart">
      <div
        ref={trackRef}
        className={`note-search-timeline-track${range ? " has-range" : ""}${isDragging ? " is-dragging" : ""}`}
        role="group"
        tabIndex={0}
        aria-label={`割当日のタイムライン。${bounds.fromDate}から${bounds.toDate}まで。ドラッグで期間を選択`}
        onPointerDown={handleTrackPointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onKeyDown={handleTrackKeyDown}
      >
        <span className="note-search-timeline-track-line" aria-hidden="true" />
        {markers.length > 0 && <div className="note-search-timeline-markers" aria-hidden="true">
          {markers.map((marker) => {
            const position = getNoteSearchTimelineMarkerPosition(marker.date, bounds);
            if (position === null) return null;
            return <span
              key={marker.date}
              className="note-search-timeline-marker"
              style={{ left: `${position * 100}%` }}
            >
              {marker.projects.map((project) => <span
                key={project.projectId}
                className="note-search-timeline-marker-segment"
                style={{ backgroundColor: project.color }}
              />)}
            </span>;
          })}
        </div>}
        <span
          className={`note-search-timeline-band${hasSelection ? " is-visible" : ""}${isPointSelection ? " is-point" : ""}`}
          style={bandStyle}
          aria-hidden="true"
        />
        {!isSingleBound && <>
          <button
            type="button"
            className={`note-search-timeline-handle is-start${hasSelection ? " is-visible" : ""}`}
            style={{ left: `${startPercent}%` }}
            disabled={!hasSelection}
            tabIndex={hasSelection ? 0 : -1}
            aria-hidden={!hasSelection || undefined}
            aria-label={range
              ? `絞り込み開始日 ${range.fromDate}。左右キーで1日、Shift+左右キーで7日調整`
              : "絞り込み開始日（未選択）"}
            title={range ? `開始日 ${range.fromDate}（左右キーで調整）` : undefined}
            onPointerDown={handleHandlePointerDown("start")}
            onKeyDown={handleHandleKeyDown("start")}
          />
          <button
            type="button"
            className={`note-search-timeline-handle is-end${hasSelection ? " is-visible" : ""}`}
            style={{ left: `${endPercent}%` }}
            disabled={!hasSelection}
            tabIndex={hasSelection ? 0 : -1}
            aria-hidden={!hasSelection || undefined}
            aria-label={range
              ? `絞り込み終了日 ${range.toDate}。左右キーで1日、Shift+左右キーで7日調整`
              : "絞り込み終了日（未選択）"}
            title={range ? `終了日 ${range.toDate}（左右キーで調整）` : undefined}
            onPointerDown={handleHandlePointerDown("end")}
            onKeyDown={handleHandleKeyDown("end")}
          />
        </>}
      </div>
      <div
        key={`${bounds.fromDate}|${bounds.toDate}`}
        className="note-search-timeline-axis"
        aria-hidden="true"
      >
        {isSingleBound
          ? <span>{bounds.fromDate}</span>
          : <>
            <span>{bounds.fromDate}</span>
            <span>{middleDate}</span>
            <span>{bounds.toDate}</span>
          </>}
      </div>
    </div>
    <button
      type="button"
      className={`note-search-timeline-clear${hasSelection ? " has-range" : ""}`}
      onClick={clearRange}
      disabled={!hasSelection}
      aria-label={range && rangeLabel
        ? `期間の絞り込み（${rangeLabel}）を解除して全体表示に戻る`
        : "期間の絞り込みは選択されていません"}
    >
      {hasSelection ? "ここをクリックして絞り込みを解除" : "ドラッグで期間を選択して絞り込めます"}
    </button>
  </section>;
}

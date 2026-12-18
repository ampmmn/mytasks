import { useEffect, useMemo, useRef, useState, type Dispatch, type DragEvent as ReactDragEvent, type FormEvent, type SetStateAction } from "react";
import { defaultProjectColor, type PriorityEntry, type ProjectColor, type WorkplaceMarkerColor } from "./appSettings";
import { moveItemByOffset, moveItemRelative, type DropPosition } from "./reorder";
import { getBoundaryCursorId, moveCursorId, normalizeCursorId } from "./rowCursor";
import { getNextTaskIdAfterDelete } from "./taskSelection";
import { HighlightedText } from "./HighlightedText";
import { matchesLiteralQuery } from "./textHighlight";
import { TaskNote } from "./TaskNote";
import { NoteField } from "./NoteField";
import { TagSuggestionInput } from "./TagSuggestionInput";
import { FixedStartTimeField } from "./FixedStartTimeField";
import { getFixedTimeValidationError } from "./fixedSchedule";
import { EstimateUpdateDialog, type EstimateUpdateEntry } from "./EstimateUpdateDialog";
import { useEstimateHistory } from "./estimateHistoryContext";
import { TriggerActionField } from "./TriggerActionField";
import { describeTriggerAction, normalizeTriggerAction, validateTriggerAction, type TriggerAction } from "./triggerAction";
import { normalizeTaskUrl, validateTaskUrl, validateTaskUrlForTrigger } from "./taskUrl";
import { shouldOpenOnDoubleClick } from "./doubleClick";
import { useEscapeToClose } from "./useEscapeToClose";

export type Project = {
  id: number;
  name: string;
  description: string;
  isEnded: boolean;
  color: ProjectColor;
};

export const initialProjects: Project[] = [
  { id: 1, name: "mytasks 開発", description: "", isEnded: false, color: defaultProjectColor(1) },
  { id: 2, name: "事務作業", description: "", isEnded: false, color: defaultProjectColor(2) },
  { id: 3, name: "個人", description: "", isEnded: false, color: defaultProjectColor(3) },
  { id: 4, name: "学習", description: "", isEnded: false, color: defaultProjectColor(4) },
];

export type RoutineDateRule =
  | { type: "daily" }
  | { type: "weekday"; weekday: number }
  | { type: "week-first" }
  | { type: "week-last" }
  | { type: "month-first" }
  | { type: "month-last" }
  | { type: "month-day"; day: number }
  | { type: "year-first" }
  | { type: "year-last" }
  | { type: "year-date"; month: number; day: number };

export type RoutineTemplate = {
  id: number;
  name: string;
  projectId: number;
  tags: string[];
  priorityId: number;
  estimate: number;
  note: string;
  dateRule: RoutineDateRule;
  workplaceId: string | null;
  nonWorkingPolicy: "skip" | "previous" | "next";
  fixedStartTime?: string | null;
  url?: string;
  triggerAction?: TriggerAction;
  noScreenLockInterrupt?: boolean;
};

export const initialWorkplaces = ["職場", "自宅"];
export const defaultWorkplace = "職場";

export const initialRoutineTemplates: RoutineTemplate[] = [
  { id: 101, name: "受信箱を整理する", projectId: 2, tags: ["ルーティン"], priorityId: 2, estimate: 15, note: "重要なメールにフラグを付ける", dateRule: { type: "daily" }, workplaceId: null, nonWorkingPolicy: "skip" },
  { id: 102, name: "週次の予定を確認する", projectId: 1, tags: ["確認"], priorityId: 2, estimate: 20, note: "", dateRule: { type: "week-first" }, workplaceId: "職場", nonWorkingPolicy: "next" },
  { id: 103, name: "月次の経費をまとめる", projectId: 2, tags: ["月次", "経理"], priorityId: 1, estimate: 45, note: "領収書を確認する", dateRule: { type: "month-last" }, workplaceId: "職場", nonWorkingPolicy: "previous" },
  { id: 104, name: "植物に水をあげる", projectId: 3, tags: ["自宅"], priorityId: 3, estimate: 5, note: "", dateRule: { type: "weekday", weekday: 6 }, workplaceId: "自宅", nonWorkingPolicy: "skip" },
];

const weekdayNames = ["日", "月", "火", "水", "木", "金", "土"];
const dateRuleLabels: Record<RoutineDateRule["type"], string> = {
  daily: "毎日",
  weekday: "特定の曜日",
  "week-first": "週の初稼働日",
  "week-last": "週の最終稼働日",
  "month-first": "月の初稼働日",
  "month-last": "月の最終稼働日",
  "month-day": "毎月指定日",
  "year-first": "年の初稼働日",
  "year-last": "年の最終稼働日",
  "year-date": "毎年指定日",
};

const nonWorkingPolicyLabels = {
  skip: "追加しない",
  previous: "前稼働日に前倒し",
  next: "翌稼働日に延期",
};

function makeDateKey(year: number, month: number, day: number) {
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function getMonthDates(year: number, month: number) {
  const firstWeekday = new Date(year, month, 1).getDay();
  const dayCount = new Date(year, month + 1, 0).getDate();
  return [...Array<null>(firstWeekday).fill(null), ...Array.from({ length: dayCount }, (_, index) => index + 1)];
}

function dateRuleDescription(rule: RoutineDateRule) {
  if (rule.type === "weekday") return `${weekdayNames[rule.weekday]}曜日`;
  if (rule.type === "month-day") return `毎月 ${rule.day} 日`;
  if (rule.type === "year-date") return `毎年 ${rule.month} 月 ${rule.day} 日`;
  return dateRuleLabels[rule.type];
}

type CalendarAdminViewProps = {
  year: number;
  currentYear: number;
  onYearChange: (year: number) => void;
  selectedDate: string;
  onSelectedDateChange: (date: string) => void;
  nonWorkingDates: Set<string>;
  setNonWorkingDates: (dates: Set<string>) => boolean;
  workplaceByDate: Record<string, string>;
  workplaceMarkerColors: Record<string, WorkplaceMarkerColor | null>;
  setWorkplaceByDate: Dispatch<SetStateAction<Record<string, string>>>;
  workplaces: string[];
  deletedWorkplaces: string[];
  defaultPlace: string;
};

export function CalendarAdminView({ year, currentYear, onYearChange, selectedDate, onSelectedDateChange, nonWorkingDates, setNonWorkingDates, workplaceByDate, workplaceMarkerColors, setWorkplaceByDate, workplaces, deletedWorkplaces, defaultPlace }: CalendarAdminViewProps) {
  const [yearDraft, setYearDraft] = useState(String(year));
  const [selectedWeekdays, setSelectedWeekdays] = useState<number[]>([]);
  const [weekdayAction, setWeekdayAction] = useState<"nonworking" | "working" | "workplace">("nonworking");
  const [weekdayWorkplace, setWeekdayWorkplace] = useState(defaultPlace);
  const [isBulkOpen, setIsBulkOpen] = useState(false);
  const [notification, setNotification] = useState("");

  const selectedLocation = workplaceByDate[selectedDate] ?? "";
  const selectedLocationIsDeleted = deletedWorkplaces.includes(selectedLocation);
  const selectedIsNonWorking = nonWorkingDates.has(selectedDate);
  const isReadOnlyYear = year < currentYear;
  const maxEditableYear = currentYear + 1;

  useEffect(() => setYearDraft(String(year)), [year]);
  useEffect(() => setWeekdayWorkplace(defaultPlace), [defaultPlace]);
  useEffect(() => {
    if (!notification) return;
    const timer = window.setTimeout(() => setNotification(""), 7000);
    return () => window.clearTimeout(timer);
  }, [notification]);

  const updateNonWorkingDates = (dates: Set<string>) => {
    const cancelledExecution = setNonWorkingDates(dates);
    setNotification(cancelledExecution ? "実行をキャンセルしました" : "");
  };

  const changeYear = (nextYear: number) => {
    if (!Number.isInteger(nextYear) || nextYear < 1900 || nextYear > maxEditableYear) return;
    setYearDraft(String(nextYear));
    onYearChange(nextYear);
    onSelectedDateChange(`${nextYear}-01-01`);
    setIsBulkOpen(false);
  };

  const applyYearDraft = () => {
    const nextYear = Number(yearDraft);
    if (!Number.isInteger(nextYear) || nextYear < 1900 || nextYear > maxEditableYear) {
      setYearDraft(String(year));
      return;
    }
    changeYear(nextYear);
  };

  const getDatesForWeekdays = () => {
    const dates: string[] = [];
    for (let month = 0; month < 12; month += 1) {
      const count = new Date(year, month + 1, 0).getDate();
      for (let day = 1; day <= count; day += 1) {
        if (selectedWeekdays.includes(new Date(year, month, day).getDay())) dates.push(makeDateKey(year, month, day));
      }
    }
    return dates;
  };

  const applyWeekdays = () => {
    if (isReadOnlyYear || selectedWeekdays.length === 0) return;
    const dates = getDatesForWeekdays();
    if (weekdayAction === "workplace") {
      setWorkplaceByDate((current) => {
        const next = { ...current };
        dates.forEach((date) => { next[date] = weekdayWorkplace; });
        return next;
      });
      return;
    }
    const next = new Set(nonWorkingDates);
    dates.forEach((date) => {
      if (weekdayAction === "nonworking") next.add(date);
      else next.delete(date);
    });
    updateNonWorkingDates(next);
  };

  const setSelectedDateWorkStatus = (isWorking: boolean) => {
    if (isReadOnlyYear) return;
    const next = new Set(nonWorkingDates);
    if (isWorking) next.delete(selectedDate);
    else next.add(selectedDate);
    updateNonWorkingDates(next);
  };

  const setSelectedDateWorkplace = (workplace: string) => {
    if (isReadOnlyYear) return;
    setWorkplaceByDate((current) => {
      const next = { ...current };
      if (workplace) next[selectedDate] = workplace;
      else delete next[selectedDate];
      return next;
    });
  };

  const applyBulkDates = (mode: "nonworking" | "workplace", dates: string[], workplace: string) => {
    if (isReadOnlyYear) return;
    if (mode === "nonworking") {
      const next = new Set(nonWorkingDates);
      dates.forEach((date) => next.add(date));
      updateNonWorkingDates(next);
    } else {
      setWorkplaceByDate((current) => {
        const next = { ...current };
        dates.forEach((date) => { next[date] = workplace; });
        return next;
      });
    }
    setIsBulkOpen(false);
  };

  return <>
    <section className="admin-page">
      <div className="page-heading admin-page-heading">
        <div className="heading-copy"><h1>カレンダー</h1><p>稼働日と日ごとの作業場所を設定します。</p></div>
        <div className="year-control"><button type="button" className="subtle-icon-button" onClick={() => changeYear(year - 1)} aria-label="前年" disabled={year <= 1900}>‹</button><label><span>対象年</span><input type="text" inputMode="numeric" aria-label="対象年" value={yearDraft} onChange={(event) => setYearDraft(event.target.value)} onBlur={applyYearDraft} onKeyDown={(event) => { if (event.key === "Enter") { applyYearDraft(); event.currentTarget.blur(); } }} /></label><button type="button" className="subtle-icon-button" onClick={() => changeYear(year + 1)} aria-label="翌年" disabled={year >= maxEditableYear}>›</button>{isReadOnlyYear && <span className="calendar-readonly-note">過去年は閲覧のみ</span>}</div>
      </div>
      {notification && <p className="calendar-action-notice" role="status">{notification}</p>}

      <section className="admin-card weekday-settings">
        <div className="admin-card-heading"><div><h2>曜日単位の一括設定</h2><p>{year}年の該当する日付に設定を反映します。個別の日付設定で上書きできます。</p></div></div>
        <div className="weekday-settings-controls">
          <div className="weekday-picker" role="group" aria-label="曜日を選択">
            {weekdayNames.map((day, index) => <label className={`weekday-chip ${selectedWeekdays.includes(index) ? "selected" : ""}`} key={day}><input type="checkbox" checked={selectedWeekdays.includes(index)} disabled={isReadOnlyYear} onChange={() => setSelectedWeekdays((current) => current.includes(index) ? current.filter((value) => value !== index) : [...current, index])} /><span>{day}</span></label>)}
          </div>
          <div className="weekday-action-row">
            <select value={weekdayAction} disabled={isReadOnlyYear} onChange={(event) => setWeekdayAction(event.target.value as typeof weekdayAction)} aria-label="一括設定の種類"><option value="nonworking">非稼働日にする</option><option value="working">稼働日にする</option><option value="workplace">作業場所を設定する</option></select>
            {weekdayAction === "workplace" && <select value={weekdayWorkplace} disabled={isReadOnlyYear} onChange={(event) => setWeekdayWorkplace(event.target.value)} aria-label="作業場所">{workplaces.map((place) => <option key={place}>{place}</option>)}</select>}
            <button type="button" className="secondary-button" disabled={isReadOnlyYear || selectedWeekdays.length === 0} onClick={applyWeekdays}>選択曜日に適用</button>
          </div>
        </div>
      </section>

      <section className="calendar-admin-layout">
        <div className="admin-card annual-calendar-card">
          <div className="admin-card-heading calendar-heading"><div><h2>{year}年</h2><p>{isReadOnlyYear ? "過去年のため閲覧のみです。" : "日付を選択して稼働状況と作業場所を編集できます。"}</p></div><div className="calendar-legend"><span><i className="legend-working" />稼働日</span><span><i className="legend-nonworking" />非稼働日</span>{Object.entries(workplaceMarkerColors).filter(([place, markerColor]) => place !== defaultPlace && markerColor).map(([place, markerColor]) => <span key={place}><i className={`legend-workplace-marker workplace-color-swatch--${markerColor}`} />{place}</span>)}</div></div>
          <div className="annual-calendar-grid">
            {Array.from({ length: 12 }, (_, month) => <div className="calendar-month" key={month}>
              <h3>{month + 1}月</h3>
              <div className="calendar-month-grid calendar-weekday-labels">{weekdayNames.map((day) => <span key={day}>{day}</span>)}</div>
              <div className="calendar-month-grid">
                {getMonthDates(year, month).map((day, index) => {
                  if (day === null) return <span className="calendar-day-empty" key={`empty-${index}`} />;
                  const date = makeDateKey(year, month, day);
                  const isNonWorking = nonWorkingDates.has(date);
                  const isSelected = selectedDate === date;
                  const dateWorkplace = workplaceByDate[date];
                  const markerColor = dateWorkplace && dateWorkplace !== defaultPlace ? workplaceMarkerColors[dateWorkplace] : null;
                  return <button type="button" key={date} className={`calendar-day ${isNonWorking ? "nonworking" : "working"} ${isSelected ? "selected" : ""} ${markerColor ? `has-workplace workplace-marker-${markerColor}` : ""}`} onClick={() => onSelectedDateChange(date)} aria-label={`${date}${isNonWorking ? " 非稼働日" : " 稼働日"}${dateWorkplace ? ` ${dateWorkplace}` : ""}`} title={dateWorkplace ?? (isNonWorking ? "非稼働日" : "稼働日")}>
                    <span>{day}</span>{markerColor && <i aria-hidden="true" />}
                  </button>;
                })}
              </div>
            </div>)}
          </div>
          <div className="calendar-card-footer"><button type="button" className="text-button" disabled={isReadOnlyYear} onClick={() => setIsBulkOpen(true)}>日付を一括入力</button><span>非稼働日 {Array.from(nonWorkingDates).filter((date) => date.startsWith(`${year}-`)).length} 日 ・ 作業場所設定 {Object.keys(workplaceByDate).filter((date) => date.startsWith(`${year}-`)).length} 日</span></div>
        </div>

        <aside className="admin-card selected-date-card">
          <div className="admin-card-heading"><div><span className="eyebrow">日付の設定</span><h2>{new Date(`${selectedDate}T00:00:00`).toLocaleDateString("ja-JP", { year: "numeric", month: "long", day: "numeric", weekday: "short" })}</h2></div></div>
          <div className="selected-date-field"><span>稼働状況</span><strong className={selectedIsNonWorking ? "status-nonworking" : "status-working"}>{selectedIsNonWorking ? "非稼働日" : "稼働日"}</strong><button type="button" className="secondary-button" disabled={isReadOnlyYear} onClick={() => setSelectedDateWorkStatus(selectedIsNonWorking)}> {selectedIsNonWorking ? "稼働日にする" : "非稼働日にする"}</button></div>
          <label className="selected-date-field"><span>作業場所</span><select value={selectedLocation} disabled={isReadOnlyYear} onChange={(event) => setSelectedDateWorkplace(event.target.value)}><option value="">未設定（既定：{defaultPlace}）</option>{selectedLocationIsDeleted && <option value={selectedLocation} disabled>{selectedLocation}（削除済み）</option>}{workplaces.map((place) => <option key={place}>{place}</option>)}</select></label>
          <div className="selected-date-note"><span>i</span><p>作業場所を未設定にすると、既定の「{defaultPlace}」が適用されます。</p></div>
        </aside>
      </section>
    </section>
    {isBulkOpen && <BulkDateDialog year={year} workplaces={workplaces} defaultPlace={defaultPlace} onApply={applyBulkDates} onClose={() => setIsBulkOpen(false)} />}
  </>;
}

type BulkDateDialogProps = {
  year: number;
  workplaces: string[];
  defaultPlace: string;
  onApply: (mode: "nonworking" | "workplace", dates: string[], workplace: string) => void;
  onClose: () => void;
};

function BulkDateDialog({ year, workplaces, defaultPlace, onApply, onClose }: BulkDateDialogProps) {
  const [mode, setMode] = useState<"nonworking" | "workplace">("nonworking");
  const [workplace, setWorkplace] = useState(defaultPlace);
  useEscapeToClose(onClose);
  const [input, setInput] = useState("");
  const [error, setError] = useState("");

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const dates: string[] = [];
    const errors: string[] = [];
    input.split(/\r?\n/).forEach((rawLine, index) => {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) return;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(line)) {
        errors.push(`${index + 1}行目: YYYY-MM-DD形式で入力してください。`);
        return;
      }
      const [dateYear, month, day] = line.split("-").map(Number);
      const parsed = new Date(Date.UTC(dateYear, month - 1, day));
      if (dateYear !== year || parsed.getUTCFullYear() !== dateYear || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) {
        errors.push(`${index + 1}行目: ${year}年の有効な日付を入力してください。`);
        return;
      }
      dates.push(line);
    });
    if (dates.length === 0 && errors.length === 0) errors.push("日付を1件以上入力してください。");
    if (errors.length > 0) {
      setError(errors.join("\n"));
      return;
    }
    onApply(mode, dates, workplace);
  };

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><form className="task-dialog bulk-date-dialog" onSubmit={submit}>
    <div className="dialog-heading"><div><span className="dialog-kicker">BULK CALENDAR UPDATE</span><h2>日付を一括入力</h2></div><button type="button" className="dialog-close" onClick={onClose} aria-label="閉じる">×</button></div>
    <p className="dialog-description">{year}年の日付を1行ずつ入力します。#で始まる行はコメントとして扱います。</p>
    <div className="bulk-mode-tabs"><button type="button" className={mode === "nonworking" ? "active" : ""} onClick={() => { setMode("nonworking"); setError(""); }}>非稼働日を設定</button><button type="button" className={mode === "workplace" ? "active" : ""} onClick={() => { setMode("workplace"); setError(""); }}>作業場所を設定</button></div>
    {mode === "workplace" && <label className="form-field"><span>設定する作業場所</span><select value={workplace} onChange={(event) => setWorkplace(event.target.value)}>{workplaces.map((place) => <option key={place}>{place}</option>)}</select></label>}
    <label className="form-field"><span>日付一覧</span><textarea rows={9} value={input} onChange={(event) => { setInput(event.target.value); setError(""); }} placeholder={`# ${year}年の非稼働日\n${year}-01-01\n${year}-01-02`} /></label>
    {error && <div className="bulk-error" role="alert">{error}</div>}
    <div className="dialog-footer"><span className="required-note">入力にエラーがある場合は反映されません</span><div><button type="button" className="cancel-button" onClick={onClose}>キャンセル</button><button type="submit" className="primary-button">適用する</button></div></div>
  </form></div>;
}

type RoutineManagementViewProps = {
  routines: RoutineTemplate[];
  setRoutines: Dispatch<SetStateAction<RoutineTemplate[]>>;
  workplaces: string[];
  deletedWorkplaces: string[];
  deletedTags: string[];
  projects: Project[];
  priorities: PriorityEntry[];
  tags: string[];
  defaultPriorityId: number;
  onTagsChanged: (tags: string[]) => void;
  defaultTaskEstimateMinutes: number;
};

export function RoutineManagementView({ routines, setRoutines, workplaces, deletedWorkplaces, deletedTags, projects, priorities, tags, defaultPriorityId, onTagsChanged, defaultTaskEstimateMinutes }: RoutineManagementViewProps) {
  const { candidates: estimateHistoryCandidates, onApplyUpdates: onApplyEstimateUpdates } = useEstimateHistory();
  const [query, setQuery] = useState("");
  const [dateFilter, setDateFilter] = useState("all");
  const [workplaceFilter, setWorkplaceFilter] = useState("all");
  const [editingRoutine, setEditingRoutine] = useState<RoutineTemplate | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [estimateDialogEntries, setEstimateDialogEntries] = useState<EstimateUpdateEntry[] | null>(null);
  const [estimateDialogTitle, setEstimateDialogTitle] = useState("実績から見積時間を更新");
  const [draggedRoutineId, setDraggedRoutineId] = useState<number | null>(null);
  const [routineDropIndicator, setRoutineDropIndicator] = useState<{ routineId: number; position: DropPosition } | null>(null);

  const dateFilterOptions = Array.from(new Map(routines.map((routine) => {
    const value = JSON.stringify(routine.dateRule);
    return [value, { value, label: dateRuleDescription(routine.dateRule) }];
  })).values());

  const filteredRoutines = useMemo(() => routines.filter((routine) => {
    const project = projects.find((item) => item.id === routine.projectId);
    const projectLabel = project ? `${project.name}${project.isEnded ? "（終了）" : ""}` : "不明なプロジェクト";
    const matchesQuery = matchesLiteralQuery(`${routine.name} ${projectLabel} ${routine.tags.join(" ")}`, query);
    const matchesDate = dateFilter === "all" || JSON.stringify(routine.dateRule) === dateFilter;
    const matchesWorkplace = workplaceFilter === "all" || (workplaceFilter === "any" ? routine.workplaceId === null : routine.workplaceId === workplaceFilter);
    return matchesQuery && matchesDate && matchesWorkplace;
  }), [routines, query, dateFilter, workplaceFilter, projects]);
  const canReorderRoutines = query.trim().length === 0 && dateFilter === "all" && workplaceFilter === "all";
  const [selectedRoutineId, setSelectedRoutineId] = useState<number | null>(filteredRoutines[0]?.id ?? null);
  const selectedRoutine = filteredRoutines.find((routine) => routine.id === selectedRoutineId) ?? null;
  const selectedRowRef = useRef<HTMLTableRowElement | null>(null);
  const gPendingTimeoutRef = useRef<number | null>(null);
  const activePriorities = [...priorities].filter((priority) => !priority.isDeleted).sort((left, right) => left.sortOrder - right.sortOrder);
  const priorityById = new Map(priorities.map((priority) => [priority.id, priority]));
  const priorityRankClass = (priorityId: number) => {
    const rank = activePriorities.findIndex((priority) => priority.id === priorityId);
    return rank < 0 ? "priority-rank-deleted" : `priority-rank-${Math.min(rank, 2)}`;
  };
  const estimateCandidateById = new Map(estimateHistoryCandidates.filter((candidate) => candidate.type === "routine").map((candidate) => [candidate.id, candidate]));
  const getEstimateEntry = (routine: RoutineTemplate): EstimateUpdateEntry => ({
    ...(estimateCandidateById.get(routine.id) ?? { type: "routine" as const, id: routine.id, estimateMinutes: routine.estimate, sampleCount: 0, candidateMinutes: null }),
    label: routine.name,
  });
  const openEstimateUpdate = (entries: EstimateUpdateEntry[], title: string) => {
    setEstimateDialogEntries(entries);
    setEstimateDialogTitle(title);
  };

  const openNewRoutine = () => {
    const defaultProject = projects.find((project) => !project.isEnded);
    if (!defaultProject) return;
    setEditingRoutine({ id: Date.now(), name: "", projectId: defaultProject.id, tags: [], priorityId: defaultPriorityId, estimate: defaultTaskEstimateMinutes, note: "", dateRule: { type: "daily" }, workplaceId: null, nonWorkingPolicy: "skip", fixedStartTime: null });
    setIsCreating(true);
  };

  const saveRoutine = (routine: RoutineTemplate) => {
    onTagsChanged(routine.tags);
    setSelectedRoutineId(routine.id);
    setRoutines((current) => isCreating || !current.some((item) => item.id === routine.id)
      ? [...current, routine]
      : current.map((item) => item.id === routine.id ? routine : item));
    setEditingRoutine(null);
    setIsCreating(false);
  };

  const handleRoutineDragStart = (event: ReactDragEvent<HTMLButtonElement>, routineId: number) => {
    if (!canReorderRoutines) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", String(routineId));
    setDraggedRoutineId(routineId);
    setRoutineDropIndicator(null);
  };

  const handleRoutineDragOver = (event: ReactDragEvent<HTMLTableRowElement>, routineId: number) => {
    if (!canReorderRoutines || draggedRoutineId === null || draggedRoutineId === routineId) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const bounds = event.currentTarget.getBoundingClientRect();
    const position = event.clientY < bounds.top + bounds.height / 2 ? "before" : "after";
    setRoutineDropIndicator((current) => current?.routineId === routineId && current.position === position
      ? current
      : { routineId, position });
  };

  const handleRoutineDrop = (event: ReactDragEvent<HTMLTableRowElement>, routineId: number) => {
    event.preventDefault();
    if (!canReorderRoutines || draggedRoutineId === null || draggedRoutineId === routineId) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const position = event.clientY < bounds.top + bounds.height / 2 ? "before" : "after";
    setRoutines((current) => moveItemRelative(current, draggedRoutineId, routineId, (item) => item.id, position));
    setDraggedRoutineId(null);
    setRoutineDropIndicator(null);
  };

  const clearRoutineDrag = () => {
    setDraggedRoutineId(null);
    setRoutineDropIndicator(null);
  };

  const deleteRoutine = (routine: RoutineTemplate) => {
    setSelectedRoutineId((current) => current === routine.id
      ? getNextTaskIdAfterDelete(filteredRoutines.map((item) => item.id), routine.id)
      : current);
    setRoutines((current) => current.filter((item) => item.id !== routine.id));
    setEditingRoutine(null);
    setIsCreating(false);
  };

  useEffect(() => {
    setSelectedRoutineId((current) => normalizeCursorId(filteredRoutines.map((routine) => routine.id), current));
  }, [filteredRoutines]);

  useEffect(() => {
    selectedRowRef.current?.scrollIntoView({ block: "nearest" });
  }, [selectedRoutineId]);

  useEffect(() => {
    const clearGPending = () => {
      if (gPendingTimeoutRef.current === null) return;
      window.clearTimeout(gPendingTimeoutRef.current);
      gPendingTimeoutRef.current = null;
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      if (document.querySelector(".modal-backdrop")) return;

      const key = event.key;
      const lowerKey = key.toLowerCase();
      if (!(lowerKey === "g" && !event.shiftKey)) clearGPending();

      const visibleIds = filteredRoutines.map((routine) => routine.id);

      if (lowerKey === "g") {
        if (event.shiftKey) {
          setSelectedRoutineId(getBoundaryCursorId(visibleIds, "last"));
          event.preventDefault();
          return;
        }
        if (gPendingTimeoutRef.current !== null) {
          clearGPending();
          setSelectedRoutineId(getBoundaryCursorId(visibleIds, "first"));
        } else {
          gPendingTimeoutRef.current = window.setTimeout(() => { gPendingTimeoutRef.current = null; }, 800);
        }
        event.preventDefault();
        return;
      }

      const isMoveDown = lowerKey === "j" || key === "ArrowDown";
      const isMoveUp = lowerKey === "k" || key === "ArrowUp";
      if (isMoveDown || isMoveUp) {
        const delta = isMoveDown ? 1 : -1;
        if (event.shiftKey) {
          if (canReorderRoutines && selectedRoutine) {
            setRoutines((current) => moveItemByOffset(current, selectedRoutine.id, delta, (item) => item.id));
          }
        } else {
          setSelectedRoutineId(moveCursorId(visibleIds, selectedRoutineId, delta));
        }
        event.preventDefault();
        return;
      }

      if (lowerKey === "e") {
        if (selectedRoutine) {
          setEditingRoutine(selectedRoutine);
          setIsCreating(false);
          event.preventDefault();
        }
        return;
      }

      if (key === "Delete") {
        if (selectedRoutine) deleteRoutine(selectedRoutine);
        event.preventDefault();
        return;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      clearGPending();
    };
  }, [canReorderRoutines, deleteRoutine, filteredRoutines, selectedRoutine, selectedRoutineId, setRoutines]);

  return <section className="admin-page routine-page">
    <div className="page-heading admin-page-heading">
      <div className="heading-copy"><h1>ルーチンタスク</h1><p>繰り返し実施するタスクと適用条件を管理します。</p></div>
      <div className="page-heading-actions">
        <button type="button" className="secondary-button" disabled={!filteredRoutines.some((routine) => { const candidate = getEstimateEntry(routine); return candidate.candidateMinutes !== null && candidate.candidateMinutes !== routine.estimate; })} onClick={() => openEstimateUpdate(filteredRoutines.map(getEstimateEntry), "ルーチンの見積時間を一括更新")}>実績から一括更新</button>
        <button type="button" className="primary-button" onClick={openNewRoutine} disabled={!projects.some((project) => !project.isEnded)}><span className="button-plus">＋</span>ルーチンタスクを追加</button>
      </div>
    </div>

    <section className="admin-card routine-panel">
      <div className="routine-filter-bar">
        <label className="search-box"><span>⌕</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="タスク名やプロジェクトを検索..." /></label>
        <select value={dateFilter} onChange={(event) => setDateFilter(event.target.value)} aria-label="日付条件で絞り込み"><option value="all">すべての日付条件</option>{dateFilterOptions.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}</select>
        <select value={workplaceFilter} onChange={(event) => setWorkplaceFilter(event.target.value)} aria-label="作業場所で絞り込み"><option value="all">すべての作業場所</option><option value="any">場所を問わない</option>{workplaces.map((place) => <option key={place} value={place}>{place}</option>)}</select>
      </div>
      <div className="routine-table-wrap"><table className="routine-table"><thead><tr><th className="drag-column" aria-label="並べ替え" /><th className="task-name-column">タスクテンプレート</th><th className="task-note-column">メモ</th><th>見積時間</th><th>開始時刻</th><th>トリガー</th><th>日付条件</th><th>作業場所</th><th>非稼働日の扱い</th><th>優先度</th><th>操作</th></tr></thead><tbody>
        {filteredRoutines.map((routine) => {
          const dropPosition = routineDropIndicator?.routineId === routine.id ? routineDropIndicator.position : null;
          const estimateEntry = getEstimateEntry(routine);
          const canUpdateEstimate = estimateEntry.candidateMinutes !== null && estimateEntry.candidateMinutes !== routine.estimate;
          return <tr key={routine.id} ref={selectedRoutineId === routine.id ? selectedRowRef : undefined} aria-selected={selectedRoutineId === routine.id} className={`${selectedRoutineId === routine.id ? "is-selected" : ""} ${draggedRoutineId === routine.id ? "dragging-row" : ""} ${dropPosition ? `drag-drop-${dropPosition}` : ""}`} onClick={() => setSelectedRoutineId(routine.id)} onDoubleClick={(event) => { if (shouldOpenOnDoubleClick(event.target)) { setEditingRoutine(routine); setIsCreating(false); } }} onDragOver={(event) => handleRoutineDragOver(event, routine.id)} onDrop={(event) => handleRoutineDrop(event, routine.id)}>
            <td className="drag-cell"><button type="button" className="drag-reorder-handle" draggable={canReorderRoutines} disabled={!canReorderRoutines} aria-label={`${routine.name}の順序を変更`} title={canReorderRoutines ? "ドラッグして順序変更" : "絞り込み中は並べ替えできません"} onDragStart={(event) => handleRoutineDragStart(event, routine.id)} onDragEnd={clearRoutineDrag}>⠿</button></td>
            <td className="task-name-column"><div className="routine-task-name" title={routine.name}><HighlightedText text={routine.name} query={query} mode="literal" /></div><div className="routine-task-meta"><HighlightedText text={getProjectLabel(projects, routine.projectId)} query={query} mode="literal" />{routine.tags.length > 0 && <>{" ・ "}{routine.tags.map((tag, index) => <span key={tag}>{index > 0 ? "、" : ""}<HighlightedText text={`${tag}${deletedTags.includes(tag) ? "（削除済み）" : ""}`} query={query} mode="literal" /></span>)}</>}</div></td>
            <td className="task-note-column"><TaskNote note={routine.note} /></td>
            <td className="routine-estimate-cell"><strong>{routine.estimate}分</strong><small>{estimateEntry.sampleCount}件の実績</small><button type="button" disabled={!canUpdateEstimate} aria-label={`${routine.name}の見積時間を実績から更新`} title={canUpdateEstimate ? "直近20件の作業実績を反映します" : estimateEntry.candidateMinutes === null ? `${estimateEntry.sampleCount}/10件の実績が必要です` : "更新後の見積時間が現在値と同じです"} onClick={() => openEstimateUpdate([estimateEntry], `${routine.name}の見積時間を更新`)}>実績から更新</button></td>
            <td>{routine.fixedStartTime ?? <span className="muted-text">未設定</span>}</td>
            <td><span className="trigger-action-summary" title={describeTriggerAction(routine.triggerAction)}>{describeTriggerAction(routine.triggerAction)}</span></td>
            <td><span className="routine-condition-pill">{dateRuleDescription(routine.dateRule)}</span></td>
            <td>{routine.workplaceId ? `${routine.workplaceId}${deletedWorkplaces.includes(routine.workplaceId) ? "（削除済み）" : ""}` : <span className="muted-text">場所を問わない</span>}</td>
            <td>{nonWorkingPolicyLabels[routine.nonWorkingPolicy]}</td>
            <td><span className={`priority ${priorityRankClass(routine.priorityId)}`}>{priorityById.get(routine.priorityId)?.name ?? "不明"}{priorityById.get(routine.priorityId)?.isDeleted ? "（削除済み）" : ""}</span></td>
            <td><div className="task-set-item-actions routine-actions">
              <button type="button" onClick={() => { setEditingRoutine(routine); setIsCreating(false); }}>編集</button>
              <button type="button" className="routine-delete" onClick={() => deleteRoutine(routine)}>削除</button>
            </div></td>
          </tr>;
        })}
      </tbody></table>
      {filteredRoutines.length === 0 && <div className="admin-empty-state"><strong>ルーチンタスクがありません</strong><p>検索条件を変えるか、新しいルーチンタスクを追加してください。</p><button type="button" className="text-button" onClick={() => { setQuery(""); setDateFilter("all"); setWorkplaceFilter("all"); }}>絞り込みをクリア</button></div>}
      </div>
      <div className="routine-panel-footer"><span>{filteredRoutines.length} 件を表示{!canReorderRoutines && " ・ 絞り込み中は並べ替えできません"}</span><span>テンプレートの状態と時刻は、ロード時に未着手・未設定で作成されます。</span></div>
    </section>
    {editingRoutine && <RoutineDialog routine={editingRoutine} isCreating={isCreating} projects={projects} priorities={priorities} tags={tags} workplaces={workplaces} deletedWorkplaces={deletedWorkplaces} onSave={saveRoutine} onDelete={isCreating ? undefined : deleteRoutine} onClose={() => { setEditingRoutine(null); setIsCreating(false); }} />}
    {estimateDialogEntries && <EstimateUpdateDialog title={estimateDialogTitle} entries={estimateDialogEntries} onApply={(updates) => { onApplyEstimateUpdates(updates); setEstimateDialogEntries(null); }} onClose={() => setEstimateDialogEntries(null)} />}
  </section>;
}

function getProjectLabel(projects: Project[], projectId: number) {
  const project = projects.find((item) => item.id === projectId);
  if (!project) return "不明なプロジェクト";
  return `${project.name}${project.isEnded ? "（終了）" : ""}`;
}

type RoutineDialogProps = {
  routine: RoutineTemplate;
  isCreating: boolean;
  projects: Project[];
  priorities: PriorityEntry[];
  tags: string[];
  workplaces: string[];
  deletedWorkplaces: string[];
  onSave: (routine: RoutineTemplate) => void;
  onDelete?: (routine: RoutineTemplate) => void;
  onClose: () => void;
};

function emptyDateRule(type: RoutineDateRule["type"]): RoutineDateRule {
  if (type === "weekday") return { type, weekday: 1 };
  if (type === "month-day") return { type, day: 1 };
  if (type === "year-date") return { type, month: 1, day: 1 };
  return { type } as RoutineDateRule;
}

function RoutineDialog({ routine, isCreating, projects, priorities, tags, workplaces, deletedWorkplaces, onSave, onDelete, onClose }: RoutineDialogProps) {
  const [draft, setDraft] = useState(routine);
  const [tagInput, setTagInput] = useState(routine.tags.join(", "));
  const [error, setError] = useState("");
  useEscapeToClose(onClose);
  const availableProjects = projects.filter((project) => !project.isEnded || project.id === routine.projectId);
  const availablePriorities = [...priorities].filter((priority) => !priority.isDeleted || priority.id === routine.priorityId).sort((left, right) => left.sortOrder - right.sortOrder);

  const updateDateRule = (dateRule: RoutineDateRule) => setDraft((current) => ({ ...current, dateRule }));
  const setDateRuleType = (type: RoutineDateRule["type"]) => updateDateRule(emptyDateRule(type));

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const fixedTimeError = getFixedTimeValidationError(draft);
    if (fixedTimeError) {
      setError(fixedTimeError);
      return;
    }
    const urlValidationError = validateTaskUrl(draft.url);
    if (urlValidationError) {
      setError(urlValidationError);
      return;
    }
    const triggerValidationError = validateTriggerAction(draft.triggerAction) ?? validateTaskUrlForTrigger(draft.triggerAction?.type, draft.url);
    if (triggerValidationError) {
      setError(triggerValidationError);
      return;
    }
    setError("");
    onSave({ ...draft, url: normalizeTaskUrl(draft.url), tags: tagInput.split(",").map((tag) => tag.trim()).filter(Boolean), triggerAction: normalizeTriggerAction(draft.triggerAction) ?? undefined });
  };

  const dateRule = draft.dateRule;

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><form className="task-dialog routine-dialog" onSubmit={submit} onKeyDown={(event) => {
    if (event.target instanceof HTMLTextAreaElement) {
      if (event.key === "Enter" && event.ctrlKey && !event.shiftKey && !event.altKey && !event.metaKey && !event.nativeEvent.isComposing) {
        event.preventDefault();
        event.currentTarget.requestSubmit();
      }
      return;
    }
    if (event.key !== "Enter" || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || event.nativeEvent.isComposing || (event.target as HTMLElement).closest("button")) return;
    event.preventDefault();
    event.currentTarget.requestSubmit();
  }}>
    <div className="dialog-heading"><div><span className="dialog-kicker">ROUTINE TEMPLATE</span><h2>{isCreating ? "ルーチンタスクを追加" : "ルーチンタスクを編集"}</h2></div><button type="button" className="dialog-close" onClick={onClose} aria-label="閉じる">×</button></div>
    <label className="form-field"><span>タスク名 <i>*</i></span><input required autoFocus value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="例：週次の予定を確認する" /></label>
    <label className="form-field"><span>URL</span><input value={draft.url ?? ""} onChange={(event) => { setDraft({ ...draft, url: event.target.value }); setError(""); }} placeholder="https://example.com/..." /></label>
    <div className="form-row"><label className="form-field"><span>プロジェクト</span><select value={draft.projectId} onChange={(event) => setDraft({ ...draft, projectId: Number(event.target.value) })}>{availableProjects.map((project) => <option key={project.id} value={project.id}>{project.name}{project.isEnded ? "（終了）" : ""}</option>)}</select></label><label className="form-field"><span>優先度</span><select value={draft.priorityId} onChange={(event) => setDraft({ ...draft, priorityId: Number(event.target.value) })}>{availablePriorities.map((priority) => <option key={priority.id} value={priority.id}>{priority.name}{priority.isDeleted ? "（削除済み）" : ""}</option>)}</select></label></div>
    <div className="form-row"><label className="form-field"><span>見積もり（分）</span><input type="number" min="1" value={draft.estimate} onChange={(event) => setDraft({ ...draft, estimate: Math.max(1, Number(event.target.value)) })} /></label><div className="form-field"><label htmlFor="routine-dialog-tag-input">タグ <small>カンマ区切り</small></label><TagSuggestionInput id="routine-dialog-tag-input" value={tagInput} onChange={setTagInput} tags={tags} placeholder="確認, 月次" /></div></div>
    <FixedStartTimeField value={draft.fixedStartTime} onChange={(fixedStartTime) => setDraft({ ...draft, fixedStartTime })} />
    <label className="task-option-toggle"><input type="checkbox" checked={Boolean(draft.noScreenLockInterrupt)} onChange={(event) => setDraft({ ...draft, noScreenLockInterrupt: event.target.checked })} /><span>スクリーンロック中も中断しない</span></label>
    <TriggerActionField value={draft.triggerAction} onChange={(triggerAction) => { setDraft({ ...draft, triggerAction: triggerAction ?? undefined }); setError(""); }} />
    <NoteField label="備考（メモ）" value={draft.note} onChange={(note) => setDraft((current) => ({ ...current, note }))} placeholder="タスクに引き継ぐメモ" />
    <div className="form-section-title"><h3>適用条件</h3><span>日付条件は1つ設定できます</span></div>
    <label className="form-field"><span>日付条件</span><select value={draft.dateRule.type} onChange={(event) => setDateRuleType(event.target.value as RoutineDateRule["type"])}>{Object.entries(dateRuleLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
    {dateRule.type === "weekday" && <label className="form-field"><span>曜日</span><select value={dateRule.weekday} onChange={(event) => updateDateRule({ ...dateRule, weekday: Number(event.target.value) })}>{weekdayNames.map((day, index) => <option value={index} key={day}>{day}曜日</option>)}</select></label>}
    {dateRule.type === "month-day" && <label className="form-field"><span>毎月の日</span><select value={dateRule.day} onChange={(event) => updateDateRule({ ...dateRule, day: Number(event.target.value) })}>{Array.from({ length: 31 }, (_, index) => <option value={index + 1} key={index}>{index + 1}日</option>)}</select></label>}
    {dateRule.type === "year-date" && <div className="form-row"><label className="form-field"><span>月</span><select value={dateRule.month} onChange={(event) => updateDateRule({ ...dateRule, month: Number(event.target.value) })}>{Array.from({ length: 12 }, (_, index) => <option value={index + 1} key={index}>{index + 1}月</option>)}</select></label><label className="form-field"><span>日</span><select value={dateRule.day} onChange={(event) => updateDateRule({ ...dateRule, day: Number(event.target.value) })}>{Array.from({ length: 31 }, (_, index) => <option value={index + 1} key={index}>{index + 1}日</option>)}</select></label></div>}
    <label className="form-field"><span>作業場所</span><select value={draft.workplaceId ?? "any"} onChange={(event) => setDraft({ ...draft, workplaceId: event.target.value === "any" ? null : event.target.value })}><option value="any">場所を問わない</option>{draft.workplaceId && deletedWorkplaces.includes(draft.workplaceId) && <option value={draft.workplaceId} disabled>{draft.workplaceId}（削除済み）</option>}{workplaces.map((place) => <option value={place} key={place}>{place}のみ</option>)}</select></label>
    <label className="form-field"><span>該当日が非稼働日の場合</span><select value={draft.nonWorkingPolicy} onChange={(event) => setDraft({ ...draft, nonWorkingPolicy: event.target.value as RoutineTemplate["nonWorkingPolicy"] })}><option value="skip">タスクを追加しない</option><option value="previous">前稼働日に前倒し</option><option value="next">翌稼働日に延期</option></select></label>
    {error && <p className="task-form-error" role="alert">{error}</p>}
    <div className="dialog-footer">{onDelete && <button type="button" className="delete-button" onClick={() => onDelete(routine)}>削除</button>}<span className="required-note">{onDelete ? "メモ：Enterで改行／Ctrl+Enterで確定（その他はEnterで確定）" : <><i>*</i> 必須項目 ・ メモ：Enterで改行／Ctrl+Enterで確定（その他はEnterで確定）</>}</span><div><button type="button" className="cancel-button" onClick={onClose}>キャンセル</button><button type="submit" className="primary-button">{isCreating ? "追加する" : "変更を保存"}</button></div></div>
  </form></div>;
}

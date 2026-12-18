import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent as ReactDragEvent, type FormEvent } from "react";
import { CalendarAdminView, RoutineManagementView, defaultWorkplace as initialDefaultWorkplace, initialProjects, initialRoutineTemplates, initialWorkplaces, type Project, type RoutineTemplate } from "./AdminViews";
import { appSettings, defaultDatabasePath, defaultProjectColor, initialBreakPeriods, initialDefaultPriorityId, initialPriorityEntries, isAppTheme, isProjectColor, isWorkplaceMarkerColor, nextProjectColor, projectColorOptions, type AppTheme, type BreakPeriod, type PriorityEntry, type ProjectColor, type SettingsEntry, type WorkplaceMarkerColor, type WorkplaceSettingsEntry } from "./appSettings";
import { AppSettingsView } from "./AppSettingsView";
import { BackendUnavailableError, loadApplicationState, openTaskUrl, saveApplicationState, triggerTask, type PersistedAppSettings, type PersistedAppState } from "./api";
import { defaultExternalEditorSettings, isExternalEditorConfigured, normalizeExternalEditorSettings, type ExternalEditorSettings } from "./externalEditor";
import { ExternalEditorBlocker } from "./ExternalEditorBlocker";
import { useExternalNoteEditor } from "./useExternalNoteEditor";
import { canShowNotePane, getNotePaneEscapeAction, isNotePaneNoteReadOnly, isNotePaneToggleKey, shouldCommitNotePane } from "./notePane";
import { TaskNotePane } from "./TaskNotePane";
import { TaskCommentDialog } from "./TaskCommentDialog";
import { createTaskComment, deleteTaskComment, isOpenCommentDialogMessage, isTaskCommentShortcut, normalizeTaskComments, resolveAddCommentCommandAction, updateTaskComment, type TaskComment } from "./comments";
import "./appSettings.css";
import { getWorkingTimeDifference } from "./breakSchedule";
import "./dragReorder.css";
import { getRoutineOccurrencesForDate, type RoutineOccurrence } from "./routineSchedule";
import { insertItemsBefore, moveItemRelative, moveItemRelativeAmongVisible, type DropPosition } from "./reorder";
import { moveProjectRelative } from "./projectOrder";
import { validateProjectName } from "./projectManager";
import { TaskSetManagementView, type TaskSet } from "./TaskSetManagementView";
import { BacklogView } from "./BacklogView";
import { TrashView } from "./TrashView";
import { getDeletedTasksForTrash, getRestoreBucketId, getTrashViewAction, isWithinTrashRetention, restoreDeletedTask, TRASH_RETENTION_DAYS } from "./trash";
import { ensureBacklogBuckets, getActiveBacklogBuckets, getBacklogBucketName, getBacklogMovesForDate, getDefaultBacklogBucket, getTaskIdsInBacklogBuckets, moveTaskToBacklogBucket, normalizeTaskBacklogMoves, removeBacklogMoveNoticesForTask, removeTaskFromBacklogBuckets, type BacklogBucket, type TaskBacklogMove } from "./backlog";
import { DatePickerField } from "./DatePickerField";
import { HighlightedText } from "./HighlightedText";
import { NoteField } from "./NoteField";
import { TaskNote } from "./TaskNote";
import { matchesLiteralQuery } from "./textHighlight";
import { DailyTimeline } from "./DailyTimeline";
import { ReportView } from "./ReportView";
import { SearchView } from "./SearchView";
import { FixedStartTimeField } from "./FixedStartTimeField";
import { applyFixedTaskSchedule, findFixedTimeConflict, getFixedTimeValidationError, getTaskForecasts, getTaskWorkedMilliseconds, normalizeFixedStartTimeForToday } from "./fixedSchedule";
import { shouldHideCompletedTasks } from "./taskFilters";
import { getTaskListEmptyStateMessage } from "./taskListEmptyState";
import { getTaskListToolbarState } from "./taskListToolbar";
import { getNextTaskIdAfterDelete } from "./taskSelection";
import { allocateTaskNumbers, normalizeTaskNumbers } from "./taskNumber";
import { canChangeDateWithShortcut, getInsertPositionForShortcut, getMenuViewForShortcut, isHideCompletedToggleShortcut, isOpenTaskUrlShortcut, primaryNavigationItems, shouldDelegateBacklogShortcut, shouldMoveReportToToday, shouldResetDateToToday } from "./viewShortcuts";
import { getEstimateHistoryCandidates, type EstimateHistoryCandidate } from "./estimateHistory";
import { getPrimaryNavigationCounts } from "./primaryNavigation";
import { getTaskProgressRatio, getTaskProgressState } from "./taskProgress";
import { EstimateHistoryProvider } from "./estimateHistoryContext";
import { TriggerActionField } from "./TriggerActionField";
import { ReminderField } from "./ReminderField";
import { TagSuggestionInput } from "./TagSuggestionInput";
import { TaskDialogTabBar } from "./TaskDialogTabBar";
import { getTaskDialogFocusForKey, type TaskDialogFocus, type TaskDialogTab } from "./taskDialogTabs";
import { getTaskLoadNavigationAction, shouldConfirmTaskLoadOnEnter } from "./taskLoadNavigation";
import { cloneTriggerAction, describeTriggerAction, getTriggerActionTypeLabel, normalizeTriggerAction, validateTriggerAction, type TriggerAction } from "./triggerAction";
import { normalizeTaskUrl, validateTaskUrl, validateTaskUrlForTrigger } from "./taskUrl";
import { reduceScreenLockEvent, type ScreenLockCandidate } from "./screenLock";
import { getReminderNotificationMessage, isReminderDue, normalizeReminder, validateReminder, type Reminder } from "./reminder";
import { parseJumpDate } from "./dateJump";
import { shouldOpenOnDoubleClick } from "./doubleClick";
import { getSearchTaskStatusInfo } from "./searchTaskInfo";
import { completeTaskExecution, resetTaskExecutionHistory } from "./taskExecution";

type Status = "未着手" | "作業中" | "中断" | "完了";
type Task = {
  id: number;
  taskNumber?: number;
  name: string;
  projectId: number;
  tags: string[];
  priorityId: number;
  estimate: number;
  note: string;
  comments?: TaskComment[];
  routineId?: number;
  routineScheduledDate?: string;
  taskSetItemId?: number;
  fixedStartTime?: string | null;
  url?: string;
  triggerAction?: TriggerAction;
  noScreenLockInterrupt?: boolean;
  reminder?: Reminder;
  isDeleted?: boolean;
  deletedAt?: string;
  deletedFrom?: "daily" | "backlog";
  deletedBacklogBucketId?: number;
};

type TaskExecution = {
  id: number;
  taskId: number;
  projectId?: number;
  workDate: string;
  startedAt: string | null;
  endedAt: string | null;
  status: Exclude<Status, "未着手">;
};

type TaskDeferral = {
  id: number;
  taskId: number;
  fromDate: string;
  toDate: string;
  deferredAt: string;
};

type TaskEntry = Task & {
  status: Status;
  start: string;
  end: string;
  isDeferred?: boolean;
  deferredToDate?: string;
  isBacklogMoved?: boolean;
  movedToBucketName?: string;
};

type DeferredTaskEntry = TaskEntry & {
  isDeferred: true;
  deferredToDate: string;
};

type BacklogMovedTaskEntry = TaskEntry & {
  isBacklogMoved: true;
  movedToBucketName: string;
};

type RoutineLoadOccurrence = RoutineOccurrence & { loaded: boolean };

const initialTasks: Task[] = [
  { id: 1, taskNumber: 1, name: "新しい画面のワイヤーフレームを作る", projectId: 1, tags: ["設計", "集中"], priorityId: 1, estimate: 60, note: "" },
  { id: 2, taskNumber: 2, name: "週次ミーティングの議事録をまとめる", projectId: 2, tags: ["定例"], priorityId: 2, estimate: 30, note: "" },
  { id: 3, taskNumber: 3, name: "SQLite のテーブル設計を見直す", projectId: 1, tags: ["設計", "調査"], priorityId: 1, estimate: 45, note: "" },
  { id: 4, taskNumber: 4, name: "メールを確認して返信する", projectId: 2, tags: ["ルーティン"], priorityId: 3, estimate: 20, note: "" },
  { id: 5, taskNumber: 5, name: "参考資料をフォルダーに整理する", projectId: 3, tags: ["整理"], priorityId: 3, estimate: 25, note: "" },
];

const initialTagSettings: SettingsEntry[] = Array.from(new Set([
  ...initialTasks.flatMap((task) => task.tags),
  ...initialRoutineTemplates.flatMap((routine) => routine.tags),
])).map((name, index) => ({ id: index + 1, name, isDeleted: false }));

const initialWorkplaceSettings: WorkplaceSettingsEntry[] = initialWorkplaces.map((name, index) => ({ id: index + 1, name, isDeleted: false, markerColor: null }));

const getProjectLabelForId = (projects: Project[], projectId: number) => {
  const project = projects.find((item) => item.id === projectId);
  return project ? `${project.name}${project.isEnded ? "（終了）" : ""}` : "不明なプロジェクト";
};

const today = new Date();
const localDate = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const timestampAt = (date: string, clock: string) => {
  const [hours, minutes] = clock.split(":").map(Number);
  const timestamp = new Date(`${date}T00:00:00`);
  timestamp.setHours(hours, minutes, 0, 0);
  return timestamp.toISOString();
};

const formatExecutionClock = (timestamp: string | null) => timestamp
  ? new Date(timestamp).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", hour12: false })
  : "";

const formatShortDate = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString("ja-JP", { month: "numeric", day: "numeric" });

const isWithinQuickStartWindow = (startedAt: string | null, nowMilliseconds: number) => {
  const startedAtMilliseconds = startedAt ? Date.parse(startedAt) : Number.NaN;
  const elapsedMilliseconds = nowMilliseconds - startedAtMilliseconds;
  return elapsedMilliseconds >= 0 && elapsedMilliseconds <= 2 * 60 * 1000;
};

const getTaskEntry = (task: Task, date: string, executions: TaskExecution[]): TaskEntry => {
  const dateExecutions = executions
    .filter((execution) => execution.taskId === task.id && execution.workDate === date)
    .sort((left, right) => (left.startedAt ?? left.endedAt ?? "").localeCompare(right.startedAt ?? right.endedAt ?? ""));
  const latestExecution = dateExecutions[dateExecutions.length - 1];
  const firstStartedAt = dateExecutions.find((execution) => execution.startedAt)?.startedAt ?? null;
  const lastEndedAt = latestExecution?.status === "作業中"
    ? null
    : [...dateExecutions].reverse().find((execution) => execution.endedAt)?.endedAt ?? null;

  return {
    ...task,
    status: latestExecution?.status ?? "未着手",
    start: formatExecutionClock(firstStartedAt),
    end: formatExecutionClock(lastEndedAt),
  };
};

const initialTaskExecutions: TaskExecution[] = [
  { id: 1, taskId: 1, projectId: 1, workDate: localDate(today), startedAt: timestampAt(localDate(today), "09:12"), endedAt: null, status: "作業中" },
  { id: 2, taskId: 4, projectId: 2, workDate: localDate(today), startedAt: timestampAt(localDate(today), "10:05"), endedAt: timestampAt(localDate(today), "10:20"), status: "中断" },
  { id: 3, taskId: 5, projectId: 3, workDate: localDate(today), startedAt: timestampAt(localDate(today), "08:40"), endedAt: timestampAt(localDate(today), "09:03"), status: "完了" },
];

const parseClockTime = (value: string) => {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return { hours, minutes };
};

const formatClockInput = (value: string) => {
  if (/^\d{4}$/.test(value)) {
    const formatted = `${value.slice(0, 2)}:${value.slice(2)}`;
    return parseClockTime(formatted) ? formatted : value;
  }
  return value.slice(0, 5);
};

const forecastTimeLabel = (date: Date, baseDate: Date) => {
  const dateIndex = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const baseDateIndex = Date.UTC(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate());
  const dayOffset = Math.round((dateIndex - baseDateIndex) / 86_400_000);
  const time = date.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", hour12: false });
  if (dayOffset === 0) return time;
  if (dayOffset === 1) return `翌日 ${time}`;
  return `${dayOffset}日後 ${time}`;
};

const formatDuration = (totalMinutes: number) => {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}分`;
  if (minutes === 0) return `${hours}時間`;
  return `${hours}時間${minutes}分`;
};

type ApplicationSession = {
  id: number;
  startedAt: string;
  endedAt: string | null;
};

type WebViewHost = {
  postMessage: (message: string) => void;
  addEventListener?: (type: "message", listener: (event: MessageEvent) => void) => void;
  removeEventListener?: (type: "message", listener: (event: MessageEvent) => void) => void;
};

const getWebViewHost = () => (window as Window & { chrome?: { webview?: WebViewHost } }).chrome?.webview;

const settingString = (settings: Record<string, unknown>, key: string, fallback: string) => {
  const value = settings[key];
  return typeof value === "string" ? value : fallback;
};

const settingInteger = (settings: Record<string, unknown>, key: string, fallback: number) => {
  const value = settings[key];
  return typeof value === "number" && Number.isInteger(value) ? value : fallback;
};

const postWarningState = (warningState: { idle: boolean; overrunTaskId: number | null; overrunTaskName: string }) => {
  getWebViewHost()?.postMessage(JSON.stringify({ type: "warning-state", ...warningState }));
};

const postScreenLockNotification = (message: string) => {
  getWebViewHost()?.postMessage(JSON.stringify({ type: "screen-lock-notification", message }));
};

const postNotification = (title: string, message: string) => {
  getWebViewHost()?.postMessage(JSON.stringify({ type: "show-notification", title, message }));
};

const postReminderNotification = (message: string) => {
  postNotification("リマインダー", message);
};

function App() {
  const [currentTime, setCurrentTime] = useState(() => new Date());
  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(initialTasks[0]?.id ?? null);
  const [selectedDate, setSelectedDate] = useState(localDate(today));
  const [taskEntities, setTaskEntities] = useState<Record<number, Task>>(() => Object.fromEntries(initialTasks.map((task) => [task.id, task])));
  const [taskNumberSequence, setTaskNumberSequence] = useState(initialTasks.length + 1);
  const [taskIdsByDate, setTaskIdsByDate] = useState<Record<string, number[]>>(() => ({ [localDate(today)]: initialTasks.map((task) => task.id) }));
  const [taskExecutions, setTaskExecutions] = useState<TaskExecution[]>(initialTaskExecutions);
  const [applicationSessions, setApplicationSessions] = useState<ApplicationSession[]>([]);
  const [taskDeferrals, setTaskDeferrals] = useState<TaskDeferral[]>([]);
  const [backlogBuckets, setBacklogBuckets] = useState<BacklogBucket[]>(() => ensureBacklogBuckets([]));
  const [taskBacklogMoves, setTaskBacklogMoves] = useState<TaskBacklogMove[]>([]);
  const [plannedEndTimes, setPlannedEndTimes] = useState<Record<string, string>>({});
  const [plannedEndTimeDraft, setPlannedEndTimeDraft] = useState<string>(appSettings.defaultPlannedEndTime);
  const [defaultPlannedEndTime, setDefaultPlannedEndTime] = useState<string>(appSettings.defaultPlannedEndTime);
  const [defaultTaskEstimateMinutes, setDefaultTaskEstimateMinutes] = useState<number>(appSettings.defaultTaskEstimateMinutes);
  const [theme, setTheme] = useState<AppTheme>(appSettings.defaultTheme);
  const [externalEditor, setExternalEditor] = useState<ExternalEditorSettings>(defaultExternalEditorSettings);
  const [priorityEntries, setPriorityEntries] = useState<PriorityEntry[]>(initialPriorityEntries);
  const [defaultPriorityId, setDefaultPriorityId] = useState(initialDefaultPriorityId);
  const [breakPeriods, setBreakPeriods] = useState<BreakPeriod[]>(initialBreakPeriods);
  const [query, setQuery] = useState("");
  const [hideCompleted, setHideCompleted] = useState(true);
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(null);
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [sidebarTags, setSidebarTags] = useState<string[]>([]);
  const [activeView, setActiveView] = useState("今日のタスク");
  const [workplaceSettings, setWorkplaceSettings] = useState<WorkplaceSettingsEntry[]>(initialWorkplaceSettings);
  const [defaultWorkplace, setDefaultWorkplace] = useState(initialDefaultWorkplace);
  const [tagSettings, setTagSettings] = useState<SettingsEntry[]>(initialTagSettings);
  const [databasePath, setDatabasePath] = useState(defaultDatabasePath);
  const [calendarYear, setCalendarYear] = useState(today.getFullYear());
  const [calendarSelectedDate, setCalendarSelectedDate] = useState(localDate(today));
  const [nonWorkingDates, setStoredNonWorkingDates] = useState<Set<string>>(new Set());
  const [workplaceByDate, setWorkplaceByDate] = useState<Record<string, string>>({});
  const [routines, setRoutines] = useState<RoutineTemplate[]>(initialRoutineTemplates);
  const [taskSets, setTaskSets] = useState<TaskSet[]>([]);
  const [projects, setProjects] = useState<Project[]>(initialProjects);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [taskEditContext, setTaskEditContext] = useState<"daily" | "backlog" | "search" | "trash">("daily");
  const [searchTaskDate, setSearchTaskDate] = useState<string | null>(null);
  const [selectedTrashTaskId, setSelectedTrashTaskId] = useState<number | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [backlogHelpRequest, setBacklogHelpRequest] = useState(0);
  const [isRoutineLoadOpen, setIsRoutineLoadOpen] = useState(false);
  const [isDateJumpOpen, setIsDateJumpOpen] = useState(false);
  const [commentDialogTaskId, setCommentDialogTaskId] = useState<number | null>(null);
  const [commentDialogRequestId, setCommentDialogRequestId] = useState(0);
  const [isTagManagerOpen, setIsTagManagerOpen] = useState(false);
  const [isProjectManagerOpen, setIsProjectManagerOpen] = useState(false);
  const [dialogFocus, setDialogFocus] = useState<TaskDialogFocus>("name");
  const [insertPosition, setInsertPosition] = useState<{ taskId: number | null; position: "before" | "after" } | null>(null);
  const [draggedTaskId, setDraggedTaskId] = useState<number | null>(null);
  const [taskDropIndicator, setTaskDropIndicator] = useState<{ taskId: number; position: DropPosition } | null>(null);
  const [triggerFlash, setTriggerFlash] = useState<{ taskId: number; nonce: number } | null>(null);
  const [isNotePaneOpen, setIsNotePaneOpen] = useState(false);
  const [notePaneDraft, setNotePaneDraft] = useState("");
  const notePaneDraftRef = useRef("");
  const notePaneTaskIdRef = useRef<number | null>(null);
  const notePaneCommittedRef = useRef("");
  const notePaneRef = useRef<HTMLElement>(null);
  const notePaneTextareaRef = useRef<HTMLTextAreaElement>(null);
  const remindedReminderKeysRef = useRef<Set<string>>(new Set());
  const searchInputRef = useRef<HTMLInputElement>(null);
  const firstFixedScheduleRunRef = useRef(true);
  const plannedEndTimeInputRef = useRef<HTMLInputElement>(null);
  const taskPanelRef = useRef<HTMLElement>(null);
  const selectedRowRef = useRef<HTMLTableRowElement>(null);
  const scrollModeRef = useRef<"page-top" | null>(null);
  const pendingShortcutRef = useRef<{ key: "g" | "d" | "z" | "t"; timeout: number; suppressDouble?: boolean } | null>(null);
  const lastHandledCommentDialogRequestRef = useRef(0);
  const persistenceAvailableRef = useRef(false);
  const taskEntitiesRef = useRef(taskEntities);
  const taskExecutionsRef = useRef(taskExecutions);
  const screenLockStateRef = useRef<{ candidate: ScreenLockCandidate | null; interrupted: ScreenLockCandidate | null }>({ candidate: null, interrupted: null });
  const [persistenceReady, setPersistenceReady] = useState(false);
  const [isPersistentApplication, setIsPersistentApplication] = useState(false);
  const [startupError, setStartupError] = useState("");
  const activeProjects = projects.filter((project) => !project.isEnded);
  const activePriorityEntries = [...priorityEntries].filter((priority) => !priority.isDeleted).sort((left, right) => left.sortOrder - right.sortOrder);
  const priorityById = new Map(priorityEntries.map((priority) => [priority.id, priority]));
  const getPriorityLabel = (priorityId: number) => {
    const priority = priorityById.get(priorityId);
    return priority ? `${priority.name}${priority.isDeleted ? "（削除済み）" : ""}` : "不明";
  };
  const getPriorityRankClass = (priorityId: number) => {
    const rank = activePriorityEntries.findIndex((priority) => priority.id === priorityId);
    return rank < 0 ? "priority-rank-deleted" : `priority-rank-${Math.min(rank, 2)}`;
  };
  const getPriorityRankIndicator = (priorityId: number) => {
    const rank = activePriorityEntries.findIndex((priority) => priority.id === priorityId);
    return rank === 0 ? "↑" : rank === activePriorityEntries.length - 1 ? "↓" : "–";
  };
  const activeWorkplaceSettings = workplaceSettings.filter((workplace) => !workplace.isDeleted).sort((left, right) => {
    if (left.name === defaultWorkplace) return -1;
    if (right.name === defaultWorkplace) return 1;
    return left.name.localeCompare(right.name, "ja");
  });
  const sortedWorkplaceSettings = [...activeWorkplaceSettings, ...workplaceSettings.filter((workplace) => workplace.isDeleted).sort((left, right) => left.name.localeCompare(right.name, "ja"))];
  const activeWorkplaces = activeWorkplaceSettings.map((workplace) => workplace.name);
  const deletedWorkplaceNames = workplaceSettings.filter((workplace) => workplace.isDeleted).map((workplace) => workplace.name);
  const workplaceMarkerColors = Object.fromEntries(workplaceSettings.map((workplace) => [workplace.name, workplace.markerColor ?? null]));
  const deletedTagNames = tagSettings.filter((tag) => tag.isDeleted).map((tag) => tag.name);
  const isDeletedTag = (tag: string) => deletedTagNames.includes(tag);
  const getTagLabel = (tag: string) => `${tag}${isDeletedTag(tag) ? "（削除済み）" : ""}`;
  const getProject = (projectId: number) => projects.find((project) => project.id === projectId);
  const getProjectLabel = (projectId: number) => getProjectLabelForId(projects, projectId);
  const isReadOnly = selectedDate < localDate(currentTime);
  const isFutureDate = selectedDate > localDate(currentTime);
  const isHideCompletedActive = shouldHideCompletedTasks(hideCompleted, selectedDate, localDate(currentTime));
  const isNonWorkingDate = nonWorkingDates.has(selectedDate);
  const canAddTasks = !isReadOnly && !isNonWorkingDate;
  const canLoadTaskTemplates = canAddTasks && !isFutureDate;
  const canChangeTaskStatus = !isReadOnly && !isFutureDate && !isNonWorkingDate;
  const setNonWorkingDates = (nextDates: Set<string>) => {
    const todayDate = localDate(new Date());
    const newlyMarkedToday = !nonWorkingDates.has(todayDate) && nextDates.has(todayDate);
    setStoredNonWorkingDates(nextDates);
    if (!newlyMarkedToday) return false;

    const now = new Date();
    const nowMilliseconds = now.getTime();
    const endedAt = now.toISOString();
    const hasActiveTaskToday = taskExecutions.some((execution) => execution.workDate === todayDate && execution.status === "作業中" && execution.endedAt === null);
    if (!hasActiveTaskToday) return false;

    setTaskExecutions((current) => current.flatMap((execution) => {
      if (execution.workDate !== todayDate || execution.status !== "作業中" || execution.endedAt !== null) return [execution];
      if (taskEntities[execution.taskId]?.fixedStartTime) return [{ ...execution, status: "中断" as const, endedAt }];
      if (isWithinQuickStartWindow(execution.startedAt, nowMilliseconds)) return [];
      return [{ ...execution, status: "中断" as const, endedAt }];
    }));
    return true;
  };
  const tasks = (taskIdsByDate[selectedDate] ?? [])
    .map((taskId) => taskEntities[taskId])
    .filter((task): task is Task => Boolean(task) && !task.isDeleted)
    .map((task) => getTaskEntry(task, selectedDate, taskExecutions));
  const assignedDateByTaskId = useMemo(() => {
    const dates: Record<number, string> = {};
    for (const [date, taskIds] of Object.entries(taskIdsByDate)) {
      for (const taskId of taskIds) {
        if (!(taskId in dates)) dates[taskId] = date;
      }
    }
    return dates;
  }, [taskIdsByDate]);
  const deferredTasks: DeferredTaskEntry[] = taskDeferrals
    .filter((deferral) => deferral.fromDate === selectedDate)
    .flatMap((deferral) => {
      const task = taskEntities[deferral.taskId];
      return task && !task.isDeleted ? [{ ...getTaskEntry(task, selectedDate, taskExecutions), isDeferred: true as const, deferredToDate: deferral.toDate }] : [];
    });
  const backlogMovedTasks: BacklogMovedTaskEntry[] = getBacklogMovesForDate(taskBacklogMoves, selectedDate)
    .flatMap((move) => {
      const task = taskEntities[move.taskId];
      return task && !task.isDeleted ? [{
        ...getTaskEntry(task, selectedDate, taskExecutions),
        isBacklogMoved: true as const,
        movedToBucketName: getBacklogBucketName(backlogBuckets, move.bucketId),
      }] : [];
    });
  const displayedTasks = isHideCompletedActive ? tasks.filter((task) => task.status !== "完了") : [...tasks, ...deferredTasks, ...backlogMovedTasks];
  const trashTasks = getDeletedTasksForTrash(taskEntities, currentTime, TRASH_RETENTION_DAYS);
  const resolvedSelectedTrashTaskId = selectedTrashTaskId !== null && trashTasks.some((task) => task.id === selectedTrashTaskId)
    ? selectedTrashTaskId
    : trashTasks[0]?.id ?? null;
  const savedPlannedEndTime = plannedEndTimes[selectedDate];
  const plannedEndTime = savedPlannedEndTime && parseClockTime(savedPlannedEndTime) ? savedPlannedEndTime : defaultPlannedEndTime;
  const parsedPlannedEndTime = parseClockTime(plannedEndTime) ?? parseClockTime(defaultPlannedEndTime)!;
  const plannedEndDateTime = new Date(currentTime);
  plannedEndDateTime.setHours(parsedPlannedEndTime.hours, parsedPlannedEndTime.minutes, 0, 0);
  const clockTimeUntilPlannedEnd = plannedEndDateTime.getTime() - currentTime.getTime();
  const timelineStart = applicationSessions
    .map((session) => session.startedAt)
    .filter((timestamp) => Number.isFinite(Date.parse(timestamp)) && localDate(new Date(timestamp)) === selectedDate)
    .map((timestamp) => new Date(timestamp))
    .sort((left, right) => left.getTime() - right.getTime())[0] ?? null;
  const isSelectedToday = selectedDate === localDate(currentTime);
  const timelineEnd = isSelectedToday
    ? new Date(Math.max(plannedEndDateTime.getTime(), currentTime.getTime()))
    : applicationSessions
      .flatMap((session) => {
        if (!session.endedAt) return [];
        const endedAt = new Date(session.endedAt);
        return Number.isFinite(endedAt.getTime()) && localDate(endedAt) === selectedDate ? [endedAt] : [];
      })
      .sort((left, right) => right.getTime() - left.getTime())[0] ?? null;
  const dailyTimeline = timelineStart && timelineEnd && timelineEnd.getTime() > timelineStart.getTime()
    ? { start: timelineStart, end: timelineEnd }
    : null;
  const timeUntilPlannedEnd = getWorkingTimeDifference(currentTime, plannedEndDateTime, breakPeriods);
  const timeDifferenceMinutes = Math.ceil(Math.abs(timeUntilPlannedEnd) / 60_000);
  const currentClockLabel = currentTime.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", hour12: false });
  const updatePlannedEndTime = (value: string) => {
    setPlannedEndTimeDraft(formatClockInput(value));
  };
  const commitPlannedEndTime = (value: string) => {
    const formatted = formatClockInput(value);
    if (parseClockTime(formatted)) {
      setPlannedEndTimes((current) => ({ ...current, [selectedDate]: formatted }));
      setPlannedEndTimeDraft(formatted);
      return;
    }
    setPlannedEndTimeDraft(plannedEndTime);
  };

  useEffect(() => {
    setPlannedEndTimeDraft(plannedEndTime);
  }, [selectedDate, plannedEndTime]);

  useEffect(() => {
    const timer = window.setInterval(() => setCurrentTime(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    taskEntitiesRef.current = taskEntities;
  }, [taskEntities]);

  useEffect(() => {
    taskExecutionsRef.current = taskExecutions;
  }, [taskExecutions]);

  useEffect(() => {
    const webview = getWebViewHost();
    if (!webview?.addEventListener) return;

    const handleWebViewMessage = (event: MessageEvent) => {
      if (isOpenCommentDialogMessage(event.data)) {
        setCommentDialogRequestId((current) => current + 1);
        return;
      }
      const data = event.data as { type?: unknown; phase?: unknown; at?: unknown } | null;
      if (!data || data.type !== "screen-lock" || typeof data.phase !== "string" || typeof data.at !== "string") return;
      const phase = data.phase;
      if (phase !== "locked" && phase !== "timeout" && phase !== "unlocked") return;
      const timestamp = Date.parse(data.at);
      if (!Number.isFinite(timestamp)) return;

      const transition = reduceScreenLockEvent(
        { executions: taskExecutionsRef.current, ...screenLockStateRef.current },
        { phase, at: data.at, localDate: localDate(new Date(timestamp)) },
        taskEntitiesRef.current,
      );
      screenLockStateRef.current = { candidate: transition.candidate, interrupted: transition.interrupted };
      if (transition.executions !== taskExecutionsRef.current) {
        taskExecutionsRef.current = transition.executions;
        setTaskExecutions(transition.executions);
      }
      if (transition.notification) postScreenLockNotification(transition.notification);
    };

    webview.addEventListener("message", handleWebViewMessage);
    webview.postMessage(JSON.stringify({ type: "app-ready" }));
    return () => webview.removeEventListener?.("message", handleWebViewMessage);
  }, []);

  useEffect(() => {
    if (!triggerFlash) return;
    const timer = window.setTimeout(() => {
      setTriggerFlash((current) => current && current.taskId === triggerFlash.taskId && current.nonce === triggerFlash.nonce ? null : current);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [triggerFlash]);

  useEffect(() => {
    if (!persistenceReady) return;
    const processFixedSchedule = () => {
      const now = new Date();
      const workDate = localDate(now);
      const todaysTasks = (taskIdsByDate[workDate] ?? [])
        .map((taskId) => taskEntities[taskId])
        .filter((task): task is Task => Boolean(task) && !task.isDeleted);
      if (!nonWorkingDates.has(workDate)) {
        setTaskExecutions((current) => applyFixedTaskSchedule(todaysTasks, current, now, workDate, firstFixedScheduleRunRef.current));
      }
      firstFixedScheduleRunRef.current = false;
    };
    processFixedSchedule();
    const timer = window.setInterval(processFixedSchedule, 1000);
    return () => window.clearInterval(timer);
  }, [persistenceReady, taskEntities, taskIdsByDate, nonWorkingDates]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const startup = await loadApplicationState();
        if (cancelled) return;
        persistenceAvailableRef.current = true;
        setIsPersistentApplication(true);
        setDatabasePath(startup.databasePath);
        setApplicationSessions(startup.applicationSessions ?? []);

        const savedSettings = startup.settings ?? {};
        if (startup.state) {
          const state = startup.state;
          const normalizedTaskNumbers = normalizeTaskNumbers((state.taskEntities ?? {}) as Record<number, Task>, state.taskNumberSequence);
          const loadedTaskEntities = Object.fromEntries(
            Object.entries(normalizedTaskNumbers.taskEntities).map(([id, task]) => [id, { ...task, comments: normalizeTaskComments(task.comments) }]),
          ) as Record<number, Task>;
          setTaskEntities(loadedTaskEntities);
          setTaskNumberSequence(normalizedTaskNumbers.taskNumberSequence);
          setTaskIdsByDate(state.taskIdsByDate ?? {});
          setTaskExecutions(((state.taskExecutions ?? []) as TaskExecution[]).map((execution) => ({
            ...execution,
            projectId: Number.isInteger(execution.projectId) ? execution.projectId : loadedTaskEntities[execution.taskId]?.projectId,
          })));
          setTaskDeferrals((state.taskDeferrals ?? []) as TaskDeferral[]);
          setBacklogBuckets(ensureBacklogBuckets(state.backlogBuckets));
          setTaskBacklogMoves(normalizeTaskBacklogMoves(state.taskBacklogMoves));
          setPlannedEndTimes(Object.fromEntries(Object.entries(state.plannedEndTimes ?? {}).filter(([, value]) => parseClockTime(value) !== null)));
          setDefaultPlannedEndTime(settingString(savedSettings, "defaultPlannedEndTime", state.defaultPlannedEndTime || appSettings.defaultPlannedEndTime));
          setDefaultTaskEstimateMinutes(settingInteger(savedSettings, "defaultTaskEstimateMinutes", state.defaultTaskEstimateMinutes || appSettings.defaultTaskEstimateMinutes));
          setTheme(isAppTheme(savedSettings.theme) ? savedSettings.theme : isAppTheme(state.theme) ? state.theme : appSettings.defaultTheme);
          setPriorityEntries((state.priorityEntries ?? initialPriorityEntries) as PriorityEntry[]);
          setDefaultPriorityId(settingInteger(savedSettings, "defaultPriorityId", state.defaultPriorityId ?? initialDefaultPriorityId));
          setBreakPeriods((state.breakPeriods ?? initialBreakPeriods) as BreakPeriod[]);
          setWorkplaceSettings(((state.workplaceSettings ?? initialWorkplaceSettings) as (SettingsEntry & { markerColor?: unknown })[]).map((workplace) => ({ ...workplace, markerColor: isWorkplaceMarkerColor(workplace.markerColor) ? workplace.markerColor : null })));
          setDefaultWorkplace(settingString(savedSettings, "defaultWorkplace", state.defaultWorkplace || initialDefaultWorkplace));
          setExternalEditor(normalizeExternalEditorSettings(
            savedSettings.externalEditorCommand ?? state.externalEditorCommand,
            savedSettings.externalEditorArguments ?? state.externalEditorArguments,
          ));
          setTagSettings((state.tagSettings ?? []) as SettingsEntry[]);
          setStoredNonWorkingDates(new Set(state.nonWorkingDates ?? []));
          setWorkplaceByDate(state.workplaceByDate ?? {});
          setRoutines((state.routines ?? []) as RoutineTemplate[]);
          setTaskSets((state.taskSets ?? []) as TaskSet[]);
          setProjects(((state.projects ?? [{ id: 1, name: "個人", description: "", isEnded: false, color: defaultProjectColor(1) }]) as (Omit<Project, "color"> & { color?: unknown })[]).map((project) => ({
            ...project,
            description: project.description ?? "",
            color: isProjectColor(project.color) ? project.color : defaultProjectColor(project.id),
          })));
          setSidebarTags(state.sidebarTags ?? []);
          setSelectedTaskId(null);
        } else {
          setTaskEntities({});
          setTaskNumberSequence(1);
          setTaskIdsByDate({});
          setTaskExecutions([]);
          setTaskDeferrals([]);
          setBacklogBuckets(ensureBacklogBuckets([]));
          setTaskBacklogMoves([]);
          setPlannedEndTimes({});
          setDefaultPlannedEndTime(settingString(savedSettings, "defaultPlannedEndTime", appSettings.defaultPlannedEndTime));
          setDefaultTaskEstimateMinutes(settingInteger(savedSettings, "defaultTaskEstimateMinutes", appSettings.defaultTaskEstimateMinutes));
          setTheme(isAppTheme(savedSettings.theme) ? savedSettings.theme : appSettings.defaultTheme);
          setPriorityEntries(initialPriorityEntries);
          setDefaultPriorityId(settingInteger(savedSettings, "defaultPriorityId", initialDefaultPriorityId));
          setBreakPeriods(initialBreakPeriods);
          setWorkplaceSettings(initialWorkplaceSettings);
          setDefaultWorkplace(settingString(savedSettings, "defaultWorkplace", initialDefaultWorkplace));
          setExternalEditor(normalizeExternalEditorSettings(savedSettings.externalEditorCommand, savedSettings.externalEditorArguments));
          setTagSettings([]);
          setStoredNonWorkingDates(new Set());
          setWorkplaceByDate({});
          setRoutines([]);
          setTaskSets([]);
          setProjects([{ id: 1, name: "個人", description: "", isEnded: false, color: defaultProjectColor(1) }]);
          setSidebarTags([]);
          setSelectedTaskId(null);
        }
      } catch (error) {
        if (!(error instanceof BackendUnavailableError)) {
          setStartupError(error instanceof Error ? error.message : "データベースを読み込めませんでした。");
        }
      } finally {
        if (!cancelled) setPersistenceReady(true);
      }
    };

    void load();
    return () => { cancelled = true; };
  }, []);

  const persistedState = useMemo<PersistedAppState>(() => ({
    taskEntities,
    taskNumberSequence,
    taskIdsByDate,
    taskExecutions,
    taskDeferrals,
    backlogBuckets,
    taskBacklogMoves,
    plannedEndTimes,
    defaultPlannedEndTime,
    defaultTaskEstimateMinutes,
    theme,
    priorityEntries,
    defaultPriorityId,
    breakPeriods,
    workplaceSettings,
    defaultWorkplace,
    tagSettings,
    nonWorkingDates: Array.from(nonWorkingDates),
    workplaceByDate,
    routines,
    taskSets,
    projects,
    sidebarTags,
    externalEditorCommand: externalEditor.command,
    externalEditorArguments: externalEditor.arguments,
  }), [taskEntities, taskNumberSequence, taskIdsByDate, taskExecutions, taskDeferrals, backlogBuckets, taskBacklogMoves, plannedEndTimes, defaultPlannedEndTime, defaultTaskEstimateMinutes, theme, priorityEntries, defaultPriorityId, breakPeriods, workplaceSettings, defaultWorkplace, tagSettings, nonWorkingDates, workplaceByDate, routines, taskSets, projects, sidebarTags, externalEditor]);

  const appSettingsPayload = useMemo<PersistedAppSettings>(() => ({
    defaultPlannedEndTime,
    defaultTaskEstimateMinutes,
    defaultWorkplace,
    defaultPriorityId,
    theme,
    externalEditorCommand: externalEditor.command,
    externalEditorArguments: externalEditor.arguments,
  }), [defaultPlannedEndTime, defaultTaskEstimateMinutes, defaultWorkplace, defaultPriorityId, theme, externalEditor]);

  useEffect(() => {
    if (!persistenceReady || !persistenceAvailableRef.current) return;
    void saveApplicationState(persistedState, appSettingsPayload).catch((error: unknown) => {
      console.error("データベースへ保存できませんでした。", error);
    });
  }, [persistenceReady, persistedState, appSettingsPayload]);

  const visibleTasks = useMemo(() => displayedTasks.filter((task) => {
    const matchesText = matchesLiteralQuery(`${task.name} ${getProjectLabel(task.projectId)} ${task.tags.join(" ")}`, query);
    const matchesProject = selectedProjectId === null || task.projectId === selectedProjectId;
    const matchesTag = selectedTag === null || task.tags.includes(selectedTag);
    return matchesText && matchesProject && matchesTag;
  }), [displayedTasks, query, selectedProjectId, selectedTag, projects]);
  const canReorderTaskList = !isReadOnly && query.trim().length === 0 && selectedProjectId === null && selectedTag === null;
  const reorderableTaskIds = new Set(tasks
    .filter((task) => !isHideCompletedActive || task.status !== "完了")
    .map((task) => task.id));

  const handleTaskDragStart = (event: ReactDragEvent<HTMLButtonElement>, taskId: number) => {
    if (!canReorderTaskList) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", String(taskId));
    setDraggedTaskId(taskId);
    setTaskDropIndicator(null);
  };

  const handleTaskDragOver = (event: ReactDragEvent<HTMLTableRowElement>, task: TaskEntry) => {
    if (!canReorderTaskList || draggedTaskId === null || draggedTaskId === task.id || task.isDeferred || task.isBacklogMoved) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const bounds = event.currentTarget.getBoundingClientRect();
    const position = event.clientY < bounds.top + bounds.height / 2 ? "before" : "after";
    setTaskDropIndicator((current) => current?.taskId === task.id && current.position === position
      ? current
      : { taskId: task.id, position });
  };

  const handleTaskDrop = (event: ReactDragEvent<HTMLTableRowElement>, task: TaskEntry) => {
    event.preventDefault();
    if (!canReorderTaskList || draggedTaskId === null || draggedTaskId === task.id || task.isDeferred || task.isBacklogMoved) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const position = event.clientY < bounds.top + bounds.height / 2 ? "before" : "after";
    setTaskIdsByDate((current) => {
      const currentIds = current[selectedDate] ?? [];
      const nextIds = isHideCompletedActive
        ? moveItemRelativeAmongVisible(currentIds, draggedTaskId, task.id, (id) => id, (id) => reorderableTaskIds.has(id), position)
        : moveItemRelative(currentIds, draggedTaskId, task.id, (id) => id, position);
      return nextIds === currentIds ? current : { ...current, [selectedDate]: nextIds };
    });
    setSelectedTaskId(draggedTaskId);
    setDraggedTaskId(null);
    setTaskDropIndicator(null);
  };

  const clearTaskDrag = () => {
    setDraggedTaskId(null);
    setTaskDropIndicator(null);
  };

  const selectedTask = visibleTasks.find((task) => task.id === selectedTaskId) ?? visibleTasks[0] ?? null;
  const notePaneTaskId = selectedTask?.id ?? null;

  const openCommentDialog = (taskId: number) => {
    if (isReadOnly) return;
    const task = taskEntitiesRef.current[taskId];
    if (!task || task.isDeleted) return;
    setCommentDialogTaskId(taskId);
  };

  const addTaskComment = (taskId: number, text: string, createdAt: string) => {
    setTaskEntities((current) => {
      const task = current[taskId];
      if (!task || task.isDeleted) return current;
      const comments = normalizeTaskComments(task.comments);
      const comment = createTaskComment(comments, text, createdAt);
      if (!comment) return current;
      return { ...current, [taskId]: { ...task, comments: [...comments, comment] } };
    });
  };

  const updateTaskCommentText = (taskId: number, commentId: number, text: string) => {
    setTaskEntities((current) => {
      const task = current[taskId];
      if (!task || task.isDeleted) return current;
      const comments = normalizeTaskComments(task.comments);
      return { ...current, [taskId]: { ...task, comments: updateTaskComment(comments, commentId, text) } };
    });
  };

  const removeTaskComment = (taskId: number, commentId: number) => {
    setTaskEntities((current) => {
      const task = current[taskId];
      if (!task || task.isDeleted) return current;
      const comments = normalizeTaskComments(task.comments);
      return { ...current, [taskId]: { ...task, comments: deleteTaskComment(comments, commentId) } };
    });
  };

  const updateTaskNote = (taskId: number, text: string) => {
    setTaskEntities((current) => {
      const task = current[taskId];
      if (!task || task.isDeleted) return current;
      return { ...current, [taskId]: { ...task, note: text } };
    });
  };

  const commitNotePaneDraft = (taskId: number, text: string) => {
    if (!shouldCommitNotePane(text, notePaneCommittedRef.current)) return;
    const task = taskEntitiesRef.current[taskId];
    if (!task || task.isDeleted) return;
    setTaskEntities((current) => current[taskId] ? { ...current, [taskId]: { ...current[taskId], note: text } } : current);
    notePaneCommittedRef.current = text;
  };

  const commitNotePane = () => {
    const taskId = notePaneTaskIdRef.current;
    if (taskId === null) return;
    commitNotePaneDraft(taskId, notePaneDraftRef.current);
  };

  const openNotePane = () => {
    if (!canShowNotePane(selectedTask)) return;
    const note = taskEntities[selectedTask.id]?.note ?? "";
    notePaneTaskIdRef.current = selectedTask.id;
    notePaneCommittedRef.current = note;
    notePaneDraftRef.current = note;
    setNotePaneDraft(note);
    setIsNotePaneOpen(true);
  };

  const closeNotePane = () => {
    commitNotePane();
    notePaneTaskIdRef.current = null;
    setIsNotePaneOpen(false);
    requestAnimationFrame(() => taskPanelRef.current?.focus());
  };

  const toggleNotePane = () => {
    if (isNotePaneOpen) closeNotePane();
    else openNotePane();
  };

  const changeNotePaneDraft = (text: string) => {
    notePaneDraftRef.current = text;
    setNotePaneDraft(text);
  };

  const applyExternalNotePaneText = (text: string) => {
    changeNotePaneDraft(text);
    const taskId = notePaneTaskIdRef.current;
    if (taskId !== null) commitNotePaneDraft(taskId, text);
  };

  useEffect(() => {
    if (!isNotePaneOpen) return;
    requestAnimationFrame(() => notePaneTextareaRef.current?.focus());
  }, [isNotePaneOpen]);

  useEffect(() => {
    if (!isNotePaneOpen) return;
    if (notePaneTaskId === null) {
      notePaneTaskIdRef.current = null;
      setIsNotePaneOpen(false);
      return;
    }
    if (notePaneTaskId === notePaneTaskIdRef.current) return;

    // 選択が変わったら、切替前の編集内容を確定してから新しいタスクのメモを読み込む。
    const previousTaskId = notePaneTaskIdRef.current;
    if (previousTaskId !== null) commitNotePaneDraft(previousTaskId, notePaneDraftRef.current);
    const note = taskEntities[notePaneTaskId]?.note ?? "";
    notePaneTaskIdRef.current = notePaneTaskId;
    notePaneCommittedRef.current = note;
    notePaneDraftRef.current = note;
    setNotePaneDraft(note);
  }, [isNotePaneOpen, notePaneTaskId, taskEntities]);

  useEffect(() => {
    if (!isNotePaneOpen || activeView === "今日のタスク") return;
    commitNotePane();
    notePaneTaskIdRef.current = null;
    setIsNotePaneOpen(false);
  }, [activeView, isNotePaneOpen]);

  const routineLoadOccurrences = useMemo(() => {
    const alreadyLoaded = new Set(Object.values(taskEntities)
      .filter((task) => task.routineId !== undefined && task.routineScheduledDate)
      .map((task) => `${task.routineId}:${task.routineScheduledDate}`));
    return getRoutineOccurrencesForDate(routines, selectedDate, nonWorkingDates, workplaceByDate, defaultWorkplace)
      .map((occurrence): RoutineLoadOccurrence => ({
        ...occurrence,
        loaded: alreadyLoaded.has(`${occurrence.routine.id}:${occurrence.scheduledDate}`),
      }));
  }, [defaultWorkplace, nonWorkingDates, routines, selectedDate, taskEntities, workplaceByDate]);

  const estimateHistoryCandidates = useMemo(() => {
    const sources = [
      ...routines.map((routine) => ({ type: "routine" as const, id: routine.id, estimateMinutes: routine.estimate })),
      ...taskSets.flatMap((taskSet) => taskSet.tasks.map((task) => ({ type: "taskSetItem" as const, id: task.id, estimateMinutes: task.estimate }))),
    ];
    return getEstimateHistoryCandidates(sources, Object.values(taskEntities), taskExecutions, breakPeriods);
  }, [breakPeriods, routines, taskEntities, taskExecutions, taskSets]);

  const applyEstimateHistoryUpdates = (updates: EstimateHistoryCandidate[]) => {
    const routineUpdates = new Map(updates.filter((candidate) => candidate.type === "routine" && candidate.candidateMinutes !== null).map((candidate) => [candidate.id, candidate.candidateMinutes!]));
    const taskSetItemUpdates = new Map(updates.filter((candidate) => candidate.type === "taskSetItem" && candidate.candidateMinutes !== null).map((candidate) => [candidate.id, candidate.candidateMinutes!]));
    if (routineUpdates.size > 0) {
      setRoutines((current) => current.map((routine) => {
        const estimate = routineUpdates.get(routine.id);
        return estimate === undefined ? routine : { ...routine, estimate };
      }));
    }
    if (taskSetItemUpdates.size > 0) {
      setTaskSets((current) => current.map((taskSet) => ({
        ...taskSet,
        tasks: taskSet.tasks.map((task) => {
          const estimate = taskSetItemUpdates.get(task.id);
          return estimate === undefined ? task : { ...task, estimate };
        }),
      })));
    }
  };

  const activeExecution = useMemo(() => taskExecutions
    .filter((execution) => execution.status === "作業中" && execution.endedAt === null)
    .sort((left, right) => (left.startedAt ?? "").localeCompare(right.startedAt ?? ""))
    .at(-1) ?? null, [taskExecutions]);
  const activeTask = activeExecution ? taskEntities[activeExecution.taskId] : null;
  useEffect(() => {
    if (commentDialogRequestId === 0 || !persistenceReady || lastHandledCommentDialogRequestRef.current === commentDialogRequestId) return;
    lastHandledCommentDialogRequestRef.current = commentDialogRequestId;
    const action = resolveAddCommentCommandAction(activeTask);
    if (action.type === "open") {
      setCommentDialogTaskId(action.taskId);
    } else {
      postNotification("mytasks", action.message);
    }
  }, [activeTask, commentDialogRequestId, persistenceReady]);
  const activeExecutionElapsedMinutes = (() => {
    if (!activeTask || activeTask.isDeleted || !activeExecution?.startedAt) return "—";
    const startedAtMilliseconds = Date.parse(activeExecution.startedAt);
    if (!Number.isFinite(startedAtMilliseconds)) return "—";
    const elapsedMinutes = Math.max(0, Math.floor((currentTime.getTime() - startedAtMilliseconds) / 60_000));
    return formatDuration(elapsedMinutes);
  })();
  const hasPendingTasksForToday = useMemo(() => {
    const todayDate = localDate(currentTime);
    return (taskIdsByDate[todayDate] ?? []).some((taskId) => {
      const task = taskEntities[taskId];
      return task && !task.isDeleted && getTaskEntry(task, todayDate, taskExecutions).status !== "完了";
    });
  }, [currentTime, taskEntities, taskExecutions, taskIdsByDate]);

  const reminderDueTaskIds = useMemo(() => {
    const todayDate = localDate(currentTime);
    if (nonWorkingDates.has(todayDate)) return new Set<number>();
    return new Set((taskIdsByDate[todayDate] ?? []).flatMap((taskId) => {
      const task = taskEntities[taskId];
      if (!task || task.isDeleted || !task.reminder) return [];
      const entry = getTaskEntry(task, todayDate, taskExecutions);
      return isReminderDue(task.reminder, entry.status, currentTime) ? [task.id] : [];
    }));
  }, [currentTime, nonWorkingDates, taskEntities, taskExecutions, taskIdsByDate]);

  useEffect(() => {
    if (!persistenceReady || !isPersistentApplication || reminderDueTaskIds.size === 0) return;
    const todayDate = localDate(currentTime);
    reminderDueTaskIds.forEach((taskId) => {
      const task = taskEntities[taskId];
      if (!task?.reminder) return;
      const key = `${todayDate}:${taskId}:${task.reminder.time}`;
      if (remindedReminderKeysRef.current.has(key)) return;
      remindedReminderKeysRef.current.add(key);
      postReminderNotification(getReminderNotificationMessage(task.reminder, task.name));
    });
  }, [currentTime, isPersistentApplication, persistenceReady, reminderDueTaskIds, taskEntities]);

  const { forecastTimes, forecastCompletionTime } = useMemo(() => {
    if (selectedDate !== localDate(currentTime)) return { forecastTimes: new Map<number, { start: string; end: string; exceedsPlannedEnd: boolean }>(), forecastCompletionTime: null as Date | null };
    const pendingTasks = tasks.filter((task) => task.status !== "完了");
    if (pendingTasks.length === 0) return { forecastTimes: new Map<number, { start: string; end: string; exceedsPlannedEnd: boolean }>(), forecastCompletionTime: null as Date | null };
    const plannedEnd = new Date(currentTime);
    plannedEnd.setHours(parsedPlannedEndTime.hours, parsedPlannedEndTime.minutes, 0, 0);
    const rawForecasts = getTaskForecasts(pendingTasks, currentTime, plannedEnd, breakPeriods, taskExecutions);
    const forecasts = new Map([...rawForecasts].map(([taskId, forecast]) => [taskId, {
      start: forecastTimeLabel(forecast.start, currentTime),
      end: forecastTimeLabel(forecast.end, currentTime),
      exceedsPlannedEnd: forecast.exceedsPlannedEnd,
    }]));
    const forecastCompletionTime = [...rawForecasts.values()].reduce<Date | null>((latest, forecast) => !latest || forecast.end.getTime() > latest.getTime() ? forecast.end : latest, null);
    return { forecastTimes: forecasts, forecastCompletionTime };
  }, [tasks, currentTime, selectedDate, parsedPlannedEndTime.hours, parsedPlannedEndTime.minutes, breakPeriods, taskExecutions]);

  const overEstimateTaskIds = useMemo(() => new Set(Object.values(taskEntities)
    .filter((task) => getTaskWorkedMilliseconds(task.id, taskExecutions, currentTime, breakPeriods) >= Math.max(1, task.estimate) * 60_000)
    .map((task) => task.id)), [taskEntities, taskExecutions, currentTime, breakPeriods]);

  const activeTaskProgress = useMemo(() => {
    if (!activeTask || activeTask.isDeleted) return null;
    const workedMilliseconds = getTaskWorkedMilliseconds(activeTask.id, taskExecutions, currentTime, breakPeriods);
    return {
      accumulatedMinutes: Math.floor(workedMilliseconds / 60_000),
      estimateMinutes: activeTask.estimate,
      ratio: getTaskProgressRatio(activeTask.estimate, workedMilliseconds),
      state: getTaskProgressState(activeTask.estimate, workedMilliseconds),
    };
  }, [activeTask, breakPeriods, currentTime, taskExecutions]);

  const executionStatusIndicator = useMemo(() => {
    if (!activeTask || !activeTaskProgress) {
      return { state: "idle" as const, label: "作業中のタスクなし" };
    }
    const labels = { over: "見積超過", near: "見積残り少", safe: "余裕あり" } as const;
    return { state: activeTaskProgress.state, label: `作業中・${labels[activeTaskProgress.state]}：${activeTask.name}` };
  }, [activeTask, activeTaskProgress]);

  const activeTaskProgressPercent = activeTaskProgress ? Math.round(activeTaskProgress.ratio * 100) : 0;
  const activeTaskProgressGaugeWidth = activeTaskProgress ? Math.min(100, Math.max(0, activeTaskProgress.ratio * 100)) : 0;

  const warningState = useMemo(() => ({
    idle: persistenceReady && hasPendingTasksForToday && (!activeTask || activeTask.isDeleted === true),
    overrunTaskId: persistenceReady && executionStatusIndicator.state === "over" && activeTask && !activeTask.isDeleted
      ? activeTask.id
      : null,
    overrunTaskName: activeTask && !activeTask.isDeleted ? activeTask.name : "",
  }), [activeTask, executionStatusIndicator.state, hasPendingTasksForToday, persistenceReady]);

  useEffect(() => {
    if (!persistenceReady || !isPersistentApplication) return;
    postWarningState(warningState);
  }, [isPersistentApplication, persistenceReady, warningState]);

  useEffect(() => {
    if (selectedTask && selectedTask.id !== selectedTaskId) setSelectedTaskId(selectedTask.id);
    if (!selectedTask && selectedTaskId !== null) setSelectedTaskId(null);
  }, [selectedTask, selectedTaskId]);

  useLayoutEffect(() => {
    if (persistenceReady && activeView === "今日のタスク") taskPanelRef.current?.focus();
  }, [persistenceReady]);

  useLayoutEffect(() => {
    if (scrollModeRef.current === "page-top") {
      scrollModeRef.current = null;
      window.scrollTo({ top: 0, behavior: "auto" });
      return;
    }
    selectedRowRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selectedTaskId]);

  useEffect(() => () => {
    if (pendingShortcutRef.current) window.clearTimeout(pendingShortcutRef.current.timeout);
  }, []);

  const completedCount = tasks.filter((task) => task.status === "完了").length;
  const totalTaskCount = tasks.length + deferredTasks.length + backlogMovedTasks.length;
  const taskEstimateTotal = tasks.filter((task) => task.status !== "完了").reduce((total, task) => total + task.estimate, 0);
  const totalEstimate = selectedDate === localDate(currentTime) && forecastCompletionTime
    ? Math.ceil((forecastCompletionTime.getTime() - currentTime.getTime()) / 60_000)
    : taskEstimateTotal;
  const hasOnlyHiddenTasks = isHideCompletedActive && visibleTasks.length === 0 && totalTaskCount > 0 && tasks.every((task) => task.status === "完了");
  const dateLabel = new Date(`${selectedDate}T00:00:00`).toLocaleDateString("ja-JP", {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "short",
  });

  const changeDate = (days: number) => {
    const next = new Date(`${selectedDate}T00:00:00`);
    next.setDate(next.getDate() + days);
    setSelectedDate(localDate(next));
  };

  const updateStatus = (task: TaskEntry) => {
    if (!canChangeTaskStatus) return;
    if (task.status === "未着手" || task.status === "中断") startTask(task);
    else if (task.status === "作業中") pauseTask(task);
  };

  const startTask = (task: TaskEntry) => {
    if (!canChangeTaskStatus || task.isDeferred || task.status === "完了" || task.status === "作業中" || (activeTask?.fixedStartTime && activeTask.id !== task.id)) return;
    if (task.triggerAction && persistenceAvailableRef.current) {
      const validationError = validateTriggerAction(task.triggerAction) ?? validateTaskUrlForTrigger(task.triggerAction.type, task.url);
      if (validationError) {
        window.alert(validationError);
      } else {
        setTriggerFlash((current) => ({ taskId: task.id, nonce: (current?.nonce ?? 0) + 1 }));
        void saveApplicationState(persistedState, appSettingsPayload)
          .then(() => triggerTask(task.id))
          .catch((error: unknown) => {
            const message = error instanceof Error ? error.message : String(error);
            window.alert(`トリガーアクションの実行に失敗しました。${message}`);
          });
      }
    }
    const now = new Date().toISOString();
    const nowMilliseconds = Date.parse(now);
    setTaskExecutions((current) => {
      const transitionedExecutions = current.flatMap((execution) => {
        if (execution.status !== "作業中" || execution.endedAt !== null) return [execution];

        if (isWithinQuickStartWindow(execution.startedAt, nowMilliseconds)) return [];

        return [{ ...execution, status: "中断" as const, endedAt: now }];
      });
      const nextId = current.reduce((maximum, execution) => Math.max(maximum, execution.id), 0) + 1;
      return [...transitionedExecutions, {
        id: nextId,
        taskId: task.id,
        projectId: task.projectId,
        workDate: selectedDate,
        startedAt: now,
        endedAt: null,
        status: "作業中",
      }];
    });
  };

  const pauseTask = (task: TaskEntry) => {
    if (!canChangeTaskStatus || task.isDeferred || task.status !== "作業中") return;
    const now = new Date().toISOString();
    const nowMilliseconds = Date.parse(now);
    setTaskExecutions((current) => current.flatMap((execution) => {
      if (execution.taskId !== task.id || execution.status !== "作業中" || execution.endedAt !== null) return [execution];
      if (isWithinQuickStartWindow(execution.startedAt, nowMilliseconds)) return [];
      return [{ ...execution, status: "中断", endedAt: now }];
    }));
  };

  const finishTask = (task: TaskEntry) => {
    if (!canChangeTaskStatus || task.isDeferred || (activeTask?.fixedStartTime && activeTask.id !== task.id)) return;
    const now = new Date().toISOString();
    setTaskExecutions((current) => completeTaskExecution(current, task, selectedDate, now));
  };

  const registerTags = (names: string[]) => {
    setTagSettings((current) => {
      let nextId = current.reduce((maximum, tag) => Math.max(maximum, tag.id), 0);
      const next = [...current];
      names.forEach((name) => {
        if (!next.some((tag) => tag.name.toLocaleLowerCase("ja") === name.toLocaleLowerCase("ja"))) {
          nextId += 1;
          next.push({ id: nextId, name, isDeleted: false });
        }
      });
      return next;
    });
  };

  const saveTask = (task: Task) => {
    if (isCreating && isNonWorkingDate) return;
    let taskToSave = task;
    if (taskToSave.fixedStartTime) {
      const fixedTimeError = getFixedTimeValidationError(taskToSave);
      if (fixedTimeError) {
        window.alert(fixedTimeError);
        return;
      }
      const todayDate = localDate(new Date());
      const isAddingFixedTime = isCreating || !taskEntities[task.id]?.fixedStartTime;
      if (selectedDate === todayDate && isAddingFixedTime) {
        const normalized = normalizeFixedStartTimeForToday(taskToSave.fixedStartTime, new Date());
        if (!normalized.time) {
          window.alert("現在時刻から当日中に設定できる開始時刻がありません。別の日付を選択してください。");
          return;
        }
        taskToSave = { ...taskToSave, fixedStartTime: normalized.time };
        if (normalized.adjusted) window.alert(`開始時刻が過去のため、${normalized.time}に変更しました。`);
      }
      const assignedTasks = (taskIdsByDate[selectedDate] ?? [])
        .filter((taskId) => taskId !== task.id)
        .map((taskId) => taskEntities[taskId])
        .filter((existing): existing is Task => Boolean(existing) && !existing.isDeleted);
      const conflict = findFixedTimeConflict([...assignedTasks, taskToSave]);
      if (conflict) {
        window.alert(`${conflict.first.name}と${conflict.second.name}の固定時間が重なっています。`);
        return;
      }
    }
    const reminderValidationError = validateReminder(taskToSave.reminder, selectedDate, new Date());
    if (reminderValidationError) {
      window.alert(reminderValidationError);
      return;
    }
    taskToSave = { ...taskToSave, url: normalizeTaskUrl(taskToSave.url), reminder: normalizeReminder(taskToSave.reminder) };
    if (taskToSave.comments === undefined && taskEntitiesRef.current[taskToSave.id]?.comments !== undefined) {
      taskToSave = { ...taskToSave, comments: taskEntitiesRef.current[taskToSave.id].comments };
    }
    if (isCreating && taskToSave.taskNumber === undefined) {
      const allocation = allocateTaskNumbers(taskNumberSequence, 1);
      taskToSave = { ...taskToSave, taskNumber: allocation.numbers[0] };
      setTaskNumberSequence(allocation.nextSequence);
    }
    setTaskEntities((current) => ({ ...current, [taskToSave.id]: taskToSave }));
    if (notePaneTaskIdRef.current === taskToSave.id) {
      notePaneCommittedRef.current = taskToSave.note;
      notePaneDraftRef.current = taskToSave.note;
      setNotePaneDraft(taskToSave.note);
    }
    registerTags(taskToSave.tags);
    if (isCreating) {
      setTaskIdsByDate((current) => {
        const currentIds = current[selectedDate] ?? [];
        if (currentIds.includes(taskToSave.id)) return current;
        if (!insertPosition || insertPosition.taskId === null) return { ...current, [selectedDate]: [...currentIds, taskToSave.id] };
        const anchorIndex = currentIds.indexOf(insertPosition.taskId);
        if (anchorIndex < 0) return { ...current, [selectedDate]: [...currentIds, taskToSave.id] };
        const insertIndex = anchorIndex + (insertPosition.position === "after" ? 1 : 0);
        return { ...current, [selectedDate]: [...currentIds.slice(0, insertIndex), taskToSave.id, ...currentIds.slice(insertIndex)] };
      });
    }
    setSelectedTaskId(taskToSave.id);
    setEditingTask(null);
    setTaskEditContext("daily");
    setIsCreating(false);
    setInsertPosition(null);
  };

  const saveBacklogTask = (task: Task) => {
    const existingComments = taskEntitiesRef.current[task.id]?.comments;
    const taskToSave = { ...task, fixedStartTime: null, url: normalizeTaskUrl(task.url), reminder: undefined, comments: task.comments ?? existingComments };
    setTaskEntities((current) => ({ ...current, [taskToSave.id]: taskToSave }));
    if (notePaneTaskIdRef.current === taskToSave.id) {
      notePaneCommittedRef.current = taskToSave.note;
      notePaneDraftRef.current = taskToSave.note;
      setNotePaneDraft(taskToSave.note);
    }
    registerTags(taskToSave.tags);
    setEditingTask(null);
    setTaskEditContext("daily");
    setIsCreating(false);
    setInsertPosition(null);
  };

  const openTaskUrlForTask = (task: Task): boolean => {
    const taskUrl = normalizeTaskUrl(task.url);
    if (!taskUrl) return false;
    if (persistenceAvailableRef.current) {
      void saveApplicationState(persistedState, appSettingsPayload)
        .then(() => openTaskUrl(task.id))
        .catch((error: unknown) => {
          const message = error instanceof Error ? error.message : String(error);
          window.alert(`URLを開けませんでした。${message}`);
        });
    } else {
      window.open(taskUrl, "_blank", "noopener,noreferrer");
    }
    return true;
  };

  const removeTaskEntity = (taskId: number, source: "daily" | "backlog") => {
    if (notePaneTaskIdRef.current === taskId) {
      notePaneTaskIdRef.current = null;
      setIsNotePaneOpen(false);
    }
    const deletedAt = new Date().toISOString();
    const deletedBacklogBucketId = source === "backlog"
      ? backlogBuckets.find((bucket) => !bucket.isDeleted && bucket.taskIds.includes(taskId))?.id
      : undefined;
    setTaskEntities((current) => {
      const task = current[taskId];
      if (!task || task.isDeleted) return current;
      return {
        ...current,
        [taskId]: {
          ...task,
          isDeleted: true,
          deletedAt,
          deletedFrom: source,
          deletedBacklogBucketId,
        },
      };
    });
    setBacklogBuckets((current) => removeTaskFromBacklogBuckets(current, taskId));
    setTaskBacklogMoves((current) => current.filter((move) => move.taskId !== taskId));
  };

  const deleteTask = (task: Task) => {
    if (isReadOnly) return;
    if (selectedTask?.id === task.id) {
      setSelectedTaskId(getNextTaskIdAfterDelete(visibleTasks.filter((visibleTask) => !visibleTask.isBacklogMoved).map((visibleTask) => visibleTask.id), task.id));
    }
    removeTaskEntity(task.id, "daily");
  };

  const deleteBacklogTask = (task: Task) => {
    removeTaskEntity(task.id, "backlog");
  };

  const restoreTrashTask = (taskId: number) => {
    const task = taskEntitiesRef.current[taskId];
    if (!task || !task.isDeleted) return;
    if (!isWithinTrashRetention(task.deletedAt, currentTime, TRASH_RETENTION_DAYS)) return;

    setTaskEntities((current) => {
      const currentTask = current[taskId];
      if (!currentTask) return current;
      return { ...current, [taskId]: restoreDeletedTask(currentTask) };
    });
    if (task.deletedFrom === "backlog") {
      setBacklogBuckets((current) => {
        const normalizedBuckets = ensureBacklogBuckets(current);
        const targetBucketId = getRestoreBucketId(normalizedBuckets, task);
        if (targetBucketId === null) return normalizedBuckets;
        return moveTaskToBacklogBucket(normalizedBuckets, taskId, targetBucketId);
      });
    }
  };

  const resetTaskExecutionHistoryForTask = (taskId: number) => {
    setTaskExecutions((current) => resetTaskExecutionHistory(current, taskId));
  };

  const moveTaskToBacklog = (task: TaskEntry) => {
    if (task.isDeferred || task.isBacklogMoved) return;
    if (task.fixedStartTime) {
      window.alert("固定開始時刻のあるタスクはバックログへ移動できません。");
      return;
    }
    if (task.status === "作業中" || task.status === "完了") return;

    const normalizedBuckets = ensureBacklogBuckets(backlogBuckets);
    const inbox = getDefaultBacklogBucket(normalizedBuckets);
    if (!inbox) return;
    const sourceDate = selectedDate;
    if (!(taskIdsByDate[sourceDate] ?? []).includes(task.id)) return;

    if (selectedTask?.id === task.id) {
      setSelectedTaskId(getNextTaskIdAfterDelete(visibleTasks.filter((visibleTask) => !visibleTask.isBacklogMoved).map((visibleTask) => visibleTask.id), task.id));
    }
    setBacklogBuckets((current) => moveTaskToBacklogBucket(ensureBacklogBuckets(current), task.id, inbox.id));
    setTaskEntities((current) => current[task.id] ? { ...current, [task.id]: { ...current[task.id], reminder: undefined } } : current);
    setTaskIdsByDate((current) => ({
      ...current,
      [sourceDate]: (current[sourceDate] ?? []).filter((taskId) => taskId !== task.id),
    }));
    setTaskBacklogMoves((current) => {
      if (current.some((move) => move.taskId === task.id && move.fromDate === sourceDate)) return current;
      const nextId = current.reduce((maximum, move) => Math.max(maximum, move.id), 0) + 1;
      return [...current, {
        id: nextId,
        taskId: task.id,
        fromDate: sourceDate,
        bucketId: inbox.id,
        movedAt: new Date().toISOString(),
      }];
    });
  };

  const returnBacklogTaskToToday = (taskId: number) => {
    const task = taskEntities[taskId];
    if (!task || task.isDeleted) return;
    const todayDate = localDate(currentTime);
    if (nonWorkingDates.has(todayDate)) {
      window.alert("今日は非稼働日のため、バックログからタスクを戻せません。");
      return;
    }

    let taskToReturn = task;
    if (task.fixedStartTime) {
      const normalized = normalizeFixedStartTimeForToday(task.fixedStartTime, new Date());
      if (!normalized.time) {
        window.alert("現在時刻から当日中に設定できる開始時刻がありません。");
        return;
      }
      taskToReturn = { ...task, fixedStartTime: normalized.time };
      const assignedTasks = (taskIdsByDate[todayDate] ?? [])
        .filter((id) => id !== task.id)
        .map((id) => taskEntities[id])
        .filter((existing): existing is Task => Boolean(existing) && !existing.isDeleted);
      const conflict = findFixedTimeConflict([...assignedTasks, taskToReturn]);
      if (conflict) {
        window.alert(`${conflict.first.name}と${conflict.second.name}の固定時間が重なっているため、今日へ戻せません。`);
        return;
      }
      if (normalized.adjusted) {
        window.alert(`開始時刻が過去のため、${normalized.time}に変更しました。`);
      }
      setTaskEntities((current) => ({ ...current, [task.id]: taskToReturn }));
    }

    setTaskIdsByDate((current) => {
      const withoutTask = Object.fromEntries(Object.entries(current).map(([date, ids]) => [
        date,
        ids.filter((id) => id !== taskId),
      ]));
      return {
        ...withoutTask,
        [todayDate]: [...(withoutTask[todayDate] ?? []), taskId],
      };
    });
    setBacklogBuckets((current) => removeTaskFromBacklogBuckets(current, taskId));
    setTaskBacklogMoves((current) => removeBacklogMoveNoticesForTask(current, taskId, todayDate));
  };

  const deferTaskToTomorrow = (task: TaskEntry) => {
    const todayDate = localDate(currentTime);
    if (task.fixedStartTime || task.isDeferred || activeView !== "今日のタスク" || selectedDate !== todayDate || (task.status !== "未着手" && task.status !== "中断")) return;

    const deferredDate = new Date(`${todayDate}T00:00:00`);
    do {
      deferredDate.setDate(deferredDate.getDate() + 1);
    } while (nonWorkingDates.has(localDate(deferredDate)));
    const tomorrowDate = localDate(deferredDate);

    setTaskIdsByDate((current) => {
      const todayTaskIds = current[todayDate] ?? [];
      if (!todayTaskIds.includes(task.id)) return current;

      return {
        ...current,
        [todayDate]: todayTaskIds.filter((taskId) => taskId !== task.id),
        [tomorrowDate]: [...(current[tomorrowDate] ?? []), task.id],
      };
    });
    setTaskDeferrals((current) => {
      if (current.some((deferral) => deferral.taskId === task.id && deferral.fromDate === todayDate)) return current;
      const nextId = current.reduce((maximum, deferral) => Math.max(maximum, deferral.id), 0) + 1;
      return [...current, { id: nextId, taskId: task.id, fromDate: todayDate, toDate: tomorrowDate, deferredAt: new Date().toISOString() }];
    });
  };

  const movePastTaskToToday = (task: TaskEntry) => {
    const todayDate = localDate(currentTime);
    const fromDate = selectedDate;
    if (task.fixedStartTime || task.isDeferred || activeView !== "今日のタスク" || fromDate >= todayDate || task.status === "完了") return;

    const savedEndTime = plannedEndTimes[fromDate];
    const endTime = savedEndTime && parseClockTime(savedEndTime) ? savedEndTime : defaultPlannedEndTime;
    const plannedEndAt = timestampAt(fromDate, endTime);
    const plannedEndMilliseconds = Date.parse(plannedEndAt);

    setTaskIdsByDate((current) => {
      const sourceTaskIds = current[fromDate] ?? [];
      if (!sourceTaskIds.includes(task.id)) return current;

      const todayTaskIds = current[todayDate] ?? [];
      return {
        ...current,
        [fromDate]: sourceTaskIds.filter((taskId) => taskId !== task.id),
        [todayDate]: todayTaskIds.includes(task.id) ? todayTaskIds : [...todayTaskIds, task.id],
      };
    });

    setTaskDeferrals((current) => {
      if (current.some((deferral) => deferral.taskId === task.id && deferral.fromDate === fromDate && deferral.toDate === todayDate)) return current;
      const nextId = current.reduce((maximum, deferral) => Math.max(maximum, deferral.id), 0) + 1;
      return [...current, { id: nextId, taskId: task.id, fromDate, toDate: todayDate, deferredAt: new Date().toISOString() }];
    });

    if (task.status === "作業中") {
      setTaskExecutions((current) => current.map((execution) => {
        if (execution.taskId !== task.id || execution.workDate !== fromDate || execution.status !== "作業中" || execution.endedAt !== null) return execution;
        const startedAtMilliseconds = execution.startedAt ? Date.parse(execution.startedAt) : Number.NEGATIVE_INFINITY;
        const endedAt = startedAtMilliseconds > plannedEndMilliseconds ? execution.startedAt! : plannedEndAt;
        return { ...execution, status: "中断", endedAt };
      }));
    }
  };

  const openRoutineLoad = () => {
    if (!canLoadTaskTemplates) return;
    setIsRoutineLoadOpen(true);
  };

  const confirmRoutineLoad = () => {
    if (!canLoadTaskTemplates) return;
    const largestExistingTaskId = Object.keys(taskEntities).reduce((maximum, id) => Math.max(maximum, Number(id)), 0);
    const nextTaskId = Math.max(Date.now() * 100, largestExistingTaskId) + 1;
    const newTasks = routineLoadOccurrences.filter((occurrence) => !occurrence.loaded).map(({ routine, scheduledDate }, index): Task => ({
      id: nextTaskId + index,
      name: routine.name,
      projectId: routine.projectId,
      tags: [...routine.tags],
      priorityId: routine.priorityId,
      estimate: routine.estimate,
      note: routine.note,
      fixedStartTime: routine.fixedStartTime ?? null,
      url: normalizeTaskUrl(routine.url),
      triggerAction: cloneTriggerAction(routine.triggerAction),
      noScreenLockInterrupt: routine.noScreenLockInterrupt ?? false,
      routineId: routine.id,
      routineScheduledDate: scheduledDate,
    }));
    const currentKeys = new Set(Object.values(taskEntities)
      .filter((task) => task.routineId !== undefined && task.routineScheduledDate)
      .map((task) => `${task.routineId}:${task.routineScheduledDate}`));
    const tasksToAdd = newTasks.filter((task) => !currentKeys.has(`${task.routineId}:${task.routineScheduledDate}`));
    const normalizedTasks = normalizeTasksToLoad(tasksToAdd);
    if (normalizedTasks.error) {
      window.alert(normalizedTasks.error);
      return;
    }
    const fixedConflict = getLoadConflict(normalizedTasks.tasks);
    if (fixedConflict) {
      window.alert(`${fixedConflict.first.name}と${fixedConflict.second.name}の固定時間が重なっているため、ルーチンをロードできません。`);
      return;
    }
    if (normalizedTasks.adjusted.length > 0) window.alert(`過去の固定開始時刻を現在以降に変更しました: ${normalizedTasks.adjusted.join("、")}`);
    if (tasksToAdd.length > 0 && normalizedTasks.tasks.length > 0) {
      const allocation = allocateTaskNumbers(taskNumberSequence, normalizedTasks.tasks.length);
      const tasksWithNumbers = normalizedTasks.tasks.map((task, index) => ({ ...task, taskNumber: allocation.numbers[index] }));
      setTaskNumberSequence(allocation.nextSequence);
      setTaskEntities((current) => ({ ...current, ...Object.fromEntries(tasksWithNumbers.map((task) => [task.id, task])) }));
      setTaskIdsByDate((current) => {
        const currentIds = current[selectedDate] ?? [];
        const nextIds = insertItemsBefore(currentIds, tasksWithNumbers.map((task) => task.id), selectedTask?.id ?? null, (id) => id);
        return { ...current, [selectedDate]: nextIds };
      });
      setSelectedTaskId(tasksWithNumbers[0].id);
    }
    setQuery("");
    setSelectedProjectId(null);
    setIsRoutineLoadOpen(false);
  };

  const confirmTaskSetLoad = (taskSetId: number, selectedTaskIds: number[]) => {
    if (!canLoadTaskTemplates) return;
    const taskSet = taskSets.find((item) => item.id === taskSetId);
    if (!taskSet) return;
    const selectedItems = taskSet.tasks.filter((item) => selectedTaskIds.includes(item.id));
    if (selectedItems.length === 0) return;
    const largestExistingTaskId = Object.keys(taskEntities).reduce((maximum, id) => Math.max(maximum, Number(id)), 0);
    const nextTaskId = Math.max(Date.now() * 100, largestExistingTaskId) + 1;
    const tasksToAdd: Task[] = selectedItems.map((item, index) => ({
      id: nextTaskId + index,
      name: item.name,
      projectId: item.projectId,
      tags: [...item.tags],
      priorityId: item.priorityId,
      estimate: item.estimate,
      note: item.note,
      fixedStartTime: item.fixedStartTime ?? null,
      url: normalizeTaskUrl(item.url),
      triggerAction: cloneTriggerAction(item.triggerAction),
      noScreenLockInterrupt: item.noScreenLockInterrupt ?? false,
      taskSetItemId: item.id,
    }));
    const normalizedTasks = normalizeTasksToLoad(tasksToAdd);
    if (normalizedTasks.error) {
      window.alert(normalizedTasks.error);
      return;
    }
    const fixedConflict = getLoadConflict(normalizedTasks.tasks);
    if (fixedConflict) {
      window.alert(`${fixedConflict.first.name}と${fixedConflict.second.name}の固定時間が重なっているため、タスクセットをロードできません。`);
      return;
    }
    if (normalizedTasks.adjusted.length > 0) window.alert(`過去の固定開始時刻を現在以降に変更しました: ${normalizedTasks.adjusted.join("、")}`);
    const allocation = allocateTaskNumbers(taskNumberSequence, normalizedTasks.tasks.length);
    const tasksWithNumbers = normalizedTasks.tasks.map((task, index) => ({ ...task, taskNumber: allocation.numbers[index] }));
    setTaskNumberSequence(allocation.nextSequence);
    setTaskEntities((current) => ({ ...current, ...Object.fromEntries(tasksWithNumbers.map((task) => [task.id, task])) }));
    setTaskIdsByDate((current) => {
      const currentIds = current[selectedDate] ?? [];
      const nextIds = insertItemsBefore(currentIds, tasksWithNumbers.map((task) => task.id), selectedTask?.id ?? null, (id) => id);
      return { ...current, [selectedDate]: nextIds };
    });
    setSelectedTaskId(tasksWithNumbers[0].id);
    setQuery("");
    setSelectedProjectId(null);
    setSelectedTag(null);
    setIsRoutineLoadOpen(false);
  };

  const openNewTask = () => {
    if (!canAddTasks) return;
    const defaultProject = activeProjects[0];
    if (!defaultProject) return;
    setEditingTask({ id: Date.now(), name: "", projectId: defaultProject.id, tags: [], priorityId: defaultPriorityId, estimate: defaultTaskEstimateMinutes, note: "" });
    setTaskEditContext("daily");
    setIsCreating(true);
    setInsertPosition(null);
    setDialogFocus("name");
  };

  const openTaskAtPosition = (position: "before" | "after") => {
    if (!selectedTask || selectedTask.isDeferred || !canAddTasks || activeProjects.length === 0) return;
    const selectedProject = getProject(selectedTask.projectId);
    const projectId = selectedProject && !selectedProject.isEnded ? selectedProject.id : activeProjects[0].id;
    setEditingTask({ id: Date.now(), name: "", projectId, tags: [], priorityId: defaultPriorityId, estimate: defaultTaskEstimateMinutes, note: "" });
    setTaskEditContext("daily");
    setIsCreating(true);
    setInsertPosition({ taskId: selectedTask.id, position });
    setDialogFocus("name");
  };

  const openTaskEditor = (task: TaskEntry, focus: TaskDialogFocus = "name") => {
    setEditingTask(taskEntities[task.id] ?? task);
    setTaskEditContext("daily");
    setIsCreating(false);
    setInsertPosition(null);
    setDialogFocus(focus);
  };

  const openBacklogTaskEditor = (taskId: number) => {
    const task = taskEntities[taskId];
    if (!task || task.isDeleted) return;
    setEditingTask(task);
    setTaskEditContext("backlog");
    setIsCreating(false);
    setInsertPosition(null);
    setDialogFocus("name");
  };

  const openSearchResultTask = (taskId: number) => {
    const task = taskEntities[taskId];
    if (!task || task.isDeleted) return;
    setEditingTask(task);
    setSearchTaskDate(assignedDateByTaskId[taskId] ?? null);
    setTaskEditContext("search");
    setIsCreating(false);
    setInsertPosition(null);
    setDialogFocus("name");
  };

  const openTrashTaskInfo = (taskId: number) => {
    const task = taskEntities[taskId];
    if (!task || !task.isDeleted) return;
    setEditingTask(task);
    setSearchTaskDate(assignedDateByTaskId[taskId] ?? null);
    setTaskEditContext("trash");
    setIsCreating(false);
    setInsertPosition(null);
    setDialogFocus("name");
  };

  useEffect(() => {
    const closeDialog = () => {
      setEditingTask(null);
      setTaskEditContext("daily");
      setSearchTaskDate(null);
      setIsCreating(false);
      setInsertPosition(null);
    };

    const clearPendingShortcut = () => {
      if (pendingShortcutRef.current) {
        window.clearTimeout(pendingShortcutRef.current.timeout);
        pendingShortcutRef.current = null;
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isSearchFocused = target === searchInputRef.current;
      const isTextEntry = Boolean(target?.closest("input, textarea, select, [contenteditable='true']"));

      if (event.key === "Escape") {
        clearPendingShortcut();
        // IME変換中のEscは変換取消を優先し、ダイアログを閉じない。
        if (event.isComposing || event.keyCode === 229) return;
        if (commentDialogTaskId !== null) {
          setCommentDialogTaskId(null);
          event.preventDefault();
        } else if (isHelpOpen) {
          setIsHelpOpen(false);
          event.preventDefault();
        } else if (isTagManagerOpen) {
          setIsTagManagerOpen(false);
          event.preventDefault();
        } else if (isProjectManagerOpen) {
          setIsProjectManagerOpen(false);
          event.preventDefault();
        } else if (isRoutineLoadOpen) {
          setIsRoutineLoadOpen(false);
          event.preventDefault();
        } else if (isDateJumpOpen) {
          setIsDateJumpOpen(false);
          event.preventDefault();
        } else if (editingTask || isCreating) {
          closeDialog();
          event.preventDefault();
        } else if (isNotePaneOpen) {
          const isNotePaneFocused = notePaneRef.current?.contains(document.activeElement) ?? false;
          if (getNotePaneEscapeAction(isNotePaneFocused) === "focus-task-list") {
            taskPanelRef.current?.focus();
          } else {
            closeNotePane();
          }
          event.preventDefault();
        } else if (target === plannedEndTimeInputRef.current) {
          plannedEndTimeInputRef.current?.blur();
          event.preventDefault();
        } else if (isSearchFocused) {
          searchInputRef.current?.blur();
          event.preventDefault();
        }
        return;
      }

      if (isTextEntry) {
        clearPendingShortcut();
        return;
      }

      if (document.querySelector(".modal-backdrop")) {
        clearPendingShortcut();
        return;
      }

      const isCtrlE = event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey && event.key.toLowerCase() === "e";
      if (isCtrlE) {
        if (activeView === "今日のタスク" && !isReadOnly && !isHelpOpen && !isTagManagerOpen && !isProjectManagerOpen && !isRoutineLoadOpen && !editingTask && !isCreating) {
          plannedEndTimeInputRef.current?.focus();
          plannedEndTimeInputRef.current?.select();
          event.preventDefault();
        }
        return;
      }

      const isCtrlJ = event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey && event.key.toLowerCase() === "j";
      if (isCtrlJ) {
        if (activeView === "今日のタスク" && !isHelpOpen && !isTagManagerOpen && !isProjectManagerOpen && !isRoutineLoadOpen && !editingTask && !isCreating) {
          setIsDateJumpOpen(true);
          event.preventDefault();
        }
        return;
      }

      const isCtrlL = event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey && event.key.toLowerCase() === "l";
      const isAltL = event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.key.toLowerCase() === "l";
      const canLoadRoutine = isPersistentApplication ? isCtrlL : isAltL;
      if (canLoadRoutine) {
        if (!isHelpOpen && !isTagManagerOpen && !isProjectManagerOpen && !isRoutineLoadOpen && !editingTask && !isCreating && !isTextEntry && activeView === "今日のタスク" && canAddTasks) openRoutineLoad();
        event.preventDefault();
        return;
      }

      if (isHelpOpen || isTagManagerOpen || isProjectManagerOpen || isRoutineLoadOpen || editingTask || isCreating || event.ctrlKey || event.metaKey || (event.altKey && !isAltL)) {
        clearPendingShortcut();
        return;
      }

      const key = event.key.toLowerCase();
      if (key === "?" && activeView !== "バックログ") {
        setIsHelpOpen(true);
        event.preventDefault();
        return;
      }

      if (key === "/" && activeView === "今日のタスク") {
        if (!isSearchFocused) {
          searchInputRef.current?.focus();
          event.preventDefault();
        }
        return;
      }

      const isShiftG = key === "g" && event.shiftKey;
      const taskIndex = selectedTask ? visibleTasks.findIndex((task) => task.id === selectedTask.id) : -1;

      if (pendingShortcutRef.current) {
        const pendingShortcut = pendingShortcutRef.current;
        clearPendingShortcut();
        // tプレフィックスの2キー目を解決する。ttを含むためダブルキー判定より前に処理する。
        if (pendingShortcut.key === "t" && !event.shiftKey) {
          if (isTaskCommentShortcut(pendingShortcut.key, key, event.shiftKey)) {
            if (selectedTask && !isReadOnly) {
              openCommentDialog(selectedTask.id);
              event.preventDefault();
            }
            return;
          }
          if (key === "l") {
            if (activeView === "今日のタスク" && canLoadTaskTemplates) openRoutineLoad();
            event.preventDefault();
            return;
          }
          const focus = getTaskDialogFocusForKey(key);
          if (focus && selectedTask && !selectedTask.isBacklogMoved && !isReadOnly) {
            openTaskEditor(selectedTask, focus);
            event.preventDefault();
          }
          return;
        }
        if (key === pendingShortcut.key && !event.shiftKey) {
          event.preventDefault();
          if (pendingShortcut.key === "g" && activeView === "今日のタスク" && visibleTasks.length > 0) {
            const firstTaskId = visibleTasks[0].id;
            if (selectedTaskId === firstTaskId) {
              window.scrollTo({ top: 0, behavior: "auto" });
            } else {
              scrollModeRef.current = "page-top";
              setSelectedTaskId(firstTaskId);
            }
          }
          if (pendingShortcut.key === "d" && activeView === "今日のタスク" && !pendingShortcut.suppressDouble && selectedTask && !selectedTask.isDeferred && !selectedTask.isBacklogMoved && selectedTask.status !== "作業中" && !isReadOnly) deleteTask(selectedTask);
          return;
        }
        if (pendingShortcut.key === "g" && (key === "j" || event.code === "KeyJ") && activeView === "今日のタスク") {
          setIsDateJumpOpen(true);
          event.preventDefault();
          return;
        }
        if (pendingShortcut.key === "g") {
          if (shouldDelegateBacklogShortcut(activeView, pendingShortcut.key, key)) return;
          if (shouldMoveReportToToday(activeView, selectedDate, localDate(today), pendingShortcut.key, key, event.shiftKey)) {
            setSelectedDate(localDate(today));
            event.preventDefault();
            return;
          }
          const nextView = !event.shiftKey ? getMenuViewForShortcut("g", key) : null;
          if (nextView) {
            setActiveView(nextView);
            if (shouldResetDateToToday(nextView, activeView === "今日のタスク")) {
              setSelectedDate(localDate(today));
            }
            event.preventDefault();
            return;
          }
        }
        if (isHideCompletedToggleShortcut(pendingShortcut.key, key, activeView === "今日のタスク", isReadOnly)) {
          setHideCompleted((current) => !current);
          event.preventDefault();
          return;
        }
      }

      if (key === "g" && !event.shiftKey) {
        pendingShortcutRef.current = {
          key: "g",
          timeout: window.setTimeout(() => { pendingShortcutRef.current = null; }, 800),
        };
        event.preventDefault();
        return;
      }

      if (key === "z" && !event.shiftKey && activeView === "今日のタスク" && !isReadOnly) {
        pendingShortcutRef.current = {
          key: "z",
          timeout: window.setTimeout(() => { pendingShortcutRef.current = null; }, 800),
        };
        event.preventDefault();
        return;
      }

      if (canChangeDateWithShortcut(activeView) && event.shiftKey && (event.code === "Comma" || event.key === "<")) {
        changeDate(-1);
        event.preventDefault();
        return;
      }

      if (canChangeDateWithShortcut(activeView) && event.shiftKey && (event.code === "Period" || event.key === ">")) {
        changeDate(1);
        event.preventDefault();
        return;
      }

      if (activeView === "ごみ箱") {
        const trashAction = getTrashViewAction(key, event.shiftKey);
        if (trashAction?.type === "open-task" && resolvedSelectedTrashTaskId !== null) {
          openTrashTaskInfo(resolvedSelectedTrashTaskId);
          event.preventDefault();
        }
        clearPendingShortcut();
        return;
      }

      if (activeView !== "今日のタスク") {
        clearPendingShortcut();
        return;
      }

      if (key === "t" && !event.shiftKey && !isReadOnly) {
        pendingShortcutRef.current = {
          key: "t",
          timeout: window.setTimeout(() => { pendingShortcutRef.current = null; }, 800),
        };
        event.preventDefault();
        return;
      }

      if (key === "d" && !event.shiftKey) {
        const wasActive = selectedTask?.status === "作業中";
        if (wasActive && selectedTask) finishTask(selectedTask);
        pendingShortcutRef.current = {
          key: "d",
          suppressDouble: wasActive,
          timeout: window.setTimeout(() => { pendingShortcutRef.current = null; }, 800),
        };
        event.preventDefault();
        return;
      }

      if (key === "p" && !event.shiftKey && selectedTask && !selectedTask.isDeferred && !selectedTask.isBacklogMoved && !selectedTask.fixedStartTime && activeView === "今日のタスク") {
        const todayDate = localDate(currentTime);
        if (selectedDate < todayDate && selectedTask.status !== "完了") {
          movePastTaskToToday(selectedTask);
          event.preventDefault();
          return;
        }
        if (selectedDate === todayDate && (selectedTask.status === "未着手" || selectedTask.status === "中断")) {
          deferTaskToTomorrow(selectedTask);
          event.preventDefault();
          return;
        }
      }
      if (key === "p" && !event.shiftKey && selectedTask?.fixedStartTime && activeView === "今日のタスク") {
        event.preventDefault();
        window.alert("固定時刻タスクは延期・日付移動できません。");
        return;
      }

      if (key === "b" && !event.shiftKey && selectedTask && !selectedTask.isDeferred && !selectedTask.isBacklogMoved && activeView === "今日のタスク") {
        moveTaskToBacklog(selectedTask);
        event.preventDefault();
        return;
      }

      const isArrowNavigation = key === "arrowup" || key === "arrowdown" || key === "arrowleft" || key === "arrowright";
      if (key === "j" || key === "k" || isArrowNavigation) {
        if (event.shiftKey && (key === "j" || key === "k")) {
          if (selectedTask && !selectedTask.isDeferred && !selectedTask.isBacklogMoved && canReorderTaskList && taskIndex >= 0) {
            const adjacentIndex = taskIndex + (key === "j" ? 1 : -1);
            const adjacentTask = visibleTasks[adjacentIndex];
            if (adjacentTask && !adjacentTask.isDeferred && !adjacentTask.isBacklogMoved) {
              setTaskIdsByDate((current) => {
                const currentIds = [...(current[selectedDate] ?? [])];
                const currentIndex = currentIds.indexOf(selectedTask.id);
                const swapIndex = currentIds.indexOf(adjacentTask.id);
                if (currentIndex < 0 || swapIndex < 0) return current;
                [currentIds[currentIndex], currentIds[swapIndex]] = [currentIds[swapIndex], currentIds[currentIndex]];
                return { ...current, [selectedDate]: currentIds };
              });
            }
          }
          event.preventDefault();
          return;
        }
        if (visibleTasks.length === 0) return;
        const movesDown = key === "j" || key === "arrowdown" || key === "arrowright";
        const nextIndex = Math.max(0, Math.min(visibleTasks.length - 1, taskIndex + (movesDown ? 1 : -1)));
        setSelectedTaskId(visibleTasks[nextIndex].id);
        event.preventDefault();
        return;
      }

      if (key === "home" || key === "end") {
        if (visibleTasks.length > 0) {
          const targetTask = key === "home" ? visibleTasks[0] : visibleTasks[visibleTasks.length - 1];
          setSelectedTaskId(targetTask.id);
        }
        event.preventDefault();
        return;
      }

      if (isShiftG) {
        if (visibleTasks.length > 0) setSelectedTaskId(visibleTasks[visibleTasks.length - 1].id);
        event.preventDefault();
        return;
      }

      if (key === "delete") {
        if (selectedTask && !selectedTask.isDeferred && !selectedTask.isBacklogMoved && selectedTask.status !== "作業中" && !isReadOnly) deleteTask(selectedTask);
        event.preventDefault();
        return;
      }

      if (key === "s" && selectedTask && !selectedTask.isDeferred && !selectedTask.isBacklogMoved) {
        startTask(selectedTask);
        event.preventDefault();
        return;
      }

      if (key === "c" && selectedTask && !selectedTask.isDeferred && !selectedTask.isBacklogMoved) {
        pauseTask(selectedTask);
        event.preventDefault();
        return;
      }

      if (isOpenTaskUrlShortcut(key, event.shiftKey) && selectedTask) {
        if (openTaskUrlForTask(selectedTask)) event.preventDefault();
        return;
      }

      const insertPositionForShortcut = getInsertPositionForShortcut(key, event.shiftKey);
      if (insertPositionForShortcut && !isReadOnly) {
        if (!selectedTask || selectedTask.isBacklogMoved) openNewTask();
        else openTaskAtPosition(insertPositionForShortcut);
        event.preventDefault();
        return;
      }

      if (key === "r" && selectedTask && !selectedTask.isBacklogMoved && !isReadOnly) {
        openTaskEditor(selectedTask, "name");
        event.preventDefault();
        return;
      }

      if (isNotePaneToggleKey(key, event.shiftKey) && canShowNotePane(selectedTask)) {
        toggleNotePane();
        event.preventDefault();
        return;
      }

      if (key === "e" && selectedTask && !selectedTask.isBacklogMoved) {
        openTaskEditor(selectedTask);
        event.preventDefault();
        return;
      }

    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeView, canLoadTaskTemplates, canReorderTaskList, changeDate, closeNotePane, commentDialogTaskId, currentTime, deferTaskToTomorrow, deleteTask, editingTask, isCreating, isDateJumpOpen, isHelpOpen, isNotePaneOpen, isPersistentApplication, isProjectManagerOpen, isReadOnly, isRoutineLoadOpen, isTagManagerOpen, movePastTaskToToday, moveTaskToBacklog, openCommentDialog, openNewTask, openRoutineLoad, openTaskAtPosition, openTaskEditor, openTaskUrlForTask, openTrashTaskInfo, pauseTask, resolvedSelectedTrashTaskId, selectedDate, selectedTask, selectedTaskId, startTask, toggleNotePane, visibleTasks]);

  const allTags = Array.from(new Set([
    ...Object.values(taskEntities).filter((task) => !task.isDeleted).flatMap((task) => task.tags),
    ...routines.flatMap((routine) => routine.tags),
    ...tagSettings.filter((tag) => !tag.isDeleted).map((tag) => tag.name),
  ])).sort((left, right) => left.localeCompare(right, "ja"));
  const activeTags = allTags.filter((tag) => !isDeletedTag(tag));
  const activeBacklogBucketCount = getActiveBacklogBuckets(backlogBuckets).length;
  const primaryNavigationCounts = getPrimaryNavigationCounts({
    todayTasks: tasks.length - completedCount,
    backlog: getTaskIdsInBacklogBuckets(backlogBuckets).size,
    trash: trashTasks.length,
  });
  const displayedTags = sidebarTags.filter((tag) => activeTags.includes(tag));
  const toggleSidebarTag = (tag: string) => {
    const isDisplayed = sidebarTags.includes(tag);
    setSidebarTags((current) => isDisplayed ? current.filter((item) => item !== tag) : [...current, tag]);
    if (isDisplayed && selectedTag === tag) setSelectedTag(null);
  };
  const addProject = (name: string, description: string) => {
    setProjects((current) => {
      const id = Math.max(0, ...current.map((project) => project.id)) + 1;
      return [...current, { id, name, description, isEnded: false, color: nextProjectColor(current, id) }];
    });
  };

  const normalizeTasksToLoad = (candidates: Task[]) => {
    const adjusted: string[] = [];
    const normalized = candidates.map((task) => {
      if (!task.fixedStartTime || selectedDate !== localDate(new Date())) return task;
      const result = normalizeFixedStartTimeForToday(task.fixedStartTime, new Date());
      if (result.adjusted && result.time) adjusted.push(`${task.name} ${result.time}`);
      return { ...task, fixedStartTime: result.time };
    });
    const invalid = normalized.find((task) => getFixedTimeValidationError(task));
    if (invalid) return { tasks: normalized, adjusted, error: getFixedTimeValidationError(invalid) };
    if (candidates.some((task) => task.fixedStartTime && selectedDate === localDate(new Date()) && !normalized.find((item) => item.id === task.id)?.fixedStartTime)) {
      return { tasks: normalized, adjusted, error: "現在時刻から当日中に設定できる開始時刻がありません。別の日付を選択してください。" };
    }
    return { tasks: normalized, adjusted, error: null as string | null };
  };

  const getLoadConflict = (candidates: Task[]) => {
    const existing = (taskIdsByDate[selectedDate] ?? [])
      .map((taskId) => taskEntities[taskId])
      .filter((task): task is Task => Boolean(task) && !task.isDeleted);
    return findFixedTimeConflict([...existing, ...candidates]);
  };
  const updateProject = (projectId: number, name: string, description: string) => {
    setProjects((current) => current.map((project) => project.id === projectId ? { ...project, name, description } : project));
  };
  const updateProjectColor = (projectId: number, color: ProjectColor) => {
    setProjects((current) => current.map((project) => project.id === projectId ? { ...project, color } : project));
  };
  const reorderProjects = (nextProjects: Project[]) => {
    setProjects(nextProjects);
  };
  const endProject = (projectId: number) => {
    setProjects((current) => current.map((project) => project.id === projectId ? { ...project, isEnded: true } : project));
    if (selectedProjectId === projectId) setSelectedProjectId(null);
  };
  const restoreProject = (projectId: number) => {
    setProjects((current) => current.map((project) => project.id === projectId ? { ...project, isEnded: false } : project));
  };
  const addWorkplace = (name: string) => {
    setWorkplaceSettings((current) => [...current, { id: Math.max(0, ...current.map((workplace) => workplace.id)) + 1, name, isDeleted: false, markerColor: null }]);
  };
  const renameWorkplace = (workplaceId: number, name: string, markerColor?: WorkplaceMarkerColor | null) => {
    const workplace = workplaceSettings.find((item) => item.id === workplaceId);
    if (!workplace) return;
    setWorkplaceSettings((current) => current.map((item) => item.id === workplaceId ? { ...item, name, ...(markerColor !== undefined ? { markerColor } : {}) } : item));
    if (name === workplace.name) return;
    setWorkplaceByDate((current) => Object.fromEntries(Object.entries(current).map(([date, value]) => [date, value === workplace.name ? name : value])));
    setRoutines((current) => current.map((routine) => routine.workplaceId === workplace.name ? { ...routine, workplaceId: name } : routine));
    if (defaultWorkplace === workplace.name) setDefaultWorkplace(name);
  };
  const deleteWorkplace = (workplaceId: number) => {
    if (activeWorkplaceSettings.length <= 1) return;
    const workplace = workplaceSettings.find((item) => item.id === workplaceId);
    if (!workplace) return;
    setWorkplaceSettings((current) => current.map((item) => item.id === workplaceId ? { ...item, isDeleted: true } : item));
    if (defaultWorkplace === workplace.name) {
      setDefaultWorkplace(activeWorkplaceSettings.find((item) => item.id !== workplaceId)?.name ?? "");
    }
  };
  const restoreWorkplace = (workplaceId: number) => {
    setWorkplaceSettings((current) => current.map((item) => item.id === workplaceId ? { ...item, isDeleted: false } : item));
  };
  const addTag = (name: string) => {
    setTagSettings((current) => [...current, { id: Math.max(0, ...current.map((tag) => tag.id)) + 1, name, isDeleted: false }]);
  };
  const renameTag = (tagId: number, name: string) => {
    const tag = tagSettings.find((item) => item.id === tagId);
    if (!tag) return;
    setTagSettings((current) => current.map((item) => item.id === tagId ? { ...item, name } : item));
    setTaskEntities((current) => Object.fromEntries(Object.entries(current).map(([id, task]) => [id, { ...task, tags: task.tags.map((item) => item === tag.name ? name : item) }])));
    setRoutines((current) => current.map((routine) => ({ ...routine, tags: routine.tags.map((item) => item === tag.name ? name : item) })));
    setSidebarTags((current) => current.map((item) => item === tag.name ? name : item));
    if (selectedTag === tag.name) setSelectedTag(name);
  };
  const deleteTag = (tagId: number) => {
    const tag = tagSettings.find((item) => item.id === tagId);
    if (!tag) return;
    setTagSettings((current) => current.map((item) => item.id === tagId ? { ...item, isDeleted: true } : item));
    setSidebarTags((current) => current.filter((item) => item !== tag.name));
    if (selectedTag === tag.name) setSelectedTag(null);
  };
  const restoreTag = (tagId: number) => {
    setTagSettings((current) => current.map((item) => item.id === tagId ? { ...item, isDeleted: false } : item));
  };
  const addPriority = (name: string, description: string) => {
    setPriorityEntries((current) => [...current, {
      id: Math.max(0, ...current.map((priority) => priority.id)) + 1,
      name,
      description,
      sortOrder: Math.max(-1, ...current.filter((priority) => !priority.isDeleted).map((priority) => priority.sortOrder)) + 1,
      isDeleted: false,
    }]);
  };
  const updatePriority = (priorityId: number, name: string, description: string) => {
    setPriorityEntries((current) => current.map((priority) => priority.id === priorityId ? { ...priority, name, description } : priority));
  };
  const deletePriority = (priorityId: number) => {
    const activeCount = priorityEntries.filter((priority) => !priority.isDeleted).length;
    if (activeCount <= 1 || priorityId === defaultPriorityId) return;
    setPriorityEntries((current) => current.map((priority) => priority.id === priorityId ? { ...priority, isDeleted: true } : priority));
  };
  const restorePriority = (priorityId: number) => {
    setPriorityEntries((current) => {
      const sortOrder = Math.max(-1, ...current.filter((priority) => !priority.isDeleted).map((priority) => priority.sortOrder)) + 1;
      return current.map((priority) => priority.id === priorityId ? { ...priority, isDeleted: false, sortOrder } : priority);
    });
  };
  const movePriority = (priorityId: number, direction: -1 | 1) => {
    setPriorityEntries((current) => {
      const active = current.filter((priority) => !priority.isDeleted).sort((left, right) => left.sortOrder - right.sortOrder);
      const index = active.findIndex((priority) => priority.id === priorityId);
      const target = active[index + direction];
      const selected = active[index];
      if (!selected || !target) return current;
      const reordered = [...active];
      reordered[index] = target;
      reordered[index + direction] = selected;
      const orderById = new Map(reordered.map((priority, order) => [priority.id, order]));
      return current.map((priority) => orderById.has(priority.id) ? { ...priority, sortOrder: orderById.get(priority.id)! } : priority);
    });
  };
  const addBreakPeriod = (name: string, startTime: string, endTime: string) => {
    setBreakPeriods((current) => [...current, { id: Math.max(0, ...current.map((period) => period.id)) + 1, name, startTime, endTime }]);
  };
  const updateBreakPeriod = (periodId: number, name: string, startTime: string, endTime: string) => {
    setBreakPeriods((current) => current.map((period) => period.id === periodId ? { ...period, name, startTime, endTime } : period));
  };
  const deleteBreakPeriod = (periodId: number) => {
    setBreakPeriods((current) => current.filter((period) => period.id !== periodId));
  };
  const toolbarTodayDate = localDate(currentTime);
  const taskListToolbarState = getTaskListToolbarState({
    hasTask: Boolean(selectedTask),
    status: selectedTask?.status ?? "未着手",
    isDeferred: Boolean(selectedTask?.isDeferred),
    isBacklogMoved: Boolean(selectedTask?.isBacklogMoved),
    fixedStartTime: selectedTask?.fixedStartTime ?? null,
    triggerLabel: selectedTask ? getTriggerActionTypeLabel(selectedTask.triggerAction) : null,
    canChangeTaskStatus,
    isReadOnly,
    isFutureDate,
    isNonWorkingDate,
    isToday: selectedDate === toolbarTodayDate,
    isPastDate: selectedDate < toolbarTodayDate,
    isBlockedByActiveFixedTask: Boolean(selectedTask && activeTask?.fixedStartTime && activeTask.id !== selectedTask.id),
  });

  if (!persistenceReady) return <div className="app-loading">データを読み込んでいます…</div>;
  if (startupError) return <div className="app-loading" role="alert">{startupError}</div>;

  return (
    <EstimateHistoryProvider value={{ candidates: estimateHistoryCandidates, onApplyUpdates: applyEstimateHistoryUpdates }}>
      <div className="app-shell" data-theme={theme}>
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark"><span /></div><span className="brand-name">mytasks</span>{!isPersistentApplication && <span className="mock-pill">MOCK</span>}</div>
        <div className="workspace-label">ワークスペース</div>
        <nav className="primary-nav" aria-label="メインメニュー">
          {primaryNavigationItems.map((item) => {
            const count = primaryNavigationCounts[item.view];
            const isBacklogItem = item.view === "バックログ" && count !== undefined;
            const title = isBacklogItem ? `${count} タスク（${activeBacklogBucketCount} バケット）` : undefined;
            const ariaLabel = isBacklogItem ? `${item.view} ${count} タスク（${activeBacklogBucketCount} バケット）` : undefined;
            return <button key={item.view} type="button" className={`nav-item ${activeView === item.view ? "active" : ""}`} title={title} aria-label={ariaLabel} onClick={() => setActiveView(item.view)}><span className="nav-icon">{item.icon}</span><span>{item.view}</span>{count !== undefined && <span className="nav-count">{count}</span>}</button>;
          })}
        </nav>
        <div className="sidebar-section-heading"><span>プロジェクト</span><button aria-label="プロジェクトを管理" title="プロジェクトを管理" onClick={() => setIsProjectManagerOpen(true)}>···</button></div>
        <div className="project-nav">
          {activeProjects.map((project) => (
            <button key={project.id} className={`project-nav-item ${selectedProjectId === project.id ? "selected" : ""}`} onClick={() => { setSelectedProjectId(selectedProjectId === project.id ? null : project.id); setActiveView("今日のタスク"); }}>
              <span className={`project-dot ${project.color}`} />{project.name}<span className="project-task-count">{tasks.filter((task) => task.projectId === project.id && task.status !== "完了").length}</span>
            </button>
          ))}
        </div>
        <div className="sidebar-section-heading tag-section-heading"><span>タグ</span><button aria-label="サイドバーに表示するタグを管理" title="表示するタグを選択" onClick={() => setIsTagManagerOpen(true)}>⚙</button></div>
        <div className="tag-nav">
          {displayedTags.map((tag) => (
            <button key={tag} className={`tag-nav-item ${selectedTag === tag ? "selected" : ""}`} onClick={() => { setSelectedTag(selectedTag === tag ? null : tag); setActiveView("今日のタスク"); }}>
              <span className="tag-nav-mark">#</span><span className="tag-nav-name">{tag}</span><span className="project-task-count">{tasks.filter((task) => task.tags.includes(tag) && task.status !== "完了").length}</span>
            </button>
          ))}
          {displayedTags.length === 0 && <button className="tag-nav-empty" onClick={() => setIsTagManagerOpen(true)}>表示するタグを選択</button>}
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar"><div className="breadcrumb"><span>ワークスペース</span><span className="crumb-separator">/</span><strong>{activeView}</strong></div><div className="topbar-actions"><div className={`execution-status-indicator is-${executionStatusIndicator.state}`} role="img" aria-label={executionStatusIndicator.label} title={executionStatusIndicator.label}><span className="execution-status-indicator-dot" aria-hidden="true" /></div><button className="icon-button help-button" aria-label="ヘルプ" onClick={() => activeView === "バックログ" ? setBacklogHelpRequest((current) => current + 1) : setIsHelpOpen(true)}>?</button></div></header>

        {activeView === "今日のタスク" ? <>
          <section className="date-toolbar">
            <div className="date-toolbar-main">
              <div className="date-controls"><button className="subtle-icon-button" onClick={() => changeDate(-1)} aria-label="前の日">‹</button><button className="subtle-icon-button" onClick={() => changeDate(1)} aria-label="次の日">›</button><DatePickerField value={selectedDate} onChange={setSelectedDate} label={dateLabel} ariaLabel="日付を選択" /><button className="today-button" onClick={() => setSelectedDate(localDate(today))}>今日</button>{isNonWorkingDate && <span className="nonworking-date-badge">非稼働日</span>}</div>
              <div className="date-toolbar-actions"><button className="secondary-button routine-load-trigger" onClick={openRoutineLoad} disabled={!canLoadTaskTemplates} title={isNonWorkingDate ? "非稼働日のためロードできません" : isFutureDate ? "将来日のためロードできません" : isPersistentApplication ? "Ctrl+L" : "Alt+L"}>↻ タスクをロード</button><button className="primary-button" onClick={openNewTask} disabled={!canAddTasks || activeProjects.length === 0} title={isNonWorkingDate ? "非稼働日のため追加できません" : undefined}><span className="button-plus">＋</span>タスクを追加</button></div>
            </div>
            <div className="date-toolbar-time-group">
              <label className="planned-end-time"><span>予定終業時刻</span><input ref={plannedEndTimeInputRef} type="text" inputMode="numeric" maxLength={5} aria-label="予定終業時刻（HH:MM）" title="HH:MMまたはHHMMで入力" value={plannedEndTimeDraft} disabled={isReadOnly} onChange={(event) => updatePlannedEndTime(event.target.value)} onBlur={(event) => commitPlannedEndTime(event.currentTarget.value)} /></label>
              {selectedDate === localDate(currentTime) && <div className="workday-time-status" aria-label="現在時刻、予定終業時刻までの時間、全タスク完了見込、今回の作業時間、累積作業時間と見積に対する割合">
                <span className="workday-time-item"><span>現在</span><strong>{currentClockLabel}</strong></span>
                <span className={`workday-time-difference ${clockTimeUntilPlannedEnd < 0 ? "is-overtime" : ""}`}>
                  {clockTimeUntilPlannedEnd === 0 ? "予定時刻です" : `${clockTimeUntilPlannedEnd > 0 ? "残り" : "超過"} ${formatDuration(timeDifferenceMinutes)}`}
                </span>
                <span className="workday-time-item"><span>全タスク完了見込</span><strong>{forecastCompletionTime ? forecastTimeLabel(forecastCompletionTime, currentTime) : "—"}</strong></span>
                <span className="workday-time-item active-task-elapsed"><span>今回の作業時間</span><strong>{activeExecutionElapsedMinutes}</strong></span>
                {activeTaskProgress && <span className="workday-time-item active-task-progress" aria-label={`累積 ${formatDuration(activeTaskProgress.accumulatedMinutes)}、見積 ${formatDuration(activeTaskProgress.estimateMinutes)}、割合 ${activeTaskProgressPercent}%`} title={`累積 ${formatDuration(activeTaskProgress.accumulatedMinutes)}、見積 ${formatDuration(activeTaskProgress.estimateMinutes)}、割合 ${activeTaskProgressPercent}%`}>
                  <span>累積</span><strong>{formatDuration(activeTaskProgress.accumulatedMinutes)}</strong>
                  <span className="active-task-estimate">/ 見積 {formatDuration(activeTaskProgress.estimateMinutes)}</span>
                  <span className={`active-task-gauge is-${activeTaskProgress.state}`} role="img" aria-label={`見積に対する累積の割合 ${activeTaskProgressPercent}%`}><span style={{ width: `${activeTaskProgressGaugeWidth}%` }} /></span>
                </span>}
              </div>}
            </div>
            {isReadOnly && <span className="readonly-note"><span>◉</span> 過去の日付は閲覧のみ（固定時刻タスクを除く未完了タスクはPで今日に移動できます）</span>}
          </section>

          <section className={`summary-grid ${dailyTimeline ? "has-daily-timeline" : ""}`} aria-label={`${dateLabel}のサマリー`}>
            <article className="summary-card"><div className="summary-top"><span>完了</span><span className="summary-icon done-icon">✓</span></div><div className="summary-value">{completedCount}<small> / {totalTaskCount} 件</small></div><div className="progress-track"><span style={{ width: `${totalTaskCount ? completedCount / totalTaskCount * 100 : 0}%` }} /></div></article>
            <article className="summary-card"><div className="summary-top"><span title={selectedDate === localDate(currentTime) ? "現在時刻から未完了タスクを完了するまでの経過時間。設定した休憩時間を含みます。" : "選択日の未完了タスクの見積時間合計"}>見積もり合計</span><span className="summary-icon estimate-icon">◷</span></div><div className="summary-value">{Math.floor(totalEstimate / 60)}<small> 時間 </small>{totalEstimate % 60}<small> 分</small></div></article>
            {dailyTimeline && <DailyTimeline date={selectedDate} start={dailyTimeline.start} end={dailyTimeline.end} currentTime={currentTime} tasks={Object.values(taskEntities)} executions={taskExecutions} projects={projects} overEstimateTaskIds={overEstimateTaskIds} />}
          </section>

          <div className={`task-list-layout${isNotePaneOpen && canShowNotePane(selectedTask) ? " has-note-pane" : ""}`}>
          <section ref={taskPanelRef} className="task-panel" aria-label="タスク一覧" tabIndex={-1}>
            <div className="task-panel-heading compact-task-header">
              <div className="task-panel-title"><h2>タスク一覧</h2><span className="task-total">{visibleTasks.length} 件</span></div>
              <div className="task-toolbar compact-task-toolbar"><label className="search-box"><span>⌕</span><input ref={searchInputRef} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="タスクを検索..." /><kbd>/</kbd></label><div className="task-toolbar-right"><label className="completed-toggle" title="完了・延期・バックログ移動分を非表示（zh）"><input type="checkbox" checked={isHideCompletedActive} disabled={isReadOnly} onChange={(event) => setHideCompleted(event.target.checked)} /><span className="toggle-track"><span /></span><span>完了・延期・バックログ移動分を非表示</span></label><button className="filter-button" title="プロジェクト・タグで絞り込み" onClick={() => setSelectedProjectId(selectedProjectId === null ? activeProjects[0]?.id ?? null : null)}>☷<span>フィルター</span>{selectedProjectId !== null || selectedTag !== null ? <i /> : null}</button><button className="reorder-hint" title={canReorderTaskList ? "Shift+J/Kまたは左端の⠿をドラッグして順序変更" : isReadOnly ? "過去日は並べ替えできません" : "検索・絞り込み中は並べ替えできません"}>↕ <span>Shift+J/K</span></button></div></div>
            </div>
            <div className="task-list-toolbar" role="toolbar" aria-label="選択中タスクの操作">
              <div className="task-list-toolbar-actions">
                <button type="button" className="task-list-toolbar-button is-status" disabled={taskListToolbarState.status.disabled} aria-label={taskListToolbarState.status.label} title={taskListToolbarState.status.title} onClick={() => { if (selectedTask) updateStatus(selectedTask); }}><span className="task-list-toolbar-icon" aria-hidden="true">{taskListToolbarState.status.label === "中断" ? "Ⅱ" : "▶"}</span></button>
                <button type="button" className="task-list-toolbar-button is-complete" disabled={taskListToolbarState.complete.disabled} aria-label={taskListToolbarState.complete.label} title={taskListToolbarState.complete.title} onClick={() => { if (selectedTask) finishTask(selectedTask); }}><span className="task-list-toolbar-icon" aria-hidden="true">✓</span></button>
                <button type="button" className="task-list-toolbar-button" disabled={taskListToolbarState.defer.disabled} aria-label={taskListToolbarState.defer.label} title={taskListToolbarState.defer.title} onClick={() => { if (!selectedTask) return; if (selectedDate < toolbarTodayDate) movePastTaskToToday(selectedTask); else deferTaskToTomorrow(selectedTask); }}><span className="task-list-toolbar-icon" aria-hidden="true">↪</span></button>
                <button type="button" className="task-list-toolbar-button" disabled={taskListToolbarState.backlog.disabled} aria-label={taskListToolbarState.backlog.label} title={taskListToolbarState.backlog.title} onClick={() => { if (selectedTask) moveTaskToBacklog(selectedTask); }}><span className="task-list-toolbar-icon" aria-hidden="true">◫</span></button>
                <button type="button" className="task-list-toolbar-button" disabled={taskListToolbarState.edit.disabled} aria-label={taskListToolbarState.edit.label} title={taskListToolbarState.edit.title} onClick={() => { if (selectedTask) openTaskEditor(selectedTask); }}><span className="task-list-toolbar-icon" aria-hidden="true">✎</span></button>
              </div>
            </div>
            <div className="task-table-wrap"><table className="task-table"><thead><tr><th className="task-id-column">ID</th><th className="drag-column" aria-label="並べ替え" /><th className="task-name-column">タスク</th><th className="task-note-column">メモ</th><th className="task-url-column">URL</th><th>プロジェクト</th><th>優先度</th><th>見積もり</th><th title="現在時刻から見積もり作業時間を順に加算">見込開始</th><th title="現在時刻から見積もり作業時間を順に加算">見込終了</th><th>開始</th><th>終了</th><th>状態</th></tr></thead><tbody>
                {visibleTasks.map((task, index) => {
                  const dropPosition = taskDropIndicator?.taskId === task.id ? taskDropIndicator.position : null;
                  const triggerLabel = getTriggerActionTypeLabel(task.triggerAction);
                  const triggerFlashNonce = triggerFlash?.taskId === task.id ? triggerFlash.nonce : null;
                  const isTriggerFlashing = triggerFlashNonce !== null;
                  const rowClassName = `${task.status === "完了" ? "is-complete" : ""} ${task.status === "作業中" ? "is-working" : ""} ${task.isDeferred ? "is-deferred" : ""} ${task.isBacklogMoved ? "is-backlog-moved" : ""} ${task.fixedStartTime ? "is-fixed-start" : ""} ${reminderDueTaskIds.has(task.id) ? "is-reminder-due" : ""} ${forecastTimes.get(task.id)?.exceedsPlannedEnd ? "is-after-planned-end" : ""} ${selectedTask?.id === task.id ? "is-selected" : ""} ${draggedTaskId === task.id ? "dragging-row" : ""} ${dropPosition ? `drag-drop-${dropPosition}` : ""}`;
                  return <tr key={`${task.id}:${task.isDeferred ? "deferred" : task.isBacklogMoved ? "backlog-moved" : "scheduled"}`} ref={selectedTask?.id === task.id ? selectedRowRef : null} aria-selected={!task.isBacklogMoved && selectedTask?.id === task.id} className={rowClassName} onClick={task.isBacklogMoved ? undefined : () => setSelectedTaskId(task.id)} onDoubleClick={task.isBacklogMoved ? undefined : (event) => { if (shouldOpenOnDoubleClick(event.target)) openTaskEditor(task); }} onDragOver={(event) => handleTaskDragOver(event, task)} onDrop={(event) => handleTaskDrop(event, task)}>
                                   <td className="task-id-cell">{task.taskNumber ?? "—"}</td>
                                   <td className="drag-cell">{task.isDeferred ? <span className="deferred-row-mark">↪</span> : task.isBacklogMoved ? <span className="backlog-moved-row-mark">◫</span> : <button type="button" className="drag-reorder-handle" aria-label={`${task.name}の順序を変更`} title={canReorderTaskList ? "ドラッグして順序変更（Shift+J/Kも利用できます）" : isReadOnly ? "過去日は並べ替えできません" : "検索・絞り込み中は並べ替えできません"} draggable={canReorderTaskList} disabled={!canReorderTaskList} onDragStart={(event) => handleTaskDragStart(event, task.id)} onDragEnd={clearTaskDrag}>⠿</button>}<span className="row-number">{String(index + 1).padStart(2, "0")}</span></td>
                   <td className="task-name-column task-name-cell"><div className={`task-check ${task.status === "完了" ? "checked" : ""}`}>{task.status === "完了" ? "✓" : task.status === "作業中" ? <span /> : ""}</div><div className="task-title-wrap">{task.isBacklogMoved ? <span className="task-title" title={task.name}><HighlightedText text={task.name} query={query} mode="literal" /></span> : <button className="task-title" title={task.name} onClick={() => openTaskEditor(task)}><HighlightedText text={task.name} query={query} mode="literal" /></button>}<div className="task-meta-line">{triggerLabel && <span key={isTriggerFlashing ? `trigger-${task.id}-${triggerFlashNonce}` : `trigger-${task.id}`} className={`trigger-action-badge${isTriggerFlashing ? " is-triggered" : ""}`} title={`着手・再開時に実行: ${describeTriggerAction(task.triggerAction)}`}>{`着手時: ${triggerLabel}`}</span>}<div className="tag-list">{task.tags.map((tag) => <span className={`tag ${isDeletedTag(tag) ? "is-deleted" : ""}`} key={tag}><HighlightedText text={getTagLabel(tag)} query={query} mode="literal" /></span>)}{task.fixedStartTime && <span className="fixed-start-badge">固定 {task.fixedStartTime}</span>}{task.reminder && <span className={`reminder-badge${reminderDueTaskIds.has(task.id) ? " is-due" : ""}`} title={task.reminder.message || "設定時刻に未着手の場合に通知します"}>リマインド {task.reminder.time}</span>}{task.isDeferred && <span className="task-deferred-badge">{task.deferredToDate ? `${formatShortDate(task.deferredToDate)}へ延期` : "延期済み"}</span>}{task.isBacklogMoved && <span className="task-backlog-moved-badge">{task.movedToBucketName ? `${task.movedToBucketName}へ移動` : "バックログへ移動"}</span>}</div></div></div></td>
                 <td className="task-note-column"><TaskNote note={task.note} /></td>
                 <td className="task-url-column">{normalizeTaskUrl(task.url) && <button type="button" className="task-url-icon" onClick={(event) => { event.stopPropagation(); openTaskUrlForTask(task); }} aria-label={`${task.name}のURLを開く`} title={task.url}>🔗</button>}</td>
                <td><span className="project-cell" title={getProjectLabel(task.projectId)}><span className={`project-dot ${getProject(task.projectId)?.color ?? defaultProjectColor(task.projectId)}`} /><HighlightedText text={getProjectLabel(task.projectId)} query={query} mode="literal" /></span></td>
                <td><span className={`priority ${getPriorityRankClass(task.priorityId)}`}>{getPriorityRankIndicator(task.priorityId)}<span>{getPriorityLabel(task.priorityId)}</span></span></td>
                <td className="estimate-cell">◷ <span>{task.estimate}分</span></td><td className="time-cell forecast-time-cell">{forecastTimes.get(task.id)?.start ?? "—"}</td><td className="time-cell forecast-time-cell">{forecastTimes.get(task.id)?.end ?? "—"}</td><td className="time-cell">{task.start || "—"}</td><td className="time-cell">{task.end || "—"}</td>
                 <td>{task.isBacklogMoved ? <span className="status-pill status-backlog-moved">移動済み</span> : <span className={`status-pill status-${task.status}`}>{task.status === "作業中" && <i />}{task.status}</span>}</td>
               </tr>;
               })}
            </tbody></table>
             {visibleTasks.length === 0 && <div className="empty-state"><span>{tasks.length === 0 && !hasOnlyHiddenTasks ? "▤" : "⌕"}</span><strong>{hasOnlyHiddenTasks ? "完了・延期・バックログ移動分は非表示です" : tasks.length === 0 ? "この日のタスクはありません" : "タスクが見つかりません"}</strong><p>{getTaskListEmptyStateMessage({ hasTasks: tasks.length > 0, hasOnlyHiddenTasks, isReadOnly, isFutureDate, isNonWorkingDate })}</p>{tasks.length === 0 && !hasOnlyHiddenTasks ? !isReadOnly && !isFutureDate && <button onClick={openRoutineLoad} disabled={!canLoadTaskTemplates} title={isNonWorkingDate ? "非稼働日のためロードできません" : isFutureDate ? "将来日のためロードできません" : undefined}>タスクをロード</button> : !hasOnlyHiddenTasks && <button onClick={() => { setQuery(""); setSelectedProjectId(null); setSelectedTag(null); }}>検索条件をクリア</button>}</div>}
            </div>
            {!isReadOnly && <button className="add-task-row" onClick={openNewTask} disabled={isNonWorkingDate || activeProjects.length === 0}><span>＋</span>タスクを追加</button>}
             <div className="task-panel-footer"><span><span className="footer-dot" /> 固定タスクの時間帯を確保し、休憩を除いて見積作業時間を加算</span><span>{isPersistentApplication ? "変更はSQLiteデータベースに保存" : "変更はブラウザー内の仮データに反映"}</span></div>
          </section>
          {isNotePaneOpen && selectedTask && canShowNotePane(selectedTask) && <TaskNotePane taskName={selectedTask.name} value={notePaneDraft} readOnly={isNotePaneNoteReadOnly(selectedTask, isReadOnly)} comments={selectedTask.comments ?? []} commentsReadOnly={isReadOnly} externalEditor={externalEditor} paneRef={notePaneRef} textareaRef={notePaneTextareaRef} onChange={changeNotePaneDraft} onCommit={commitNotePane} onApplyExternal={applyExternalNotePaneText} onUpdateComment={(commentId, text) => updateTaskCommentText(selectedTask.id, commentId, text)} onDeleteComment={(commentId) => removeTaskComment(selectedTask.id, commentId)} onClose={closeNotePane} />}
          </div>
        </> : activeView === "検索" ? <SearchView isPersistentApplication={isPersistentApplication} tasks={Object.values(taskEntities).filter((task) => !task.isDeleted)} assignedDateByTaskId={assignedDateByTaskId} executions={taskExecutions} breakPeriods={breakPeriods} projects={projects} tags={activeTags} currentTime={currentTime} onOpenTask={openSearchResultTask} /> : activeView === "カレンダー" ? <CalendarAdminView year={calendarYear} currentYear={currentTime.getFullYear()} onYearChange={setCalendarYear} selectedDate={calendarSelectedDate} onSelectedDateChange={setCalendarSelectedDate} nonWorkingDates={nonWorkingDates} setNonWorkingDates={setNonWorkingDates} workplaceByDate={workplaceByDate} workplaceMarkerColors={workplaceMarkerColors} setWorkplaceByDate={setWorkplaceByDate} workplaces={activeWorkplaces} deletedWorkplaces={deletedWorkplaceNames} defaultPlace={defaultWorkplace} /> : activeView === "ルーチンタスク" ? <RoutineManagementView routines={routines} setRoutines={setRoutines} workplaces={activeWorkplaces} deletedWorkplaces={deletedWorkplaceNames} deletedTags={deletedTagNames} projects={projects} priorities={priorityEntries} tags={activeTags} defaultPriorityId={defaultPriorityId} onTagsChanged={registerTags} defaultTaskEstimateMinutes={defaultTaskEstimateMinutes} /> : activeView === "タスクセット" ? <TaskSetManagementView taskSets={taskSets} setTaskSets={setTaskSets} projects={projects} priorities={priorityEntries} tags={activeTags} defaultPriorityId={defaultPriorityId} defaultTaskEstimateMinutes={defaultTaskEstimateMinutes} onTagsChanged={registerTags} /> : activeView === "バックログ" ? <BacklogView buckets={backlogBuckets} setBuckets={setBacklogBuckets} tasks={Object.values(taskEntities).filter((task) => !task.isDeleted)} projects={projects} priorities={priorityEntries} onEditTask={openBacklogTaskEditor} onDeleteTask={deleteBacklogTask} onReturnToToday={returnBacklogTaskToToday} readOnly={isReadOnly} externalEditor={externalEditor} onUpdateTaskNote={updateTaskNote} onOpenCommentDialog={openCommentDialog} onUpdateTaskComment={updateTaskCommentText} onDeleteTaskComment={removeTaskComment} helpRequest={backlogHelpRequest} /> : activeView === "ごみ箱" ? <TrashView buckets={backlogBuckets} tasks={trashTasks} projects={projects} priorities={priorityEntries} assignedDateByTaskId={assignedDateByTaskId} selectedTaskId={resolvedSelectedTrashTaskId} onSelectTask={setSelectedTrashTaskId} onOpenTask={openTrashTaskInfo} onRestore={restoreTrashTask} /> : activeView === "アプリ設定" ? <AppSettingsView theme={theme} onThemeChange={setTheme} defaultPlannedEndTime={defaultPlannedEndTime} onDefaultPlannedEndTimeChange={setDefaultPlannedEndTime} defaultTaskEstimateMinutes={defaultTaskEstimateMinutes} onDefaultTaskEstimateMinutesChange={setDefaultTaskEstimateMinutes} priorities={priorityEntries} defaultPriorityId={defaultPriorityId} onDefaultPriorityChange={setDefaultPriorityId} onAddPriority={addPriority} onUpdatePriority={updatePriority} onDeletePriority={deletePriority} onRestorePriority={restorePriority} onMovePriority={movePriority} breakPeriods={breakPeriods} onAddBreakPeriod={addBreakPeriod} onUpdateBreakPeriod={updateBreakPeriod} onDeleteBreakPeriod={deleteBreakPeriod} workplaces={sortedWorkplaceSettings} defaultWorkplace={defaultWorkplace} onDefaultWorkplaceChange={setDefaultWorkplace} onAddWorkplace={addWorkplace} onRenameWorkplace={renameWorkplace} onDeleteWorkplace={deleteWorkplace} onRestoreWorkplace={restoreWorkplace} tags={tagSettings} onAddTag={addTag} onRenameTag={renameTag} onDeleteTag={deleteTag} onRestoreTag={restoreTag} databasePath={databasePath} onDatabasePathChange={setDatabasePath} externalEditor={externalEditor} onExternalEditorChange={setExternalEditor} /> : <ReportView date={selectedDate} now={currentTime} timelineRange={dailyTimeline} tasks={Object.values(taskEntities)} taskIdsByDate={taskIdsByDate} executions={taskExecutions} deferrals={taskDeferrals} backlogMoves={taskBacklogMoves} projects={projects} breakPeriods={breakPeriods} deletedTagNames={deletedTagNames} isNonWorkingDate={isNonWorkingDate} onDateChange={setSelectedDate} onToday={() => setSelectedDate(localDate(today))} onChangeDateByDays={changeDate} />}
      </main>

      {(editingTask || isCreating) && editingTask && <TaskDialog key={`${taskEditContext}:${editingTask.id}`} task={editingTask} status={taskEditContext === "backlog" ? "未着手" : taskEditContext === "trash" ? getSearchTaskStatusInfo(editingTask.id, searchTaskDate, taskExecutions).status : getTaskEntry(editingTask, taskEditContext === "search" ? searchTaskDate ?? selectedDate : selectedDate, taskExecutions).status} executions={taskEditContext === "backlog" ? [] : taskExecutions.filter((execution) => execution.taskId === editingTask.id)} isCreating={isCreating} isReadOnlyView={taskEditContext === "search" || taskEditContext === "trash" || (taskEditContext === "daily" && isReadOnly && !isCreating)} isBacklogMode={taskEditContext === "backlog"} initialFocus={dialogFocus} selectedDate={taskEditContext === "search" || taskEditContext === "trash" ? searchTaskDate ?? selectedDate : selectedDate} projects={projects} priorities={priorityEntries} tags={activeTags} externalEditor={externalEditor} readOnlyNote={taskEditContext === "search" ? "検索結果のタスク情報を表示しています" : taskEditContext === "trash" ? "ごみ箱のタスク情報を表示しています" : undefined} onSave={taskEditContext === "backlog" ? saveBacklogTask : saveTask} onDelete={isCreating || taskEditContext === "search" || taskEditContext === "trash" ? undefined : taskEditContext === "backlog" ? deleteBacklogTask : isReadOnly ? undefined : deleteTask} onResetHistory={resetTaskExecutionHistoryForTask} onClose={() => { setEditingTask(null); setTaskEditContext("daily"); setSearchTaskDate(null); setIsCreating(false); setInsertPosition(null); }} />}
      {isHelpOpen && <ShortcutHelpDialog routineLoadShortcut={isPersistentApplication ? "Ctrl+L" : "Alt+L"} onClose={() => setIsHelpOpen(false)} />}
      {isTagManagerOpen && <TagVisibilityDialog tags={activeTags} visibleTags={sidebarTags} onToggle={toggleSidebarTag} onClose={() => setIsTagManagerOpen(false)} />}
      {isProjectManagerOpen && <ProjectManagerDialog projects={projects} onAdd={addProject} onUpdate={updateProject} onEnd={endProject} onRestore={restoreProject} onColorChange={updateProjectColor} onReorderProjects={reorderProjects} onClose={() => setIsProjectManagerOpen(false)} />}
      {isRoutineLoadOpen && <RoutineLoadDialog targetDate={selectedDate} occurrences={routineLoadOccurrences} taskSets={taskSets} projects={projects} priorities={priorityEntries} onConfirm={confirmRoutineLoad} onConfirmTaskSet={confirmTaskSetLoad} onClose={() => setIsRoutineLoadOpen(false)} />}
      {isDateJumpOpen && <DateJumpDialog selectedDate={selectedDate} onConfirm={(date) => { setSelectedDate(date); setIsDateJumpOpen(false); }} onClose={() => setIsDateJumpOpen(false)} />}
      {commentDialogTaskId !== null && taskEntities[commentDialogTaskId] && <TaskCommentDialog taskName={taskEntities[commentDialogTaskId].name} onConfirm={(text) => { addTaskComment(commentDialogTaskId, text, new Date().toISOString()); setCommentDialogTaskId(null); }} onClose={() => setCommentDialogTaskId(null)} />}
      </div>
    </EstimateHistoryProvider>
  );
}

type TagVisibilityDialogProps = {
  tags: string[];
  visibleTags: string[];
  onToggle: (tag: string) => void;
  onClose: () => void;
};

function TagVisibilityDialog({ tags, visibleTags, onToggle, onClose }: TagVisibilityDialogProps) {
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="task-dialog tag-manager-dialog" role="dialog" aria-modal="true" aria-labelledby="tag-manager-title">
    <div className="dialog-heading"><div><span className="dialog-kicker">SIDEBAR TAGS</span><h2 id="tag-manager-title">サイドバーに表示するタグ</h2></div><button type="button" className="dialog-close" onClick={onClose} aria-label="閉じる">×</button></div>
    <p className="dialog-description">表示したいタグを選択してください。チェックしたタグだけが左側に表示されます。</p>
    <div className="tag-visibility-list">{tags.length > 0 ? tags.map((tag) => <label className="tag-visibility-option" key={tag}><input type="checkbox" checked={visibleTags.includes(tag)} onChange={() => onToggle(tag)} /><span className="tag-visibility-name"><span>#</span>{tag}</span></label>) : <div className="tag-visibility-empty">タグを使用しているタスクまたはルーチンタスクがありません。</div>}</div>
    <div className="dialog-footer"><span className="required-note">{tags.filter((tag) => visibleTags.includes(tag)).length} 個をサイドバーに表示</span><div><button type="button" className="primary-button" onClick={onClose}>完了</button></div></div>
  </section></div>;
}

type ProjectManagerDialogProps = {
  projects: Project[];
  onAdd: (name: string, description: string) => void;
  onUpdate: (projectId: number, name: string, description: string) => void;
  onEnd: (projectId: number) => void;
  onRestore: (projectId: number) => void;
  onColorChange: (projectId: number, color: ProjectColor) => void;
  onReorderProjects: (projects: Project[]) => void;
  onClose: () => void;
};

function ProjectManagerDialog({ projects, onAdd, onUpdate, onEnd, onRestore, onColorChange, onReorderProjects, onClose }: ProjectManagerDialogProps) {
  const [newProjectName, setNewProjectName] = useState("");
  const [newProjectDescription, setNewProjectDescription] = useState("");
  const [editingProjectId, setEditingProjectId] = useState<number | null>(null);
  const [editingProjectName, setEditingProjectName] = useState("");
  const [editingProjectDescription, setEditingProjectDescription] = useState("");
  const [draggedProjectId, setDraggedProjectId] = useState<number | null>(null);
  const [projectDropTarget, setProjectDropTarget] = useState<{ id: number; position: DropPosition } | null>(null);
  const [error, setError] = useState("");
  const activeProjects = projects.filter((project) => !project.isEnded);
  const endedProjects = projects.filter((project) => project.isEnded);

  const handleProjectDragStart = (event: ReactDragEvent<HTMLButtonElement>, projectId: number) => {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", String(projectId));
    setDraggedProjectId(projectId);
    setProjectDropTarget(null);
  };

  const handleProjectDragOver = (event: ReactDragEvent<HTMLLIElement>, project: Project) => {
    if (draggedProjectId === null || draggedProjectId === project.id || project.isEnded) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const rect = event.currentTarget.getBoundingClientRect();
    const position: DropPosition = event.clientY < rect.top + rect.height / 2 ? "before" : "after";
    setProjectDropTarget({ id: project.id, position });
  };

  const handleProjectDrop = (event: ReactDragEvent<HTMLLIElement>, project: Project) => {
    if (draggedProjectId === null || draggedProjectId === project.id || project.isEnded) return;
    event.preventDefault();
    const position = projectDropTarget?.id === project.id ? projectDropTarget.position : "after";
    onReorderProjects(moveProjectRelative(projects, draggedProjectId, project.id, position));
    setDraggedProjectId(null);
    setProjectDropTarget(null);
  };

  const clearProjectDrag = () => {
    setDraggedProjectId(null);
    setProjectDropTarget(null);
  };

  const addProject = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validationError = validateProjectName(projects, newProjectName);
    if (validationError) {
      setError(validationError);
      return;
    }
    onAdd(newProjectName.trim(), newProjectDescription.trim());
    setNewProjectName("");
    setNewProjectDescription("");
    setError("");
  };

  const saveProject = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (editingProjectId === null) return;
    const validationError = validateProjectName(projects, editingProjectName, editingProjectId);
    if (validationError) {
      setError(validationError);
      return;
    }
    onUpdate(editingProjectId, editingProjectName.trim(), editingProjectDescription.trim());
    setEditingProjectId(null);
    setEditingProjectName("");
    setEditingProjectDescription("");
    setError("");
  };

  const startEditing = (project: Project) => {
    setEditingProjectId(project.id);
    setEditingProjectName(project.name);
    setEditingProjectDescription(project.description ?? "");
    setError("");
  };

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="task-dialog project-manager-dialog" role="dialog" aria-modal="true" aria-labelledby="project-manager-title">
    <div className="dialog-heading"><div><span className="dialog-kicker">PROJECTS</span><h2 id="project-manager-title">プロジェクトを管理</h2></div><button type="button" className="dialog-close" onClick={onClose} aria-label="閉じる">×</button></div>
    <p className="dialog-description">色と表示順を設定できます。終了したプロジェクトは一覧から隠れますが、関連するタスクやルーチンタスクの情報は保持されます。</p>
    <form className="project-add-form" onSubmit={addProject}>
      <label className="form-field"><span>新しいプロジェクト</span><input required value={newProjectName} onChange={(event) => { setNewProjectName(event.target.value); setError(""); }} placeholder="プロジェクト名" maxLength={60} /></label>
      <label className="form-field"><span>説明</span><textarea rows={2} value={newProjectDescription} onChange={(event) => setNewProjectDescription(event.target.value)} placeholder="任意" maxLength={500} /></label>
      <button type="submit" className="primary-button">追加</button>
    </form>
    {error && <p className="project-manager-error" role="alert">{error}</p>}
    <section className="project-manager-section" aria-labelledby="active-projects-title">
      <h3 id="active-projects-title">利用中 <span>{activeProjects.length}</span></h3>
      {activeProjects.length > 0 ? <ul className="project-management-list">{activeProjects.map((project) => {
        const dropPosition = projectDropTarget?.id === project.id ? projectDropTarget.position : null;
        return <li
          className={`project-management-row${draggedProjectId === project.id ? " dragging-row" : ""}${dropPosition ? ` drag-drop-${dropPosition}` : ""}`}
          key={project.id}
          onDragOver={(event) => handleProjectDragOver(event, project)}
          onDrop={(event) => handleProjectDrop(event, project)}
        >
        {editingProjectId === project.id ? <form className="project-rename-form" onSubmit={saveProject}>
          <label className="form-field"><span>名称</span><input autoFocus aria-label="プロジェクト名" value={editingProjectName} onChange={(event) => { setEditingProjectName(event.target.value); setError(""); }} maxLength={60} /></label>
          <label className="form-field"><span>説明</span><textarea rows={2} value={editingProjectDescription} onChange={(event) => setEditingProjectDescription(event.target.value)} maxLength={500} /></label>
          <div className="project-rename-actions"><button type="submit" className="primary-button">保存</button><button type="button" className="cancel-button" onClick={() => { setEditingProjectId(null); setError(""); }}>取消</button></div>
        </form> : <>
          <button type="button" className="drag-reorder-handle project-management-drag-handle" aria-label={`${project.name}の表示順を変更`} title="ドラッグして表示順を変更" draggable onDragStart={(event) => handleProjectDragStart(event, project.id)} onDragEnd={clearProjectDrag}>⠿</button>
          <div className="project-management-copy"><span className="project-management-name"><span className={`project-dot ${project.color}`} />{project.name}</span>{project.description && <small className="project-management-description">{project.description}</small>}</div>
          <label className="project-management-color"><span className="visually-hidden">{project.name}の色</span><select aria-label={`${project.name}の色`} value={project.color} onChange={(event) => onColorChange(project.id, event.target.value as ProjectColor)}>{projectColorOptions.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}</select></label>
          <div className="project-management-actions"><button type="button" className="text-button" onClick={() => startEditing(project)}>編集</button><button type="button" className="project-end-button" onClick={() => onEnd(project.id)}>終了</button></div>
        </>}
      </li>;
      })}</ul> : <p className="project-manager-empty">利用中のプロジェクトはありません。</p>}
      {activeProjects.length > 0 && <p className="settings-help-text">⠿ をドラッグすると左ペインのプロジェクトの表示順を変更できます。変更は自動で保存されます。</p>}
    </section>
    <section className="project-manager-section ended-projects-section" aria-labelledby="ended-projects-title">
      <h3 id="ended-projects-title">終了済み <span>{endedProjects.length}</span></h3>
      {endedProjects.length > 0 ? <ul className="project-management-list">{endedProjects.map((project) => <li className="project-management-row is-ended" key={project.id}>
        <div className="project-management-copy"><span className="project-management-name"><span className={`project-dot ${project.color}`} />{project.name}（終了）</span>{project.description && <small className="project-management-description">{project.description}</small>}</div>
        <label className="project-management-color"><span className="visually-hidden">{project.name}の色</span><select aria-label={`${project.name}の色`} value={project.color} onChange={(event) => onColorChange(project.id, event.target.value as ProjectColor)}>{projectColorOptions.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}</select></label>
        <button type="button" className="text-button" onClick={() => onRestore(project.id)}>再開</button>
      </li>)}</ul> : <p className="project-manager-empty">終了済みのプロジェクトはありません。</p>}
    </section>
    <div className="dialog-footer"><span className="required-note">プロジェクトと関連データは削除されません</span><div><button type="button" className="primary-button" onClick={onClose}>完了</button></div></div>
  </section></div>;
}

type TaskDialogProps = {
  task: Task;
  status: Status;
  executions: TaskExecution[];
  isCreating: boolean;
  isReadOnlyView: boolean;
  isBacklogMode: boolean;
  initialFocus: TaskDialogFocus;
  selectedDate: string;
  projects: Project[];
  priorities: PriorityEntry[];
  tags: string[];
  externalEditor: ExternalEditorSettings;
  readOnlyNote?: string;
  onSave: (task: Task) => void;
  onDelete?: (task: Task) => void;
  onResetHistory: (taskId: number) => void;
  onClose: () => void;
};

function TaskDialog({ task, status, executions, isCreating, isReadOnlyView, isBacklogMode, initialFocus, selectedDate, projects, priorities, tags, externalEditor, readOnlyNote, onSave, onDelete, onResetHistory, onClose }: TaskDialogProps) {
  const [draft, setDraft] = useState(task);
  const [tagInput, setTagInput] = useState(task.tags.join(", "));
  const [fixedTimeError, setFixedTimeError] = useState("");
  const [urlError, setUrlError] = useState("");
  const [triggerActionError, setTriggerActionError] = useState("");
  const [reminderError, setReminderError] = useState("");
  const [activeTab, setActiveTab] = useState<TaskDialogTab>(initialFocus === "trigger" ? "trigger" : "basic");
  const dialogTabs: TaskDialogTab[] = isBacklogMode ? ["basic", "trigger"] : ["basic", "trigger", "reminder"];
  const nameInputRef = useRef<HTMLInputElement>(null);
  const tagInputRef = useRef<HTMLInputElement>(null);
  const estimateInputRef = useRef<HTMLInputElement>(null);
  const prioritySelectRef = useRef<HTMLSelectElement>(null);
  const noteInputRef = useRef<HTMLTextAreaElement>(null);
  const triggerSelectRef = useRef<HTMLSelectElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const externalNoteEditor = useExternalNoteEditor({
    note: draft.note,
    settings: externalEditor,
    enabled: !isReadOnlyView,
    focusRef: noteInputRef,
    onApply: (text) => setDraft((current) => ({ ...current, note: text })),
  });
  const isExternalEditorOpen = externalNoteEditor.isOpen;
  const availableProjects = projects.filter((project) => !project.isEnded || project.id === task.projectId);
  const availablePriorities = [...priorities].filter((priority) => !priority.isDeleted || priority.id === task.priorityId).sort((left, right) => left.sortOrder - right.sortOrder);
  const executionHistory = [...executions].sort((left, right) => (left.startedAt ?? left.endedAt ?? "").localeCompare(right.startedAt ?? right.endedAt ?? ""));
  const executionDateLabel = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString("ja-JP", { year: "numeric", month: "numeric", day: "numeric" });

  useEffect(() => {
    if (isReadOnlyView) closeButtonRef.current?.focus();
    else if (initialFocus === "tags") tagInputRef.current?.focus();
    else if (initialFocus === "estimate") estimateInputRef.current?.focus();
    else if (initialFocus === "priority") prioritySelectRef.current?.focus();
    else if (initialFocus === "note") noteInputRef.current?.focus();
    else if (initialFocus === "trigger") triggerSelectRef.current?.focus();
    else nameInputRef.current?.focus();
  }, [initialFocus, isReadOnlyView]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isExternalEditorOpen) return;
    if (isReadOnlyView) return;
    if (!isBacklogMode) {
      const validationError = getFixedTimeValidationError(draft);
      if (validationError) {
        setFixedTimeError(validationError);
        setActiveTab("basic");
        return;
      }
    }
    setFixedTimeError("");
    const urlValidationError = validateTaskUrl(draft.url);
    if (urlValidationError) {
      setUrlError(urlValidationError);
      setActiveTab("basic");
      return;
    }
    setUrlError("");
    const reminderValidationError = isBacklogMode ? null : validateReminder(draft.reminder, selectedDate, new Date());
    if (reminderValidationError) {
      setReminderError(reminderValidationError);
      setActiveTab("reminder");
      return;
    }
    setReminderError("");
    const triggerValidationError = validateTriggerAction(draft.triggerAction) ?? validateTaskUrlForTrigger(draft.triggerAction?.type, draft.url);
    if (triggerValidationError) {
      setTriggerActionError(triggerValidationError);
      setActiveTab("trigger");
      return;
    }
    setTriggerActionError("");
    onSave({
      ...draft,
      fixedStartTime: isBacklogMode ? null : draft.fixedStartTime,
      url: normalizeTaskUrl(draft.url),
      reminder: isBacklogMode ? undefined : normalizeReminder(draft.reminder),
      tags: tagInput.split(",").map((tag) => tag.trim()).filter(Boolean),
      triggerAction: normalizeTriggerAction(draft.triggerAction) ?? undefined,
    });
  };

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><form className="task-dialog task-dialog-tabbed" role="dialog" aria-modal="true" aria-labelledby="task-dialog-title" inert={isExternalEditorOpen ? true : undefined} onSubmit={submit} onKeyDown={(event) => {
    if (isExternalEditorOpen) {
      event.preventDefault();
      return;
    }
    if (isReadOnlyView) {
      if (event.key === "Enter") event.preventDefault();
      return;
    }
    if (event.target instanceof HTMLTextAreaElement) {
      if (event.key === "Enter" && event.ctrlKey && !event.shiftKey && !event.altKey && !event.metaKey && !event.nativeEvent.isComposing) {
        event.preventDefault();
        event.currentTarget.requestSubmit();
      }
      return;
    }
    if (event.key !== "Enter" || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || event.nativeEvent.isComposing || (event.target as HTMLElement).closest("button") || (event.target as HTMLElement).getAttribute("role") === "tabpanel") return;
    event.preventDefault();
    event.currentTarget.requestSubmit();
  }}>
    <div className="dialog-heading"><div><span className="dialog-kicker">TASK DETAILS</span><h2 id="task-dialog-title">{isCreating ? "タスクを追加" : isReadOnlyView ? "タスク情報" : "タスクを編集"}</h2></div><button ref={closeButtonRef} type="button" className="dialog-close" onClick={onClose} aria-label="閉じる">×</button></div>
    <TaskDialogTabBar idPrefix="task-dialog" activeTab={activeTab} onChange={setActiveTab} label="タスク設定" tabs={dialogTabs} triggerConfigured={Boolean(draft.triggerAction)} reminderConfigured={Boolean(draft.reminder)} />
    <div className="task-dialog-tab-panel" role="tabpanel" id="task-dialog-panel-basic" aria-labelledby="task-dialog-tab-basic" tabIndex={0} hidden={activeTab !== "basic"}>
      <label className="form-field"><span>タスク名 {!isReadOnlyView && <i>*</i>}</span><input ref={nameInputRef} required={!isReadOnlyView} readOnly={isReadOnlyView} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} onInvalid={() => { setActiveTab("basic"); requestAnimationFrame(() => nameInputRef.current?.focus()); }} placeholder="例：資料を作成する" /></label>
      <label className="form-field"><span>URL</span><input value={draft.url ?? ""} readOnly={isReadOnlyView} onChange={(event) => { setDraft({ ...draft, url: event.target.value }); setUrlError(""); }} placeholder="https://example.com/..." /></label>
      {urlError && <p className="task-form-error" role="alert">{urlError}</p>}
      <div className="form-row"><label className="form-field"><span>プロジェクト</span><select disabled={isReadOnlyView} value={draft.projectId} onChange={(event) => setDraft({ ...draft, projectId: Number(event.target.value) })}>{availableProjects.map((project) => <option key={project.id} value={project.id}>{project.name}{project.isEnded ? "（終了）" : ""}</option>)}</select></label><label className="form-field"><span>優先度</span><select ref={prioritySelectRef} disabled={isReadOnlyView} value={draft.priorityId} onChange={(event) => setDraft({ ...draft, priorityId: Number(event.target.value) })}>{availablePriorities.map((priority) => <option key={priority.id} value={priority.id}>{priority.name}{priority.isDeleted ? "（削除済み）" : ""}</option>)}</select></label></div>
      <div className="form-row"><label className="form-field"><span>見積もり（分）</span><input ref={estimateInputRef} type="number" min="1" disabled={isReadOnlyView} value={draft.estimate} onChange={(event) => setDraft({ ...draft, estimate: Number(event.target.value) })} onInvalid={(event) => { setActiveTab("basic"); const input = event.currentTarget; requestAnimationFrame(() => input.focus()); }} /></label>{!isBacklogMode && <label className="form-field"><span>状態</span><input value={status} readOnly /></label>}</div>
      {!isBacklogMode && <FixedStartTimeField value={draft.fixedStartTime} disabled={isReadOnlyView} onChange={(fixedStartTime) => { setDraft({ ...draft, fixedStartTime }); setFixedTimeError(""); }} />}
      {!isBacklogMode && <label className="task-option-toggle"><input type="checkbox" checked={Boolean(draft.noScreenLockInterrupt)} disabled={isReadOnlyView} onChange={(event) => setDraft({ ...draft, noScreenLockInterrupt: event.target.checked })} /><span>スクリーンロック中も中断しない</span></label>}
      {fixedTimeError && <p className="task-form-error" role="alert">{fixedTimeError}</p>}
      <div className="form-field"><label htmlFor="task-dialog-tag-input">タグ <small>カンマ区切り</small></label><TagSuggestionInput id="task-dialog-tag-input" inputRef={tagInputRef} readOnly={isReadOnlyView} value={tagInput} onChange={setTagInput} tags={tags} placeholder="設計, 集中" /></div>
      <NoteField label="備考（メモ）" textareaRef={noteInputRef} value={draft.note} onChange={(note) => { setDraft((current) => ({ ...current, note })); externalNoteEditor.setError(""); }} readOnly={isReadOnlyView} placeholder="タスクの補足情報" onExternalEdit={externalNoteEditor.launch} externalEditorAvailable={!isReadOnlyView && isExternalEditorConfigured(externalEditor)} externalEditorError={externalNoteEditor.error} flashNonce={externalNoteEditor.flashNonce} />
      {!isCreating && !isBacklogMode && <section className="task-execution-history" aria-label="実行履歴">
        <div className="task-execution-history-header"><h3>実行履歴</h3>{!isReadOnlyView && executionHistory.length > 0 && <button type="button" className="task-execution-reset-button" onClick={() => { if (!window.confirm("このタスクの実行履歴をすべて削除して状態を未着手に戻します。よろしいですか？")) return; onResetHistory(task.id); }}>履歴をリセット</button>}</div>
        {executionHistory.length > 0 ? <ol className="task-execution-list">{executionHistory.map((execution) => <li className="task-execution-row" key={execution.id}>
          <strong>{executionDateLabel(execution.workDate)} ・ {execution.status}</strong>
          <span>開始 {formatExecutionClock(execution.startedAt) || "—"}</span>
          <span>終了 {formatExecutionClock(execution.endedAt) || "—"}</span>
        </li>)}</ol> : <p className="task-execution-empty">実行履歴はありません。</p>}
      </section>}
    </div>
    <div className="task-dialog-tab-panel" role="tabpanel" id="task-dialog-panel-trigger" aria-labelledby="task-dialog-tab-trigger" tabIndex={0} hidden={activeTab !== "trigger"}>
      <TriggerActionField selectRef={triggerSelectRef} value={draft.triggerAction} disabled={isReadOnlyView} onChange={(triggerAction) => { setDraft({ ...draft, triggerAction: triggerAction ?? undefined }); setTriggerActionError(""); }} />
      {triggerActionError && <p className="task-form-error" role="alert">{triggerActionError}</p>}
    </div>
    {!isBacklogMode && <div className="task-dialog-tab-panel" role="tabpanel" id="task-dialog-panel-reminder" aria-labelledby="task-dialog-tab-reminder" tabIndex={0} hidden={activeTab !== "reminder"}>
      <ReminderField value={draft.reminder} disabled={isReadOnlyView} error={reminderError} onChange={(reminder) => { setDraft({ ...draft, reminder: reminder ?? undefined }); setReminderError(""); }} />
    </div>}
    <div className="dialog-footer">{!isReadOnlyView && onDelete && <button type="button" className="delete-button" onClick={() => { onDelete(task); onClose(); }}>削除</button>}<span className="required-note">{isReadOnlyView ? readOnlyNote ?? "過去日のタスク情報を表示しています" : <>{onDelete ? null : <><i>*</i> 必須項目 ・ </>}メモ：Enterで改行／Ctrl+Enterで確定（その他はEnterで確定）</>}</span><div>{isReadOnlyView ? <button type="button" className="cancel-button" onClick={onClose}>閉じる</button> : <><button type="button" className="cancel-button" onClick={onClose}>キャンセル</button><button type="submit" className="primary-button">{isCreating ? "追加する" : "変更を保存"}</button></>}</div></div>
  </form>
  <ExternalEditorBlocker open={isExternalEditorOpen} />
</div>;
}

type RoutineLoadDialogProps = {
  targetDate: string;
  occurrences: RoutineLoadOccurrence[];
  taskSets: TaskSet[];
  projects: Project[];
  priorities: PriorityEntry[];
  onConfirm: () => void;
  onConfirmTaskSet: (taskSetId: number, selectedTaskIds: number[]) => void;
  onClose: () => void;
};

function RoutineLoadDialog({ targetDate, occurrences, taskSets, projects, priorities, onConfirm, onConfirmTaskSet, onClose }: RoutineLoadDialogProps) {
  const [activeTab, setActiveTab] = useState<"routines" | "taskSets">("routines");
  const [selectedTaskSetId, setSelectedTaskSetId] = useState<number | null>(taskSets[0]?.id ?? null);
  const [selectedTaskIds, setSelectedTaskIds] = useState<number[]>(taskSets[0]?.tasks.map((task) => task.id) ?? []);
  const [focusedTaskSetPane, setFocusedTaskSetPane] = useState<"taskSets" | "tasks">("taskSets");
  const [focusedTaskIndex, setFocusedTaskIndex] = useState(0);
  const taskSetOptionRefs = useRef(new Map<number, HTMLButtonElement>());
  const taskCheckboxRefs = useRef(new Map<number, HTMLInputElement>());
  const taskListRef = useRef<HTMLDivElement>(null);
  const dateLabel = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString("ja-JP", { year: "numeric", month: "long", day: "numeric", weekday: "short" });
  const availableCount = occurrences.filter((occurrence) => !occurrence.loaded).length;
  const loadedCount = occurrences.length - availableCount;
  const selectedTaskSet = taskSets.find((taskSet) => taskSet.id === selectedTaskSetId) ?? null;
  const selectedTaskCount = selectedTaskSet?.tasks.filter((task) => selectedTaskIds.includes(task.id)).length ?? 0;
  const allTasksSelected = selectedTaskSet !== null && selectedTaskSet.tasks.length > 0 && selectedTaskCount === selectedTaskSet.tasks.length;
  const activePriorities = [...priorities].filter((priority) => !priority.isDeleted).sort((left, right) => left.sortOrder - right.sortOrder);
  const priorityById = new Map(priorities.map((priority) => [priority.id, priority]));
  const priorityRankClass = (priorityId: number) => {
    const rank = activePriorities.findIndex((priority) => priority.id === priorityId);
    return rank < 0 ? "priority-rank-deleted" : `priority-rank-${Math.min(rank, 2)}`;
  };

  useEffect(() => {
    if (activeTab !== "taskSets") return;
    if (focusedTaskSetPane === "taskSets") {
      if (selectedTaskSetId !== null) taskSetOptionRefs.current.get(selectedTaskSetId)?.focus();
      return;
    }
    const task = selectedTaskSet?.tasks[focusedTaskIndex];
    if (task) taskCheckboxRefs.current.get(task.id)?.focus();
    else taskListRef.current?.focus();
  }, [activeTab, focusedTaskIndex, focusedTaskSetPane, selectedTaskSet, selectedTaskSetId]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isButtonOrLink = Boolean(target?.closest("button, a[href]"));

      if (event.key === "Enter" && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey && !event.isComposing) {
        const isTaskSetOption = Boolean(target?.closest("[data-task-set-option]"));
        if (!shouldConfirmTaskLoadOnEnter(activeTab, focusedTaskSetPane, isButtonOrLink, isTaskSetOption)) return;
        event.preventDefault();
        if (activeTab === "routines") {
          if (availableCount > 0) onConfirm();
        } else if (selectedTaskSet && selectedTaskCount > 0) {
          onConfirmTaskSet(selectedTaskSet.id, selectedTaskIds);
        }
        return;
      }

      if (target?.closest("input:not([type='checkbox']), textarea, select, [contenteditable='true']") || event.ctrlKey || event.metaKey || event.altKey) return;

      const key = event.key.toLowerCase();
      const navigationAction = getTaskLoadNavigationAction(activeTab, focusedTaskSetPane, event.key);
      if (navigationAction) {
        if (navigationAction.activeTab) setActiveTab(navigationAction.activeTab);
        if (navigationAction.focusedTaskSetPane) setFocusedTaskSetPane(navigationAction.focusedTaskSetPane);
        event.preventDefault();
        return;
      }
      if (activeTab !== "taskSets") return;

      if (focusedTaskSetPane === "tasks") {
        if (key === "a" && selectedTaskSet) {
          setSelectedTaskIds(selectedTaskSet.tasks.map((task) => task.id));
          event.preventDefault();
          return;
        }
        if (key === "u") {
          setSelectedTaskIds([]);
          event.preventDefault();
          return;
        }
        if (key === "arrowup" || key === "arrowdown" || key === "j" || key === "k") {
          const taskCount = selectedTaskSet?.tasks.length ?? 0;
          if (taskCount > 0) {
            const movesDown = key === "arrowdown" || key === "j";
            setFocusedTaskIndex((currentIndex) => Math.max(0, Math.min(taskCount - 1, currentIndex + (movesDown ? 1 : -1))));
          }
          event.preventDefault();
        }
        return;
      }

      if (key === "arrowup" || key === "arrowdown" || key === "j" || key === "k") {
        if (taskSets.length > 0) {
          const selectedIndex = taskSets.findIndex((taskSet) => taskSet.id === selectedTaskSetId);
          const currentIndex = selectedIndex < 0 ? 0 : selectedIndex;
          const movesDown = key === "arrowdown" || key === "j";
          const nextIndex = Math.max(0, Math.min(taskSets.length - 1, currentIndex + (movesDown ? 1 : -1)));
          const nextTaskSet = taskSets[nextIndex];
          if (nextTaskSet.id !== selectedTaskSetId) {
            setSelectedTaskSetId(nextTaskSet.id);
            setSelectedTaskIds(nextTaskSet.tasks.map((task) => task.id));
            setFocusedTaskIndex(0);
          }
        }
        event.preventDefault();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeTab, availableCount, focusedTaskSetPane, onConfirm, onConfirmTaskSet, selectedTaskCount, selectedTaskIds, selectedTaskSet, selectedTaskSetId, taskSets]);

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="task-dialog routine-load-dialog" role="dialog" aria-modal="true" aria-labelledby="routine-load-title">
    <div className="dialog-heading"><div><span className="dialog-kicker">LOAD TASKS</span><h2 id="routine-load-title">タスクをロード</h2></div><button type="button" className="dialog-close" onClick={onClose} aria-label="閉じる">×</button></div>
    <p className="routine-load-date">{dateLabel(targetDate)}に追加するタスク</p>
    <div className="task-load-tabs" aria-label="ロードするタスクの種類">
      <button type="button" aria-pressed={activeTab === "routines"} className={activeTab === "routines" ? "selected" : ""} onClick={() => setActiveTab("routines")}>ルーチンタスク</button>
      <button type="button" aria-pressed={activeTab === "taskSets"} className={activeTab === "taskSets" ? "selected" : ""} onClick={() => { setActiveTab("taskSets"); setFocusedTaskSetPane("taskSets"); }}>タスクセット</button>
    </div>
    {activeTab === "routines" ? <>
      {occurrences.length > 0 ? <div className="routine-load-list">{occurrences.map(({ routine, scheduledDate, loaded }) => <article className="routine-load-item" key={`${routine.id}:${scheduledDate}`}>
        <div className="routine-load-item-heading"><strong>{routine.name}</strong><span className="routine-load-item-badges">{loaded && <span className="routine-loaded-badge">ロード済み</span>}<span className={`priority ${priorityRankClass(routine.priorityId)}`}>{priorityById.get(routine.priorityId)?.name ?? "不明"}{priorityById.get(routine.priorityId)?.isDeleted ? "（削除済み）" : ""}</span></span></div>
        <div className="routine-load-item-meta">{getProjectLabelForId(projects, routine.projectId)} ・ {routine.estimate}分{routine.fixedStartTime ? ` ・ 固定 ${routine.fixedStartTime}` : ""}{routine.tags.length > 0 ? ` ・ ${routine.tags.join("、")}` : ""}</div>
        {routine.note && <TaskNote note={routine.note} variant="preview" />}
        {scheduledDate !== targetDate && <span className="routine-shift-note">{dateLabel(scheduledDate)}分を{scheduledDate < targetDate ? "延期" : "前倒し"}</span>}
      </article>)}</div> : <div className="routine-load-empty"><strong>追加できるルーチンタスクはありません</strong><p>日付条件、作業場所、非稼働日の設定をご確認ください。</p></div>}
      <div className="dialog-footer"><span className="required-note">新規追加 {availableCount} 件 / ロード済み {loadedCount} 件 ・ Enterで追加 ・ ←/H・→/Lで切替 ・ Escでキャンセル</span><div><button type="button" className="cancel-button" onClick={onClose}>キャンセル</button><button type="button" className="primary-button" onClick={onConfirm} disabled={availableCount === 0}>追加する</button></div></div>
    </> : <>
      {taskSets.length > 0 ? <div className="task-set-load-layout">
        <div className="task-set-load-options" aria-label="タスクセット一覧">{taskSets.map((taskSet) => <button type="button" data-task-set-option="true" aria-pressed={selectedTaskSetId === taskSet.id} key={taskSet.id} ref={(element) => { if (element) taskSetOptionRefs.current.set(taskSet.id, element); else taskSetOptionRefs.current.delete(taskSet.id); }} className={selectedTaskSetId === taskSet.id ? "selected" : ""} onFocus={() => setFocusedTaskSetPane("taskSets")} onClick={() => { if (selectedTaskSetId !== taskSet.id) { setSelectedTaskSetId(taskSet.id); setSelectedTaskIds(taskSet.tasks.map((task) => task.id)); setFocusedTaskIndex(0); } }}><strong>{taskSet.name}</strong><span>{taskSet.tasks.length} 件</span></button>)}</div>
        {selectedTaskSet ? <div ref={taskListRef} className="task-set-load-preview" role="group" aria-label={`${selectedTaskSet.name}のタスク`} tabIndex={-1} onFocus={() => setFocusedTaskSetPane("tasks")}><div className="task-set-load-preview-heading"><strong className="task-set-load-name">{selectedTaskSet.name}</strong><div className="task-set-load-selection"><button type="button" onFocus={() => setFocusedTaskSetPane("tasks")} onClick={() => setSelectedTaskIds(selectedTaskSet.tasks.map((task) => task.id))} disabled={allTasksSelected || selectedTaskSet.tasks.length === 0}>全選択</button><button type="button" onFocus={() => setFocusedTaskSetPane("tasks")} onClick={() => setSelectedTaskIds([])} disabled={selectedTaskCount === 0}>全選択解除</button></div></div>{selectedTaskSet.tasks.length > 0 ? <div className="routine-load-list">
          {selectedTaskSet.tasks.map((task, index) => <article className="routine-load-item task-set-load-item" key={task.id}>
            <label className="task-set-load-checkbox"><input type="checkbox" aria-label={`${task.name}をロード`} checked={selectedTaskIds.includes(task.id)} ref={(element) => { if (element) taskCheckboxRefs.current.set(task.id, element); else taskCheckboxRefs.current.delete(task.id); }} onFocus={() => { setFocusedTaskSetPane("tasks"); setFocusedTaskIndex(index); }} onChange={(event) => setSelectedTaskIds((current) => event.target.checked ? [...current, task.id] : current.filter((id) => id !== task.id))} /></label>
            <div className="task-set-load-task-content"><div className="routine-load-item-heading"><strong>{task.name}</strong><span className={`priority ${priorityRankClass(task.priorityId)}`}>{priorityById.get(task.priorityId)?.name ?? "不明"}{priorityById.get(task.priorityId)?.isDeleted ? "（削除済み）" : ""}</span></div>
              <div className="routine-load-item-meta">{getProjectLabelForId(projects, task.projectId)} ・ {task.estimate}分{task.fixedStartTime ? ` ・ 固定 ${task.fixedStartTime}` : ""}{task.tags.length > 0 ? ` ・ ${task.tags.join("、")}` : ""}</div>
              {task.note && <TaskNote note={task.note} variant="preview" />}</div>
          </article>)}</div> : <div className="routine-load-empty"><strong>このセットにタスクがありません</strong><p>タスクセット管理画面でタスクを追加してください。</p></div>}</div> : null}
      </div> : <div className="routine-load-empty"><strong>タスクセットがありません</strong><p>左ペインの「タスクセット」からセットを登録してください。</p></div>}
      <div className="dialog-footer"><span className="required-note">セット内 {selectedTaskCount}/{selectedTaskSet?.tasks.length ?? 0}件 ・ ←/H・→/L 前後移動 ・ J/K 項目 ・ Space 切替 ・ A/U 全/解除 ・ Enter 追加</span><div><button type="button" className="cancel-button" onClick={onClose}>キャンセル</button><button type="button" className="primary-button" onClick={() => selectedTaskSet && onConfirmTaskSet(selectedTaskSet.id, selectedTaskIds)} disabled={selectedTaskCount === 0}>追加する</button></div></div>
    </>}
  </section></div>;
}

type DateJumpDialogProps = {
  selectedDate: string;
  onConfirm: (date: string) => void;
  onClose: () => void;
};

function DateJumpDialog({ selectedDate, onConfirm, onClose }: DateJumpDialogProps) {
  const [input, setInput] = useState(selectedDate);
  const [error, setError] = useState("");
  const parsedDate = parseJumpDate(input);
  const validationError = input.trim() && !parsedDate ? "YYYY-MM-DD、YYYYMMDD、YYYY/MM/DD のいずれかで有効な日付を入力してください。" : "";

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!parsedDate) {
      setError("YYYY-MM-DD、YYYYMMDD、YYYY/MM/DD のいずれかで有効な日付を入力してください。");
      return;
    }
    onConfirm(parsedDate);
  };

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><form className="task-dialog date-jump-dialog" role="dialog" aria-modal="true" aria-labelledby="date-jump-title" onSubmit={submit}>
    <div className="dialog-heading"><div><span className="dialog-kicker">JUMP TO DATE</span><h2 id="date-jump-title">日付を指定して移動</h2></div><button type="button" className="dialog-close" onClick={onClose} aria-label="閉じる">×</button></div>
    <p className="dialog-description">移動先の日付を入力してください。YYYY-MM-DD、YYYYMMDD、YYYY/MM/DD のいずれの形式も使えます。</p>
    <label className="form-field"><span>日付</span><input autoFocus aria-label="移動先の日付" value={input} onChange={(event) => { setInput(event.target.value); setError(""); }} placeholder="YYYY-MM-DD / YYYYMMDD / YYYY/MM/DD" /></label>
    <label className="form-field"><span>カレンダーから選択</span><input type="date" aria-label="カレンダーから日付を選択" value={parsedDate ?? ""} onChange={(event) => { setInput(event.target.value); setError(""); }} /></label>
    {(error || validationError) && <p className="task-form-error" role="alert">{error || validationError}</p>}
    <div className="dialog-footer"><span className="required-note">Escで閉じる</span><div><button type="button" className="cancel-button" onClick={onClose}>キャンセル</button><button type="submit" className="primary-button" disabled={!parsedDate}>移動する</button></div></div>
  </form></div>;
}

function ShortcutHelpDialog({ routineLoadShortcut, onClose }: { routineLoadShortcut: string; onClose: () => void }) {
  const shortcuts = [
    ["gt", "レポートでは当日レポートへ移動。当日のレポートでは今日のタスク画面へ戻る。今日のタスク滞在中は当日に移動"],
    ["gr", "レポート画面へ移動"],
    ["gc", "カレンダー画面へ移動"],
    ["gu", "ルーチンタスク画面へ移動"],
    ["gs", "タスクセット画面へ移動"],
    ["gb", "バックログ画面へ移動"],
    ["gf", "検索画面へ移動"],
    ["gd", "ごみ箱画面へ移動"],
    ["ga", "アプリ設定画面へ移動"],
    ["↓ / → / j", "次のタスクを選択"],
    ["↑ / ← / k", "前のタスクを選択"],
    ["Shift+J", "選択タスクを一つ下へ移動"],
    ["Shift+K", "選択タスクを一つ上へ移動"],
    ["gJ", "日付を指定して移動"],
    ["Ctrl+J", "日付を指定して移動"],
    ["p", "固定時刻タスクを除き、今日の未着手・中断タスクを翌日に延期／過去日の未完了タスクを今日に移動"],
    ["b", "選択中の未完了タスクをバックログのInboxへ移動"],
    ["gg", "先頭のタスクを選択"],
    ["Shift+G", "末尾のタスクを選択"],
    ["Home", "先頭のタスクを選択"],
    ["End", "末尾のタスクを選択"],
    ["Delete", "選択中のタスクを削除（作業中を除く）"],
    [routineLoadShortcut, "選択日のルーチンタスク／タスクセットをロード"],
    ["Ctrl+E", "予定終業時刻欄にフォーカス"],
    ["s", "タスクを開始／再開"],
    ["c", "タスクを中断"],
    ["Shift+U", "選択中タスクのURLを開く"],
    ["o", "選択行の後に挿入（未選択時は追加）"],
    ["Shift+O", "選択行の前に挿入（未選択時は追加）"],
    ["r", "タスク名を編集"],
    ["tl", "選択日のルーチンタスク／タスクセットをロード"],
    ["te", "見積もり時間を編集"],
    ["tp", "優先度を編集"],
    ["ta", "トリガーアクションを編集"],
    ["tm", "備考（メモ）を編集"],
    ["tc", "選択タスクにコメントを追加"],
    ["Ctrl+I", "メモ欄にフォーカス中、外部エディタで編集"],
    ["tt", "タグを編集"],
    ["?", "このヘルプを表示"],
    ["d", "選択中の作業中タスクを即時完了"],
    ["dd", "現在行のタスクを削除（作業中を除く）"],
    ["e", "タスクの詳細を編集（ごみ箱では読み取り専用のタスク情報を表示）"],
    ["y", "選択タスクのメモとコメント欄を右側に表示／非表示"],
    ["Shift+, (<)", "前日に移動（タスク一覧・レポート）"],
    ["Shift+. (>)", "翌日に移動（タスク一覧・レポート）"],
    ["zh", "完了・延期・バックログ移動分を非表示を切り替える"],
    ["/", "タスク名の検索欄にフォーカス"],
    ["Esc", "入力欄のフォーカスを外す／ダイアログを閉じる"],
  ];

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="task-dialog shortcut-dialog" role="dialog" aria-modal="true" aria-labelledby="shortcut-dialog-title">
    <div className="dialog-heading"><div><span className="dialog-kicker">KEYBOARD SHORTCUTS</span><h2 id="shortcut-dialog-title">キーボードショートカット</h2></div><button type="button" className="dialog-close" onClick={onClose} aria-label="閉じる">×</button></div>
    <div className="shortcut-list">{shortcuts.map(([key, description]) => <div className="shortcut-row" key={key}><kbd>{key}</kbd><span>{description}</span></div>)}</div>
    <p className="dialog-description">ルーチンタスク画面とタスクセット画面では、j / k ・ ↑ / ↓ でカーソル移動、Shift+J / Shift+K ・ Shift+↑ / Shift+↓ で並べ替え、e で編集、Delete で削除、gg / Shift+G で先頭・末尾へ移動できます。</p>
    <div className="dialog-footer"><span className="required-note">Escで閉じる</span><div><button type="button" className="primary-button" onClick={onClose}>閉じる</button></div></div>
  </section></div>;
}

export default App;

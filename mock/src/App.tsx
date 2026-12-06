import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { CalendarAdminView, RoutineManagementView, defaultWorkplace, initialProjects, initialRoutineTemplates, initialWorkplaces, type Project, type RoutineTemplate } from "./AdminViews";
import { appSettings } from "./appSettings";
import { getRoutineOccurrencesForDate, type RoutineOccurrence } from "./routineSchedule";

type Status = "未着手" | "作業中" | "中断" | "完了";
type Priority = "高" | "中" | "低";

type Task = {
  id: number;
  name: string;
  projectId: number;
  tags: string[];
  priority: Priority;
  estimate: number;
  note: string;
  start: string;
  end: string;
  status: Status;
  routineId?: number;
  routineScheduledDate?: string;
};

type RoutineLoadOccurrence = RoutineOccurrence & { loaded: boolean };

const initialTasks: Task[] = [
  { id: 1, name: "新しい画面のワイヤーフレームを作る", projectId: 1, tags: ["設計", "集中"], priority: "高", estimate: 60, note: "", start: "09:12", end: "", status: "作業中" },
  { id: 2, name: "週次ミーティングの議事録をまとめる", projectId: 2, tags: ["定例"], priority: "中", estimate: 30, note: "", start: "", end: "", status: "未着手" },
  { id: 3, name: "SQLite のテーブル設計を見直す", projectId: 1, tags: ["設計", "調査"], priority: "高", estimate: 45, note: "", start: "", end: "", status: "未着手" },
  { id: 4, name: "メールを確認して返信する", projectId: 2, tags: ["ルーティン"], priority: "低", estimate: 20, note: "", start: "10:05", end: "", status: "中断" },
  { id: 5, name: "参考資料をフォルダーに整理する", projectId: 3, tags: ["整理"], priority: "低", estimate: 25, note: "", start: "08:40", end: "09:03", status: "完了" },
];

const projectColors: Record<string, string> = {
  "mytasks 開発": "violet",
  "事務作業": "blue",
  "個人": "orange",
  "学習": "green",
};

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

function App() {
  const [currentTime, setCurrentTime] = useState(() => new Date());
  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(initialTasks[0]?.id ?? null);
  const [selectedDate, setSelectedDate] = useState(localDate(today));
  const [taskLists, setTaskLists] = useState<Record<string, Task[]>>(() => ({ [localDate(today)]: initialTasks }));
  const [plannedEndTimes, setPlannedEndTimes] = useState<Record<string, string>>({});
  const [query, setQuery] = useState("");
  const [hideCompleted, setHideCompleted] = useState(true);
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(null);
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [sidebarTags, setSidebarTags] = useState<string[]>([]);
  const [activeView, setActiveView] = useState("今日のタスク");
  const [calendarYear, setCalendarYear] = useState(today.getFullYear());
  const [calendarSelectedDate, setCalendarSelectedDate] = useState(localDate(today));
  const [nonWorkingDates, setNonWorkingDates] = useState<Set<string>>(new Set());
  const [workplaceByDate, setWorkplaceByDate] = useState<Record<string, string>>({});
  const [routines, setRoutines] = useState<RoutineTemplate[]>(initialRoutineTemplates);
  const [projects, setProjects] = useState<Project[]>(initialProjects);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [isRoutineLoadOpen, setIsRoutineLoadOpen] = useState(false);
  const [isTagManagerOpen, setIsTagManagerOpen] = useState(false);
  const [isProjectManagerOpen, setIsProjectManagerOpen] = useState(false);
  const [dialogFocus, setDialogFocus] = useState<"name" | "tags">("name");
  const [insertPosition, setInsertPosition] = useState<{ taskId: number | null; position: "before" | "after" } | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const plannedEndTimeInputRef = useRef<HTMLInputElement>(null);
  const selectedRowRef = useRef<HTMLTableRowElement>(null);
  const scrollModeRef = useRef<"page-top" | null>(null);
  const pendingShortcutRef = useRef<{ key: "g" | "d"; timeout: number; suppressDouble?: boolean } | null>(null);
  const activeProjects = projects.filter((project) => !project.isEnded);
  const getProject = (projectId: number) => projects.find((project) => project.id === projectId);
  const getProjectLabel = (projectId: number) => getProjectLabelForId(projects, projectId);
  const isReadOnly = selectedDate < localDate(today);
  const tasks = taskLists[selectedDate] ?? [];
  const plannedEndTime = plannedEndTimes[selectedDate] ?? appSettings.defaultPlannedEndTime;
  const parsedPlannedEndTime = parseClockTime(plannedEndTime) ?? parseClockTime(appSettings.defaultPlannedEndTime)!;
  const plannedEndDateTime = new Date(currentTime);
  plannedEndDateTime.setHours(parsedPlannedEndTime.hours, parsedPlannedEndTime.minutes, 0, 0);
  const timeUntilPlannedEnd = plannedEndDateTime.getTime() - currentTime.getTime();
  const timeDifferenceMinutes = Math.ceil(Math.abs(timeUntilPlannedEnd) / 60_000);
  const currentClockLabel = currentTime.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", hour12: false });
  const setTasks = (updater: (current: Task[]) => Task[]) => {
    setTaskLists((current) => ({ ...current, [selectedDate]: updater(current[selectedDate] ?? []) }));
  };
  const updatePlannedEndTime = (value: string) => {
    setPlannedEndTimes((current) => ({ ...current, [selectedDate]: formatClockInput(value) }));
  };
  const commitPlannedEndTime = (value: string) => {
    const formatted = formatClockInput(value);
    setPlannedEndTimes((current) => {
      if (parseClockTime(formatted)) return { ...current, [selectedDate]: formatted };
      const next = { ...current };
      delete next[selectedDate];
      return next;
    });
  };

  useEffect(() => {
    const timer = window.setInterval(() => setCurrentTime(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const visibleTasks = useMemo(() => tasks.filter((task) => {
    const matchesText = `${task.name} ${getProjectLabel(task.projectId)} ${task.tags.join(" ")}`.toLowerCase().includes(query.toLowerCase());
    const matchesProject = selectedProjectId === null || task.projectId === selectedProjectId;
    const matchesTag = selectedTag === null || task.tags.includes(selectedTag);
    const matchesStatus = !hideCompleted || task.status !== "完了";
    return matchesText && matchesProject && matchesTag && matchesStatus;
  }), [tasks, query, selectedProjectId, selectedTag, hideCompleted, projects]);

  const selectedTask = visibleTasks.find((task) => task.id === selectedTaskId) ?? visibleTasks[0] ?? null;

  const routineLoadOccurrences = useMemo(() => {
    const alreadyLoaded = new Set(tasks
      .filter((task) => task.routineId !== undefined && task.routineScheduledDate)
      .map((task) => `${task.routineId}:${task.routineScheduledDate}`));
    return getRoutineOccurrencesForDate(routines, selectedDate, nonWorkingDates, workplaceByDate, defaultWorkplace)
      .map((occurrence): RoutineLoadOccurrence => ({
        ...occurrence,
        loaded: alreadyLoaded.has(`${occurrence.routine.id}:${occurrence.scheduledDate}`),
      }));
  }, [defaultWorkplace, nonWorkingDates, routines, selectedDate, tasks, workplaceByDate]);

  const forecastTimes = useMemo(() => {
    if (selectedDate !== localDate(currentTime)) return new Map<number, { start: string; end: string; exceedsPlannedEnd: boolean }>();
    const pendingTasks = tasks.filter((task) => task.status !== "完了");
    const activeTask = pendingTasks.find((task) => task.status === "作業中");
    const orderedTasks = activeTask
      ? [activeTask, ...pendingTasks.filter((task) => task.id !== activeTask.id)]
      : pendingTasks;
    const plannedEnd = new Date(currentTime);
    plannedEnd.setHours(parsedPlannedEndTime.hours, parsedPlannedEndTime.minutes, 0, 0);
    const forecasts = new Map<number, { start: string; end: string; exceedsPlannedEnd: boolean }>();
    let cursor = new Date(currentTime);

    orderedTasks.forEach((task) => {
      const start = new Date(cursor);
      cursor = new Date(cursor.getTime() + task.estimate * 60_000);
      forecasts.set(task.id, {
        start: forecastTimeLabel(start, currentTime),
        end: forecastTimeLabel(cursor, currentTime),
        exceedsPlannedEnd: cursor.getTime() > plannedEnd.getTime(),
      });
    });

    return forecasts;
  }, [tasks, currentTime, selectedDate, parsedPlannedEndTime.hours, parsedPlannedEndTime.minutes]);

  useEffect(() => {
    if (selectedTask && selectedTask.id !== selectedTaskId) setSelectedTaskId(selectedTask.id);
    if (!selectedTask && selectedTaskId !== null) setSelectedTaskId(null);
  }, [selectedTask, selectedTaskId]);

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
  const totalEstimate = tasks.filter((task) => task.status !== "完了").reduce((total, task) => total + task.estimate, 0);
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

  const activateTask = (current: Task[], taskId: number, now: string) => current.map((item) => {
    if (item.id === taskId) return { ...item, status: "作業中" as const, start: item.start || now, end: "" };
    if (item.status === "作業中") return { ...item, status: "中断" as const, end: "" };
    return item;
  });

  const updateStatus = (task: Task) => {
    if (isReadOnly) return;
    const now = new Date().toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", hour12: false });
    const nextStatus: Status = task.status === "未着手" || task.status === "中断" ? "作業中" : task.status === "作業中" ? "中断" : "完了";
    if (nextStatus === "作業中") {
      setTasks((current) => activateTask(current, task.id, now));
      return;
    }
    setTasks((current) => current.map((item) => item.id === task.id
      ? { ...item, status: nextStatus, end: nextStatus === "完了" ? now : "" }
      : item));
  };

  const startTask = (task: Task) => {
    if (isReadOnly || task.status === "完了") return;
    const now = new Date().toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", hour12: false });
    setTasks((current) => activateTask(current, task.id, now));
  };

  const pauseTask = (task: Task) => {
    if (isReadOnly || task.status !== "作業中") return;
    setTasks((current) => current.map((item) => item.id === task.id ? { ...item, status: "中断", end: "" } : item));
  };

  const finishTask = (task: Task) => {
    if (isReadOnly) return;
    const now = new Date().toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", hour12: false });
    setTasks((current) => current.map((item) => item.id === task.id ? { ...item, status: "完了", end: now } : item));
  };

  const saveTask = (task: Task) => {
    setTasks((current) => {
      const now = new Date().toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", hour12: false });
      const taskToSave = task.status === "作業中" ? { ...task, start: task.start || now, end: "" } : task;
      const nextTasks = task.status === "作業中" ? activateTask(current, task.id, now) : current;
      const exists = nextTasks.some((item) => item.id === task.id);
      if (exists) return nextTasks.map((item) => item.id === task.id ? taskToSave : item);
      if (!insertPosition || insertPosition.taskId === null) return [...nextTasks, taskToSave];
      const anchorIndex = nextTasks.findIndex((item) => item.id === insertPosition.taskId);
      if (anchorIndex < 0) return [...nextTasks, taskToSave];
      const insertIndex = anchorIndex + (insertPosition.position === "after" ? 1 : 0);
      return [...nextTasks.slice(0, insertIndex), taskToSave, ...nextTasks.slice(insertIndex)];
    });
    setSelectedTaskId(task.id);
    setEditingTask(null);
    setIsCreating(false);
    setInsertPosition(null);
  };

  const deleteTask = (task: Task) => {
    if (isReadOnly) return;
    setTasks((current) => current.filter((item) => item.id !== task.id));
  };

  const openRoutineLoad = () => {
    if (isReadOnly) return;
    setIsRoutineLoadOpen(true);
  };

  const confirmRoutineLoad = () => {
    const newTasks = routineLoadOccurrences.filter((occurrence) => !occurrence.loaded).map(({ routine, scheduledDate }, index): Task => ({
      id: Date.now() * 100 + index,
      name: routine.name,
      projectId: routine.projectId,
      tags: [...routine.tags],
      priority: routine.priority,
      estimate: routine.estimate,
      note: routine.note,
      start: "",
      end: "",
      status: "未着手",
      routineId: routine.id,
      routineScheduledDate: scheduledDate,
    }));
    setTasks((current) => {
      const currentKeys = new Set(current
        .filter((task) => task.routineId !== undefined && task.routineScheduledDate)
        .map((task) => `${task.routineId}:${task.routineScheduledDate}`));
      return [...current, ...newTasks.filter((task) => !currentKeys.has(`${task.routineId}:${task.routineScheduledDate}`))];
    });
    if (newTasks.length > 0) setSelectedTaskId(newTasks[0].id);
    setQuery("");
    setSelectedProjectId(null);
    setIsRoutineLoadOpen(false);
  };

  const openNewTask = () => {
    const defaultProject = activeProjects[0];
    if (!defaultProject) return;
    setEditingTask({ id: Date.now(), name: "", projectId: defaultProject.id, tags: [], priority: "中", estimate: 30, note: "", start: "", end: "", status: "未着手" });
    setIsCreating(true);
    setInsertPosition(null);
    setDialogFocus("name");
  };

  const openTaskAtPosition = (position: "before" | "after") => {
    if (!selectedTask || isReadOnly || activeProjects.length === 0) return;
    const selectedProject = getProject(selectedTask.projectId);
    const projectId = selectedProject && !selectedProject.isEnded ? selectedProject.id : activeProjects[0].id;
    setEditingTask({ id: Date.now(), name: "", projectId, tags: [], priority: "中", estimate: 30, note: "", start: "", end: "", status: "未着手" });
    setIsCreating(true);
    setInsertPosition({ taskId: selectedTask.id, position });
    setDialogFocus("name");
  };

  const openTaskEditor = (task: Task, focus: "name" | "tags" = "name") => {
    setEditingTask(task);
    setIsCreating(false);
    setInsertPosition(null);
    setDialogFocus(focus);
  };

  useEffect(() => {
    const closeDialog = () => {
      setEditingTask(null);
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
        if (isHelpOpen) {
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
        } else if (editingTask || isCreating) {
          closeDialog();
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

      const isCtrlE = event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey && event.key.toLowerCase() === "e";
      if (isCtrlE) {
        if (activeView === "今日のタスク" && !isReadOnly && !isHelpOpen && !isTagManagerOpen && !isProjectManagerOpen && !isRoutineLoadOpen && !editingTask && !isCreating) {
          plannedEndTimeInputRef.current?.focus();
          plannedEndTimeInputRef.current?.select();
          event.preventDefault();
        }
        return;
      }

      const isAltL = event.altKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === "l";
      if (isHelpOpen || isTagManagerOpen || isProjectManagerOpen || isRoutineLoadOpen || editingTask || isCreating || isTextEntry || event.ctrlKey || event.metaKey || (event.altKey && !isAltL)) {
        clearPendingShortcut();
        return;
      }

      if (isAltL) {
        if (activeView === "今日のタスク" && !isReadOnly) openRoutineLoad();
        event.preventDefault();
        return;
      }

      const key = event.key.toLowerCase();
      const isShiftG = key === "g" && event.shiftKey;
      const taskIndex = selectedTask ? visibleTasks.findIndex((task) => task.id === selectedTask.id) : -1;

      if (pendingShortcutRef.current) {
        const pendingShortcut = pendingShortcutRef.current;
        clearPendingShortcut();
        if (key === pendingShortcut.key && !event.shiftKey) {
          event.preventDefault();
          if (pendingShortcut.key === "g" && visibleTasks.length > 0) {
            const firstTaskId = visibleTasks[0].id;
            if (selectedTaskId === firstTaskId) {
              window.scrollTo({ top: 0, behavior: "auto" });
            } else {
              scrollModeRef.current = "page-top";
              setSelectedTaskId(firstTaskId);
            }
          }
          if (pendingShortcut.key === "d" && !pendingShortcut.suppressDouble && selectedTask && selectedTask.status !== "作業中" && !isReadOnly) deleteTask(selectedTask);
          return;
        }
      }

      if (isSearchFocused && key !== "/") return;

      if (key === "?" ) {
        setIsHelpOpen(true);
        event.preventDefault();
        return;
      }

      if (key === "/") {
        searchInputRef.current?.focus();
        event.preventDefault();
        return;
      }

      if (key === "g" && !event.shiftKey) {
        pendingShortcutRef.current = {
          key: "g",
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

      if (key === "j" || key === "k") {
        if (event.shiftKey) {
          if (selectedTask && !isReadOnly && taskIndex >= 0) {
            const adjacentIndex = taskIndex + (key === "j" ? 1 : -1);
            const adjacentTask = visibleTasks[adjacentIndex];
            if (adjacentTask) {
              setTasks((current) => {
                const currentIndex = current.findIndex((task) => task.id === selectedTask.id);
                const swapIndex = current.findIndex((task) => task.id === adjacentTask.id);
                if (currentIndex < 0 || swapIndex < 0) return current;
                const reorderedTasks = [...current];
                [reorderedTasks[currentIndex], reorderedTasks[swapIndex]] = [reorderedTasks[swapIndex], reorderedTasks[currentIndex]];
                return reorderedTasks;
              });
            }
          }
          event.preventDefault();
          return;
        }
        if (visibleTasks.length === 0) return;
        const nextIndex = Math.max(0, Math.min(visibleTasks.length - 1, taskIndex + (key === "j" ? 1 : -1)));
        setSelectedTaskId(visibleTasks[nextIndex].id);
        event.preventDefault();
        return;
      }

      if (isShiftG) {
        if (visibleTasks.length > 0) setSelectedTaskId(visibleTasks[visibleTasks.length - 1].id);
        event.preventDefault();
        return;
      }

      if (key === "s" && selectedTask) {
        startTask(selectedTask);
        event.preventDefault();
        return;
      }

      if (key === "c" && selectedTask) {
        pauseTask(selectedTask);
        event.preventDefault();
        return;
      }

      if (key === "o" && selectedTask && !isReadOnly) {
        if (event.shiftKey) openTaskAtPosition("after");
        else openTaskAtPosition("before");
        event.preventDefault();
        return;
      }

      if (key === "r" && selectedTask && !isReadOnly) {
        openTaskEditor(selectedTask, "name");
        event.preventDefault();
        return;
      }

      if (key === "t" && selectedTask && !isReadOnly) {
        openTaskEditor(selectedTask, "tags");
        event.preventDefault();
        return;
      }

      if (key === "e" && selectedTask && !isReadOnly) {
        openTaskEditor(selectedTask);
        event.preventDefault();
        return;
      }

      if (event.shiftKey && (event.code === "Comma" || event.key === "<")) {
        changeDate(-1);
        event.preventDefault();
        return;
      }

      if (event.shiftKey && (event.code === "Period" || event.key === ">")) {
        changeDate(1);
        event.preventDefault();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeView, changeDate, deleteTask, editingTask, isCreating, isHelpOpen, isProjectManagerOpen, isReadOnly, isRoutineLoadOpen, isTagManagerOpen, openRoutineLoad, openTaskAtPosition, openTaskEditor, pauseTask, selectedTask, selectedTaskId, startTask, visibleTasks]);

  const allTags = Array.from(new Set([
    ...Object.values(taskLists).flatMap((dateTasks) => dateTasks.flatMap((task) => task.tags)),
    ...routines.flatMap((routine) => routine.tags),
  ])).sort((left, right) => left.localeCompare(right, "ja"));
  const displayedTags = sidebarTags.filter((tag) => allTags.includes(tag));
  const toggleSidebarTag = (tag: string) => {
    const isDisplayed = sidebarTags.includes(tag);
    setSidebarTags((current) => isDisplayed ? current.filter((item) => item !== tag) : [...current, tag]);
    if (isDisplayed && selectedTag === tag) setSelectedTag(null);
  };
  const addProject = (name: string) => {
    setProjects((current) => [...current, { id: Math.max(0, ...current.map((project) => project.id)) + 1, name, isEnded: false }]);
  };
  const renameProject = (projectId: number, name: string) => {
    setProjects((current) => current.map((project) => project.id === projectId ? { ...project, name } : project));
  };
  const endProject = (projectId: number) => {
    setProjects((current) => current.map((project) => project.id === projectId ? { ...project, isEnded: true } : project));
    if (selectedProjectId === projectId) setSelectedProjectId(null);
  };
  const restoreProject = (projectId: number) => {
    setProjects((current) => current.map((project) => project.id === projectId ? { ...project, isEnded: false } : project));
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark"><span /></div><span className="brand-name">mytasks</span><span className="mock-pill">MOCK</span></div>
        <div className="workspace-label">ワークスペース</div>
        <nav className="primary-nav" aria-label="メインメニュー">
          <button className={`nav-item ${activeView === "今日のタスク" ? "active" : ""}`} onClick={() => setActiveView("今日のタスク")}><span className="nav-icon">▦</span><span>今日のタスク</span><span className="nav-count">{tasks.length - completedCount}</span></button>
          <button className={`nav-item ${activeView === "レポート" ? "active" : ""}`} onClick={() => setActiveView("レポート")}><span className="nav-icon">▥</span><span>レポート</span></button>
          <button className={`nav-item ${activeView === "カレンダー" ? "active" : ""}`} onClick={() => setActiveView("カレンダー")}><span className="nav-icon">▦</span><span>カレンダー</span></button>
          <button className={`nav-item ${activeView === "ルーチンタスク" ? "active" : ""}`} onClick={() => setActiveView("ルーチンタスク")}><span className="nav-icon">↻</span><span>ルーチンタスク</span><span className="nav-count">{routines.length}</span></button>
        </nav>
        <div className="sidebar-section-heading"><span>プロジェクト</span><button aria-label="プロジェクトを管理" title="プロジェクトを管理" onClick={() => setIsProjectManagerOpen(true)}>···</button></div>
        <div className="project-nav">
          {activeProjects.map((project) => (
            <button key={project.id} className={`project-nav-item ${selectedProjectId === project.id ? "selected" : ""}`} onClick={() => { setSelectedProjectId(selectedProjectId === project.id ? null : project.id); setActiveView("今日のタスク"); }}>
              <span className={`project-dot ${projectColors[project.name] ?? "gray"}`} />{project.name}<span className="project-task-count">{tasks.filter((task) => task.projectId === project.id && task.status !== "完了").length}</span>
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
        <div className="sidebar-bottom">
          <button className="profile-button"><span className="avatar">H</span><span className="profile-copy"><strong>マイワークスペース</strong><small>個人用</small></span><span className="profile-more">···</span></button>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar"><div className="breadcrumb"><span>ワークスペース</span><span className="crumb-separator">/</span><strong>{activeView}</strong></div><div className="topbar-actions"><span className="local-badge"><span />ローカル環境</span><button className="icon-button help-button" aria-label="ヘルプ" onClick={() => setIsHelpOpen(true)}>?</button></div></header>

        {activeView === "今日のタスク" ? <>
          <section className="page-heading">
            <div className="heading-copy"><h1>{selectedDate === localDate(today) ? "今日のタスク" : `${dateLabel}のタスク`}</h1></div>
            <div className="page-heading-actions"><button className="secondary-button routine-load-trigger" onClick={openRoutineLoad} disabled={isReadOnly} title="Alt+L">↻ ルーチンをロード</button><button className="primary-button" onClick={openNewTask} disabled={isReadOnly || activeProjects.length === 0}><span className="button-plus">＋</span>タスクを追加</button></div>
          </section>

          <section className="date-toolbar">
            <div className="date-controls"><button className="subtle-icon-button" onClick={() => changeDate(-1)} aria-label="前の日">‹</button><button className="subtle-icon-button" onClick={() => changeDate(1)} aria-label="次の日">›</button><label className="date-picker"><span className="calendar-icon">▦</span><span>{dateLabel}</span><input aria-label="日付を選択" type="date" value={selectedDate} onChange={(event) => setSelectedDate(event.target.value)} /></label><button className="today-button" onClick={() => setSelectedDate(localDate(today))}>今日</button></div>
            <div className="date-toolbar-time-group">
              <label className="planned-end-time"><span>予定終業時刻</span><input ref={plannedEndTimeInputRef} type="text" inputMode="numeric" maxLength={5} aria-label="予定終業時刻（HH:MM）" title="HH:MMまたはHHMMで入力" value={plannedEndTime} disabled={isReadOnly} onChange={(event) => updatePlannedEndTime(event.target.value)} onBlur={(event) => commitPlannedEndTime(event.currentTarget.value)} /></label>
              {selectedDate === localDate(currentTime) && <div className="workday-time-status" aria-label="現在時刻と予定終業時刻までの時間">
                <span className="workday-time-item"><span>現在</span><strong>{currentClockLabel}</strong></span>
                <span className={`workday-time-difference ${timeUntilPlannedEnd < 0 ? "is-overtime" : ""}`}>
                  {timeUntilPlannedEnd === 0 ? "予定時刻です" : `${timeUntilPlannedEnd > 0 ? "残り" : "超過"} ${formatDuration(timeDifferenceMinutes)}`}
                </span>
              </div>}
            </div>
            {isReadOnly && <span className="readonly-note"><span>◉</span> 過去の日付は閲覧のみ</span>}
          </section>

          <section className="summary-grid" aria-label={`${dateLabel}のサマリー`}>
            <article className="summary-card"><div className="summary-top"><span>完了</span><span className="summary-icon done-icon">✓</span></div><div className="summary-value">{completedCount}<small> / {tasks.length} 件</small></div><div className="progress-track"><span style={{ width: `${tasks.length ? completedCount / tasks.length * 100 : 0}%` }} /></div></article>
            <article className="summary-card"><div className="summary-top"><span>見積もり合計</span><span className="summary-icon estimate-icon">◷</span></div><div className="summary-value">{Math.floor(totalEstimate / 60)}<small> 時間 </small>{totalEstimate % 60}<small> 分</small></div></article>
          </section>

          <section className="task-panel">
            <div className="task-panel-heading compact-task-header">
              <div className="task-panel-title"><h2>タスク一覧</h2><span className="task-total">{visibleTasks.length} 件</span></div>
              <div className="task-toolbar compact-task-toolbar"><label className="search-box"><span>⌕</span><input ref={searchInputRef} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="タスクを検索..." /><kbd>/</kbd></label><div className="task-toolbar-right"><label className="completed-toggle"><input type="checkbox" checked={hideCompleted} onChange={(event) => setHideCompleted(event.target.checked)} /><span className="toggle-track"><span /></span><span>完了を非表示</span></label><button className="filter-button" title="プロジェクト・タグで絞り込み" onClick={() => setSelectedProjectId(selectedProjectId === null ? activeProjects[0]?.id ?? null : null)}>☷<span>フィルター</span>{selectedProjectId !== null || selectedTag !== null ? <i /> : null}</button><button className="reorder-hint" title="Shift+Jで下へ、Shift+Kで上へ移動">↕ <span>Shift+J/K</span></button></div></div>
            </div>
            <div className="task-table-wrap"><table className="task-table"><thead><tr><th className="drag-column" aria-label="並べ替え" /><th>タスク</th><th>プロジェクト</th><th>優先度</th><th>見積もり</th><th title="現在時刻から見積もり作業時間を順に加算">見込開始</th><th title="現在時刻から見積もり作業時間を順に加算">見込終了</th><th>開始</th><th>終了</th><th>状態</th><th aria-label="操作" /></tr></thead><tbody>
              {visibleTasks.map((task, index) => <tr key={task.id} ref={selectedTask?.id === task.id ? selectedRowRef : null} aria-selected={selectedTask?.id === task.id} className={`${task.status === "完了" ? "is-complete" : ""} ${task.status === "作業中" ? "is-working" : ""} ${forecastTimes.get(task.id)?.exceedsPlannedEnd ? "is-after-planned-end" : ""} ${selectedTask?.id === task.id ? "is-selected" : ""}`} onClick={() => setSelectedTaskId(task.id)}>
                <td className="drag-cell"><button aria-label={`${task.name}の順序を変更`} title="順序変更はShift+J/Kを使用">⠿</button><span className="row-number">{String(index + 1).padStart(2, "0")}</span></td>
                <td className="task-name-cell"><div className={`task-check ${task.status === "完了" ? "checked" : ""}`}>{task.status === "完了" ? "✓" : task.status === "作業中" ? <span /> : ""}</div><div className="task-title-wrap"><button className="task-title" title={task.name} onClick={() => !isReadOnly && openTaskEditor(task)}>{task.name}</button><div className="tag-list">{task.tags.map((tag) => <span className="tag" key={tag}>{tag}</span>)}</div></div></td>
                <td><span className="project-cell" title={getProjectLabel(task.projectId)}><span className={`project-dot ${projectColors[getProject(task.projectId)?.name ?? ""] ?? "gray"}`} />{getProjectLabel(task.projectId)}</span></td>
                <td><span className={`priority priority-${task.priority}`}>{task.priority === "高" ? "↑" : task.priority === "低" ? "↓" : "–"}<span>{task.priority}</span></span></td>
                <td className="estimate-cell">◷ <span>{task.estimate}分</span></td><td className="time-cell forecast-time-cell">{forecastTimes.get(task.id)?.start ?? "—"}</td><td className="time-cell forecast-time-cell">{forecastTimes.get(task.id)?.end ?? "—"}</td><td className="time-cell">{task.start || "—"}</td><td className="time-cell">{task.end || "—"}</td>
                <td><span className={`status-pill status-${task.status}`}>{task.status === "作業中" && <i />}{task.status}</span></td>
                <td className="row-actions"><button className="row-action-button" disabled={isReadOnly || task.status === "完了"} onClick={() => updateStatus(task)} title={task.status === "作業中" ? "中断" : task.status === "完了" ? "完了済み" : "着手"}>{task.status === "作業中" ? "Ⅱ" : task.status === "完了" ? "✓" : "▶"}</button><button className="row-complete-button" disabled={isReadOnly || task.status === "完了"} onClick={() => finishTask(task)} title="終了">✓</button><button className="row-more" disabled={isReadOnly} onClick={() => openTaskEditor(task)} aria-label="タスクを編集">···</button></td>
              </tr>)}
            </tbody></table>
            {visibleTasks.length === 0 && <div className="empty-state"><span>{tasks.length === 0 ? "▤" : "⌕"}</span><strong>{tasks.length === 0 ? "この日のタスクはありません" : "タスクが見つかりません"}</strong><p>{tasks.length === 0 ? "ルーチンタスクをロードするか、新しいタスクを追加してください。" : "検索条件を変えるか、新しいタスクを追加してください。"}</p>{tasks.length === 0 ? !isReadOnly && <button onClick={openRoutineLoad}>ルーチンタスクをロード</button> : <button onClick={() => { setQuery(""); setSelectedProjectId(null); setSelectedTag(null); }}>検索条件をクリア</button>}</div>}
            </div>
            {!isReadOnly && <button className="add-task-row" onClick={openNewTask} disabled={activeProjects.length === 0}><span>＋</span>タスクを追加</button>}
            <div className="task-panel-footer"><span><span className="footer-dot" /> 見込時刻は作業中タスクを先頭に、現在時刻から見積もり時間を加算</span><span>変更はブラウザー内の仮データに反映</span></div>
          </section>
          <footer className="page-footer"><span>mytasks <b>·</b> 自分のペースで進めよう</span><span>モック画面 <b>·</b> データは保存されません</span></footer>
        </> : activeView === "カレンダー" ? <CalendarAdminView year={calendarYear} currentYear={currentTime.getFullYear()} onYearChange={setCalendarYear} selectedDate={calendarSelectedDate} onSelectedDateChange={setCalendarSelectedDate} nonWorkingDates={nonWorkingDates} setNonWorkingDates={setNonWorkingDates} workplaceByDate={workplaceByDate} setWorkplaceByDate={setWorkplaceByDate} workplaces={initialWorkplaces} defaultPlace={defaultWorkplace} /> : activeView === "ルーチンタスク" ? <RoutineManagementView routines={routines} setRoutines={setRoutines} workplaces={initialWorkplaces} projects={projects} /> : <section className="placeholder-view"><div className="placeholder-icon">▥</div><div className="eyebrow">COMING SOON</div><h1>レポート</h1><p>タスクの実施状況を振り返る画面を、これから一緒に考えていきましょう。</p><button className="secondary-button" onClick={() => setActiveView("今日のタスク")}>今日のタスクに戻る</button></section>}
      </main>

      {(editingTask || isCreating) && editingTask && <TaskDialog key={editingTask.id} task={editingTask} isCreating={isCreating} initialFocus={dialogFocus} projects={projects} onSave={saveTask} onDelete={isCreating ? undefined : deleteTask} onClose={() => { setEditingTask(null); setIsCreating(false); setInsertPosition(null); }} />}
      {isHelpOpen && <ShortcutHelpDialog onClose={() => setIsHelpOpen(false)} />}
      {isTagManagerOpen && <TagVisibilityDialog tags={allTags} visibleTags={sidebarTags} onToggle={toggleSidebarTag} onClose={() => setIsTagManagerOpen(false)} />}
      {isProjectManagerOpen && <ProjectManagerDialog projects={projects} onAdd={addProject} onRename={renameProject} onEnd={endProject} onRestore={restoreProject} onClose={() => setIsProjectManagerOpen(false)} />}
      {isRoutineLoadOpen && <RoutineLoadDialog targetDate={selectedDate} occurrences={routineLoadOccurrences} projects={projects} onConfirm={confirmRoutineLoad} onClose={() => setIsRoutineLoadOpen(false)} />}
    </div>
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
  onAdd: (name: string) => void;
  onRename: (projectId: number, name: string) => void;
  onEnd: (projectId: number) => void;
  onRestore: (projectId: number) => void;
  onClose: () => void;
};

function ProjectManagerDialog({ projects, onAdd, onRename, onEnd, onRestore, onClose }: ProjectManagerDialogProps) {
  const [newProjectName, setNewProjectName] = useState("");
  const [editingProjectId, setEditingProjectId] = useState<number | null>(null);
  const [editingProjectName, setEditingProjectName] = useState("");
  const [error, setError] = useState("");
  const activeProjects = projects.filter((project) => !project.isEnded);
  const endedProjects = projects.filter((project) => project.isEnded);

  const validateName = (value: string, exceptProjectId?: number) => {
    const name = value.trim();
    if (!name) return "プロジェクト名を入力してください。";
    if (projects.some((project) => project.id !== exceptProjectId && project.name.toLocaleLowerCase("ja") === name.toLocaleLowerCase("ja"))) {
      return "同じ名前のプロジェクトが既にあります。";
    }
    return "";
  };

  const addProject = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validationError = validateName(newProjectName);
    if (validationError) {
      setError(validationError);
      return;
    }
    onAdd(newProjectName.trim());
    setNewProjectName("");
    setError("");
  };

  const saveProjectName = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (editingProjectId === null) return;
    const validationError = validateName(editingProjectName, editingProjectId);
    if (validationError) {
      setError(validationError);
      return;
    }
    onRename(editingProjectId, editingProjectName.trim());
    setEditingProjectId(null);
    setEditingProjectName("");
    setError("");
  };

  const startEditing = (project: Project) => {
    setEditingProjectId(project.id);
    setEditingProjectName(project.name);
    setError("");
  };

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="task-dialog project-manager-dialog" role="dialog" aria-modal="true" aria-labelledby="project-manager-title">
    <div className="dialog-heading"><div><span className="dialog-kicker">PROJECTS</span><h2 id="project-manager-title">プロジェクトを管理</h2></div><button type="button" className="dialog-close" onClick={onClose} aria-label="閉じる">×</button></div>
    <p className="dialog-description">終了したプロジェクトは一覧から隠れますが、関連するタスクやルーチンタスクの情報は保持されます。</p>
    <form className="project-add-form" onSubmit={addProject}>
      <label className="form-field"><span>新しいプロジェクト</span><input value={newProjectName} onChange={(event) => { setNewProjectName(event.target.value); setError(""); }} placeholder="プロジェクト名" maxLength={60} /></label>
      <button type="submit" className="primary-button">追加</button>
    </form>
    {error && <p className="project-manager-error" role="alert">{error}</p>}
    <section className="project-manager-section" aria-labelledby="active-projects-title">
      <h3 id="active-projects-title">利用中 <span>{activeProjects.length}</span></h3>
      {activeProjects.length > 0 ? <ul className="project-management-list">{activeProjects.map((project) => <li className="project-management-row" key={project.id}>
        {editingProjectId === project.id ? <form className="project-rename-form" onSubmit={saveProjectName}>
          <input autoFocus aria-label="プロジェクト名" value={editingProjectName} onChange={(event) => { setEditingProjectName(event.target.value); setError(""); }} maxLength={60} />
          <button type="submit" className="primary-button">保存</button>
          <button type="button" className="cancel-button" onClick={() => { setEditingProjectId(null); setError(""); }}>取消</button>
        </form> : <>
          <span className="project-management-name"><span className={`project-dot ${projectColors[project.name] ?? "gray"}`} />{project.name}</span>
          <div className="project-management-actions"><button type="button" className="text-button" onClick={() => startEditing(project)}>名前変更</button><button type="button" className="project-end-button" onClick={() => onEnd(project.id)}>終了</button></div>
        </>}
      </li>)}</ul> : <p className="project-manager-empty">利用中のプロジェクトはありません。</p>}
    </section>
    <section className="project-manager-section ended-projects-section" aria-labelledby="ended-projects-title">
      <h3 id="ended-projects-title">終了済み <span>{endedProjects.length}</span></h3>
      {endedProjects.length > 0 ? <ul className="project-management-list">{endedProjects.map((project) => <li className="project-management-row is-ended" key={project.id}>
        <span className="project-management-name"><span className={`project-dot ${projectColors[project.name] ?? "gray"}`} />{project.name}（終了）</span>
        <button type="button" className="text-button" onClick={() => onRestore(project.id)}>再開</button>
      </li>)}</ul> : <p className="project-manager-empty">終了済みのプロジェクトはありません。</p>}
    </section>
    <div className="dialog-footer"><span className="required-note">プロジェクトと関連データは削除されません</span><div><button type="button" className="primary-button" onClick={onClose}>完了</button></div></div>
  </section></div>;
}

type TaskDialogProps = {
  task: Task;
  isCreating: boolean;
  initialFocus: "name" | "tags";
  projects: Project[];
  onSave: (task: Task) => void;
  onDelete?: (task: Task) => void;
  onClose: () => void;
};

function TaskDialog({ task, isCreating, initialFocus, projects, onSave, onDelete, onClose }: TaskDialogProps) {
  const [draft, setDraft] = useState(task);
  const [tagInput, setTagInput] = useState(task.tags.join(", "));
  const nameInputRef = useRef<HTMLInputElement>(null);
  const tagInputRef = useRef<HTMLInputElement>(null);
  const availableProjects = projects.filter((project) => !project.isEnded || project.id === task.projectId);

  useEffect(() => {
    if (initialFocus === "tags") tagInputRef.current?.focus();
    else nameInputRef.current?.focus();
  }, [initialFocus]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSave({ ...draft, tags: tagInput.split(",").map((tag) => tag.trim()).filter(Boolean) });
  };

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><form className="task-dialog" onSubmit={submit}>
    <div className="dialog-heading"><div><span className="dialog-kicker">TASK DETAILS</span><h2>{isCreating ? "タスクを追加" : "タスクを編集"}</h2></div><button type="button" className="dialog-close" onClick={onClose} aria-label="閉じる">×</button></div>
    <label className="form-field"><span>タスク名 <i>*</i></span><input ref={nameInputRef} required value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="例：資料を作成する" /></label>
    <div className="form-row"><label className="form-field"><span>プロジェクト</span><select value={draft.projectId} onChange={(event) => setDraft({ ...draft, projectId: Number(event.target.value) })}>{availableProjects.map((project) => <option key={project.id} value={project.id}>{project.name}{project.isEnded ? "（終了）" : ""}</option>)}</select></label><label className="form-field"><span>優先度</span><select value={draft.priority} onChange={(event) => setDraft({ ...draft, priority: event.target.value as Priority })}><option>高</option><option>中</option><option>低</option></select></label></div>
    <div className="form-row"><label className="form-field"><span>見積もり（分）</span><input type="number" min="1" value={draft.estimate} onChange={(event) => setDraft({ ...draft, estimate: Number(event.target.value) })} /></label><label className="form-field"><span>状態</span><select value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value as Status })}><option>未着手</option><option>作業中</option><option>中断</option><option>完了</option></select></label></div>
    <label className="form-field"><span>タグ <small>カンマ区切り</small></span><input ref={tagInputRef} value={tagInput} onChange={(event) => setTagInput(event.target.value)} placeholder="設計, 集中" /></label>
    <label className="form-field"><span>備考（メモ）</span><textarea rows={2} value={draft.note} onChange={(event) => setDraft({ ...draft, note: event.target.value })} placeholder="タスクの補足情報" /></label>
    <div className="dialog-footer">{onDelete ? <button type="button" className="delete-button" onClick={() => { onDelete(task); onClose(); }}>削除</button> : <span className="required-note"><i>*</i> 必須項目</span>}<div><button type="button" className="cancel-button" onClick={onClose}>キャンセル</button><button type="submit" className="primary-button">{isCreating ? "追加する" : "変更を保存"}</button></div></div>
  </form></div>;
}

type RoutineLoadDialogProps = {
  targetDate: string;
  occurrences: RoutineLoadOccurrence[];
  projects: Project[];
  onConfirm: () => void;
  onClose: () => void;
};

function RoutineLoadDialog({ targetDate, occurrences, projects, onConfirm, onClose }: RoutineLoadDialogProps) {
  const dateLabel = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString("ja-JP", { year: "numeric", month: "long", day: "numeric", weekday: "short" });
  const availableCount = occurrences.filter((occurrence) => !occurrence.loaded).length;
  const loadedCount = occurrences.length - availableCount;

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="task-dialog routine-load-dialog" role="dialog" aria-modal="true" aria-labelledby="routine-load-title">
    <div className="dialog-heading"><div><span className="dialog-kicker">LOAD ROUTINE TASKS</span><h2 id="routine-load-title">ルーチンタスクをロード</h2></div><button type="button" className="dialog-close" onClick={onClose} aria-label="閉じる">×</button></div>
    <p className="routine-load-date">{dateLabel(targetDate)}に追加するタスク</p>
    {occurrences.length > 0 ? <div className="routine-load-list">{occurrences.map(({ routine, scheduledDate, loaded }) => <article className="routine-load-item" key={`${routine.id}:${scheduledDate}`}>
      <div className="routine-load-item-heading"><strong>{routine.name}</strong><span className="routine-load-item-badges">{loaded && <span className="routine-loaded-badge">ロード済み</span>}<span className={`priority priority-${routine.priority}`}>{routine.priority}</span></span></div>
      <div className="routine-load-item-meta">{getProjectLabelForId(projects, routine.projectId)} ・ {routine.estimate}分{routine.tags.length > 0 ? ` ・ ${routine.tags.join("、")}` : ""}</div>
      {routine.note && <p className="routine-load-item-note">{routine.note}</p>}
      {scheduledDate !== targetDate && <span className="routine-shift-note">{dateLabel(scheduledDate)}分を{scheduledDate < targetDate ? "延期" : "前倒し"}</span>}
    </article>)}</div> : <div className="routine-load-empty"><strong>追加できるルーチンタスクはありません</strong><p>日付条件、作業場所、非稼働日の設定をご確認ください。</p></div>}
    <div className="dialog-footer"><span className="required-note">新規追加 {availableCount} 件 / ロード済み {loadedCount} 件 ・ Escでキャンセル</span><div><button type="button" className="cancel-button" onClick={onClose}>キャンセル</button><button type="button" className="primary-button" onClick={onConfirm} disabled={availableCount === 0}>追加する</button></div></div>
  </section></div>;
}

function ShortcutHelpDialog({ onClose }: { onClose: () => void }) {
  const shortcuts = [
    ["j", "次のタスクを選択"],
    ["k", "前のタスクを選択"],
    ["Shift+J", "選択タスクを一つ下へ移動"],
    ["Shift+K", "選択タスクを一つ上へ移動"],
    ["gg", "先頭のタスクを選択"],
    ["Shift+G", "末尾のタスクを選択"],
    ["Alt+L", "選択日のルーチンタスクをロード"],
    ["Ctrl+E", "予定終業時刻欄にフォーカス"],
    ["s", "タスクを開始／再開"],
    ["c", "タスクを中断"],
    ["o", "現在行の前にタスクを挿入"],
    ["Shift+O", "現在行の後にタスクを挿入"],
    ["r", "タスク名を編集"],
    ["?", "このヘルプを表示"],
    ["t", "タグを編集"],
    ["d", "選択中の作業中タスクを即時完了"],
    ["dd", "現在行のタスクを削除（作業中を除く）"],
    ["e", "タスクの詳細を編集"],
    ["Shift+, (<)", "前日に移動"],
    ["Shift+. (>)", "翌日に移動"],
    ["/", "タスク名の検索欄にフォーカス"],
    ["Esc", "入力欄のフォーカスを外す／ダイアログを閉じる"],
  ];

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="task-dialog shortcut-dialog" role="dialog" aria-modal="true" aria-labelledby="shortcut-dialog-title">
    <div className="dialog-heading"><div><span className="dialog-kicker">KEYBOARD SHORTCUTS</span><h2 id="shortcut-dialog-title">キーボードショートカット</h2></div><button type="button" className="dialog-close" onClick={onClose} aria-label="閉じる">×</button></div>
    <div className="shortcut-list">{shortcuts.map(([key, description]) => <div className="shortcut-row" key={key}><kbd>{key}</kbd><span>{description}</span></div>)}</div>
    <div className="dialog-footer"><span className="required-note">Escで閉じる</span><div><button type="button" className="primary-button" onClick={onClose}>閉じる</button></div></div>
  </section></div>;
}

export default App;

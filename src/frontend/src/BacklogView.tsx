import { useEffect, useMemo, useRef, useState, type CSSProperties, type Dispatch, type DragEvent as ReactDragEvent, type FormEvent, type MouseEvent as ReactMouseEvent, type SetStateAction } from "react";
import type { PriorityEntry } from "./appSettings";
import type { Project } from "./AdminViews";
import {
  addBacklogBucket,
  deleteBacklogBucket,
  getActiveBacklogBuckets,
  getAdjacentBacklogBucketIndex,
  getDefaultBacklogBucket,
  getHorizontalBacklogBucketIndex,
  getVerticalBacklogBucketIndex,
  isBacklogBucketNameTaken,
  moveBacklogBucket,
  moveTaskToBacklogBucket,
  moveTaskToBacklogBucketAt,
  renameBacklogBucket,
  type BacklogBucket,
} from "./backlog";
import { TaskNote } from "./TaskNote";
import { TaskNotePane } from "./TaskNotePane";
import { isTaskCommentShortcut, type TaskComment } from "./comments";
import { canShowNotePane, getNotePaneEscapeAction, isNotePaneToggleKey, shouldCommitNotePane } from "./notePane";
import type { ExternalEditorSettings } from "./externalEditor";
import { getNextTaskIdAfterDelete } from "./taskSelection";
import { shouldOpenOnDoubleClick } from "./doubleClick";
import "./backlog.css";

export type BacklogTask = {
  id: number;
  taskNumber?: number;
  name: string;
  projectId: number;
  tags: string[];
  priorityId: number;
  estimate: number;
  note: string;
  comments?: TaskComment[];
  isBacklogMoved?: boolean;
};

type BacklogViewProps = {
  buckets: BacklogBucket[];
  setBuckets: Dispatch<SetStateAction<BacklogBucket[]>>;
  tasks: BacklogTask[];
  projects: Project[];
  priorities: PriorityEntry[];
  readOnly: boolean;
  externalEditor: ExternalEditorSettings;
  onEditTask: (taskId: number) => void;
  onDeleteTask: (task: BacklogTask) => void;
  onReturnToToday: (taskId: number) => void;
  onUpdateTaskNote: (taskId: number, note: string) => void;
  onOpenCommentDialog: (taskId: number) => void;
  onUpdateTaskComment: (taskId: number, commentId: number, text: string) => void;
  onDeleteTaskComment: (taskId: number, commentId: number) => void;
  helpRequest: number;
};

type BacklogScreen = "list" | "detail";
type BucketDialogState = {
  mode: "add" | "rename";
  bucketId?: number;
  name: string;
  error: string;
};
type DropTarget = {
  bucketId: number;
  taskId?: number;
  position?: "before" | "after";
};

const getProjectLabel = (projects: Project[], projectId: number) => {
  const project = projects.find((item) => item.id === projectId);
  return project ? `${project.name}${project.isEnded ? "（終了）" : ""}` : "不明なプロジェクト";
};

const getPriorityLabel = (priorities: PriorityEntry[], priorityId: number) => {
  const priority = priorities.find((item) => item.id === priorityId);
  return priority ? `${priority.name}${priority.isDeleted ? "（削除済み）" : ""}` : "不明";
};

export function BacklogView({ buckets, setBuckets, tasks, projects, priorities, readOnly, externalEditor, onEditTask, onDeleteTask, onReturnToToday, onUpdateTaskNote, onOpenCommentDialog, onUpdateTaskComment, onDeleteTaskComment, helpRequest }: BacklogViewProps) {
  const activeBuckets = useMemo(() => getActiveBacklogBuckets(buckets), [buckets]);
  const initialBucket = getDefaultBacklogBucket(buckets) ?? activeBuckets[0] ?? null;
  const initialTaskId = initialBucket?.taskIds.find((taskId) => tasks.some((task) => task.id === taskId)) ?? null;
  const [screen, setScreen] = useState<BacklogScreen>("list");
  const [selectedBucketId, setSelectedBucketId] = useState<number | null>(initialBucket?.id ?? null);
  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(initialTaskId);
  const [columns, setColumns] = useState(3);
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [isReorderOpen, setIsReorderOpen] = useState(false);
  const [bucketDialog, setBucketDialog] = useState<BucketDialogState | null>(null);
  const [moveDialogTaskId, setMoveDialogTaskId] = useState<number | null>(null);
  const [draggingTask, setDraggingTask] = useState<{ bucketId: number; taskId: number } | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const [isNotePaneOpen, setIsNotePaneOpen] = useState(false);
  const [notePaneDraft, setNotePaneDraft] = useState("");
  const notePaneDraftRef = useRef("");
  const notePaneTaskIdRef = useRef<number | null>(null);
  const notePaneCommittedRef = useRef("");
  const notePaneRef = useRef<HTMLElement | null>(null);
  const notePaneTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const onUpdateTaskNoteRef = useRef(onUpdateTaskNote);
  onUpdateTaskNoteRef.current = onUpdateTaskNote;
  const pendingPrefixRef = useRef<{ key: "g" | "t"; timeout: number } | null>(null);
  const selectedListTaskRef = useRef<HTMLElement | null>(null);
  const selectedDetailRowRef = useRef<HTMLTableRowElement | null>(null);
  const lastHelpRequestRef = useRef(helpRequest);
  const taskById = useMemo(() => new Map(tasks.map((task) => [task.id, task])), [tasks]);
  const selectedBucket = activeBuckets.find((bucket) => bucket.id === selectedBucketId) ?? activeBuckets[0] ?? null;
  const selectedBucketIndex = selectedBucket ? activeBuckets.findIndex((bucket) => bucket.id === selectedBucket.id) : -1;

  const getBucketTasks = (bucket: BacklogBucket | null) => {
    if (!bucket) return [];
    return bucket.taskIds.flatMap((taskId) => {
      const task = taskById.get(taskId);
      return task ? [task] : [];
    });
  };

  const selectedBucketTasks = getBucketTasks(selectedBucket);
  const selectedTask = selectedBucketTasks.find((task) => task.id === selectedTaskId) ?? null;
  const selectedTaskIndex = selectedTask ? selectedBucketTasks.findIndex((task) => task.id === selectedTask.id) : -1;
  const moveDialogTask = moveDialogTaskId === null ? null : taskById.get(moveDialogTaskId) ?? null;
  const moveDialogTargets = activeBuckets.filter((bucket) => bucket.id !== selectedBucketId);

  const commitNotePaneDraft = (taskId: number, text: string) => {
    if (!shouldCommitNotePane(text, notePaneCommittedRef.current)) return;
    onUpdateTaskNote(taskId, text);
    notePaneCommittedRef.current = text;
  };

  const commitNotePane = () => {
    const taskId = notePaneTaskIdRef.current;
    if (taskId === null) return;
    commitNotePaneDraft(taskId, notePaneDraftRef.current);
  };

  const openNotePane = () => {
    if (!selectedTask || !canShowNotePane(selectedTask)) return;
    const note = selectedTask.note ?? "";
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

  const focusSelectedTask = () => {
    if (screen === "list") selectedListTaskRef.current?.focus();
    else selectedDetailRowRef.current?.focus();
  };

  useEffect(() => {
    if (!isNotePaneOpen) return;
    requestAnimationFrame(() => notePaneTextareaRef.current?.focus());
  }, [isNotePaneOpen]);

  useEffect(() => {
    if (!isNotePaneOpen) return;
    if (!selectedTask) {
      notePaneTaskIdRef.current = null;
      setIsNotePaneOpen(false);
      return;
    }
    if (selectedTask.id === notePaneTaskIdRef.current) return;

    // 選択が変わったら、切替前の編集内容を確定してから新しいタスクのメモを読み込む。
    const previousTaskId = notePaneTaskIdRef.current;
    if (previousTaskId !== null) commitNotePaneDraft(previousTaskId, notePaneDraftRef.current);
    const note = selectedTask.note ?? "";
    notePaneTaskIdRef.current = selectedTask.id;
    notePaneCommittedRef.current = note;
    notePaneDraftRef.current = note;
    setNotePaneDraft(note);
  }, [isNotePaneOpen, selectedTask]);

  useEffect(() => () => {
    const taskId = notePaneTaskIdRef.current;
    if (taskId !== null && shouldCommitNotePane(notePaneDraftRef.current, notePaneCommittedRef.current)) {
      onUpdateTaskNoteRef.current(taskId, notePaneDraftRef.current);
    }
  }, []);

  const clearPendingPrefix = () => {
    if (!pendingPrefixRef.current) return;
    window.clearTimeout(pendingPrefixRef.current.timeout);
    pendingPrefixRef.current = null;
  };

  useEffect(() => {
    if (activeBuckets.length === 0) {
      setSelectedBucketId(null);
      setSelectedTaskId(null);
      return;
    }
    const currentBucket = activeBuckets.find((bucket) => bucket.id === selectedBucketId);
    if (!currentBucket) {
      const fallback = getDefaultBacklogBucket(buckets) ?? activeBuckets[0];
      setSelectedBucketId(fallback.id);
      setSelectedTaskId(fallback.taskIds.find((taskId) => taskById.has(taskId)) ?? null);
      return;
    }
    if (selectedTaskId !== null && (!currentBucket.taskIds.includes(selectedTaskId) || !taskById.has(selectedTaskId))) {
      setSelectedTaskId(currentBucket.taskIds.find((taskId) => taskById.has(taskId)) ?? null);
    }
  }, [activeBuckets, buckets, selectedBucketId, selectedTaskId, taskById]);

  useEffect(() => {
    selectedListTaskRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
    selectedDetailRowRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selectedTaskId, screen]);

  useEffect(() => {
    if (helpRequest === lastHelpRequestRef.current) return;
    lastHelpRequestRef.current = helpRequest;
    setIsHelpOpen(true);
  }, [helpRequest]);

  useEffect(() => () => clearPendingPrefix(), []);

  const selectBucket = (bucketId: number, taskId: number | null) => {
    setSelectedBucketId(bucketId);
    setSelectedTaskId(taskId);
  };

  const openBucket = (bucketId: number) => {
    const bucket = activeBuckets.find((item) => item.id === bucketId);
    if (!bucket) return;
    selectBucket(bucket.id, bucket.taskIds.find((taskId) => taskById.has(taskId)) ?? null);
    setScreen("detail");
  };

  const goBack = () => {
    setScreen("list");
  };

  const goFirstOrLast = (last: boolean) => {
    if (selectedBucketTasks.length === 0) {
      setSelectedTaskId(null);
      return;
    }
    setSelectedTaskId(selectedBucketTasks[last ? selectedBucketTasks.length - 1 : 0].id);
  };

  const moveSelection = (key: "j" | "k" | "h" | "l") => {
    if (!selectedBucket) return;
    if (selectedBucketTasks.length === 0) {
      if (key === "j" || key === "k") {
        const targetIndex = getVerticalBacklogBucketIndex(activeBuckets.length, selectedBucketIndex, key === "j" ? 1 : -1, columns);
        if (targetIndex !== null) {
          const target = activeBuckets[targetIndex];
          const targetTasks = getBucketTasks(target);
          selectBucket(target.id, key === "j" ? targetTasks[0]?.id ?? null : targetTasks[targetTasks.length - 1]?.id ?? null);
        }
        return;
      }
      const targetIndex = getHorizontalBacklogBucketIndex(activeBuckets.length, selectedBucketIndex, key === "h" ? -1 : 1, columns);
      if (targetIndex !== null) {
        const target = activeBuckets[targetIndex];
        selectBucket(target.id, getBucketTasks(target)[0]?.id ?? null);
      }
      return;
    }

    if (selectedTaskIndex < 0) {
      setSelectedTaskId(selectedBucketTasks[0].id);
      return;
    }
    const currentIndex = selectedTaskIndex;
    if (key === "j" || key === "k") {
      const nextIndex = currentIndex + (key === "j" ? 1 : -1);
      if (nextIndex >= 0 && nextIndex < selectedBucketTasks.length) {
        setSelectedTaskId(selectedBucketTasks[nextIndex].id);
        return;
      }
      const targetIndex = getVerticalBacklogBucketIndex(activeBuckets.length, selectedBucketIndex, key === "j" ? 1 : -1, columns);
      if (targetIndex === null) return;
      const target = activeBuckets[targetIndex];
      const targetTasks = getBucketTasks(target);
      selectBucket(target.id, key === "j" ? targetTasks[0]?.id ?? null : targetTasks[targetTasks.length - 1]?.id ?? null);
      return;
    }

    const targetIndex = getHorizontalBacklogBucketIndex(activeBuckets.length, selectedBucketIndex, key === "h" ? -1 : 1, columns);
    if (targetIndex === null) return;
    const target = activeBuckets[targetIndex];
    const targetTasks = getBucketTasks(target);
    selectBucket(target.id, targetTasks.length === 0 ? null : targetTasks[Math.min(currentIndex, targetTasks.length - 1)].id);
  };

  const moveDetailSelection = (direction: -1 | 1) => {
    if (selectedBucketTasks.length === 0) return;
    if (selectedTaskIndex < 0) {
      setSelectedTaskId(selectedBucketTasks[0].id);
      return;
    }
    const nextIndex = selectedTaskIndex + direction;
    if (nextIndex >= 0 && nextIndex < selectedBucketTasks.length) {
      setSelectedTaskId(selectedBucketTasks[nextIndex].id);
    }
  };

  const moveTaskToBucket = (taskId: number, bucketId: number, position: "start" | "end" = "end") => {
    setBuckets((current) => moveTaskToBacklogBucket(current, taskId, bucketId, position));
    selectBucket(bucketId, taskId);
  };

  const reorderTask = (direction: "up" | "down" | "left" | "right") => {
    if (!selectedBucket || !selectedTask) return;
    if (direction === "up" || direction === "down") {
      const nextIndex = selectedTaskIndex + (direction === "down" ? 1 : -1);
      if (nextIndex >= 0 && nextIndex < selectedBucketTasks.length) {
        const targetTaskId = selectedBucketTasks[nextIndex].id;
        setBuckets((current) => moveTaskToBacklogBucketAt(current, selectedTask.id, selectedBucket.id, targetTaskId, direction === "down" ? "after" : "before"));
        setSelectedTaskId(selectedTask.id);
        return;
      }
      const targetIndex = getVerticalBacklogBucketIndex(activeBuckets.length, selectedBucketIndex, direction === "down" ? 1 : -1, columns);
      if (targetIndex === null) return;
      const target = activeBuckets[targetIndex];
      moveTaskToBucket(selectedTask.id, target.id, direction === "down" ? "start" : "end");
      return;
    }

    const targetIndex = getHorizontalBacklogBucketIndex(activeBuckets.length, selectedBucketIndex, direction === "left" ? -1 : 1, columns);
    if (targetIndex === null) return;
    moveTaskToBucket(selectedTask.id, activeBuckets[targetIndex].id, "end");
  };

  const reorderTaskWithinBucket = (direction: "up" | "down") => {
    if (!selectedBucket || !selectedTask) return;
    const nextIndex = selectedTaskIndex + (direction === "down" ? 1 : -1);
    if (nextIndex < 0 || nextIndex >= selectedBucketTasks.length) return;
    const targetTaskId = selectedBucketTasks[nextIndex].id;
    setBuckets((current) => moveTaskToBacklogBucketAt(current, selectedTask.id, selectedBucket.id, targetTaskId, direction === "down" ? "after" : "before"));
    setSelectedTaskId(selectedTask.id);
  };

  const switchBucket = (direction: -1 | 1) => {
    const targetIndex = getAdjacentBacklogBucketIndex(activeBuckets.length, selectedBucketIndex, direction);
    if (targetIndex === null) return;
    const target = activeBuckets[targetIndex];
    selectBucket(target.id, getBucketTasks(target)[0]?.id ?? null);
  };

  const moveTaskFromDetailToBucket = (taskId: number, bucketId: number) => {
    if (!selectedBucket) return;
    const currentIndex = selectedBucket.taskIds.indexOf(taskId);
    const remainingTaskIds = selectedBucket.taskIds.filter((id) => id !== taskId);
    const nextTaskId = remainingTaskIds[Math.min(Math.max(0, currentIndex), remainingTaskIds.length - 1)] ?? null;
    setBuckets((current) => moveTaskToBacklogBucket(current, taskId, bucketId, "end"));
    setSelectedTaskId(nextTaskId);
  };

  const moveSelectedTaskToAdjacentBucket = (direction: -1 | 1) => {
    if (!selectedBucket || !selectedTask) return;
    const targetIndex = getAdjacentBacklogBucketIndex(activeBuckets.length, selectedBucketIndex, direction);
    if (targetIndex === null) return;
    moveTaskFromDetailToBucket(selectedTask.id, activeBuckets[targetIndex].id);
  };

  const editSelectedTask = () => {
    if (selectedTask) onEditTask(selectedTask.id);
  };

  const deleteSelectedTask = () => {
    if (!selectedTask) return;
    const nextTaskId = getNextTaskIdAfterDelete(selectedBucketTasks.map((task) => task.id), selectedTask.id);
    setSelectedTaskId(nextTaskId);
    onDeleteTask(selectedTask);
  };

  const returnSelectedTaskToToday = () => {
    if (selectedTask) onReturnToToday(selectedTask.id);
  };

  const openAddBucketDialog = () => {
    setBucketDialog({ mode: "add", name: "", error: "" });
  };

  const openRenameBucketDialog = (bucket: BacklogBucket) => {
    setBucketDialog({ mode: "rename", bucketId: bucket.id, name: bucket.name, error: "" });
  };

  const moveBucket = (bucketId: number, direction: -1 | 1) => {
    setBuckets((current) => moveBacklogBucket(current, bucketId, direction));
  };

  const submitBucketDialog = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!bucketDialog) return;
    const name = bucketDialog.name.trim();
    if (!name) {
      setBucketDialog({ ...bucketDialog, error: "バケット名を入力してください。" });
      return;
    }
    if (isBacklogBucketNameTaken(buckets, name, bucketDialog.bucketId)) {
      setBucketDialog({ ...bucketDialog, error: "同じ名前のバケットが既にあります。" });
      return;
    }
    if (bucketDialog.mode === "add") {
      const nextId = buckets.reduce((maximum, bucket) => Math.max(maximum, bucket.id), 0) + 1;
      setBuckets((current) => addBacklogBucket(current, name));
      selectBucket(nextId, null);
    } else if (bucketDialog.bucketId !== undefined) {
      setBuckets((current) => renameBacklogBucket(current, bucketDialog.bucketId!, name));
    }
    setBucketDialog(null);
  };

  const removeBucket = (bucket: BacklogBucket) => {
    if (bucket.isDefault) return;
    const inboxName = getDefaultBacklogBucket(buckets)?.name ?? "Inbox";
    const message = `バケット「${bucket.name}」を削除します。中のタスクは${inboxName}へ移動します。よろしいですか？`;
    if (!window.confirm(message)) return;
    if (selectedBucketId === bucket.id) setScreen("list");
    setBuckets((current) => deleteBacklogBucket(current, bucket.id));
  };

  const handleBucketClick = (bucket: BacklogBucket) => {
    const bucketTasks = getBucketTasks(bucket);
    setSelectedBucketId(bucket.id);
    setSelectedTaskId((current) => current !== null && bucketTasks.some((task) => task.id === current) ? current : bucketTasks[0]?.id ?? null);
  };

  const handleBucketDoubleClick = (event: ReactMouseEvent<HTMLElement>, bucket: BacklogBucket) => {
    if ((event.target as HTMLElement).closest(".backlog-task, button")) return;
    openBucket(bucket.id);
  };

  const handleTaskDragStart = (event: ReactDragEvent<HTMLElement>, bucketId: number, taskId: number) => {
    event.stopPropagation();
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", `${bucketId}:${taskId}`);
    setDraggingTask({ bucketId, taskId });
    setDropTarget(null);
  };

  const clearDrag = () => {
    setDraggingTask(null);
    setDropTarget(null);
  };

  const handleBucketDragOver = (event: ReactDragEvent<HTMLElement>, bucketId: number) => {
    if (!draggingTask) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "move";
    setDropTarget((current) => current?.bucketId === bucketId && current.taskId === undefined ? current : { bucketId });
  };

  const handleBucketDrop = (event: ReactDragEvent<HTMLElement>, bucketId: number) => {
    event.preventDefault();
    event.stopPropagation();
    if (!draggingTask) return;
    moveTaskToBucket(draggingTask.taskId, bucketId, "end");
    clearDrag();
  };

  const handleTaskDragOver = (event: ReactDragEvent<HTMLElement>, bucketId: number, taskId: number) => {
    if (!draggingTask || draggingTask.taskId === taskId) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "move";
    const bounds = event.currentTarget.getBoundingClientRect();
    const position = event.clientY < bounds.top + bounds.height / 2 ? "before" : "after";
    setDropTarget((current) => current?.bucketId === bucketId && current.taskId === taskId && current.position === position
      ? current
      : { bucketId, taskId, position });
  };

  const handleTaskDrop = (event: ReactDragEvent<HTMLElement>, bucketId: number, taskId: number) => {
    event.preventDefault();
    event.stopPropagation();
    if (!draggingTask || draggingTask.taskId === taskId) {
      clearDrag();
      return;
    }
    const bounds = event.currentTarget.getBoundingClientRect();
    const position = event.clientY < bounds.top + bounds.height / 2 ? "before" : "after";
    setBuckets((current) => moveTaskToBacklogBucketAt(current, draggingTask.taskId, bucketId, taskId, position));
    selectBucket(bucketId, draggingTask.taskId);
    clearDrag();
  };

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isTextEntry = Boolean(target?.closest("input, textarea, select, [contenteditable='true']"));

      if (event.key === "Escape") {
        const hasLocalDialog = isHelpOpen || Boolean(bucketDialog) || isReorderOpen || moveDialogTaskId !== null;
        if (!hasLocalDialog && document.querySelector(".modal-backdrop")) return;
        if (isHelpOpen) {
          setIsHelpOpen(false);
          event.preventDefault();
        } else if (bucketDialog) {
          setBucketDialog(null);
          event.preventDefault();
        } else if (isReorderOpen) {
          setIsReorderOpen(false);
          event.preventDefault();
        } else if (moveDialogTaskId !== null) {
          setMoveDialogTaskId(null);
          event.preventDefault();
        } else if (isNotePaneOpen) {
          const isNotePaneFocused = notePaneRef.current?.contains(document.activeElement) ?? false;
          if (getNotePaneEscapeAction(isNotePaneFocused) === "focus-task-list") {
            focusSelectedTask();
          } else {
            closeNotePane();
          }
          event.preventDefault();
        }
        return;
      }

      if (isTextEntry || document.querySelector(".modal-backdrop")) return;
      if (event.key === "Enter" && target?.closest("button, a[href]")) return;

      if (event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey && /^[1-5]$/.test(event.key) && screen === "list") {
        setColumns(Number(event.key));
        event.preventDefault();
        return;
      }

      if (event.altKey) {
        if (event.key === "ArrowUp" && screen === "detail") {
          goBack();
          event.preventDefault();
        }
        return;
      }

      if (event.ctrlKey || event.metaKey) return;

      const key = event.key.toLowerCase();
      if (key === "?") {
        setIsHelpOpen(true);
        event.preventDefault();
        return;
      }

      if (pendingPrefixRef.current) {
        const pending = pendingPrefixRef.current;
        clearPendingPrefix();
        if (pending.key === "g") {
          if (key === "g" && !event.shiftKey) {
            goFirstOrLast(false);
            event.preventDefault();
          } else if (key === "u" && screen === "detail") {
            goBack();
            event.preventDefault();
          }
          return;
        }
        if (pending.key === "t") {
          if (isTaskCommentShortcut(pending.key, key, event.shiftKey)) {
            if (selectedTask && !readOnly) {
              onOpenCommentDialog(selectedTask.id);
              event.preventDefault();
            }
            return;
          }
          if (screen === "detail") {
            if (key === "h") {
              moveSelectedTaskToAdjacentBucket(-1);
              event.preventDefault();
            } else if (key === "l") {
              moveSelectedTaskToAdjacentBucket(1);
              event.preventDefault();
            }
          }
          return;
        }
      }

      if (key === "g" && !event.shiftKey) {
        pendingPrefixRef.current = {
          key: "g",
          timeout: window.setTimeout(() => { pendingPrefixRef.current = null; }, 800),
        };
        event.preventDefault();
        return;
      }

      if (event.key === "G") {
        goFirstOrLast(true);
        event.preventDefault();
        return;
      }

      if (screen === "list") {
        if (key === "t" && !event.shiftKey) {
          pendingPrefixRef.current = {
            key: "t",
            timeout: window.setTimeout(() => { pendingPrefixRef.current = null; }, 800),
          };
          event.preventDefault();
          return;
        }
        if (key === "j" || key === "k" || key === "h" || key === "l") {
          if (event.shiftKey) {
            if (key === "j" || key === "k") reorderTask(key === "j" ? "down" : "up");
            else reorderTask(key === "l" ? "right" : "left");
          } else {
            moveSelection(key);
          }
          event.preventDefault();
          return;
        }
        if (key === "enter") {
          if (selectedBucket) openBucket(selectedBucket.id);
          event.preventDefault();
          return;
        }
        if (key === "e") {
          editSelectedTask();
          event.preventDefault();
          return;
        }
        if (key === "delete") {
          deleteSelectedTask();
          event.preventDefault();
          return;
        }
        if (key === "i") {
          returnSelectedTaskToToday();
          event.preventDefault();
          return;
        }
        if (isNotePaneToggleKey(key, event.shiftKey) && selectedTask) {
          toggleNotePane();
          event.preventDefault();
        }
        return;
      }

      if (key === "t" && !event.shiftKey) {
        pendingPrefixRef.current = {
          key: "t",
          timeout: window.setTimeout(() => { pendingPrefixRef.current = null; }, 800),
        };
        event.preventDefault();
        return;
      }

      if (key === "j" || key === "k") {
        if (event.shiftKey) reorderTaskWithinBucket(key === "j" ? "down" : "up");
        else moveDetailSelection(key === "j" ? 1 : -1);
        event.preventDefault();
        return;
      }

      if (event.shiftKey && (event.code === "Comma" || event.key === "<")) {
        switchBucket(-1);
        event.preventDefault();
        return;
      }

      if (event.shiftKey && (event.code === "Period" || event.key === ">")) {
        switchBucket(1);
        event.preventDefault();
        return;
      }

      if (key === "e") {
        editSelectedTask();
        event.preventDefault();
        return;
      }

      if (key === "delete") {
        deleteSelectedTask();
        event.preventDefault();
        return;
      }

      if (key === "i") {
        returnSelectedTaskToToday();
        event.preventDefault();
        return;
      }

      if (isNotePaneToggleKey(key, event.shiftKey) && selectedTask) {
        toggleNotePane();
        event.preventDefault();
        return;
      }

      if (key === "m") {
        if (selectedTask) setMoveDialogTaskId(selectedTask.id);
        event.preventDefault();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeBuckets, bucketDialog, buckets, columns, isHelpOpen, isNotePaneOpen, isReorderOpen, moveDialogTaskId, onOpenCommentDialog, readOnly, screen, selectedBucket, selectedBucketId, selectedBucketTasks, selectedTask, selectedTaskId, selectedTaskIndex, setBuckets]);

  const renderBucketActions = (bucket: BacklogBucket) => <div className="backlog-bucket-actions">
    <button type="button" onClick={(event) => { event.stopPropagation(); openRenameBucketDialog(bucket); }}>名前変更</button>
    {!bucket.isDefault && <button type="button" className="backlog-bucket-delete" onClick={(event) => { event.stopPropagation(); removeBucket(bucket); }}>削除</button>}
  </div>;

  const listShortcuts = [
    ["Ctrl+1〜5", "バケットの列数を切り替える"],
    ["j / k", "バケットをまたいで上下のタスクへ移動"],
    ["h / l", "同じ行の左右バケットへ移動"],
    ["gg / G", "選択バケットの先頭・末尾タスクへ移動"],
    ["Shift+J / Shift+K", "タスクを上下に移動。端では上下のバケットへ移動"],
    ["Shift+H / Shift+L", "タスクを左右のバケットへ移動"],
    ["Enter", "選択バケットのタスク一覧を開く"],
    ["e", "選択タスクを編集"],
    ["Del", "選択タスクを削除"],
    ["i", "選択タスクを今日へ移動"],
    ["tc", "選択タスクにコメントを追加"],
    ["y", "選択タスクのメモとコメントを表示／非表示"],
    ["?", "このヘルプを表示"],
  ];
  const detailShortcuts = [
    ["Alt+↑ / gu", "バケット一覧へ戻る"],
    ["gg / Shift+G", "先頭・末尾タスクへ移動"],
    ["j / k", "選択タスクを移動"],
    ["Shift+J / Shift+K", "タスクを上下に移動"],
    ["Shift+, / Shift+.", "前後のバケットへ切り替え"],
    ["e", "タスクを編集"],
    ["Del", "タスクを削除"],
    ["i", "タスクを今日へ移動"],
    ["m", "移動先バケットを選んでタスクを移動"],
    ["th / tl", "前後のバケットへタスクを移動"],
    ["tc", "選択タスクにコメントを追加"],
    ["y", "選択タスクのメモとコメントを表示／非表示"],
    ["?", "このヘルプを表示"],
  ];

  const notePane = isNotePaneOpen && selectedTask && canShowNotePane(selectedTask)
    ? <TaskNotePane
      taskName={selectedTask.name}
      value={notePaneDraft}
      readOnly={readOnly}
      comments={selectedTask.comments ?? []}
      commentsReadOnly={readOnly}
      externalEditor={externalEditor}
      paneRef={notePaneRef}
      textareaRef={notePaneTextareaRef}
      onChange={changeNotePaneDraft}
      onCommit={commitNotePane}
      onApplyExternal={applyExternalNotePaneText}
      onUpdateComment={(commentId, text) => onUpdateTaskComment(selectedTask.id, commentId, text)}
      onDeleteComment={(commentId) => onDeleteTaskComment(selectedTask.id, commentId)}
      onClose={closeNotePane}
    />
    : null;

  return <section className="admin-page backlog-page">
    {screen === "list" ? <>
      <div className="page-heading admin-page-heading">
        <div className="heading-copy"><h1>バックログ</h1><p>いつかやるタスクをバケットに分けて管理します。</p></div>
        <div className="page-heading-actions">
          <button type="button" className="secondary-button" onClick={() => setIsReorderOpen(true)} disabled={activeBuckets.length <= 1} title={activeBuckets.length <= 1 ? "並べ替えるバケットがありません" : "バケットの表示順を変更"}><span>↕</span> 並べ替え</button>
          <button type="button" className="primary-button" onClick={openAddBucketDialog}><span className="button-plus">＋</span>バケットを追加</button>
        </div>
      </div>
      <div className="backlog-toolbar">
        <span>{activeBuckets.length} バケット</span>
        <span>列表示: {columns} 列（Ctrl+1〜5）</span>
      </div>
      <div className={`backlog-content-layout${notePane ? " has-note-pane" : ""}`}>
      <div className="backlog-board" style={{ "--backlog-columns": columns } as CSSProperties}>
        {activeBuckets.map((bucket) => {
          const bucketTasks = getBucketTasks(bucket);
          const isSelectedBucket = bucket.id === selectedBucket?.id;
          const bucketDropTarget = dropTarget?.bucketId === bucket.id;
          return <section
            key={bucket.id}
            className={`backlog-bucket ${isSelectedBucket ? "is-selected" : ""} ${bucketDropTarget && dropTarget?.taskId === undefined ? "is-drop-target" : ""}`}
            onClick={() => handleBucketClick(bucket)}
            onDoubleClick={(event) => handleBucketDoubleClick(event, bucket)}
            onDragOver={(event) => handleBucketDragOver(event, bucket.id)}
            onDrop={(event) => handleBucketDrop(event, bucket.id)}
          >
            <header className="backlog-bucket-heading">
              <div className="backlog-bucket-title">
                <h2 title={bucket.name}>{bucket.name}</h2>
                {bucket.isDefault && <span className="backlog-default-badge">既定</span>}
                <span className="backlog-bucket-count">{bucketTasks.length}</span>
              </div>
              {renderBucketActions(bucket)}
            </header>
            <div className="backlog-task-list">
              {bucketTasks.map((task) => {
                const isSelectedTask = isSelectedBucket && task.id === selectedTask?.id;
                const isDropBefore = dropTarget?.bucketId === bucket.id && dropTarget.taskId === task.id && dropTarget.position === "before";
                const isDropAfter = dropTarget?.bucketId === bucket.id && dropTarget.taskId === task.id && dropTarget.position === "after";
                return <article
                  key={task.id}
                  ref={isSelectedTask ? selectedListTaskRef : undefined}
                  tabIndex={isSelectedTask ? -1 : undefined}
                  className={`backlog-task ${isSelectedTask ? "is-selected" : ""} ${draggingTask?.taskId === task.id ? "is-dragging" : ""} ${isDropBefore ? "drag-drop-before" : ""} ${isDropAfter ? "drag-drop-after" : ""}`}
                  draggable
                  onClick={(event) => { event.stopPropagation(); selectBucket(bucket.id, task.id); }}
                  onDoubleClick={(event) => { event.stopPropagation(); if (shouldOpenOnDoubleClick(event.target)) onEditTask(task.id); }}
                  onDragStart={(event) => handleTaskDragStart(event, bucket.id, task.id)}
                  onDragEnd={clearDrag}
                  onDragOver={(event) => handleTaskDragOver(event, bucket.id, task.id)}
                  onDrop={(event) => handleTaskDrop(event, bucket.id, task.id)}
                >
                  <span className="backlog-task-heading">
                    <span className="backlog-task-id">ID {task.taskNumber ?? "—"}</span>
                    <span className="backlog-task-name" title={task.name}>{task.name}</span>
                  </span>
                  <span className="backlog-task-meta">{getProjectLabel(projects, task.projectId)} ・ {getPriorityLabel(priorities, task.priorityId)}</span>
                </article>;
              })}
              {bucketTasks.length === 0 && <div className="backlog-empty">タスクはありません</div>}
            </div>
          </section>;
        })}
      </div>
      {notePane}
      </div>
    </> : <>
      <div className="backlog-detail-heading">
        <button type="button" className="text-button backlog-back-button" onClick={goBack}>← バケット一覧へ戻る</button>
        <div className="heading-copy">
          <h1>{selectedBucket?.name ?? "バックログ"}</h1>
          <p>{selectedBucketTasks.length} 件のタスク ・ Alt+↑ / gu で戻る</p>
        </div>
        {selectedBucket && renderBucketActions(selectedBucket)}
      </div>
      <div className={`backlog-content-layout${notePane ? " has-note-pane" : ""}`}>
      <div className="routine-table-wrap">
        <table className="routine-table backlog-task-table">
          <thead><tr><th className="task-id-column">ID</th><th className="task-name-column">タスク</th><th className="task-note-column">メモ</th><th>プロジェクト</th><th>優先度</th><th>見積もり</th><th>操作</th></tr></thead>
          <tbody>
            {selectedBucketTasks.map((task) => {
              const isSelectedTask = task.id === selectedTask?.id;
              return <tr
                key={task.id}
                ref={isSelectedTask ? selectedDetailRowRef : undefined}
                tabIndex={isSelectedTask ? -1 : undefined}
                className={isSelectedTask ? "is-selected" : ""}
                onClick={() => setSelectedTaskId(task.id)}
                onDoubleClick={(event) => { if (shouldOpenOnDoubleClick(event.target)) { setSelectedTaskId(task.id); onEditTask(task.id); } }}
              >
                <td className="task-id-cell">{task.taskNumber ?? "—"}</td>
                <td className="task-name-column"><div className="backlog-detail-task-name" title={task.name}>{task.name}</div>{task.tags.length > 0 && <div className="backlog-detail-tags">{task.tags.join("、")}</div>}</td>
                <td className="task-note-column"><TaskNote note={task.note} /></td>
                <td>{getProjectLabel(projects, task.projectId)}</td>
                <td>{getPriorityLabel(priorities, task.priorityId)}</td>
                <td>{task.estimate}分</td>
                <td><div className="backlog-row-actions"><button type="button" onClick={(event) => { event.stopPropagation(); setSelectedTaskId(task.id); onEditTask(task.id); }}>編集</button><button type="button" onClick={(event) => { event.stopPropagation(); setSelectedTaskId(task.id); onDeleteTask(task); }}>削除</button><button type="button" onClick={(event) => { event.stopPropagation(); setSelectedTaskId(task.id); onReturnToToday(task.id); }}>今日へ</button></div></td>
              </tr>;
            })}
          </tbody>
        </table>
        {selectedBucketTasks.length === 0 && <div className="admin-empty-state"><strong>タスクはありません</strong><p>タスク一覧から b キーでバックログへ移動できます。</p></div>}
      </div>
      {notePane}
      </div>
      <div className="backlog-detail-footer">j/k 選択 ・ Shift+J/K 並べ替え ・ i 今日へ ・ m 移動 ・ th/tl 前後バケットへ移動 ・ tc コメント ・ y メモ/コメント</div>
    </>}

    {isHelpOpen && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setIsHelpOpen(false); }}>
      <section className="task-dialog shortcut-dialog" role="dialog" aria-modal="true" aria-labelledby="backlog-shortcut-title">
        <div className="dialog-heading"><div><span className="dialog-kicker">BACKLOG SHORTCUTS</span><h2 id="backlog-shortcut-title">{screen === "list" ? "バケット一覧" : "バケット内"}のショートカット</h2></div><button type="button" className="dialog-close" onClick={() => setIsHelpOpen(false)} aria-label="閉じる">×</button></div>
        <div className="shortcut-list">{(screen === "list" ? listShortcuts : detailShortcuts).map(([shortcut, description]) => <div className="shortcut-row" key={shortcut}><kbd>{shortcut}</kbd><span>{description}</span></div>)}</div>
        <div className="dialog-footer"><span className="required-note">Escで閉じる</span><div><button type="button" className="primary-button" onClick={() => setIsHelpOpen(false)}>閉じる</button></div></div>
      </section>
    </div>}

    {isReorderOpen && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setIsReorderOpen(false); }}>
      <section className="task-dialog backlog-reorder-dialog" role="dialog" aria-modal="true" aria-labelledby="backlog-reorder-title">
        <div className="dialog-heading"><div><span className="dialog-kicker">BACKLOG ORDER</span><h2 id="backlog-reorder-title">バケットの並べ替え</h2></div><button type="button" className="dialog-close" onClick={() => setIsReorderOpen(false)} aria-label="閉じる">×</button></div>
        <p className="dialog-description">矢印ボタンでバケットの表示順を変更します。変更は自動で保存されます。</p>
        <ol className="backlog-reorder-list">
          {activeBuckets.map((bucket, index) => <li className="backlog-reorder-entry" key={bucket.id}>
            <span className="backlog-reorder-order">{index + 1}</span>
            <span className="backlog-reorder-copy"><strong>{bucket.name}</strong><small>{bucket.isDefault ? "既定 ・ " : ""}{getBucketTasks(bucket).length} 件</small></span>
            <div className="backlog-reorder-actions">
              <button type="button" className="backlog-reorder-button" aria-label={`${bucket.name}を上へ`} title="上へ" disabled={index === 0} onClick={() => moveBucket(bucket.id, -1)}>↑</button>
              <button type="button" className="backlog-reorder-button" aria-label={`${bucket.name}を下へ`} title="下へ" disabled={index === activeBuckets.length - 1} onClick={() => moveBucket(bucket.id, 1)}>↓</button>
            </div>
          </li>)}
        </ol>
        <div className="dialog-footer"><span className="required-note">既定バケットも並べ替えできます。Escで閉じる</span><div><button type="button" className="primary-button" onClick={() => setIsReorderOpen(false)}>閉じる</button></div></div>
      </section>
    </div>}

    {bucketDialog && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setBucketDialog(null); }}>
      <form className="task-dialog backlog-bucket-dialog" onSubmit={submitBucketDialog} role="dialog" aria-modal="true" aria-labelledby="backlog-bucket-dialog-title">
        <div className="dialog-heading"><div><span className="dialog-kicker">BACKLOG BUCKET</span><h2 id="backlog-bucket-dialog-title">{bucketDialog.mode === "add" ? "バケットを追加" : "バケット名を変更"}</h2></div><button type="button" className="dialog-close" onClick={() => setBucketDialog(null)} aria-label="閉じる">×</button></div>
        <label className="form-field"><span>バケット名</span><input autoFocus value={bucketDialog.name} onChange={(event) => setBucketDialog({ ...bucketDialog, name: event.target.value, error: "" })} maxLength={60} /></label>
        {bucketDialog.error && <p className="task-form-error" role="alert">{bucketDialog.error}</p>}
        <div className="dialog-footer"><span className="required-note">空の名前と重複する名前は使用できません</span><div><button type="button" className="cancel-button" onClick={() => setBucketDialog(null)}>キャンセル</button><button type="submit" className="primary-button">{bucketDialog.mode === "add" ? "追加する" : "変更を保存"}</button></div></div>
      </form>
    </div>}

    {moveDialogTask && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setMoveDialogTaskId(null); }}>
      <section className="task-dialog backlog-move-dialog" role="dialog" aria-modal="true" aria-labelledby="backlog-move-title">
        <div className="dialog-heading"><div><span className="dialog-kicker">MOVE TASK</span><h2 id="backlog-move-title">移動先のバケット</h2></div><button type="button" className="dialog-close" onClick={() => setMoveDialogTaskId(null)} aria-label="閉じる">×</button></div>
        <p className="dialog-description">「{moveDialogTask.name}」を移動するバケットを選択してください。</p>
        {moveDialogTargets.length > 0 ? <div className="backlog-move-targets">{moveDialogTargets.map((bucket) => <button type="button" key={bucket.id} onClick={() => { moveTaskFromDetailToBucket(moveDialogTask.id, bucket.id); setMoveDialogTaskId(null); }}>{bucket.name}</button>)}</div> : <p className="admin-empty-state">移動先のバケットがありません。</p>}
        <div className="dialog-footer"><span className="required-note">Escで閉じる</span><div><button type="button" className="cancel-button" onClick={() => setMoveDialogTaskId(null)}>キャンセル</button></div></div>
      </section>
    </div>}
  </section>;
}

import { useEffect, useMemo, useRef, useState, type Dispatch, type DragEvent as ReactDragEvent, type FormEvent, type SetStateAction } from "react";
import type { PriorityEntry } from "./appSettings";
import type { Project } from "./AdminViews";
import { moveItemByOffset, moveItemRelative, type DropPosition } from "./reorder";
import { flattenTaskSetTasks, getBoundaryCursorId, moveCursorId, normalizeCursorId } from "./rowCursor";
import { getNextTaskIdAfterDelete } from "./taskSelection";
import { TaskNote } from "./TaskNote";
import { NoteField } from "./NoteField";
import { TagSuggestionInput } from "./TagSuggestionInput";
import { FixedStartTimeField } from "./FixedStartTimeField";
import { getFixedTimeValidationError } from "./fixedSchedule";
import { EstimateUpdateDialog, type EstimateUpdateEntry } from "./EstimateUpdateDialog";
import { useEstimateHistory } from "./estimateHistoryContext";
import { TriggerActionField } from "./TriggerActionField";
import { TaskDialogTabBar } from "./TaskDialogTabBar";
import { defaultTaskDialogTabs, type TaskDialogTab } from "./taskDialogTabs";
import { describeTriggerAction, normalizeTriggerAction, validateTriggerAction, type TriggerAction } from "./triggerAction";
import { normalizeTaskUrl, validateTaskUrl, validateTaskUrlForTrigger } from "./taskUrl";
import { shouldOpenOnDoubleClick } from "./doubleClick";
import { useEscapeToClose } from "./useEscapeToClose";
import { PageIntro } from "./PageIntro";
import "./taskSets.css";

export type TaskSetTask = {
  id: number;
  name: string;
  projectId: number;
  tags: string[];
  priorityId: number;
  estimate: number;
  note: string;
  fixedStartTime?: string | null;
  url?: string;
  triggerAction?: TriggerAction;
  noScreenLockInterrupt?: boolean;
};

export type TaskSet = {
  id: number;
  name: string;
  tasks: TaskSetTask[];
};

type TaskSetManagementViewProps = {
  taskSets: TaskSet[];
  setTaskSets: Dispatch<SetStateAction<TaskSet[]>>;
  projects: Project[];
  priorities: PriorityEntry[];
  tags: string[];
  defaultPriorityId: number;
  defaultTaskEstimateMinutes: number;
  onTagsChanged: (tags: string[]) => void;
};

const getProjectLabel = (projects: Project[], projectId: number) => {
  const project = projects.find((item) => item.id === projectId);
  return project ? `${project.name}${project.isEnded ? "（終了）" : ""}` : "不明なプロジェクト";
};

let lastGeneratedId = 0;
const nextId = (ids: number[]) => {
  const maximumExistingId = ids.reduce((maximum, id) => Math.max(maximum, id), 0);
  lastGeneratedId = Math.max(Date.now() * 100, lastGeneratedId, maximumExistingId) + 1;
  return lastGeneratedId;
};

export function TaskSetManagementView({ taskSets, setTaskSets, projects, priorities, tags, defaultPriorityId, defaultTaskEstimateMinutes, onTagsChanged }: TaskSetManagementViewProps) {
  const { candidates: estimateHistoryCandidates, onApplyUpdates: onApplyEstimateUpdates } = useEstimateHistory();
  const [editingSet, setEditingSet] = useState<TaskSet | null>(null);
  const [isCreatingSet, setIsCreatingSet] = useState(false);
  const [editingTask, setEditingTask] = useState<{ taskSetId: number; task: TaskSetTask } | null>(null);
  const [estimateDialogEntries, setEstimateDialogEntries] = useState<EstimateUpdateEntry[] | null>(null);
  const [estimateDialogTitle, setEstimateDialogTitle] = useState("実績から見積時間を更新");
  const [draggedTask, setDraggedTask] = useState<{ taskSetId: number; taskId: number } | null>(null);
  const [taskDropIndicator, setTaskDropIndicator] = useState<{ taskSetId: number; taskId: number; position: DropPosition } | null>(null);
  const flattenedTasks = useMemo(() => flattenTaskSetTasks(taskSets), [taskSets]);
  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(flattenedTasks[0]?.task.id ?? null);
  const selectedEntry = flattenedTasks.find((entry) => entry.task.id === selectedTaskId) ?? null;
  const selectedRowRef = useRef<HTMLTableRowElement | null>(null);
  const gPendingTimeoutRef = useRef<number | null>(null);
  const estimateCandidateById = new Map(estimateHistoryCandidates.filter((candidate) => candidate.type === "taskSetItem").map((candidate) => [candidate.id, candidate]));
  const getEstimateEntry = (taskSet: TaskSet, task: TaskSetTask): EstimateUpdateEntry => ({
    ...(estimateCandidateById.get(task.id) ?? { type: "taskSetItem" as const, id: task.id, estimateMinutes: task.estimate, sampleCount: 0, candidateMinutes: null }),
    label: `${taskSet.name} / ${task.name}`,
  });
  const openEstimateUpdate = (entries: EstimateUpdateEntry[], title: string) => {
    setEstimateDialogEntries(entries);
    setEstimateDialogTitle(title);
  };

  const openNewSet = () => {
    setEditingSet({ id: nextId(taskSets.map((taskSet) => taskSet.id)), name: "", tasks: [] });
    setIsCreatingSet(true);
  };

  const openNewTask = (taskSet: TaskSet) => {
    const project = projects.find((item) => !item.isEnded);
    if (!project) return;
    const itemIds = taskSets.flatMap((item) => item.tasks.map((task) => task.id));
    setEditingTask({
      taskSetId: taskSet.id,
      task: { id: nextId(itemIds), name: "", projectId: project.id, tags: [], priorityId: defaultPriorityId, estimate: defaultTaskEstimateMinutes, note: "", fixedStartTime: null },
    });
  };

  const saveSet = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editingSet) return;
    const name = editingSet.name.trim();
    if (!name || taskSets.some((item) => item.id !== editingSet.id && item.name.toLocaleLowerCase("ja") === name.toLocaleLowerCase("ja"))) return;
    const next = { ...editingSet, name };
    setTaskSets((current) => isCreatingSet || !current.some((item) => item.id === next.id)
      ? [...current, next]
      : current.map((item) => item.id === next.id ? next : item));
    setEditingSet(null);
    setIsCreatingSet(false);
  };

  const saveTask = (task: TaskSetTask) => {
    if (!editingTask) return;
    onTagsChanged(task.tags);
    setSelectedTaskId(task.id);
    setTaskSets((current) => current.map((taskSet) => taskSet.id === editingTask.taskSetId
      ? { ...taskSet, tasks: taskSet.tasks.some((item) => item.id === task.id)
        ? taskSet.tasks.map((item) => item.id === task.id ? task : item)
        : [...taskSet.tasks, task] }
      : taskSet));
    setEditingTask(null);
  };

  const deleteSet = (taskSet: TaskSet) => {
    setTaskSets((current) => current.filter((item) => item.id !== taskSet.id));
  };

  const deleteTask = (taskSetId: number, taskId: number) => {
    setSelectedTaskId((current) => current === taskId
      ? getNextTaskIdAfterDelete(flattenedTasks.map((entry) => entry.task.id), taskId)
      : current);
    setTaskSets((current) => current.map((taskSet) => taskSet.id === taskSetId
      ? { ...taskSet, tasks: taskSet.tasks.filter((item) => item.id !== taskId) }
      : taskSet));
  };

  const handleTaskDragStart = (event: ReactDragEvent<HTMLButtonElement>, taskSetId: number, taskId: number) => {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", `${taskSetId}:${taskId}`);
    setDraggedTask({ taskSetId, taskId });
    setTaskDropIndicator(null);
  };

  const handleTaskDragOver = (event: ReactDragEvent<HTMLTableRowElement>, taskSetId: number, taskId: number) => {
    if (!draggedTask || draggedTask.taskSetId !== taskSetId || draggedTask.taskId === taskId) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const bounds = event.currentTarget.getBoundingClientRect();
    const position = event.clientY < bounds.top + bounds.height / 2 ? "before" : "after";
    setTaskDropIndicator((current) => current?.taskSetId === taskSetId && current.taskId === taskId && current.position === position
      ? current
      : { taskSetId, taskId, position });
  };

  const handleTaskDrop = (event: ReactDragEvent<HTMLTableRowElement>, taskSetId: number, taskId: number) => {
    event.preventDefault();
    if (!draggedTask || draggedTask.taskSetId !== taskSetId || draggedTask.taskId === taskId) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const position = event.clientY < bounds.top + bounds.height / 2 ? "before" : "after";
    setTaskSets((current) => current.map((taskSet) => taskSet.id === taskSetId
      ? { ...taskSet, tasks: moveItemRelative(taskSet.tasks, draggedTask.taskId, taskId, (item) => item.id, position) }
      : taskSet));
    setDraggedTask(null);
    setTaskDropIndicator(null);
  };

  const clearTaskDrag = () => {
    setDraggedTask(null);
    setTaskDropIndicator(null);
  };

  useEffect(() => {
    setSelectedTaskId((current) => normalizeCursorId(flattenedTasks.map((entry) => entry.task.id), current));
  }, [flattenedTasks]);

  useEffect(() => {
    selectedRowRef.current?.scrollIntoView({ block: "nearest" });
  }, [selectedTaskId]);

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

      const visibleIds = flattenedTasks.map((entry) => entry.task.id);

      if (lowerKey === "g") {
        if (event.shiftKey) {
          setSelectedTaskId(getBoundaryCursorId(visibleIds, "last"));
          event.preventDefault();
          return;
        }
        if (gPendingTimeoutRef.current !== null) {
          clearGPending();
          setSelectedTaskId(getBoundaryCursorId(visibleIds, "first"));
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
          if (selectedEntry) {
            setTaskSets((current) => current.map((taskSet) => taskSet.id === selectedEntry.taskSetId
              ? { ...taskSet, tasks: moveItemByOffset(taskSet.tasks, selectedEntry.task.id, delta, (task) => task.id) }
              : taskSet));
          }
        } else {
          setSelectedTaskId(moveCursorId(visibleIds, selectedTaskId, delta));
        }
        event.preventDefault();
        return;
      }

      if (lowerKey === "e") {
        if (selectedEntry) {
          setEditingTask({ taskSetId: selectedEntry.taskSetId, task: selectedEntry.task });
          event.preventDefault();
        }
        return;
      }

      if (key === "Delete") {
        if (selectedEntry) deleteTask(selectedEntry.taskSetId, selectedEntry.task.id);
        event.preventDefault();
        return;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      clearGPending();
    };
  }, [deleteTask, flattenedTasks, selectedEntry, selectedTaskId, setTaskSets]);

  return <section className="admin-page task-set-page" aria-label="タスクセット">
    <PageIntro
      className="admin-page-heading"
      description={<p>不定期に発生する一連の作業をセットとして登録し、必要なときにまとめて追加します。</p>}
      actions={<button type="button" className="primary-button" onClick={openNewSet}><span className="button-plus">＋</span>タスクセットを追加</button>}
    />
    <div className="task-set-list">
      {taskSets.map((taskSet) => <section className="admin-card task-set-card" key={taskSet.id}>
        <div className="task-set-card-heading">
          <div><h2>{taskSet.name}</h2><p>{taskSet.tasks.length} 件のタスク</p></div>
          <div className="task-set-card-actions">
            <button type="button" disabled={!taskSet.tasks.some((task) => { const candidate = getEstimateEntry(taskSet, task); return candidate.candidateMinutes !== null && candidate.candidateMinutes !== task.estimate; })} onClick={() => openEstimateUpdate(taskSet.tasks.map((task) => getEstimateEntry(taskSet, task)), `${taskSet.name}の見積時間を一括更新`)}>実績から一括更新</button>
            <button type="button" onClick={() => { setEditingSet(taskSet); setIsCreatingSet(false); }}>名称変更</button>
            <button type="button" onClick={() => openNewTask(taskSet)} disabled={!projects.some((project) => !project.isEnded)}>タスクを追加</button>
            <button type="button" className="task-set-delete" onClick={() => deleteSet(taskSet)}>削除</button>
          </div>
        </div>
        {taskSet.tasks.length > 0 ? <div className="routine-table-wrap"><table className="routine-table task-set-table"><thead><tr><th className="drag-column" aria-label="並べ替え" /><th className="task-name-column">タスク</th><th className="task-note-column">メモ</th><th>開始時刻</th><th>トリガー</th><th>プロジェクト</th><th>優先度</th><th>見積もり</th><th>操作</th></tr></thead><tbody>
          {taskSet.tasks.map((task) => {
            const priority = priorities.find((item) => item.id === task.priorityId);
            const estimateEntry = getEstimateEntry(taskSet, task);
            const canUpdateEstimate = estimateEntry.candidateMinutes !== null && estimateEntry.candidateMinutes !== task.estimate;
            const dropPosition = taskDropIndicator?.taskSetId === taskSet.id && taskDropIndicator.taskId === task.id ? taskDropIndicator.position : null;
            return <tr key={task.id} ref={selectedTaskId === task.id ? selectedRowRef : undefined} aria-selected={selectedTaskId === task.id} className={`${selectedTaskId === task.id ? "is-selected" : ""} ${draggedTask?.taskSetId === taskSet.id && draggedTask.taskId === task.id ? "dragging-row" : ""} ${dropPosition ? `drag-drop-${dropPosition}` : ""}`} onClick={() => setSelectedTaskId(task.id)} onDoubleClick={(event) => { if (shouldOpenOnDoubleClick(event.target)) setEditingTask({ taskSetId: taskSet.id, task }); }} onDragOver={(event) => handleTaskDragOver(event, taskSet.id, task.id)} onDrop={(event) => handleTaskDrop(event, taskSet.id, task.id)}>
              <td className="drag-cell"><button type="button" className="drag-reorder-handle" draggable aria-label={`${task.name}の順序を変更`} title="ドラッグして順序変更" onDragStart={(event) => handleTaskDragStart(event, taskSet.id, task.id)} onDragEnd={clearTaskDrag}>⠿</button></td>
              <td className="task-name-column"><div className="routine-task-name" title={task.name}>{task.name}</div>{task.tags.length > 0 && <div className="routine-task-meta">{task.tags.join("、")}</div>}</td>
               <td className="task-note-column"><TaskNote note={task.note} /></td>
               <td>{task.fixedStartTime ?? <span className="muted-text">未設定</span>}</td>
               <td><span className="trigger-action-summary" title={describeTriggerAction(task.triggerAction)}>{describeTriggerAction(task.triggerAction)}</span></td>
              <td>{getProjectLabel(projects, task.projectId)}</td>
              <td>{priority ? `${priority.name}${priority.isDeleted ? "（削除済み）" : ""}` : "不明"}</td>
               <td className="routine-estimate-cell"><strong>{task.estimate}分</strong><small>{estimateEntry.sampleCount}件の実績</small></td>
              <td><div className="task-set-item-actions">
                <button type="button" disabled={!canUpdateEstimate} aria-label={`${task.name}の見積時間を実績から更新`} title={canUpdateEstimate ? "直近20件の作業実績を反映します" : estimateEntry.candidateMinutes === null ? `${estimateEntry.sampleCount}/10件の実績が必要です` : "更新後の見積時間が現在値と同じです"} onClick={() => openEstimateUpdate([estimateEntry], `${task.name}の見積時間を更新`)}>実績から更新</button>
                <button type="button" onClick={() => setEditingTask({ taskSetId: taskSet.id, task })}>編集</button>
                <button type="button" className="task-set-delete" onClick={() => deleteTask(taskSet.id, task.id)}>削除</button>
              </div></td>
            </tr>;
          })}
        </tbody></table></div> : <div className="task-set-empty">このセットにタスクはありません。</div>}
      </section>)}
      {taskSets.length === 0 && <section className="admin-card task-set-empty-state"><strong>タスクセットがありません</strong><p>申請作業や対応手順など、まとめて追加したいタスクを登録できます。</p><button type="button" className="text-button" onClick={openNewSet}>最初のタスクセットを作成</button></section>}
    </div>
    {editingSet && <TaskSetNameDialog taskSet={editingSet} isCreating={isCreatingSet} taskSets={taskSets} onChange={setEditingSet} onSave={saveSet} onClose={() => { setEditingSet(null); setIsCreatingSet(false); }} />}
    {editingTask && <TaskSetTaskDialog task={editingTask.task} projects={projects} priorities={priorities} tags={tags} onSave={saveTask} onClose={() => setEditingTask(null)} />}
    {estimateDialogEntries && <EstimateUpdateDialog title={estimateDialogTitle} entries={estimateDialogEntries} onApply={(updates) => { onApplyEstimateUpdates(updates); setEstimateDialogEntries(null); }} onClose={() => setEstimateDialogEntries(null)} />}
  </section>;
}

function TaskSetNameDialog({ taskSet, isCreating, taskSets, onChange, onSave, onClose }: {
  taskSet: TaskSet;
  isCreating: boolean;
  taskSets: TaskSet[];
  onChange: (taskSet: TaskSet) => void;
  onSave: (event: FormEvent<HTMLFormElement>) => void;
  onClose: () => void;
}) {
  const duplicate = taskSet.name.trim() !== "" && taskSets.some((item) => item.id !== taskSet.id && item.name.toLocaleLowerCase("ja") === taskSet.name.trim().toLocaleLowerCase("ja"));
  useEscapeToClose(onClose);
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><form className="task-dialog task-set-name-dialog" onSubmit={onSave}>
    <div className="dialog-heading"><div><span className="dialog-kicker">TASK SET</span><h2>{isCreating ? "タスクセットを追加" : "タスクセット名を変更"}</h2></div><button type="button" className="dialog-close" onClick={onClose} aria-label="閉じる">×</button></div>
    <label className="form-field"><span>セット名 <i>*</i></span><input required autoFocus value={taskSet.name} onChange={(event) => onChange({ ...taskSet, name: event.target.value })} placeholder="例：クレーム対応" /></label>
    {duplicate && <p className="task-set-form-error" role="alert">同じ名前のタスクセットがすでにあります。</p>}
    <div className="dialog-footer"><span className="required-note"><i>*</i> 必須項目</span><div><button type="button" className="cancel-button" onClick={onClose}>キャンセル</button><button type="submit" className="primary-button" disabled={!taskSet.name.trim() || duplicate}>{isCreating ? "追加する" : "変更を保存"}</button></div></div>
  </form></div>;
}

function TaskSetTaskDialog({ task, projects, priorities, tags, onSave, onClose }: {
  task: TaskSetTask;
  projects: Project[];
  priorities: PriorityEntry[];
  tags: string[];
  onSave: (task: TaskSetTask) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(task);
  const [tagInput, setTagInput] = useState(task.tags.join(", "));
  const [error, setError] = useState<{ message: string; tab: TaskDialogTab } | null>(null);
  const [activeTab, setActiveTab] = useState<TaskDialogTab>("basic");
  const nameInputRef = useRef<HTMLInputElement>(null);
  useEscapeToClose(onClose);
  const availableProjects = projects.filter((project) => !project.isEnded || project.id === task.projectId);
  const availablePriorities = [...priorities].filter((priority) => !priority.isDeleted || priority.id === task.priorityId).sort((left, right) => left.sortOrder - right.sortOrder);
  const updateDraft = (updates: Partial<TaskSetTask>) => {
    setDraft((current) => ({ ...current, ...updates }));
    setError(null);
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = draft.name.trim();
    if (!name) return;
    const fixedTimeError = getFixedTimeValidationError(draft);
    if (fixedTimeError) {
      setError({ message: fixedTimeError, tab: "basic" });
      setActiveTab("basic");
      return;
    }
    const urlValidationError = validateTaskUrl(draft.url);
    if (urlValidationError) {
      setError({ message: urlValidationError, tab: "basic" });
      setActiveTab("basic");
      return;
    }
    const triggerValidationError = validateTriggerAction(draft.triggerAction) ?? validateTaskUrlForTrigger(draft.triggerAction?.type, draft.url);
    if (triggerValidationError) {
      setError({ message: triggerValidationError, tab: "trigger" });
      setActiveTab("trigger");
      return;
    }
    setError(null);
    onSave({ ...draft, name, url: normalizeTaskUrl(draft.url), tags: tagInput.split(",").map((tag) => tag.trim()).filter(Boolean), triggerAction: normalizeTriggerAction(draft.triggerAction) ?? undefined });
  };

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><form className="task-dialog task-set-task-dialog task-dialog-tabbed" role="dialog" aria-modal="true" aria-labelledby="task-set-item-dialog-title" onSubmit={submit} onKeyDown={(event) => {
    if (event.key === "Enter" && (event.target as HTMLElement).getAttribute("role") === "tabpanel") {
      event.preventDefault();
      return;
    }
    if (event.target instanceof HTMLTextAreaElement && event.key === "Enter" && event.ctrlKey && !event.shiftKey && !event.altKey && !event.metaKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.currentTarget.requestSubmit();
    }
  }}>
    <div className="dialog-heading"><div><span className="dialog-kicker">TASK SET ITEM</span><h2 id="task-set-item-dialog-title">{task.name ? "セット内タスクを編集" : "セット内タスクを追加"}</h2></div><button type="button" className="dialog-close" onClick={onClose} aria-label="閉じる">×</button></div>
    <TaskDialogTabBar idPrefix="task-set-item-dialog" activeTab={activeTab} onChange={setActiveTab} label="セット内タスク設定" tabs={defaultTaskDialogTabs} triggerConfigured={Boolean(draft.triggerAction)} />
    <div className="task-dialog-tab-panel" role="tabpanel" id="task-set-item-dialog-panel-basic" aria-labelledby="task-set-item-dialog-tab-basic" tabIndex={0} hidden={activeTab !== "basic"}>
      <label className="form-field"><span>タスク名 <i>*</i></span><input ref={nameInputRef} required autoFocus value={draft.name} onChange={(event) => updateDraft({ name: event.target.value })} onInvalid={() => { setActiveTab("basic"); requestAnimationFrame(() => nameInputRef.current?.focus()); }} placeholder="例：状況を確認する" /></label>
      <label className="form-field"><span>URL</span><input value={draft.url ?? ""} onChange={(event) => updateDraft({ url: event.target.value })} placeholder="https://example.com/..." /></label>
      <div className="form-row"><label className="form-field"><span>プロジェクト</span><select value={draft.projectId} onChange={(event) => updateDraft({ projectId: Number(event.target.value) })}>{availableProjects.map((project) => <option key={project.id} value={project.id}>{project.name}{project.isEnded ? "（終了）" : ""}</option>)}</select></label><label className="form-field"><span>優先度</span><select value={draft.priorityId} onChange={(event) => updateDraft({ priorityId: Number(event.target.value) })}>{availablePriorities.map((priority) => <option key={priority.id} value={priority.id}>{priority.name}{priority.isDeleted ? "（削除済み）" : ""}</option>)}</select></label></div>
      <div className="form-row"><label className="form-field"><span>見積もり（分）</span><input type="number" min="1" value={draft.estimate} onChange={(event) => updateDraft({ estimate: Math.max(1, Number(event.target.value)) })} onInvalid={(event) => { setActiveTab("basic"); const input = event.currentTarget; requestAnimationFrame(() => input.focus()); }} /></label><div className="form-field"><label htmlFor="task-set-item-tag-input">タグ <small>カンマ区切り</small></label><TagSuggestionInput id="task-set-item-tag-input" value={tagInput} onChange={(next) => { setTagInput(next); setError(null); }} tags={tags} placeholder="確認, 申請" /></div></div>
      <FixedStartTimeField value={draft.fixedStartTime} onChange={(fixedStartTime) => updateDraft({ fixedStartTime })} />
      <label className="task-option-toggle"><input type="checkbox" checked={Boolean(draft.noScreenLockInterrupt)} onChange={(event) => updateDraft({ noScreenLockInterrupt: event.target.checked })} /><span>スクリーンロック中も中断しない</span></label>
      <NoteField label="備考（メモ）" value={draft.note} onChange={(note) => updateDraft({ note })} placeholder="タスクに引き継ぐメモ" />
      {error?.tab === "basic" && <p className="task-form-error" role="alert">{error.message}</p>}
    </div>
    <div className="task-dialog-tab-panel" role="tabpanel" id="task-set-item-dialog-panel-trigger" aria-labelledby="task-set-item-dialog-tab-trigger" tabIndex={0} hidden={activeTab !== "trigger"}>
      <TriggerActionField value={draft.triggerAction} onChange={(triggerAction) => updateDraft({ triggerAction: triggerAction ?? undefined })} />
      {error?.tab === "trigger" && <p className="task-form-error" role="alert">{error.message}</p>}
    </div>
    <div className="dialog-footer"><span className="required-note"><i>*</i> 必須項目 ・ メモ：Enterで改行／Ctrl+Enterで確定</span><div><button type="button" className="cancel-button" onClick={onClose}>キャンセル</button><button type="submit" className="primary-button">保存する</button></div></div>
  </form></div>;
}

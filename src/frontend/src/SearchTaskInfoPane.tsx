import type { RefObject } from "react";
import { NoteField } from "./NoteField";
import { getSearchTaskStatusInfo, type SearchTaskExecutionLike } from "./searchTaskInfo";

type SearchTaskInfoPaneProps = {
  task: {
    id: number;
    name: string;
    note: string;
    estimate: number;
  };
  assignedDate: string | null;
  executions: readonly SearchTaskExecutionLike[];
  paneRef: RefObject<HTMLElement | null>;
  onClose: () => void;
};

const formatEstimate = (totalMinutes: number) => {
  const minutes = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  if (hours === 0) return `${remainingMinutes}分`;
  if (remainingMinutes === 0) return `${hours}時間`;
  return `${hours}時間${remainingMinutes}分`;
};

const handleReadOnlyNoteChange = () => {};

export function SearchTaskInfoPane({
  task,
  assignedDate,
  executions,
  paneRef,
  onClose,
}: SearchTaskInfoPaneProps) {
  const { status, completedDate } = getSearchTaskStatusInfo(task.id, assignedDate, executions);

  return <aside ref={paneRef} className="task-panel search-task-info-pane" aria-label="タスク情報" tabIndex={-1}>
    <div className="task-panel-heading search-task-info-heading">
      <div className="task-panel-title"><h2>タスク情報</h2></div>
      <button type="button" className="dialog-close" onClick={onClose} aria-label="タスク情報欄を閉じる" title="タスク情報欄を閉じる（Esc）">×</button>
    </div>
    <div className="search-task-info-body">
      <dl className="search-task-info-meta">
        <div className="search-task-info-row">
          <dt>タスク名</dt>
          <dd title={task.name}>{task.name}</dd>
        </div>
        <div className="search-task-info-row">
          <dt>見積時間</dt>
          <dd>{formatEstimate(task.estimate)}</dd>
        </div>
        <div className="search-task-info-row">
          <dt>状態</dt>
          <dd><span className={`status-pill status-${status}`}>{status === "作業中" && <i />}{status}</span></dd>
        </div>
        {status === "完了" && <div className="search-task-info-row">
          <dt>終了日</dt>
          <dd>{completedDate ?? "—"}</dd>
        </div>}
      </dl>
      <div className="search-task-info-note">
        <NoteField
          label="メモ（読み取り専用）"
          value={task.note}
          onChange={handleReadOnlyNoteChange}
          readOnly
          rows={24}
          placeholder="（メモなし）"
        />
      </div>
    </div>
  </aside>;
}

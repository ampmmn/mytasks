import { useId, type RefObject } from "react";
import { HighlightedText } from "./HighlightedText";
import { getSearchTaskStatusInfo, type SearchTaskExecutionLike } from "./searchTaskInfo";

type SearchTaskInfoPaneProps = {
  task: {
    id: number;
    taskNumber?: number;
    name: string;
    note: string;
    estimate: number;
  };
  assignedDate: string | null;
  executions: readonly SearchTaskExecutionLike[];
  keyword: string;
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

export function SearchTaskInfoPane({
  task,
  assignedDate,
  executions,
  keyword,
  paneRef,
  onClose,
}: SearchTaskInfoPaneProps) {
  const { status, completedDate } = getSearchTaskStatusInfo(task.id, assignedDate, executions);
  const noteLabelId = useId();

  return <aside ref={paneRef} className="task-panel search-task-info-pane" aria-label="タスク情報" tabIndex={-1}>
    <div className="task-panel-heading search-task-info-heading">
      <div className="task-panel-title"><h2>タスク情報</h2></div>
      <button type="button" className="dialog-close" onClick={onClose} aria-label="タスク情報欄を閉じる" title="タスク情報欄を閉じる（Esc）">×</button>
    </div>
    <div className="search-task-info-body">
      <dl className="search-task-info-meta">
        <div className="search-task-info-row">
          <dt>ID</dt>
          <dd>{task.taskNumber ?? "—"}</dd>
        </div>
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
        <span id={noteLabelId} className="search-task-info-note-label">メモ（読み取り専用）</span>
        <div
          className="search-task-info-note-content"
          role="textbox"
          aria-readonly="true"
          aria-multiline="true"
          aria-labelledby={noteLabelId}
          tabIndex={0}
        >
          {task.note
            ? <HighlightedText text={task.note} query={keyword} />
            : <span className="search-task-info-note-placeholder" aria-hidden="true">（メモなし）</span>}
        </div>
      </div>
    </div>
  </aside>;
}

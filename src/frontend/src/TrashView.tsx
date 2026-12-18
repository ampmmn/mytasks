import type { PriorityEntry } from "./appSettings";
import type { Project } from "./AdminViews";
import { getBacklogBucketName, type BacklogBucket } from "./backlog";
import { shouldOpenOnDoubleClick } from "./doubleClick";
import { PageIntro } from "./PageIntro";
import "./trash.css";

export type TrashTask = {
  id: number;
  taskNumber?: number;
  name: string;
  projectId: number;
  tags: string[];
  priorityId: number;
  estimate: number;
  note: string;
  deletedAt?: string;
  deletedFrom?: "daily" | "backlog";
  deletedBacklogBucketId?: number;
};

type TrashViewProps = {
  buckets: BacklogBucket[];
  tasks: TrashTask[];
  projects: Project[];
  priorities: PriorityEntry[];
  assignedDateByTaskId: Record<number, string>;
  selectedTaskId: number | null;
  onSelectTask: (taskId: number) => void;
  onOpenTask: (taskId: number) => void;
  onRestore: (taskId: number) => void;
};

const getProjectLabel = (projects: Project[], projectId: number) => {
  const project = projects.find((item) => item.id === projectId);
  return project ? `${project.name}${project.isEnded ? "（終了）" : ""}` : "不明なプロジェクト";
};

const getPriorityLabel = (priorities: PriorityEntry[], priorityId: number) => {
  const priority = priorities.find((item) => item.id === priorityId);
  return priority ? `${priority.name}${priority.isDeleted ? "（削除済み）" : ""}` : "不明";
};

const formatDeletedAt = (value?: string) => {
  if (!value) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return date.toLocaleString("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
};

export function TrashView({ buckets, tasks, projects, priorities, assignedDateByTaskId, selectedTaskId, onSelectTask, onOpenTask, onRestore }: TrashViewProps) {
  const selectedTask = tasks.find((task) => task.id === selectedTaskId) ?? null;

  const getRestoreLocationLabel = (task: TrashTask) => {
    if (task.deletedFrom === "backlog") {
      const bucketName = task.deletedBacklogBucketId === undefined ? "" : getBacklogBucketName(buckets, task.deletedBacklogBucketId);
      return bucketName ? `バックログ / ${bucketName}` : "バックログ";
    }
    const assignedDate = assignedDateByTaskId[task.id];
    return assignedDate ? `${assignedDate}のタスク` : "日付未設定";
  };

  const restoreSelectedTask = () => {
    if (!selectedTask) return;
    onRestore(selectedTask.id);
  };

  return (
    <section className="trash-page" aria-label="ごみ箱">
      <PageIntro
        className="trash-heading"
        description={<p>削除から30日以内のタスクを表示しています。期限を過ぎたタスクは一覧から非表示になります。</p>}
        actions={<button type="button" className="primary-button" onClick={restoreSelectedTask} disabled={!selectedTask}>元に戻す</button>}
      />
      <div className="trash-card">
        <div className="routine-table-wrap">
          <table className="routine-table trash-table">
            <thead>
              <tr><th className="task-id-column">ID</th><th>タスク</th><th>プロジェクト</th><th>優先度</th><th>削除日時</th><th>削除前の場所</th></tr>
            </thead>
            <tbody>
              {tasks.map((task) => {
                const isSelected = task.id === selectedTask?.id;
                return <tr
                  key={task.id}
                  className={isSelected ? "is-selected" : ""}
                  aria-selected={isSelected}
                  onClick={() => onSelectTask(task.id)}
                  onDoubleClick={(event) => {
                    if (!shouldOpenOnDoubleClick(event.target)) return;
                    onSelectTask(task.id);
                    onOpenTask(task.id);
                  }}
                >
                  <td className="task-id-cell">{task.taskNumber ?? "—"}</td>
                  <td>
                    <div className="trash-task-name" title={task.name}>{task.name}</div>
                    {task.tags.length > 0 && <div className="trash-task-tags">{task.tags.map((tag) => <span key={tag}>{tag}</span>)}</div>}
                  </td>
                  <td>{getProjectLabel(projects, task.projectId)}</td>
                  <td>{getPriorityLabel(priorities, task.priorityId)}</td>
                  <td className="trash-deleted-at">{formatDeletedAt(task.deletedAt)}</td>
                  <td className="trash-location">{getRestoreLocationLabel(task)}</td>
                </tr>;
              })}
            </tbody>
          </table>
        </div>
        {tasks.length === 0 && <div className="admin-empty-state"><strong>ごみ箱にタスクはありません</strong><p>削除したタスクは30日間ここに表示されます。</p></div>}
      </div>
      <div className="trash-footer">一覧からタスクを選択し、「元に戻す」を押してください。ダブルクリックまたは e でタスク情報を表示できます。</div>
    </section>
  );
}

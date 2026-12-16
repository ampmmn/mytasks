export type TaskExecutionStatus = "作業中" | "中断" | "完了";

export function resetTaskExecutionHistory<T extends { taskId: number }>(current: T[], taskId: number): T[] {
  return current.filter((execution) => execution.taskId !== taskId);
}

export type CompletableTaskExecution = {
  id: number;
  taskId: number;
  projectId?: number;
  workDate: string;
  startedAt: string | null;
  endedAt: string | null;
  status: TaskExecutionStatus;
};

type CompletionTask = {
  id: number;
  projectId: number;
};

// タスクを完了状態にし、未着手・中断から直接完了した場合は開始時刻を終了時刻と同じにする
export function completeTaskExecution(
  current: CompletableTaskExecution[],
  task: CompletionTask,
  selectedDate: string,
  now: string,
): CompletableTaskExecution[] {
  const activeIndex = current.findIndex((execution) => execution.taskId === task.id && execution.status === "作業中" && execution.endedAt === null);
  if (activeIndex >= 0) {
    return current.map((execution, index) => index === activeIndex
      ? { ...execution, status: "完了", endedAt: now }
      : execution);
  }

  const nextId = current.reduce((maximum, execution) => Math.max(maximum, execution.id), 0) + 1;
  return [...current, {
    id: nextId,
    taskId: task.id,
    projectId: task.projectId,
    workDate: selectedDate,
    startedAt: now,
    endedAt: now,
    status: "完了",
  }];
}

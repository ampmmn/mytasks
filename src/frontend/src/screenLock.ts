import { getFixedTaskEndMinute } from "./fixedSchedule.js";

export type ScreenLockTask = {
  id: number;
  name: string;
  projectId: number;
  fixedStartTime?: string | null;
  estimate?: number;
  noScreenLockInterrupt?: boolean;
  isDeleted?: boolean;
};

export type ScreenLockExecution = {
  id: number;
  taskId: number;
  projectId?: number;
  workDate: string;
  startedAt: string | null;
  endedAt: string | null;
  status: "作業中" | "中断" | "完了";
};

export type ScreenLockCandidate = {
  taskId: number;
  executionId: number;
  workDate: string;
  taskName: string;
  projectId?: number;
  fixedStartTime?: string | null;
  estimate?: number;
};

export type ScreenLockState = {
  executions: ScreenLockExecution[];
  candidate: ScreenLockCandidate | null;
  interrupted: ScreenLockCandidate | null;
};

export type ScreenLockEvent = {
  phase: "locked" | "timeout" | "unlocked";
  at: string;
  localDate: string;
};

export type ScreenLockTransition = {
  executions: ScreenLockExecution[];
  candidate: ScreenLockCandidate | null;
  interrupted: ScreenLockCandidate | null;
  notification: string | null;
};

export function captureScreenLockCandidate(
  executions: readonly ScreenLockExecution[],
  tasks: Readonly<Record<number, ScreenLockTask>>,
  lockedAt: string,
): ScreenLockCandidate | null {
  const lockedAtMilliseconds = Date.parse(lockedAt);
  const activeExecution = executions
    .filter((execution) => execution.status === "作業中" && execution.endedAt === null)
    .filter((execution) => !Number.isFinite(lockedAtMilliseconds) || !execution.startedAt || Date.parse(execution.startedAt) <= lockedAtMilliseconds)
    .sort((left, right) => (left.startedAt ?? "").localeCompare(right.startedAt ?? ""))
    .at(-1);
  if (!activeExecution) return null;

  const task = tasks[activeExecution.taskId];
  if (!task || task.isDeleted || task.noScreenLockInterrupt === true) return null;

  return {
    taskId: activeExecution.taskId,
    executionId: activeExecution.id,
    workDate: activeExecution.workDate,
    taskName: task.name,
    projectId: activeExecution.projectId ?? task.projectId,
    fixedStartTime: task.fixedStartTime ?? null,
    estimate: task.estimate,
  };
}

export function buildScreenLockNotificationMessage(candidate: ScreenLockCandidate, resumed: boolean) {
  return resumed
    ? `スクリーンロック中に「${candidate.taskName}」を中断しました。解除後に再開しました。`
    : `スクリーンロック中に「${candidate.taskName}」を中断しました。`;
}

export function reduceScreenLockEvent(
  state: ScreenLockState,
  event: ScreenLockEvent,
  tasks: Readonly<Record<number, ScreenLockTask>>,
): ScreenLockTransition {
  if (event.phase === "locked") {
    return {
      executions: state.executions,
      candidate: captureScreenLockCandidate(state.executions, tasks, event.at),
      interrupted: null,
      notification: null,
    };
  }

  if (event.phase === "timeout") {
    const candidate = state.candidate;
    if (!candidate) {
      return { executions: state.executions, candidate: null, interrupted: null, notification: null };
    }

    let interrupted = false;
    const executions = state.executions.map((execution) => {
      if (execution.id !== candidate.executionId || execution.taskId !== candidate.taskId || execution.status !== "作業中" || execution.endedAt !== null) {
        return execution;
      }
      interrupted = true;
      return { ...execution, status: "中断" as const, endedAt: event.at };
    });

    return {
      executions: interrupted ? executions : state.executions,
      candidate,
      interrupted: interrupted ? candidate : null,
      notification: null,
    };
  }

  const candidate = state.interrupted;
  if (!candidate) {
    return { executions: state.executions, candidate: null, interrupted: null, notification: null };
  }

  const interruptedExecutionExists = state.executions.some((execution) => execution.id === candidate.executionId
    && execution.taskId === candidate.taskId
    && execution.status === "中断");
  const hasActiveExecution = state.executions.some((execution) => execution.status === "作業中" && execution.endedAt === null);
  const fixedEndMinute = candidate.fixedStartTime
    ? getFixedTaskEndMinute({ id: candidate.taskId, name: candidate.taskName, fixedStartTime: candidate.fixedStartTime, estimate: candidate.estimate ?? 0 })
    : null;
  const fixedEndMilliseconds = fixedEndMinute === null
    ? null
    : new Date(`${candidate.workDate}T00:00:00`).getTime() + fixedEndMinute * 60_000;
  const withinFixedInterval = fixedEndMilliseconds === null || Date.parse(event.at) < fixedEndMilliseconds;
  const canResume = interruptedExecutionExists && !hasActiveExecution && event.localDate === candidate.workDate && withinFixedInterval;
  if (!canResume) {
    return {
      executions: state.executions,
      candidate: null,
      interrupted: null,
      notification: buildScreenLockNotificationMessage(candidate, false),
    };
  }

  const nextId = state.executions.reduce((maximum, execution) => Math.max(maximum, execution.id), 0) + 1;
  return {
    executions: [...state.executions, {
      id: nextId,
      taskId: candidate.taskId,
      projectId: candidate.projectId,
      workDate: candidate.workDate,
      startedAt: event.at,
      endedAt: null,
      status: "作業中" as const,
    }],
    candidate: null,
    interrupted: null,
    notification: buildScreenLockNotificationMessage(candidate, true),
  };
}

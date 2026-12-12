import type { BreakPeriod } from "./appSettings.js";
import { getTaskWorkedMilliseconds, type FixedScheduleExecution } from "./fixedSchedule.js";

export type EstimateSourceType = "routine" | "taskSetItem";

export type EstimateSource = {
  type: EstimateSourceType;
  id: number;
  estimateMinutes: number;
};

export type EstimateHistoryTask = {
  id: number;
  routineId?: number;
  taskSetItemId?: number;
};

export type EstimateHistoryExecution = FixedScheduleExecution;

export type EstimateHistoryCandidate = EstimateSource & {
  sampleCount: number;
  candidateMinutes: number | null;
};

export const estimateSourceKey = (type: EstimateSourceType, id: number) => `${type}:${id}`;

export function getEstimateHistoryCandidates(
  sources: EstimateSource[],
  tasks: EstimateHistoryTask[],
  executions: EstimateHistoryExecution[],
  breakPeriods: BreakPeriod[],
): EstimateHistoryCandidate[] {
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const executionsByTask = new Map<number, EstimateHistoryExecution[]>();
  for (const execution of executions) {
    const taskExecutions = executionsByTask.get(execution.taskId) ?? [];
    taskExecutions.push(execution);
    executionsByTask.set(execution.taskId, taskExecutions);
  }

  const samplesBySource = new Map<string, { completedAt: number; durationMilliseconds: number; taskId: number }[]>();
  for (const [taskId, taskExecutions] of executionsByTask) {
    const task = taskById.get(taskId);
    if (!task) continue;

    const source = task.routineId !== undefined && Number.isInteger(task.routineId)
      ? { type: "routine" as const, id: task.routineId }
      : task.taskSetItemId !== undefined && Number.isInteger(task.taskSetItemId)
        ? { type: "taskSetItem" as const, id: task.taskSetItemId }
        : null;
    if (!source) continue;

    const completedAt = taskExecutions
      .filter((execution) => execution.status === "完了" && execution.endedAt)
      .map((execution) => Date.parse(execution.endedAt!))
      .filter(Number.isFinite)
      .reduce((latest, value) => Math.max(latest, value), Number.NEGATIVE_INFINITY);
    if (!Number.isFinite(completedAt)) continue;

    const closedExecutions = taskExecutions.filter((execution) => execution.endedAt !== null);
    const durationMilliseconds = getTaskWorkedMilliseconds(taskId, closedExecutions, new Date(0), breakPeriods);
    if (!Number.isFinite(durationMilliseconds) || durationMilliseconds <= 0) continue;

    const key = estimateSourceKey(source.type, source.id);
    const samples = samplesBySource.get(key) ?? [];
    samples.push({ completedAt, durationMilliseconds, taskId });
    samplesBySource.set(key, samples);
  }

  return sources.map((source) => {
    const samples = (samplesBySource.get(estimateSourceKey(source.type, source.id)) ?? [])
      .sort((left, right) => right.completedAt - left.completedAt || right.taskId - left.taskId)
      .slice(0, 20);
    if (samples.length < 10) return { ...source, sampleCount: samples.length, candidateMinutes: null };

    const sortedDurations = samples.map((sample) => sample.durationMilliseconds).sort((left, right) => left - right);
    const middle = Math.floor(sortedDurations.length / 2);
    const medianMilliseconds = sortedDurations.length % 2 === 0
      ? (sortedDurations[middle - 1] + sortedDurations[middle]) / 2
      : sortedDurations[middle];
    const candidateMinutes = Math.max(1, Math.round(medianMilliseconds / 60_000));
    return { ...source, sampleCount: samples.length, candidateMinutes };
  });
}

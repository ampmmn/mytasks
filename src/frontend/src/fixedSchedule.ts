import { addWorkingMinutes, getWorkingTimeDifference, moveToNextWorkTime } from "./breakSchedule.js";
import type { BreakPeriod } from "./appSettings";

export type FixedTimeTask = {
  id: number;
  name: string;
  estimate: number;
  fixedStartTime?: string | null;
};

export type FixedTimeConflict = {
  first: FixedTimeTask;
  second: FixedTimeTask;
};

export function getClockMinutes(value: string) {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours <= 23 && minutes <= 59 ? hours * 60 + minutes : null;
}

export function formatClockMinutes(value: number) {
  if (!Number.isInteger(value) || value < 0 || value > 1439) return null;
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
}

export function getFixedTaskEndMinute(task: FixedTimeTask) {
  const start = task.fixedStartTime ? getClockMinutes(task.fixedStartTime) : null;
  if (start === null || !Number.isInteger(task.estimate) || task.estimate <= 0) return null;
  const end = start + task.estimate;
  return end <= 1439 ? end : null;
}

export function getFixedTimeValidationError(task: FixedTimeTask) {
  if (!task.fixedStartTime) return null;
  if (getClockMinutes(task.fixedStartTime) === null) return `${task.name}の開始時刻が正しくありません。`;
  if (getFixedTaskEndMinute(task) === null) return `${task.name}は終了時刻が23:59を超えるため、固定時刻に設定できません。`;
  return null;
}

export function findFixedTimeConflict(tasks: FixedTimeTask[]): FixedTimeConflict | null {
  const intervals = tasks.flatMap((task) => {
    if (!task.fixedStartTime) return [];
    const start = getClockMinutes(task.fixedStartTime);
    const end = getFixedTaskEndMinute(task);
    return start === null || end === null ? [] : [{ task, start, end }];
  }).sort((left, right) => left.start - right.start);

  for (let left = 0; left < intervals.length; left += 1) {
    for (let right = left + 1; right < intervals.length && intervals[right].start < intervals[left].end; right += 1) {
      return { first: intervals[left].task, second: intervals[right].task };
    }
  }
  return null;
}

export function normalizeFixedStartTimeForToday(value: string, now: Date) {
  const selectedMinutes = getClockMinutes(value);
  if (selectedMinutes === null) return { time: null, adjusted: false };
  const selectedDateTime = new Date(now);
  selectedDateTime.setHours(Math.floor(selectedMinutes / 60), selectedMinutes % 60, 0, 0);
  if (selectedDateTime.getTime() >= now.getTime()) return { time: value, adjusted: false };

  const nextMinute = new Date(now);
  nextMinute.setSeconds(0, 0);
  nextMinute.setMinutes(nextMinute.getMinutes() + 1);
  if (nextMinute.getDate() !== now.getDate() || nextMinute.getMonth() !== now.getMonth() || nextMinute.getFullYear() !== now.getFullYear()) {
    return { time: null, adjusted: true };
  }
  return { time: formatClockMinutes(nextMinute.getHours() * 60 + nextMinute.getMinutes()), adjusted: true };
}

export type FixedScheduleExecution = {
  id: number;
  taskId: number;
  projectId?: number;
  workDate: string;
  startedAt: string | null;
  endedAt: string | null;
  status: "作業中" | "中断" | "完了";
};

const getTaskInterval = (task: FixedTimeTask, date: string) => {
  const startMinute = task.fixedStartTime ? getClockMinutes(task.fixedStartTime) : null;
  const endMinute = getFixedTaskEndMinute(task);
  if (startMinute === null || endMinute === null) return null;
  const start = new Date(`${date}T00:00:00`);
  start.setMinutes(startMinute);
  const end = new Date(`${date}T00:00:00`);
  end.setMinutes(endMinute);
  return { start, end };
};

const toLocalDateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export function applyFixedTaskSchedule<TTask extends FixedTimeTask & { projectId: number }>(
  tasks: TTask[],
  executions: FixedScheduleExecution[],
  now: Date,
  workDate: string,
  startup: boolean,
) {
  const nextExecutions = [...executions];
  let changed = false;
  const nowMilliseconds = now.getTime();
  const taskById = new Map(tasks.map((task) => [task.id, task]));

  nextExecutions.forEach((execution, index) => {
    if (execution.status !== "作業中" || execution.endedAt !== null || execution.workDate !== workDate) return;
    const task = taskById.get(execution.taskId);
    const interval = task ? getTaskInterval(task, workDate) : null;
    if (!interval || nowMilliseconds < interval.end.getTime()) return;
    nextExecutions[index] = { ...execution, status: "中断", endedAt: interval.end.toISOString() };
    changed = true;
  });

  if (toLocalDateKey(now) !== workDate) return changed ? nextExecutions : executions;
  const activeFixedTask = tasks.find((task) => {
    const interval = getTaskInterval(task, workDate);
    return interval !== null && interval.start.getTime() <= nowMilliseconds && nowMilliseconds < interval.end.getTime();
  });
  if (!activeFixedTask) return changed ? nextExecutions : executions;

  const latestExecution = [...nextExecutions]
    .filter((execution) => execution.taskId === activeFixedTask.id && execution.workDate === workDate)
    .sort((left, right) => (left.startedAt ?? left.endedAt ?? "").localeCompare(right.startedAt ?? right.endedAt ?? ""))
    .at(-1);
  if (latestExecution?.status === "完了") return changed ? nextExecutions : executions;
  if (latestExecution?.status === "作業中" && latestExecution.endedAt === null) {
    nextExecutions.forEach((execution, index) => {
      if (execution.taskId === activeFixedTask.id || execution.status !== "作業中" || execution.endedAt !== null) return;
      nextExecutions[index] = { ...execution, status: "中断", endedAt: startup ? now.toISOString() : getTaskInterval(activeFixedTask, workDate)!.start.toISOString() };
      changed = true;
    });
    return changed ? nextExecutions : executions;
  }

  const interval = getTaskInterval(activeFixedTask, workDate)!;
  if (!startup && latestExecution?.status === "中断" && latestExecution.endedAt && Date.parse(latestExecution.endedAt) >= interval.start.getTime()) {
    return changed ? nextExecutions : executions;
  }
  const startedAt = startup ? now.toISOString() : interval.start.toISOString();
  nextExecutions.forEach((execution, index) => {
    if (execution.status !== "作業中" || execution.endedAt !== null) return;
    nextExecutions[index] = { ...execution, status: "中断", endedAt: startedAt };
    changed = true;
  });
  nextExecutions.push({
    id: nextExecutions.reduce((maximum, execution) => Math.max(maximum, execution.id), 0) + 1,
    taskId: activeFixedTask.id,
    projectId: activeFixedTask.projectId,
    workDate,
    startedAt,
    endedAt: null,
    status: "作業中",
  });
  changed = true;
  return nextExecutions;
}

export type ForecastTask = FixedTimeTask & {
  status: "未着手" | "作業中" | "中断" | "完了";
};

export function getTaskWorkedMilliseconds(
  taskId: number,
  executions: FixedScheduleExecution[],
  currentTime: Date,
  breakPeriods: BreakPeriod[],
  excludedExecutionId?: number,
) {
  return executions.reduce((total, execution) => {
    if (execution.taskId !== taskId || execution.id === excludedExecutionId || !execution.startedAt) return total;
    const startMilliseconds = Date.parse(execution.startedAt);
    const endMilliseconds = execution.endedAt ? Date.parse(execution.endedAt) : currentTime.getTime();
    if (!Number.isFinite(startMilliseconds) || !Number.isFinite(endMilliseconds) || endMilliseconds <= startMilliseconds) return total;

    let cursor = new Date(startMilliseconds);
    let workedMilliseconds = 0;
    while (cursor.getTime() < endMilliseconds) {
      const nextDay = new Date(cursor);
      nextDay.setHours(24, 0, 0, 0);
      const segmentEnd = Math.min(endMilliseconds, nextDay.getTime());
      workedMilliseconds += getWorkingTimeDifference(cursor, new Date(segmentEnd), breakPeriods);
      cursor = new Date(segmentEnd);
    }
    return total + workedMilliseconds;
  }, 0);
}

export function getTaskForecasts<TTask extends ForecastTask>(
  tasks: TTask[],
  now: Date,
  plannedEnd: Date,
  breakPeriods: BreakPeriod[],
  executions: FixedScheduleExecution[] = [],
) {
  const forecasts = new Map<number, { start: Date; end: Date; exceedsPlannedEnd: boolean }>();
  const fixedTasks = tasks.filter((task) => task.fixedStartTime && task.status !== "完了");
  const fixedIntervals = fixedTasks.flatMap((task) => {
    const startMinutes = getClockMinutes(task.fixedStartTime!);
    const endMinutes = getFixedTaskEndMinute(task);
    if (startMinutes === null || endMinutes === null) return [];
    const start = new Date(now);
    start.setHours(Math.floor(startMinutes / 60), startMinutes % 60, 0, 0);
    const end = new Date(now);
    end.setHours(Math.floor(endMinutes / 60), endMinutes % 60, 0, 0);
    return end.getTime() > now.getTime() ? [{ task, start, end }] : [];
  }).sort((left, right) => left.start.getTime() - right.start.getTime());

  fixedIntervals.forEach(({ task, start, end }) => {
    forecasts.set(task.id, { start: start.getTime() < now.getTime() ? now : start, end, exceedsPlannedEnd: end.getTime() > plannedEnd.getTime() });
  });

  const activeExecution = executions
    .filter((execution) => execution.status === "作業中" && execution.endedAt === null && execution.workDate === toLocalDateKey(now))
    .sort((left, right) => (left.startedAt ?? "").localeCompare(right.startedAt ?? ""))
    .at(-1);
  const activeTask = activeExecution
    ? tasks.find((task) => task.id === activeExecution.taskId && task.status === "作業中" && !task.fixedStartTime)
    : undefined;
  const orderedTasks = tasks
    .filter((task) => !task.fixedStartTime && task.status !== "完了")
    .sort((left, right) => Number(right.id === activeTask?.id) - Number(left.id === activeTask?.id) || Number(right.status === "作業中") - Number(left.status === "作業中"));
  let tasksToSchedule = orderedTasks;
  let cursor = new Date(now);

  const scheduleTask = (startFrom: Date, workMinutes: number) => {
    cursor = moveToNextWorkTime(startFrom, breakPeriods);
    while (true) {
      const blockingInterval = fixedIntervals.find((interval) => interval.end.getTime() > cursor.getTime() && interval.start.getTime() <= cursor.getTime());
      if (!blockingInterval) break;
      cursor = new Date(blockingInterval.end);
      cursor = moveToNextWorkTime(cursor, breakPeriods);
    }
    const start = new Date(cursor);
    let remainingMinutes = Math.max(0, workMinutes);

    while (remainingMinutes > 0) {
      cursor = moveToNextWorkTime(cursor, breakPeriods);
      const nextFixedInterval = fixedIntervals.find((interval) => interval.end.getTime() > cursor.getTime());
      if (!nextFixedInterval) {
        cursor = addWorkingMinutes(cursor, remainingMinutes, breakPeriods);
        remainingMinutes = 0;
        break;
      }
      if (nextFixedInterval.start.getTime() <= cursor.getTime()) {
        cursor = new Date(nextFixedInterval.end);
        continue;
      }

      const availableMinutes = getWorkingTimeDifference(cursor, nextFixedInterval.start, breakPeriods) / 60_000;
      if (remainingMinutes <= availableMinutes) {
        cursor = addWorkingMinutes(cursor, remainingMinutes, breakPeriods);
        remainingMinutes = 0;
      } else {
        remainingMinutes -= availableMinutes;
        cursor = new Date(nextFixedInterval.end);
      }
    }

    return { start, end: new Date(cursor) };
  };

  if (activeTask && activeExecution) {
    const estimateMilliseconds = Math.max(1, activeTask.estimate) * 60_000;
    const previousWorkedMilliseconds = getTaskWorkedMilliseconds(activeTask.id, executions, now, breakPeriods, activeExecution.id);
    const totalWorkedMilliseconds = previousWorkedMilliseconds + getTaskWorkedMilliseconds(activeTask.id, [activeExecution], now, breakPeriods);

    if (totalWorkedMilliseconds >= estimateMilliseconds) {
      forecasts.set(activeTask.id, { start: new Date(now), end: new Date(now), exceedsPlannedEnd: now.getTime() > plannedEnd.getTime() });
      cursor = new Date(now);
    } else {
      const startedAtMilliseconds = activeExecution.startedAt ? Date.parse(activeExecution.startedAt) : Number.NaN;
      const activeStart = Number.isFinite(startedAtMilliseconds) ? new Date(startedAtMilliseconds) : new Date(now);
      const remainingMinutesAtStart = Math.max(0, estimateMilliseconds - previousWorkedMilliseconds) / 60_000;
      const scheduled = scheduleTask(activeStart, remainingMinutesAtStart);
      forecasts.set(activeTask.id, {
        start: activeStart,
        end: scheduled.end,
        exceedsPlannedEnd: scheduled.end.getTime() > plannedEnd.getTime(),
      });
    }
    tasksToSchedule = orderedTasks.filter((task) => task.id !== activeTask.id);
  }

  tasksToSchedule.forEach((task) => {
    const scheduled = scheduleTask(cursor, Math.max(1, task.estimate));
    forecasts.set(task.id, { ...scheduled, exceedsPlannedEnd: scheduled.end.getTime() > plannedEnd.getTime() });
  });

  return forecasts;
}

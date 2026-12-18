import { defaultProjectColor, projectColorHex, type BreakPeriod, type ProjectColor } from "./appSettings.js";
import { getWorkingTimeDifference } from "./breakSchedule.js";

export type ReportPeriod = "daily" | "weekly" | "monthly";

export type ReportProject = {
  id: number;
  name: string;
  color: ProjectColor;
};

export type ReportTask = {
  id: number;
  taskNumber?: number;
  name: string;
  projectId: number;
  tags: string[];
  estimate: number;
  isDeleted?: boolean;
  routineId?: number | null;
  taskSetItemId?: number | null;
};

export type ReportTaskOrigin = "routine" | "taskSet" | "manual";

export const reportTaskOriginLabel: Record<ReportTaskOrigin, string> = {
  routine: "ルーチン",
  taskSet: "セット",
  manual: "手動",
};

export const reportTaskOriginDescription: Record<ReportTaskOrigin, string> = {
  routine: "ルーチンタスクから追加",
  taskSet: "タスクセットから追加",
  manual: "手動で追加",
};

export function getReportTaskOrigin(task: Pick<ReportTask, "routineId" | "taskSetItemId"> | undefined): ReportTaskOrigin | null {
  if (!task) return null;
  if (task.routineId !== undefined && task.routineId !== null) return "routine";
  if (task.taskSetItemId !== undefined && task.taskSetItemId !== null) return "taskSet";
  return "manual";
}

export type ReportExecution = {
  id: number;
  taskId: number;
  projectId?: number;
  workDate: string;
  startedAt: string | null;
  endedAt: string | null;
  status: "作業中" | "中断" | "完了";
};

export type ReportDeferral = {
  id: number;
  taskId: number;
  fromDate: string;
  toDate: string;
  deferredAt: string;
};

export type ReportBacklogMove = {
  id: number;
  taskId: number;
  fromDate: string;
  bucketId: number;
  movedAt: string;
};

export type ReportRange = {
  startDate: string;
  endDate: string;
};

export type ReportSummary = {
  plannedCount: number;
  completedCount: number;
  incompleteCount: number;
  estimateMinutes: number;
  actualMilliseconds: number;
  deferredCount: number;
  backlogMovedCount: number;
  deletedCount: number;
};

export type ReportTimeSlice = {
  key: string;
  label: string;
  color: string;
  milliseconds: number;
  percentage: number;
};

export type ReportTagTime = {
  name: string;
  color: string;
  milliseconds: number;
};

export type ReportTimelineSegment = {
  id: number;
  taskId: number;
  taskNumber: number | null;
  taskName: string;
  projectId: number | null;
  projectName: string;
  projectColor: string;
  status: ReportExecution["status"];
  left: number;
  width: number;
  startLabel: string;
  endLabel: string;
  durationMilliseconds: number;
  isPoint: boolean;
  origin: ReportTaskOrigin | null;
};

export type ReportTimelineLane = {
  taskId: number;
  taskNumber: number | null;
  taskName: string;
  projectName: string;
  projectColor: string;
  tags: string[];
  isDeleted: boolean;
  origin: ReportTaskOrigin | null;
  milliseconds: number;
  segments: ReportTimelineSegment[];
};

export type ReportTimelineBreak = {
  id: number;
  name: string;
  left: number;
  width: number;
  startLabel: string;
  endLabel: string;
};

export type ReportTimeline = {
  start: Date;
  end: Date;
  breaks: ReportTimelineBreak[];
  lanes: ReportTimelineLane[];
};

export type DailyReport = {
  summary: ReportSummary;
  projectSlices: ReportTimeSlice[];
  tagTimes: ReportTagTime[];
  timeline: ReportTimeline | null;
};

export type DailyReportInput = {
  date: string;
  now: Date;
  timelineRange: { start: Date; end: Date } | null;
  tasks: ReportTask[];
  taskIdsByDate: Record<string, number[]>;
  executions: ReportExecution[];
  deferrals: ReportDeferral[];
  backlogMoves: ReportBacklogMove[];
  projects: ReportProject[];
  breakPeriods: BreakPeriod[];
};

const tagColorPalette = [
  "#7f6ad8",
  "#4f9bc4",
  "#d6924e",
  "#5aab84",
  "#c87580",
  "#9a7ab8",
  "#5f9e9a",
  "#b08a4d",
  "#7d8fc4",
  "#a06f9d",
];

export const toLocalDateKey = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const dateFromKey = (date: string) => new Date(`${date}T00:00:00`);

const addDays = (date: Date, days: number) => {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
};

const getRangeStart = (date: string) => dateFromKey(date);

const getRangeEnd = (date: string) => addDays(dateFromKey(date), 1);

export function getReportRange(period: ReportPeriod, anchorDate: string): ReportRange {
  const anchor = dateFromKey(anchorDate);
  if (period === "weekly") {
    const weekday = anchor.getDay();
    const start = addDays(anchor, -((weekday + 6) % 7));
    return { startDate: toLocalDateKey(start), endDate: toLocalDateKey(addDays(start, 6)) };
  }
  if (period === "monthly") {
    const start = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    const end = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
    return { startDate: toLocalDateKey(start), endDate: toLocalDateKey(end) };
  }
  return { startDate: anchorDate, endDate: anchorDate };
}

export function formatReportDuration(milliseconds: number) {
  return formatReportMinutes(Math.round(Math.max(0, milliseconds) / 60_000));
}

export function formatReportMinutes(totalMinutes: number) {
  const safeMinutes = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(safeMinutes / 60);
  const minutes = safeMinutes % 60;
  if (hours === 0) return `${minutes}分`;
  if (minutes === 0) return `${hours}時間`;
  return `${hours}時間${minutes}分`;
}

const clockLabel = (date: Date) => date.toLocaleTimeString("ja-JP", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const getWorkedMilliseconds = (start: Date, end: Date, breakPeriods: BreakPeriod[]) => {
  if (end.getTime() <= start.getTime()) return 0;
  let cursor = new Date(start);
  let total = 0;
  while (cursor.getTime() < end.getTime()) {
    const nextDay = new Date(cursor);
    nextDay.setHours(24, 0, 0, 0);
    const segmentEnd = new Date(Math.min(end.getTime(), nextDay.getTime()));
    total += Math.max(0, getWorkingTimeDifference(cursor, segmentEnd, breakPeriods));
    cursor = segmentEnd;
  }
  return total;
};

const getExecutionEnd = (
  execution: ReportExecution,
  date: string,
  now: Date,
  timelineRange: { start: Date; end: Date } | null,
) => {
  const endedAt = execution.endedAt ? Date.parse(execution.endedAt) : Number.NaN;
  if (Number.isFinite(endedAt)) return new Date(endedAt);
  if (execution.status !== "作業中" || execution.endedAt !== null) return null;
  if (date === toLocalDateKey(now)) return now;
  if (timelineRange) return timelineRange.end;
  return getRangeEnd(date);
};

const getExecutionMilliseconds = (
  execution: ReportExecution,
  date: string,
  now: Date,
  timelineRange: { start: Date; end: Date } | null,
  breakPeriods: BreakPeriod[],
) => {
  if (!execution.startedAt) return 0;
  const startedAt = Date.parse(execution.startedAt);
  if (!Number.isFinite(startedAt)) return 0;
  const end = getExecutionEnd(execution, date, now, timelineRange);
  if (!end) return 0;
  const start = new Date(Math.max(startedAt, getRangeStart(date).getTime()));
  const clippedEnd = new Date(Math.min(end.getTime(), getRangeEnd(date).getTime()));
  return getWorkedMilliseconds(start, clippedEnd, breakPeriods);
};

const getTagColor = (tag: string) => {
  let hash = 0;
  for (let index = 0; index < tag.length; index += 1) {
    hash = (hash * 31 + tag.charCodeAt(index)) | 0;
  }
  return tagColorPalette[Math.abs(hash) % tagColorPalette.length];
};

const getProjectInfo = (projectId: number | undefined, projects: ReportProject[]) => {
  const project = projectId === undefined ? undefined : projects.find((item) => item.id === projectId);
  if (project) {
    return { projectId: project.id, name: project.name, color: projectColorHex[project.color] };
  }
  const color: ProjectColor = projectId === undefined ? "gray" : defaultProjectColor(projectId);
  return {
    projectId: projectId ?? null,
    name: projectId === undefined ? "プロジェクト未設定" : "不明なプロジェクト",
    color: projectColorHex[color],
  };
};

const getLatestExecutionStatus = (executions: ReportExecution[], taskId: number, date: string) => {
  const dateExecutions = executions
    .filter((execution) => execution.taskId === taskId && execution.workDate === date)
    .sort((left, right) => (left.startedAt ?? left.endedAt ?? "").localeCompare(right.startedAt ?? right.endedAt ?? ""));
  return dateExecutions.at(-1)?.status ?? "未着手";
};

const buildProjectSlices = (
  date: string,
  now: Date,
  timelineRange: { start: Date; end: Date } | null,
  executions: ReportExecution[],
  taskById: Map<number, ReportTask>,
  projects: ReportProject[],
  breakPeriods: BreakPeriod[],
) => {
  const totals = new Map<string, { label: string; color: string; milliseconds: number }>();
  executions
    .filter((execution) => execution.workDate === date)
    .forEach((execution) => {
      const milliseconds = getExecutionMilliseconds(execution, date, now, timelineRange, breakPeriods);
      if (milliseconds <= 0) return;
      const task = taskById.get(execution.taskId);
      const info = getProjectInfo(execution.projectId ?? task?.projectId, projects);
      const key = info.projectId === null ? "unknown" : String(info.projectId);
      const current = totals.get(key) ?? { label: info.name, color: info.color, milliseconds: 0 };
      current.milliseconds += milliseconds;
      totals.set(key, current);
    });

  const totalMilliseconds = Array.from(totals.values()).reduce((total, item) => total + item.milliseconds, 0);
  return Array.from(totals.entries())
    .map(([key, item]): ReportTimeSlice => ({
      key,
      label: item.label,
      color: item.color,
      milliseconds: item.milliseconds,
      percentage: totalMilliseconds > 0 ? item.milliseconds / totalMilliseconds * 100 : 0,
    }))
    .sort((left, right) => right.milliseconds - left.milliseconds);
};

const buildTagTimes = (
  date: string,
  now: Date,
  timelineRange: { start: Date; end: Date } | null,
  executions: ReportExecution[],
  taskById: Map<number, ReportTask>,
  breakPeriods: BreakPeriod[],
) => {
  const totals = new Map<string, number>();
  executions
    .filter((execution) => execution.workDate === date)
    .forEach((execution) => {
      const milliseconds = getExecutionMilliseconds(execution, date, now, timelineRange, breakPeriods);
      if (milliseconds <= 0) return;
      const tags = Array.from(new Set(taskById.get(execution.taskId)?.tags ?? []));
      if (tags.length === 0) {
        totals.set("タグなし", (totals.get("タグなし") ?? 0) + milliseconds);
        return;
      }
      tags.forEach((tag) => totals.set(tag, (totals.get(tag) ?? 0) + milliseconds));
    });

  return Array.from(totals.entries())
    .map(([name, milliseconds]): ReportTagTime => ({
      name,
      color: name === "タグなし" ? projectColorHex.gray : getTagColor(name),
      milliseconds,
    }))
    .sort((left, right) => right.milliseconds - left.milliseconds);
};

const getClockMinutes = (value: string) => {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours <= 23 && minutes <= 59 ? hours * 60 + minutes : null;
};

const buildTimelineBreaks = (
  date: string,
  range: { start: Date; end: Date },
  breakPeriods: BreakPeriod[],
): ReportTimelineBreak[] => {
  const rangeMilliseconds = range.end.getTime() - range.start.getTime();
  if (!Number.isFinite(rangeMilliseconds) || rangeMilliseconds <= 0) return [];
  const baseDate = dateFromKey(date);
  return breakPeriods
    .map((period) => ({ period, startMinutes: getClockMinutes(period.startTime), endMinutes: getClockMinutes(period.endTime) }))
    .filter((item): item is { period: BreakPeriod; startMinutes: number; endMinutes: number } => item.startMinutes !== null && item.endMinutes !== null && item.startMinutes < item.endMinutes)
    .sort((left, right) => left.startMinutes - right.startMinutes)
    .flatMap(({ period, startMinutes, endMinutes }): ReportTimelineBreak[] => {
      const start = new Date(baseDate);
      start.setHours(Math.floor(startMinutes / 60), startMinutes % 60, 0, 0);
      const end = new Date(baseDate);
      end.setHours(Math.floor(endMinutes / 60), endMinutes % 60, 0, 0);
      const clippedStart = Math.max(start.getTime(), range.start.getTime());
      const clippedEnd = Math.min(end.getTime(), range.end.getTime());
      if (clippedEnd <= clippedStart) return [];
      return [{
        id: period.id,
        name: period.name,
        left: (clippedStart - range.start.getTime()) / rangeMilliseconds * 100,
        width: (clippedEnd - clippedStart) / rangeMilliseconds * 100,
        startLabel: clockLabel(start),
        endLabel: clockLabel(end),
      }];
    });
};

const buildTimeline = (
  date: string,
  now: Date,
  range: { start: Date; end: Date } | null,
  executions: ReportExecution[],
  taskById: Map<number, ReportTask>,
  projects: ReportProject[],
  breakPeriods: BreakPeriod[],
) => {
  if (!range || range.end.getTime() <= range.start.getTime()) return null;
  const rangeMilliseconds = range.end.getTime() - range.start.getTime();
  const lanes = new Map<number, ReportTimelineLane>();

  executions
    .filter((execution) => execution.workDate === date)
    .forEach((execution) => {
      const task = taskById.get(execution.taskId);
      const info = getProjectInfo(execution.projectId ?? task?.projectId, projects);
      const taskName = task?.name ?? `タスク ${execution.taskId}`;
      const taskNumber = task?.taskNumber ?? null;
      const lane = lanes.get(execution.taskId) ?? {
        taskId: execution.taskId,
        taskNumber,
        taskName,
        projectName: info.name,
        projectColor: info.color,
        tags: task?.tags ?? [],
        isDeleted: task?.isDeleted === true,
        origin: getReportTaskOrigin(task),
        milliseconds: 0,
        segments: [],
      };

      const startedAt = execution.startedAt ? Date.parse(execution.startedAt) : Number.NaN;
      const end = getExecutionEnd(execution, date, now, range);
      const endMilliseconds = end?.getTime() ?? Number.NaN;
      // 開始時刻がない記録と開始・終了が同時刻の記録は終了時刻上の点として表示する
      if (Number.isFinite(endMilliseconds) && (!Number.isFinite(startedAt) || endMilliseconds === startedAt)) {
        if (endMilliseconds < range.start.getTime() || endMilliseconds > range.end.getTime()) return;
        lane.segments.push({
          id: execution.id,
          taskId: execution.taskId,
          taskNumber: lane.taskNumber,
          taskName,
          projectId: info.projectId,
          projectName: info.name,
          projectColor: info.color,
          status: execution.status,
          left: (endMilliseconds - range.start.getTime()) / rangeMilliseconds * 100,
          width: 0,
          startLabel: "",
          endLabel: clockLabel(new Date(endMilliseconds)),
          durationMilliseconds: 0,
          isPoint: true,
          origin: lane.origin,
        });
        lanes.set(execution.taskId, lane);
        return;
      }

      if (!Number.isFinite(startedAt) || !Number.isFinite(endMilliseconds)) return;
      const clippedStart = Math.max(startedAt, range.start.getTime());
      const clippedEnd = Math.min(endMilliseconds, range.end.getTime());
      if (clippedEnd <= clippedStart) return;

      const durationMilliseconds = getWorkedMilliseconds(new Date(clippedStart), new Date(clippedEnd), breakPeriods);
      lane.milliseconds += durationMilliseconds;
      lane.segments.push({
        id: execution.id,
        taskId: execution.taskId,
        taskNumber: lane.taskNumber,
        taskName,
        projectId: info.projectId,
        projectName: info.name,
        projectColor: info.color,
        status: execution.status,
        left: (clippedStart - range.start.getTime()) / rangeMilliseconds * 100,
        width: (clippedEnd - clippedStart) / rangeMilliseconds * 100,
        startLabel: clockLabel(new Date(startedAt)),
        endLabel: execution.endedAt ? clockLabel(new Date(endMilliseconds)) : "現在",
        durationMilliseconds,
        isPoint: false,
        origin: lane.origin,
      });
      lanes.set(execution.taskId, lane);
    });

  const orderedLanes = Array.from(lanes.values())
    .map((lane) => ({
      ...lane,
      segments: [...lane.segments].sort((left, right) => left.left - right.left || left.id - right.id),
    }))
    .sort((left, right) => (left.segments[0]?.left ?? 0) - (right.segments[0]?.left ?? 0) || left.taskName.localeCompare(right.taskName, "ja"));

  if (orderedLanes.length === 0) return null;
  return {
    start: range.start,
    end: range.end,
    breaks: buildTimelineBreaks(date, range, breakPeriods),
    lanes: orderedLanes,
  };
};

export function buildDailyReport(input: DailyReportInput): DailyReport {
  const taskById = new Map(input.tasks.map((task) => [task.id, task]));
  const plannedIds = new Set<number>();

  (input.taskIdsByDate[input.date] ?? []).forEach((taskId) => plannedIds.add(taskId));
  input.deferrals
    .filter((deferral) => deferral.fromDate === input.date)
    .forEach((deferral) => plannedIds.add(deferral.taskId));
  input.backlogMoves
    .filter((move) => move.fromDate === input.date)
    .forEach((move) => plannedIds.add(move.taskId));

  const plannedTasks = Array.from(plannedIds)
    .map((taskId) => taskById.get(taskId))
    .filter((task): task is ReportTask => task !== undefined);
  const completedCount = plannedTasks.filter((task) => getLatestExecutionStatus(input.executions, task.id, input.date) === "完了").length;
  const deletedCount = new Set((input.taskIdsByDate[input.date] ?? [])
    .filter((taskId) => taskById.get(taskId)?.isDeleted === true)).size;
  const actualMilliseconds = input.executions
    .filter((execution) => execution.workDate === input.date)
    .reduce((total, execution) => total + getExecutionMilliseconds(execution, input.date, input.now, input.timelineRange, input.breakPeriods), 0);

  return {
    summary: {
      plannedCount: plannedTasks.length,
      completedCount,
      incompleteCount: Math.max(0, plannedTasks.length - completedCount),
      estimateMinutes: plannedTasks.reduce((total, task) => total + Math.max(0, task.estimate), 0),
      actualMilliseconds,
      deferredCount: new Set(input.deferrals.filter((deferral) => deferral.fromDate === input.date).map((deferral) => deferral.taskId)).size,
      backlogMovedCount: new Set(input.backlogMoves.filter((move) => move.fromDate === input.date).map((move) => move.taskId)).size,
      deletedCount,
    },
    projectSlices: buildProjectSlices(input.date, input.now, input.timelineRange, input.executions, taskById, input.projects, input.breakPeriods),
    tagTimes: buildTagTimes(input.date, input.now, input.timelineRange, input.executions, taskById, input.breakPeriods),
    timeline: buildTimeline(input.date, input.now, input.timelineRange, input.executions, taskById, input.projects, input.breakPeriods),
  };
}

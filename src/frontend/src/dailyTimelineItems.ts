import { defaultProjectColor, projectColorHex, type ProjectColor } from "./appSettings.js";

export type DailyTimelineStatus = "作業中" | "中断" | "完了";

export type DailyTimelineTask = {
  id: number;
  name: string;
  projectId: number;
};

export type DailyTimelineExecution = {
  id: number;
  taskId: number;
  projectId?: number;
  workDate: string;
  startedAt: string | null;
  endedAt: string | null;
  status: DailyTimelineStatus;
};

export type DailyTimelineProject = {
  id: number;
  name: string;
  color: ProjectColor;
};

export type DailyTimelineItem = {
  id: number;
  taskName: string;
  projectId: number;
  projectName: string;
  projectColor: string;
  isOverEstimate: boolean;
  status: DailyTimelineStatus;
  left: number;
  width: number;
  startLabel: string;
  endLabel: string;
  isPoint: boolean;
};

const localDate = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const clockLabel = (date: Date) => date.toLocaleTimeString("ja-JP", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export function buildDailyTimelineItems({
  date,
  startMilliseconds,
  endMilliseconds,
  currentTime,
  tasks,
  executions,
  projects,
  overEstimateTaskIds,
}: {
  date: string;
  startMilliseconds: number;
  endMilliseconds: number;
  currentTime: Date;
  tasks: DailyTimelineTask[];
  executions: DailyTimelineExecution[];
  projects: DailyTimelineProject[];
  overEstimateTaskIds: Set<number>;
}): DailyTimelineItem[] {
  const rangeMilliseconds = endMilliseconds - startMilliseconds;
  if (!Number.isFinite(rangeMilliseconds) || rangeMilliseconds <= 0) return [];

  const taskNames = new Map(tasks.map((task) => [task.id, task.name]));
  const taskProjects = new Map(tasks.map((task) => [task.id, task.projectId]));
  const projectById = new Map(projects.map((project) => [project.id, project]));
  return executions
    .filter((execution) => execution.workDate === date)
    .flatMap((execution): DailyTimelineItem[] => {
      const taskName = taskNames.get(execution.taskId) ?? `タスク ${execution.taskId}`;
      const projectId = execution.projectId ?? taskProjects.get(execution.taskId);
      const project = projectId === undefined ? undefined : projectById.get(projectId);
      const projectColor: ProjectColor = project?.color ?? (projectId === undefined ? "gray" : defaultProjectColor(projectId));
      const projectName = project?.name ?? "不明なプロジェクト";
      const isOverEstimate = overEstimateTaskIds.has(execution.taskId);
      const status = execution.status;
      const startValue = execution.startedAt ? Date.parse(execution.startedAt) : Number.NaN;
      const endValue = execution.endedAt
        ? Date.parse(execution.endedAt)
        : status === "作業中"
          ? date === localDate(currentTime) ? currentTime.getTime() : endMilliseconds
          : Number.NaN;

      // 開始時刻がない記録と開始・終了が同時刻の記録は終了時刻上の点として表示する
      if (Number.isFinite(endValue) && (!Number.isFinite(startValue) || endValue === startValue)) {
        if (endValue < startMilliseconds || endValue > endMilliseconds) return [];
        const left = (endValue - startMilliseconds) / rangeMilliseconds * 100;
        return [{
          id: execution.id,
          taskName,
          projectId: projectId ?? -1,
          projectName,
          projectColor: projectColorHex[projectColor],
          isOverEstimate,
          status,
          left,
          width: 0,
          startLabel: "",
          endLabel: clockLabel(new Date(endValue)),
          isPoint: true,
        }];
      }

      if (!Number.isFinite(startValue) || !Number.isFinite(endValue) || endValue <= startValue) return [];
      const clippedStart = Math.max(startValue, startMilliseconds);
      const clippedEnd = Math.min(endValue, endMilliseconds);
      if (clippedEnd <= clippedStart) return [];

      return [{
        id: execution.id,
        taskName,
        projectId: projectId ?? -1,
        projectName,
        projectColor: projectColorHex[projectColor],
        isOverEstimate,
        status,
        left: (clippedStart - startMilliseconds) / rangeMilliseconds * 100,
        width: (clippedEnd - clippedStart) / rangeMilliseconds * 100,
        startLabel: clockLabel(new Date(startValue)),
        endLabel: !execution.endedAt && date === localDate(currentTime) ? "現在" : clockLabel(new Date(endValue)),
        isPoint: false,
      }];
    });
}

import type { CSSProperties } from "react";
import type { Project } from "./AdminViews";
import { buildDailyTimelineItems, type DailyTimelineExecution, type DailyTimelineTask } from "./dailyTimelineItems";

type DailyTimelineProps = {
  date: string;
  start: Date;
  end: Date;
  currentTime: Date;
  tasks: DailyTimelineTask[];
  executions: DailyTimelineExecution[];
  projects: Project[];
  overEstimateTaskIds: Set<number>;
};

const clockLabel = (date: Date) => date.toLocaleTimeString("ja-JP", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export function DailyTimeline({ date, start, end, currentTime, tasks, executions, projects, overEstimateTaskIds }: DailyTimelineProps) {
  const startMilliseconds = start.getTime();
  const endMilliseconds = end.getTime();
  const rangeMilliseconds = endMilliseconds - startMilliseconds;
  if (!Number.isFinite(rangeMilliseconds) || rangeMilliseconds <= 0) return null;

  const items = buildDailyTimelineItems({
    date,
    startMilliseconds,
    endMilliseconds,
    currentTime,
    tasks,
    executions,
    projects,
    overEstimateTaskIds,
  });

  const middle = new Date(startMilliseconds + rangeMilliseconds / 2);
  const legendProjects = Array.from(new Map(items
    .filter((item) => item.projectId >= 0)
    .map((item) => [item.projectId, { id: item.projectId, name: item.projectName, color: item.projectColor }])).values());

  return <section className="daily-timeline" aria-label={`${date}のタスク実施状況タイムライン`}>
    <div className="daily-timeline-heading">
      <h2>タスク実施状況</h2>
      <div className="daily-timeline-legend" role="group" aria-label="色の意味">
        {legendProjects.map((project) => <span key={project.id}><i style={{ backgroundColor: project.color }} />{project.name}</span>)}
        {items.some((item) => item.isOverEstimate) && <span><i className="is-over-estimate" />見積超過</span>}
      </div>
    </div>
    <div className="daily-timeline-chart">
      <div className="daily-timeline-track" role="group" aria-label={`${clockLabel(start)}から${clockLabel(end)}まで`}>
        <span className="daily-timeline-track-line" aria-hidden="true" />
        {items.map((item) => <button
          key={item.id}
          type="button"
          className={`daily-timeline-segment ${item.isOverEstimate ? "is-over-estimate" : ""} ${item.isPoint ? "is-point" : ""}`}
          style={{ left: `${item.left}%`, width: item.isPoint ? undefined : `${Math.max(item.width, 0.35)}%`, "--project-color": item.projectColor } as CSSProperties}
          aria-label={`${item.taskName}、${item.projectName}、${item.status}${item.startLabel ? `、${item.startLabel}から` : "、"}${item.endLabel}${item.isOverEstimate ? "、見積超過" : ""}`}
        >
          <span className="daily-timeline-tooltip" role="tooltip">
            <strong>{item.taskName}</strong>
            <span>{item.projectName}・{item.status}・{item.startLabel ? `${item.startLabel}〜${item.endLabel}` : `${item.endLabel}に完了`}{item.isOverEstimate ? "・見積超過" : ""}</span>
          </span>
        </button>)}
      </div>
      <div className="daily-timeline-axis" aria-hidden="true">
        <span>{clockLabel(start)}</span>
        <span>{clockLabel(middle)}</span>
        <span>{clockLabel(end)}</span>
      </div>
    </div>
    {items.length === 0 && <p className="daily-timeline-empty">この日の実行記録はありません。</p>}
  </section>;
}

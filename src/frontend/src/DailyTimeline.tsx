type TimelineStatus = "作業中" | "中断" | "完了";

type TimelineTask = {
  id: number;
  name: string;
};

type TimelineExecution = {
  id: number;
  taskId: number;
  workDate: string;
  startedAt: string | null;
  endedAt: string | null;
  status: TimelineStatus;
};

type DailyTimelineProps = {
  date: string;
  start: Date;
  end: Date;
  currentTime: Date;
  tasks: TimelineTask[];
  executions: TimelineExecution[];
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

const statusClassName = (status: TimelineStatus) => {
  if (status === "作業中") return "is-working";
  if (status === "中断") return "is-interrupted";
  return "is-completed";
};

export function DailyTimeline({ date, start, end, currentTime, tasks, executions }: DailyTimelineProps) {
  const startMilliseconds = start.getTime();
  const endMilliseconds = end.getTime();
  const rangeMilliseconds = endMilliseconds - startMilliseconds;
  if (!Number.isFinite(rangeMilliseconds) || rangeMilliseconds <= 0) return null;

  const taskNames = new Map(tasks.map((task) => [task.id, task.name]));
  const items = executions
    .filter((execution) => execution.workDate === date)
    .flatMap((execution) => {
      const taskName = taskNames.get(execution.taskId) ?? `タスク ${execution.taskId}`;
      const status = execution.status;
      const startValue = execution.startedAt ? Date.parse(execution.startedAt) : Number.NaN;
      const endValue = execution.endedAt
        ? Date.parse(execution.endedAt)
        : status === "作業中"
          ? date === localDate(currentTime) ? currentTime.getTime() : endMilliseconds
          : Number.NaN;

      if (!Number.isFinite(startValue) && Number.isFinite(endValue)) {
        if (endValue < startMilliseconds || endValue > endMilliseconds) return [];
        const left = (endValue - startMilliseconds) / rangeMilliseconds * 100;
        return [{
          id: execution.id,
          taskName,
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
        status,
        left: (clippedStart - startMilliseconds) / rangeMilliseconds * 100,
        width: (clippedEnd - clippedStart) / rangeMilliseconds * 100,
        startLabel: clockLabel(new Date(startValue)),
        endLabel: !execution.endedAt && date === localDate(currentTime) ? "現在" : clockLabel(new Date(endValue)),
        isPoint: false,
      }];
    });

  const middle = new Date(startMilliseconds + rangeMilliseconds / 2);

  return <section className="daily-timeline" aria-label={`${date}のタスク実施状況タイムライン`}>
    <div className="daily-timeline-heading">
      <h2>タスク実施状況</h2>
      <div className="daily-timeline-legend" role="group" aria-label="色の意味">
        <span><i className="is-working" />作業中</span>
        <span><i className="is-interrupted" />中断</span>
        <span><i className="is-completed" />完了</span>
      </div>
    </div>
    <div className="daily-timeline-chart">
      <div className="daily-timeline-track" role="group" aria-label={`${clockLabel(start)}から${clockLabel(end)}まで`}>
        <span className="daily-timeline-track-line" aria-hidden="true" />
        {items.map((item) => <button
          key={item.id}
          type="button"
          className={`daily-timeline-segment ${statusClassName(item.status)} ${item.isPoint ? "is-point" : ""}`}
          style={{ left: `${item.left}%`, width: item.isPoint ? undefined : `${Math.max(item.width, 0.35)}%` }}
          aria-label={`${item.taskName}、${item.status}${item.startLabel ? `、${item.startLabel}から` : "、"}${item.endLabel}`}
        >
          <span className="daily-timeline-tooltip" role="tooltip">
            <strong>{item.taskName}</strong>
            <span>{item.status}・{item.startLabel ? `${item.startLabel}〜${item.endLabel}` : `${item.endLabel}に完了`}</span>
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

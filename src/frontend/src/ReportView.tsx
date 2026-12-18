import { useMemo, type CSSProperties } from "react";
import type { Project } from "./AdminViews";
import type { TaskBacklogMove } from "./backlog";
import type { BreakPeriod } from "./appSettings";
import { DatePickerField } from "./DatePickerField";
import { PageIntro } from "./PageIntro";
import { buildDailyReport, formatReportDuration, formatReportMinutes, reportTaskOriginDescription, reportTaskOriginLabel, type ReportDeferral, type ReportExecution, type ReportTagTime, type ReportTask, type ReportTimeSlice, type ReportTimeline, type ReportTimelineBreak, type ReportTimelineSegment } from "./report";

type ReportViewProps = {
  date: string;
  now: Date;
  timelineRange: { start: Date; end: Date } | null;
  tasks: ReportTask[];
  taskIdsByDate: Record<string, number[]>;
  executions: ReportExecution[];
  deferrals: ReportDeferral[];
  backlogMoves: TaskBacklogMove[];
  projects: Project[];
  breakPeriods: BreakPeriod[];
  deletedTagNames: string[];
  isNonWorkingDate: boolean;
  onDateChange: (date: string) => void;
  onToday: () => void;
  onChangeDateByDays: (days: number) => void;
};

const clockLabel = (date: Date) => date.toLocaleTimeString("ja-JP", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const percentLabel = (percentage: number) => `${percentage.toFixed(1)}%`;

function DonutChart({ slices, totalMilliseconds }: { slices: ReportTimeSlice[]; totalMilliseconds: number }) {
  const size = 172;
  const strokeWidth = 20;
  const radius = (size - strokeWidth) / 2;
  const center = size / 2;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  return <svg className="report-donut" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`プロジェクト別時間。${slices.map((slice) => `${slice.label} ${percentLabel(slice.percentage)}`).join("、")}`}>
    <circle cx={center} cy={center} r={radius} fill="none" strokeWidth={strokeWidth} className="report-donut-track" />
    {slices.map((slice) => {
      const length = circumference * slice.percentage / 100;
      const circle = <circle
        key={slice.key}
        cx={center}
        cy={center}
        r={radius}
        fill="none"
        strokeWidth={strokeWidth}
        stroke={slice.color}
        strokeDasharray={`${length} ${circumference - length}`}
        strokeDashoffset={-offset}
        transform={`rotate(-90 ${center} ${center})`}
      >
        <title>{`${slice.label}: ${formatReportDuration(slice.milliseconds)} (${percentLabel(slice.percentage)})`}</title>
      </circle>;
      offset += length;
      return circle;
    })}
    <text x={center} y={center - 6} textAnchor="middle" className="report-donut-total">{formatReportDuration(totalMilliseconds)}</text>
    <text x={center} y={center + 14} textAnchor="middle" className="report-donut-caption">実績合計</text>
  </svg>;
}

function ProjectBreakdown({ slices, totalMilliseconds }: { slices: ReportTimeSlice[]; totalMilliseconds: number }) {
  if (slices.length === 0) return <p className="report-empty">集計できる実績時間がありません。</p>;
  return <div className="report-project-breakdown">
    <DonutChart slices={slices} totalMilliseconds={totalMilliseconds} />
    <ul className="report-legend">
      {slices.map((slice) => <li key={slice.key} className="report-legend-row">
        <span className="report-legend-dot" style={{ backgroundColor: slice.color }} aria-hidden="true" />
        <span className="report-legend-name">{slice.label}</span>
        <span className="report-legend-time">{formatReportDuration(slice.milliseconds)}</span>
        <span className="report-legend-percent">{percentLabel(slice.percentage)}</span>
      </li>)}
    </ul>
  </div>;
}

function TagTimeTable({ tagTimes, deletedTagNames }: { tagTimes: ReportTagTime[]; deletedTagNames: string[] }) {
  if (tagTimes.length === 0) return <p className="report-empty">集計できる実績時間がありません。</p>;
  return <>
    <table className="report-tag-table">
      <thead><tr><th>タグ</th><th>作業時間</th></tr></thead>
      <tbody>
        {tagTimes.map((tag) => <tr key={tag.name}>
          <td><span className="report-tag-name"><span className="report-legend-dot" style={{ backgroundColor: tag.color }} aria-hidden="true" />{tag.name === "タグなし" ? "タグなし" : `#${tag.name}`}{tag.name !== "タグなし" && deletedTagNames.includes(tag.name) ? <small>（削除済み）</small> : null}</span></td>
          <td>{formatReportDuration(tag.milliseconds)}</td>
        </tr>)}
      </tbody>
    </table>
    <p className="report-note">複数タグがあるタスクは、それぞれのタグに同じ作業時間を計上しています。</p>
  </>;
}

function TimelineSegment({ segment }: { segment: ReportTimelineSegment }) {
  const timeLabel = segment.isPoint ? `${segment.endLabel}に完了` : `${segment.startLabel}〜${segment.endLabel}`;
  const originDescription = segment.origin ? reportTaskOriginDescription[segment.origin] : "";
  return <button
    type="button"
    className={`report-timeline-segment ${segment.isPoint ? "is-point" : ""}`}
    style={{ left: `${segment.left}%`, width: segment.isPoint ? undefined : `${Math.max(segment.width, 0.5)}%`, "--project-color": segment.projectColor } as CSSProperties}
    aria-label={`${segment.taskNumber !== null ? `ID ${segment.taskNumber}、` : ""}${segment.taskName}、${segment.projectName}、${segment.status}、${timeLabel}、${formatReportDuration(segment.durationMilliseconds)}${originDescription ? `、${originDescription}` : ""}`}
  >
    {!segment.isPoint && segment.width >= 8 ? <span className="report-timeline-segment-label">{segment.startLabel}–{segment.endLabel}</span> : null}
    <span className="report-timeline-tooltip" role="tooltip">
      <strong>{segment.taskNumber !== null ? `ID ${segment.taskNumber} ` : ""}{segment.taskName}</strong>
      <span>{segment.projectName}・{segment.status}・{timeLabel}</span>
      <span>作業時間 {formatReportDuration(segment.durationMilliseconds)}</span>
      {originDescription ? <span>{originDescription}</span> : null}
    </span>
  </button>;
}

const breakBandStyle = (timelineBreak: ReportTimelineBreak) => ({
  left: `${timelineBreak.left}%`,
  width: `${timelineBreak.width}%`,
});

function DetailedTimeline({ timeline, hasRange }: { timeline: ReportTimeline | null; hasRange: boolean }) {
  if (!timeline) return <p className="report-empty">{hasRange ? "この日の実行記録はありません。" : "アプリの稼働記録がないため、タイムラインを表示できません。"}</p>;
  const ticks = [0, 1, 2, 3, 4].map((index) => ({
    index,
    left: index * 25,
    label: clockLabel(new Date(timeline.start.getTime() + (timeline.end.getTime() - timeline.start.getTime()) * index / 4)),
  }));
  const breakSummary = timeline.breaks
    .map((timelineBreak) => `${timelineBreak.startLabel}から${timelineBreak.endLabel} ${timelineBreak.name}`)
    .join("、");

  return <div className="report-timeline" role="group" aria-label={breakSummary ? `選択日の詳細タイムライン。休憩時間 ${breakSummary}` : "選択日の詳細タイムライン"}>
    <div className="report-timeline-axis">
      <span className="report-timeline-axis-label" aria-hidden="true" />
      <div className="report-timeline-axis-track">
        {ticks.map((tick) => <span key={tick.index} style={{ left: `${tick.left}%`, transform: tick.index === 0 ? "none" : tick.index === 4 ? "translateX(-100%)" : "translateX(-50%)" }}>{tick.label}</span>)}
      </div>
    </div>
    {timeline.breaks.length > 0 && <div className="report-timeline-break-row">
      <span className="report-timeline-break-heading">休憩時間</span>
      <div className="report-timeline-break-track" role="group" aria-label={`休憩時間 ${breakSummary}`}>
        {timeline.breaks.map((timelineBreak) => <span
          key={timelineBreak.id}
          className="report-timeline-break-band"
          style={breakBandStyle(timelineBreak)}
          title={`${timelineBreak.name} ${timelineBreak.startLabel}〜${timelineBreak.endLabel}`}
          aria-hidden="true"
        >
          <span className="report-timeline-break-name">{timelineBreak.name}</span>
        </span>)}
      </div>
    </div>}
    {timeline.lanes.map((lane) => <div className="report-timeline-lane" key={lane.taskId}>
      <div className="report-timeline-lane-label" title={lane.taskName}>
        <span className="report-timeline-task-name">
          <span className="report-legend-dot" style={{ backgroundColor: lane.projectColor }} aria-hidden="true" />
          {lane.taskNumber !== null ? <span className="report-timeline-task-id">ID {lane.taskNumber}</span> : null}
          <span className="report-timeline-task-name-text">{lane.taskName}</span>
          {lane.origin ? <span className={`report-timeline-origin-badge report-timeline-origin-${lane.origin}`} title={reportTaskOriginDescription[lane.origin]}>{reportTaskOriginLabel[lane.origin]}</span> : null}
          {lane.isDeleted ? <small>（削除済み）</small> : null}
        </span>
        <span className="report-timeline-lane-meta">{lane.projectName}・{formatReportDuration(lane.milliseconds)}</span>
      </div>
      <div className="report-timeline-track" role="group" aria-label={`${lane.taskNumber !== null ? `ID ${lane.taskNumber}、` : ""}${lane.taskName}の実施区間`}>
        {timeline.breaks.map((timelineBreak) => <span
          key={timelineBreak.id}
          className="report-timeline-break-band"
          style={breakBandStyle(timelineBreak)}
          aria-hidden="true"
        />)}
        <span className="report-timeline-track-line" aria-hidden="true" />
        {lane.segments.map((segment) => <TimelineSegment key={segment.id} segment={segment} />)}
      </div>
    </div>)}
  </div>;
}

export function ReportView({
  date,
  now,
  timelineRange,
  tasks,
  taskIdsByDate,
  executions,
  deferrals,
  backlogMoves,
  projects,
  breakPeriods,
  deletedTagNames,
  isNonWorkingDate,
  onDateChange,
  onToday,
  onChangeDateByDays,
}: ReportViewProps) {
  const report = useMemo(() => buildDailyReport({
    date,
    now,
    timelineRange,
    tasks,
    taskIdsByDate,
    executions,
    deferrals,
    backlogMoves,
    projects,
    breakPeriods,
  }), [backlogMoves, breakPeriods, date, deferrals, executions, now, projects, taskIdsByDate, tasks, timelineRange]);

  const dateLabel = new Date(`${date}T00:00:00`).toLocaleDateString("ja-JP", {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "short",
  });
  const completionRate = report.summary.plannedCount > 0 ? report.summary.completedCount / report.summary.plannedCount * 100 : 0;

  return <section className="admin-page report-page" aria-label="デイリーレポート">
    <PageIntro
      as="header"
      className="report-page-heading"
      description={<p>{dateLabel} のタスク実施状況{isNonWorkingDate ? "（非稼働日）" : ""}</p>}
      actions={<div className="report-date-controls" aria-label="レポートの日付">
        <button className="subtle-icon-button" onClick={() => onChangeDateByDays(-1)} aria-label="前の日">‹</button>
        <DatePickerField value={date} onChange={onDateChange} label={dateLabel} ariaLabel="レポートの日付を選択" className="report-date-picker" />
        <button className="today-button" onClick={onToday}>今日</button>
        <button className="subtle-icon-button" onClick={() => onChangeDateByDays(1)} aria-label="次の日">›</button>
      </div>}
    />

    <section className="report-summary-grid" aria-label="当日のサマリー">
      <article className="report-summary-card">
        <div className="report-summary-top"><span>計画タスク</span><span className="report-summary-icon task-icon">▤</span></div>
        <div className="report-summary-value">{report.summary.plannedCount}<small> 件</small></div>
        <div className="report-summary-caption">この日に計画されたタスク</div>
      </article>
      <article className="report-summary-card">
        <div className="report-summary-top"><span>完了タスク</span><span className="report-summary-icon done-icon">✓</span></div>
        <div className="report-summary-value">{report.summary.completedCount}<small> 件</small></div>
        <div className="progress-track"><span style={{ width: `${completionRate}%` }} /></div>
      </article>
      <article className="report-summary-card">
        <div className="report-summary-top"><span>未完了タスク</span><span className="report-summary-icon working-icon">◷</span></div>
        <div className="report-summary-value">{report.summary.incompleteCount}<small> 件</small></div>
        <div className="report-summary-caption">計画のうち未完了のタスク</div>
      </article>
      <article className="report-summary-card">
        <div className="report-summary-top"><span>見積時間合計</span><span className="report-summary-icon estimate-icon">◷</span></div>
        <div className="report-summary-value">{formatReportMinutes(report.summary.estimateMinutes)}</div>
        <div className="report-summary-caption">計画タスクの見積時間</div>
      </article>
      <article className="report-summary-card">
        <div className="report-summary-top"><span>実績合計</span><span className="report-summary-icon actual-icon">▶</span></div>
        <div className="report-summary-value">{formatReportDuration(report.summary.actualMilliseconds)}</div>
        <div className="report-summary-caption">休憩時間を除く実作業時間</div>
      </article>
    </section>

    <section className="report-event-grid" aria-label="延期・バックログ送り・削除の件数">
      <div className="report-event-item"><span>延期</span><strong>{report.summary.deferredCount}</strong><small>件</small></div>
      <div className="report-event-item"><span>バックログ送り</span><strong>{report.summary.backlogMovedCount}</strong><small>件</small></div>
      <div className="report-event-item"><span>削除</span><strong>{report.summary.deletedCount}</strong><small>件</small></div>
    </section>

    <div className="report-breakdown-grid">
      <section className="report-card" aria-labelledby="project-breakdown-title">
        <div className="report-card-heading">
          <div><h2 id="project-breakdown-title">プロジェクト別時間</h2><p>実績時間の消費割合</p></div>
          <span className="report-card-total">{formatReportDuration(report.summary.actualMilliseconds)}</span>
        </div>
        <ProjectBreakdown slices={report.projectSlices} totalMilliseconds={report.summary.actualMilliseconds} />
      </section>

      <section className="report-card" aria-labelledby="tag-breakdown-title">
        <div className="report-card-heading">
          <div><h2 id="tag-breakdown-title">タグ別時間</h2><p>タグごとの作業時間合計</p></div>
        </div>
        <TagTimeTable tagTimes={report.tagTimes} deletedTagNames={deletedTagNames} />
      </section>
    </div>

    <section className="report-card report-timeline-card" aria-labelledby="report-timeline-title">
      <div className="report-card-heading">
        <div><h2 id="report-timeline-title">タイムライン</h2><p>時系列の作業内容と実作業時間</p></div>
        {report.timeline ? <span className="report-card-total">{clockLabel(report.timeline.start)}〜{clockLabel(report.timeline.end)}</span> : null}
      </div>
      <DetailedTimeline timeline={report.timeline} hasRange={timelineRange !== null} />
    </section>
  </section>;
}

import assert from "node:assert/strict";
import test from "node:test";

import { buildDailyReport, formatReportDuration, formatReportMinutes, getReportRange, getReportTaskOrigin } from "../.test-build/report.js";

const date = "2026-12-07";
const at = (value, time) => new Date(`${value}T${time}:00`).toISOString();
const projects = [
  { id: 1, name: "開発", color: "blue" },
  { id: 2, name: "事務", color: "orange" },
];
const tasks = [
  { id: 1, taskNumber: 11, name: "設計する", projectId: 1, tags: ["設計", "調査"], estimate: 60, routineId: 10, routineScheduledDate: date },
  { id: 2, taskNumber: 12, name: "定例を行う", projectId: 2, tags: ["定例"], estimate: 30, taskSetItemId: 20 },
  { id: 3, taskNumber: 13, name: "削除済みの作業", projectId: 1, tags: [], estimate: 15, isDeleted: true },
  { id: 4, taskNumber: 14, name: "延期された作業", projectId: 2, tags: ["設計"], estimate: 20 },
  { id: 5, taskNumber: 15, name: "バックログへ送った作業", projectId: 2, tags: ["調査"], estimate: 10 },
];
const timelineRange = { start: new Date(`${date}T09:00:00`), end: new Date(`${date}T11:30:00`) };
const breakPeriods = [{ id: 1, name: "休憩", startTime: "09:30", endTime: "09:45" }];

const buildReport = (overrides = {}) => buildDailyReport({
  date,
  now: new Date(`${date}T11:00:00`),
  timelineRange,
  tasks,
  taskIdsByDate: { [date]: [1, 2, 3] },
  executions: [
    { id: 1, taskId: 1, projectId: 1, workDate: date, startedAt: at(date, "09:00"), endedAt: at(date, "10:00"), status: "完了" },
    { id: 2, taskId: 2, workDate: date, startedAt: at(date, "10:10"), endedAt: at(date, "10:20"), status: "中断" },
    { id: 3, taskId: 3, workDate: date, startedAt: at(date, "10:30"), endedAt: at(date, "10:40"), status: "中断" },
    { id: 4, taskId: 4, projectId: 2, workDate: date, startedAt: null, endedAt: at(date, "11:00"), status: "完了" },
  ],
  deferrals: [{ id: 1, taskId: 4, fromDate: date, toDate: "2026-12-08", deferredAt: at(date, "09:00") }],
  backlogMoves: [{ id: 1, taskId: 5, fromDate: date, bucketId: 1, movedAt: at(date, "09:00") }],
  projects,
  breakPeriods,
  ...overrides,
});

test("選択日の計画・完了・未完了・見積・実績を集計する", () => {
  const report = buildReport();
  assert.deepEqual(report.summary, {
    plannedCount: 5,
    completedCount: 2,
    incompleteCount: 3,
    estimateMinutes: 135,
    actualMilliseconds: 65 * 60_000,
    deferredCount: 1,
    backlogMovedCount: 1,
    deletedCount: 1,
  });
});

test("プロジェクト別時間は実行記録のプロジェクトを優先し、割合を返す", () => {
  const report = buildReport();
  assert.equal(report.projectSlices.length, 2);
  assert.equal(report.projectSlices[0].label, "開発");
  assert.equal(report.projectSlices[0].milliseconds, 55 * 60_000);
  assert.equal(Math.round(report.projectSlices[0].percentage * 10) / 10, 84.6);
  assert.equal(report.projectSlices[1].label, "事務");
  assert.equal(report.projectSlices[1].milliseconds, 10 * 60_000);
  assert.equal(Math.round(report.projectSlices[1].percentage * 10) / 10, 15.4);
});

test("タグ別時間は各タグへ満額計上し、タグなしも集計する", () => {
  const report = buildReport();
  assert.deepEqual(report.tagTimes.map((tag) => [tag.name, tag.milliseconds]), [
    ["設計", 45 * 60_000],
    ["調査", 45 * 60_000],
    ["定例", 10 * 60_000],
    ["タグなし", 10 * 60_000],
  ]);
});

test("詳細タイムラインはタスクごとのレーンと完了点を作る", () => {
  const report = buildReport();
  assert.ok(report.timeline);
  assert.equal(report.timeline.lanes.length, 4);
  const task1 = report.timeline.lanes.find((lane) => lane.taskId === 1);
  assert.equal(task1.taskNumber, 11);
  assert.equal(task1.segments[0].taskNumber, 11);
  assert.equal(task1.segments[0].durationMilliseconds, 45 * 60_000);
  assert.equal(Math.round(task1.segments[0].left), 0);
  assert.equal(Math.round(task1.segments[0].width), 40);
  const task4 = report.timeline.lanes.find((lane) => lane.taskId === 4);
  assert.equal(task4.segments[0].isPoint, true);
  assert.equal(task4.segments[0].endLabel, "11:00");
});

test("詳細タイムラインは範囲内の休憩時間を区間と名称付きで返す", () => {
  const report = buildReport();
  assert.ok(report.timeline);
  assert.equal(report.timeline.breaks.length, 1);
  const timelineBreak = report.timeline.breaks[0];
  assert.equal(timelineBreak.id, 1);
  assert.equal(timelineBreak.name, "休憩");
  assert.equal(Math.round(timelineBreak.left * 100) / 100, 20);
  assert.equal(Math.round(timelineBreak.width * 100) / 100, 10);
  assert.equal(timelineBreak.startLabel, "09:30");
  assert.equal(timelineBreak.endLabel, "09:45");
});

test("詳細タイムラインの休憩時間は範囲でクリップし、範囲外と不正な設定を除外する", () => {
  const report = buildDailyReport({
    date,
    now: new Date(`${date}T11:00:00`),
    timelineRange,
    tasks: [tasks[0]],
    taskIdsByDate: { [date]: [1] },
    executions: [
      { id: 1, taskId: 1, projectId: 1, workDate: date, startedAt: at(date, "09:00"), endedAt: at(date, "10:00"), status: "完了" },
    ],
    deferrals: [],
    backlogMoves: [],
    projects,
    breakPeriods: [
      { id: 3, name: "範囲外", startTime: "14:00", endTime: "15:00" },
      { id: 2, name: "昼休み", startTime: "11:00", endTime: "13:00" },
      { id: 4, name: "逆転", startTime: "10:00", endTime: "09:00" },
      { id: 1, name: "朝休憩", startTime: "08:00", endTime: "09:30" },
      { id: 5, name: "不正", startTime: "25:00", endTime: "26:00" },
    ],
  });
  assert.ok(report.timeline);
  assert.deepEqual(report.timeline.breaks.map((timelineBreak) => timelineBreak.name), ["朝休憩", "昼休み"]);
  const [morningBreak, lunchBreak] = report.timeline.breaks;
  assert.equal(Math.round(morningBreak.left * 100) / 100, 0);
  assert.equal(Math.round(morningBreak.width * 100) / 100, 20);
  assert.equal(morningBreak.startLabel, "08:00");
  assert.equal(morningBreak.endLabel, "09:30");
  assert.equal(Math.round(lunchBreak.left * 100) / 100, 80);
  assert.equal(Math.round(lunchBreak.width * 100) / 100, 20);
  assert.equal(lunchBreak.startLabel, "11:00");
  assert.equal(lunchBreak.endLabel, "13:00");
});

test("実行記録のレーンがない日は休憩時間の設定があってもタイムラインを返さない", () => {
  const report = buildDailyReport({
    date,
    now: new Date(`${date}T11:00:00`),
    timelineRange,
    tasks: [],
    taskIdsByDate: { [date]: [] },
    executions: [],
    deferrals: [],
    backlogMoves: [],
    projects,
    breakPeriods,
  });
  assert.equal(report.timeline, null);
});

test("追加区分はルーチン・タスクセット・手動を判定し、未検出はnullを返す", () => {
  assert.equal(getReportTaskOrigin({ routineId: 10 }), "routine");
  assert.equal(getReportTaskOrigin({ taskSetItemId: 20 }), "taskSet");
  assert.equal(getReportTaskOrigin({ routineId: null, taskSetItemId: null }), "manual");
  assert.equal(getReportTaskOrigin({}), "manual");
  assert.equal(getReportTaskOrigin(undefined), null);
});

test("詳細タイムラインはタスクごとの追加区分を返す", () => {
  const report = buildReport();
  const originOf = (taskId) => report.timeline.lanes.find((lane) => lane.taskId === taskId)?.origin;
  assert.equal(originOf(1), "routine");
  assert.equal(originOf(2), "taskSet");
  assert.equal(originOf(3), "manual");
  assert.equal(originOf(4), "manual");
  const task1 = report.timeline.lanes.find((lane) => lane.taskId === 1);
  assert.equal(task1.segments[0].origin, "routine");
});

test("作業中の実行記録は現在時刻までを実績に含める", () => {
  const activeTask = { id: 10, name: "作業中", projectId: 1, tags: ["設計"], estimate: 60 };
  const report = buildDailyReport({
    date,
    now: new Date(`${date}T10:30:00`),
    timelineRange: { start: new Date(`${date}T10:00:00`), end: new Date(`${date}T11:00:00`) },
    tasks: [activeTask],
    taskIdsByDate: { [date]: [10] },
    executions: [{ id: 1, taskId: 10, projectId: 1, workDate: date, startedAt: at(date, "10:00"), endedAt: null, status: "作業中" }],
    deferrals: [],
    backlogMoves: [],
    projects,
    breakPeriods: [],
  });
  assert.equal(report.summary.actualMilliseconds, 30 * 60_000);
  assert.equal(report.timeline.lanes[0].segments[0].endLabel, "現在");
});

test("開始時刻と終了時刻が同じ完了記録はレポートのタイムラインに点として表示する", () => {
  const task = { id: 30, name: "直接完了", projectId: 1, tags: ["設計"], estimate: 30 };
  const completedAt = at(date, "10:15");
  const report = buildDailyReport({
    date,
    now: new Date(`${date}T11:00:00`),
    timelineRange,
    tasks: [task],
    taskIdsByDate: { [date]: [30] },
    executions: [{ id: 1, taskId: 30, projectId: 1, workDate: date, startedAt: completedAt, endedAt: completedAt, status: "完了" }],
    deferrals: [],
    backlogMoves: [],
    projects,
    breakPeriods: [],
  });
  assert.equal(report.summary.actualMilliseconds, 0);
  assert.ok(report.timeline);
  const segment = report.timeline.lanes[0].segments[0];
  assert.equal(segment.isPoint, true);
  assert.equal(segment.width, 0);
  assert.equal(segment.durationMilliseconds, 0);
  assert.equal(segment.startLabel, "");
  assert.equal(segment.endLabel, "10:15");
});

test("選択日をまたぐ実行記録は選択日部分だけを実績に含める", () => {
  const task = { id: 20, name: "日跨ぎ", projectId: 1, tags: [], estimate: 60 };
  const report = buildDailyReport({
    date,
    now: new Date(`${date}T12:00:00`),
    timelineRange: null,
    tasks: [task],
    taskIdsByDate: { [date]: [20] },
    executions: [{ id: 1, taskId: 20, projectId: 1, workDate: date, startedAt: at("2026-12-06", "23:30"), endedAt: at(date, "00:30"), status: "中断" }],
    deferrals: [],
    backlogMoves: [],
    projects,
    breakPeriods: [],
  });
  assert.equal(report.summary.actualMilliseconds, 30 * 60_000);
});

test("タスクが見つからない実行記録はタスクIDを未設定としてタイムラインに表示する", () => {
  const report = buildDailyReport({
    date,
    now: new Date(`${date}T11:00:00`),
    timelineRange,
    tasks: [],
    taskIdsByDate: { [date]: [] },
    executions: [{ id: 1, taskId: 99, projectId: 1, workDate: date, startedAt: at(date, "09:00"), endedAt: at(date, "09:30"), status: "中断" }],
    deferrals: [],
    backlogMoves: [],
    projects,
    breakPeriods: [],
  });
  assert.ok(report.timeline);
  assert.equal(report.timeline.lanes[0].taskNumber, null);
  assert.equal(report.timeline.lanes[0].segments[0].taskNumber, null);
});

test("期間範囲は週次を月曜始まり、月次を月初から月末で返す", () => {
  assert.deepEqual(getReportRange("daily", date), { startDate: date, endDate: date });
  assert.deepEqual(getReportRange("weekly", date), { startDate: "2026-12-07", endDate: "2026-12-13" });
  assert.deepEqual(getReportRange("monthly", date), { startDate: "2026-12-01", endDate: "2026-12-31" });
});

test("時間表示は分と時間を日本語で返す", () => {
  assert.equal(formatReportMinutes(135), "2時間15分");
  assert.equal(formatReportDuration(65 * 60_000), "1時間5分");
  assert.equal(formatReportDuration(0), "0分");
});

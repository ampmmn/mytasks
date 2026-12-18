import assert from "node:assert/strict";
import test from "node:test";

import { applyFixedTaskSchedule, findFixedTimeConflict, getFixedTaskEndMinute, getTaskForecasts, getTaskWorkedMilliseconds, normalizeFixedStartTimeForToday } from "../.test-build/fixedSchedule.js";

const makeTask = (id, name, fixedStartTime, estimate = 30, status = "未着手") => ({ id, name, projectId: 1, estimate, fixedStartTime, status });
const localTimestamp = (hours, minutes) => new Date(2026, 6, 17, hours, minutes).toISOString();
const makeExecution = (id, taskId, startedAt, endedAt, status) => ({
  id,
  taskId,
  projectId: 1,
  workDate: "2026-07-17",
  startedAt,
  endedAt,
  status,
});

test("固定区間の終了は23:59以内に制限され、端が接する区間は重複しない", () => {
  assert.equal(getFixedTaskEndMinute(makeTask(1, "朝会", "09:00", 60)), 600);
  assert.equal(getFixedTaskEndMinute(makeTask(2, "最終枠", "23:58", 1)), 1439);
  assert.equal(getFixedTaskEndMinute(makeTask(3, "日越え", "23:59", 1)), null);
  assert.equal(findFixedTimeConflict([
    makeTask(1, "朝会", "09:00", 60),
    makeTask(2, "相談", "10:00", 30),
  ]), null);
});

test("固定区間が一分でも重なる場合は競合として返す", () => {
  const first = makeTask(1, "朝会", "09:00", 60);
  const second = makeTask(2, "相談", "09:59", 30);
  assert.deepEqual(findFixedTimeConflict([first, second]), { first, second });
});

test("今日の過去時刻は次の分へ切り上げる", () => {
  const now = new Date(2026, 6, 17, 14, 32, 40);
  assert.deepEqual(normalizeFixedStartTimeForToday("14:30", now), { time: "14:33", adjusted: true });
  assert.deepEqual(normalizeFixedStartTimeForToday("14:33", now), { time: "14:33", adjusted: false });
  assert.deepEqual(normalizeFixedStartTimeForToday("23:58", new Date(2026, 6, 17, 23, 59, 40)), { time: null, adjusted: true });
});

test("固定開始時刻に作業中タスクを中断して着手し、終了時刻を過ぎても中断しない", () => {
  const tasks = [makeTask(1, "通常作業", null), makeTask(2, "定例", "14:30", 30)];
  const activeExecution = { id: 1, taskId: 1, projectId: 1, workDate: "2026-07-17", startedAt: "2026-07-17T05:00:00.000Z", endedAt: null, status: "作業中" };
  const startedAt = new Date(2026, 6, 17, 14, 30, 8);
  const started = applyFixedTaskSchedule(tasks, [activeExecution], startedAt, "2026-07-17", false);
  assert.equal(started.length, 2);
  assert.equal(started[0].status, "中断");
  assert.equal(started[1].taskId, 2);
  assert.equal(started[1].startedAt, new Date(2026, 6, 17, 14, 30).toISOString());

  const continued = applyFixedTaskSchedule(tasks, started, new Date(2026, 6, 17, 15, 0, 5), "2026-07-17", false);
  assert.equal(continued[1].status, "作業中");
  assert.equal(continued[1].endedAt, null);
  assert.equal(applyFixedTaskSchedule(tasks, continued, new Date(2026, 6, 17, 15, 0, 10), "2026-07-17", false), continued);
});

test("見積時間を超過した固定タスクを手動で再開してもすぐに中断しない", () => {
  const task = makeTask(1, "定例", "14:30", 30);
  const executions = [
    { id: 1, taskId: 1, projectId: 1, workDate: "2026-07-17", startedAt: new Date(2026, 6, 17, 14, 30).toISOString(), endedAt: new Date(2026, 6, 17, 14, 40).toISOString(), status: "中断" },
    { id: 2, taskId: 1, projectId: 1, workDate: "2026-07-17", startedAt: new Date(2026, 6, 17, 15, 10).toISOString(), endedAt: null, status: "作業中" },
  ];
  assert.equal(applyFixedTaskSchedule([task], executions, new Date(2026, 6, 17, 15, 10, 1), "2026-07-17", false), executions);
});

test("次の固定タスクの開始時には見積超過で継続中の固定タスクを中断して次のタスクを開始する", () => {
  const tasks = [makeTask(1, "定例A", "14:30", 30), makeTask(2, "定例B", "15:00", 30)];
  const running = [{ id: 1, taskId: 1, projectId: 1, workDate: "2026-07-17", startedAt: new Date(2026, 6, 17, 14, 30).toISOString(), endedAt: null, status: "作業中" }];
  const transitioned = applyFixedTaskSchedule(tasks, running, new Date(2026, 6, 17, 15, 0, 5), "2026-07-17", false);
  assert.equal(transitioned.length, 2);
  assert.equal(transitioned[0].status, "中断");
  assert.equal(transitioned[0].endedAt, new Date(2026, 6, 17, 15, 0).toISOString());
  assert.equal(transitioned[1].taskId, 2);
  assert.equal(transitioned[1].status, "作業中");
  assert.equal(transitioned[1].startedAt, new Date(2026, 6, 17, 15, 0).toISOString());
});

test("起動時に区間内なら着手し、終了済みなら未着手のままにする", () => {
  const task = makeTask(1, "定例", "14:30", 30);
  const startupTime = new Date(2026, 6, 17, 14, 45, 0);
  const started = applyFixedTaskSchedule([task], [], startupTime, "2026-07-17", true);
  assert.equal(started[0].startedAt, startupTime.toISOString());
  assert.deepEqual(applyFixedTaskSchedule([task], [], new Date(2026, 6, 17, 15, 1), "2026-07-17", true), []);
});

test("固定タスクを手動中断した後は同じ時間帯に自動再着手しない", () => {
  const task = makeTask(1, "定例", "14:30", 30);
  const started = applyFixedTaskSchedule([task], [], new Date(2026, 6, 17, 14, 30), "2026-07-17", false);
  const paused = [{ ...started[0], status: "中断", endedAt: new Date(2026, 6, 17, 14, 40).toISOString() }];
  assert.equal(applyFixedTaskSchedule([task], paused, new Date(2026, 6, 17, 14, 41), "2026-07-17", false), paused);
});

test("通常タスクの見込時刻を固定区間の後ろへ移動する", () => {
  const now = new Date(2026, 6, 17, 8, 0);
  const plannedEnd = new Date(2026, 6, 17, 18, 0);
  const forecasts = getTaskForecasts([
    makeTask(1, "通常作業", null, 60),
    makeTask(2, "定例", "08:30", 30),
  ], now, plannedEnd, []);
  assert.equal(forecasts.get(1).start.getTime(), now.getTime());
  assert.equal(forecasts.get(1).end.getTime(), new Date(2026, 6, 17, 9, 30).getTime());
  assert.equal(forecasts.get(2).start.getTime(), new Date(2026, 6, 17, 8, 30).getTime());
  assert.equal(forecasts.get(2).end.getTime(), new Date(2026, 6, 17, 9, 0).getTime());
});

test("再開した作業中タスクは再開時点の残り見積時間で後続タスクを配置する", () => {
  const now = new Date(2026, 6, 17, 10, 15);
  const forecasts = getTaskForecasts([
    makeTask(1, "再開した作業", null, 60, "作業中"),
    makeTask(2, "次の作業", null, 30),
  ], now, new Date(2026, 6, 17, 18, 0), [], [
    makeExecution(1, 1, localTimestamp(9, 0), localTimestamp(9, 20), "中断"),
    makeExecution(2, 1, localTimestamp(10, 0), null, "作業中"),
  ]);

  assert.equal(forecasts.get(1).start.getTime(), new Date(2026, 6, 17, 10, 0).getTime());
  assert.equal(forecasts.get(1).end.getTime(), new Date(2026, 6, 17, 10, 40).getTime());
  assert.equal(forecasts.get(2).start.getTime(), new Date(2026, 6, 17, 10, 40).getTime());
});

test("再開後の残り見積時間にも休憩時間を反映する", () => {
  const now = new Date(2026, 6, 17, 10, 20);
  const forecasts = getTaskForecasts([
    makeTask(1, "再開した作業", null, 60, "作業中"),
    makeTask(2, "次の作業", null, 30),
  ], now, new Date(2026, 6, 17, 18, 0), [{ id: 1, name: "休憩", startTime: "10:10", endTime: "10:30" }], [
    makeExecution(1, 1, localTimestamp(9, 0), localTimestamp(9, 20), "中断"),
    makeExecution(2, 1, localTimestamp(10, 0), null, "作業中"),
  ]);

  assert.equal(forecasts.get(1).end.getTime(), new Date(2026, 6, 17, 11, 0).getTime());
  assert.equal(forecasts.get(2).start.getTime(), new Date(2026, 6, 17, 11, 0).getTime());
});

test("累積作業時間が見積時間に達した時点で作業中タスクを現在時刻にし、次のタスクを配置する", () => {
  const now = new Date(2026, 6, 17, 10, 15);
  const forecasts = getTaskForecasts([
    makeTask(1, "見積時間に達した作業", null, 60, "作業中"),
    makeTask(2, "次の作業", null, 30),
  ], now, new Date(2026, 6, 17, 18, 0), [], [
    makeExecution(1, 1, localTimestamp(9, 0), localTimestamp(9, 45), "中断"),
    makeExecution(2, 1, localTimestamp(10, 0), null, "作業中"),
  ]);

  assert.equal(forecasts.get(1).start.getTime(), now.getTime());
  assert.equal(forecasts.get(1).end.getTime(), now.getTime());
  assert.equal(forecasts.get(2).start.getTime(), now.getTime());
});

test("累積作業時間が見積時間を超過した場合も次のタスクを現在時刻から見積もる", () => {
  const now = new Date(2026, 6, 17, 10, 15);
  const forecasts = getTaskForecasts([
    makeTask(1, "見積超過した作業", null, 60, "作業中"),
    makeTask(2, "次の作業", null, 30),
  ], now, new Date(2026, 6, 17, 18, 0), [], [
    makeExecution(1, 1, localTimestamp(9, 0), localTimestamp(9, 50), "中断"),
    makeExecution(2, 1, localTimestamp(10, 0), null, "作業中"),
  ]);

  assert.equal(forecasts.get(1).start.getTime(), now.getTime());
  assert.equal(forecasts.get(1).end.getTime(), now.getTime());
  assert.equal(forecasts.get(2).start.getTime(), now.getTime());
});

test("見積時間を超過して継続中の固定タスクは現在時刻で終了として扱い後続タスクを配置する", () => {
  const now = new Date(2026, 6, 17, 10, 15);
  const forecasts = getTaskForecasts([
    makeTask(1, "定例", "09:00", 60, "作業中"),
    makeTask(2, "次の作業", null, 30),
  ], now, new Date(2026, 6, 17, 18, 0), [], [
    makeExecution(1, 1, localTimestamp(9, 0), null, "作業中"),
  ]);

  assert.equal(forecasts.get(1).start.getTime(), now.getTime());
  assert.equal(forecasts.get(1).end.getTime(), now.getTime());
  assert.equal(forecasts.get(2).start.getTime(), now.getTime());
  assert.equal(forecasts.get(2).end.getTime(), new Date(2026, 6, 17, 10, 45).getTime());
});

test("固定時間帯の途中から予測を始める場合は終了後に通常タスクを配置する", () => {
  const now = new Date(2026, 6, 17, 8, 45);
  const forecasts = getTaskForecasts([makeTask(1, "通常作業", null, 30), makeTask(2, "定例", "08:30", 30)], now, new Date(2026, 6, 17, 18, 0), []);
  assert.equal(forecasts.get(1).start.getTime(), new Date(2026, 6, 17, 9, 0).getTime());
  assert.equal(forecasts.get(1).end.getTime(), new Date(2026, 6, 17, 9, 30).getTime());
});

test("中断と再開の実行記録を合算して累積作業時間を返す", () => {
  const now = new Date(2026, 6, 17, 10, 15);
  const workedMilliseconds = getTaskWorkedMilliseconds(1, [
    makeExecution(1, 1, localTimestamp(9, 0), localTimestamp(9, 20), "中断"),
    makeExecution(2, 1, localTimestamp(9, 40), localTimestamp(10, 10), "完了"),
    makeExecution(3, 2, localTimestamp(9, 0), localTimestamp(9, 30), "中断"),
  ], now, []);

  assert.equal(workedMilliseconds, 50 * 60_000);
});

test("作業中の実行記録は現在時刻までを累積に含め、休憩時間は除外する", () => {
  const now = new Date(2026, 6, 17, 12, 10);
  const workedMilliseconds = getTaskWorkedMilliseconds(1, [
    makeExecution(1, 1, localTimestamp(11, 50), null, "作業中"),
  ], now, [{ id: 1, name: "昼休憩", startTime: "12:00", endTime: "13:00" }]);

  assert.equal(workedMilliseconds, 10 * 60_000);
});


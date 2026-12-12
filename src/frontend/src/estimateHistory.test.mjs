import assert from "node:assert/strict";
import test from "node:test";
import { getEstimateHistoryCandidates } from "../.test-build/estimateHistory.js";

const source = { type: "routine", id: 700, estimateMinutes: 45 };
const emptyBreaks = [];

function createHistory(minutes, startId = 1) {
  const tasks = [];
  const executions = [];
  minutes.forEach((duration, index) => {
    const id = startId + index;
    const completedAt = new Date(Date.UTC(2026, 0, index + 1, 18)).toISOString();
    const startedAt = new Date(Date.parse(completedAt) - duration * 60_000).toISOString();
    tasks.push({ id, routineId: source.id });
    executions.push({ id, taskId: id, workDate: "2026-01-01", startedAt, endedAt: completedAt, status: "完了" });
  });
  return { tasks, executions };
}

function calculate(tasks, executions, breaks = emptyBreaks) {
  return getEstimateHistoryCandidates([source], tasks, executions, breaks)[0];
}

test("実績が9件では更新候補を作らず、10件では全件の中央値を使う", () => {
  const nine = createHistory([10, 20, 30, 40, 50, 60, 70, 80, 90]);
  const nineCandidate = calculate(nine.tasks, nine.executions);
  assert.equal(nineCandidate.sampleCount, 9);
  assert.equal(nineCandidate.candidateMinutes, null);

  const ten = createHistory([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
  const tenCandidate = calculate(ten.tasks, ten.executions);
  assert.equal(tenCandidate.sampleCount, 10);
  assert.equal(tenCandidate.candidateMinutes, 55);
});

test("タスクセット項目ごとに実績を分けて集計する", () => {
  const taskSetSource = { type: "taskSetItem", id: 700, estimateMinutes: 45 };
  const routineHistory = createHistory(Array.from({ length: 10 }, (_, index) => index + 10));
  const taskSetTasks = Array.from({ length: 10 }, (_, index) => ({ id: index + 21, taskSetItemId: taskSetSource.id }));
  const taskSetExecutions = taskSetTasks.map((task, index) => {
    const endedAt = new Date(Date.UTC(2026, 0, index + 1, 17)).toISOString();
    return { id: task.id, taskId: task.id, workDate: "2026-01-01", startedAt: new Date(Date.parse(endedAt) - (index + 20) * 60_000).toISOString(), endedAt, status: "完了" };
  });
  const candidates = getEstimateHistoryCandidates(
    [source, taskSetSource],
    [...routineHistory.tasks, ...taskSetTasks],
    [...routineHistory.executions, ...taskSetExecutions],
    emptyBreaks,
  );
  assert.equal(candidates[0].sampleCount, 10);
  assert.equal(candidates[1].sampleCount, 10);
  assert.equal(candidates[0].candidateMinutes, 15);
  assert.equal(candidates[1].candidateMinutes, 25);
});

test("中央値は直近20件のみから求め、偶数件は中央2件の平均を分単位に丸める", () => {
  const history = createHistory(Array.from({ length: 21 }, (_, index) => index + 1));
  const candidate = calculate(history.tasks, history.executions);
  assert.equal(candidate.sampleCount, 20);
  assert.equal(candidate.candidateMinutes, 12);
});

test("完了したタスクの中断区間を合算し、開始時刻のない完了はサンプルに含めない", () => {
  const tasks = Array.from({ length: 11 }, (_, index) => ({ id: index + 1, routineId: source.id }));
  const executions = [
    { id: 1, taskId: 1, workDate: "2026-01-01", startedAt: "2026-01-01T09:00:00.000Z", endedAt: "2026-01-01T09:10:00.000Z", status: "中断" },
    { id: 2, taskId: 1, workDate: "2026-01-01", startedAt: "2026-01-01T09:20:00.000Z", endedAt: "2026-01-01T09:30:00.000Z", status: "完了" },
    ...Array.from({ length: 9 }, (_, index) => {
      const taskId = index + 2;
      const duration = index + 11;
      const completedAt = new Date(Date.UTC(2026, 0, taskId, 10)).toISOString();
      return { id: taskId, taskId, workDate: "2026-01-01", startedAt: new Date(Date.parse(completedAt) - duration * 60_000).toISOString(), endedAt: completedAt, status: "完了" };
    }),
    { id: 11, taskId: 11, workDate: "2026-01-11", startedAt: null, endedAt: "2026-01-11T09:30:00.000Z", status: "完了" },
  ];
  const candidate = calculate(tasks, executions);
  assert.equal(candidate.sampleCount, 10);
  assert.equal(candidate.candidateMinutes, 16);
});

test("完了していないタスクと有効な作業時間がないタスクは集計しない", () => {
  const tasks = [{ id: 1, routineId: source.id }, { id: 2, routineId: source.id }];
  const executions = [
    { id: 1, taskId: 1, workDate: "2026-01-01", startedAt: "2026-01-01T09:00:00.000Z", endedAt: "2026-01-01T09:30:00.000Z", status: "中断" },
    { id: 2, taskId: 2, workDate: "2026-01-01", startedAt: "2026-01-01T09:30:00.000Z", endedAt: "2026-01-01T09:30:00.000Z", status: "完了" },
  ];
  assert.equal(calculate(tasks, executions).sampleCount, 0);
});

test("休憩時間を差し引いた作業時間を見積候補にする", () => {
  const start = new Date(2026, 0, 5, 11, 30).toISOString();
  const end = new Date(2026, 0, 5, 12, 30).toISOString();
  const tasks = Array.from({ length: 10 }, (_, index) => ({ id: index + 1, routineId: source.id }));
  const executions = tasks.map((task, index) => ({
    id: index + 1,
    taskId: task.id,
    workDate: "2026-01-05",
    startedAt: start,
    endedAt: end,
    status: "完了",
  }));
  const breaks = [{ id: 1, name: "昼休み", startTime: "12:00", endTime: "13:00" }];
  assert.equal(calculate(tasks, executions, breaks).candidateMinutes, 30);
});

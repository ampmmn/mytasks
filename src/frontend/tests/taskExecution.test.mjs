import assert from "node:assert/strict";
import test from "node:test";

import { completeTaskExecution, resetTaskExecutionHistory } from "../.test-build/taskExecution.js";

const task = { id: 1, projectId: 10 };
const now = "2026-12-07T10:00:00.000Z";

test("未着手または中断から直接完了すると開始時刻と終了時刻を同じにする", () => {
  const paused = {
    id: 1,
    taskId: 1,
    projectId: 10,
    workDate: "2026-12-07",
    startedAt: "2026-12-07T09:00:00.000Z",
    endedAt: "2026-12-07T09:30:00.000Z",
    status: "中断",
  };
  const completed = completeTaskExecution([paused], task, "2026-12-07", now);
  assert.equal(completed.length, 2);
  const record = completed[1];
  assert.equal(record.taskId, 1);
  assert.equal(record.startedAt, now);
  assert.equal(record.endedAt, now);
  assert.equal(record.status, "完了");
  assert.equal(completed[0], paused);
});

test("作業中から完了すると既存の開始時刻を保持して終了時刻を更新する", () => {
  const active = {
    id: 1,
    taskId: 1,
    projectId: 10,
    workDate: "2026-12-07",
    startedAt: "2026-12-07T09:00:00.000Z",
    endedAt: null,
    status: "作業中",
  };
  const completed = completeTaskExecution([active], task, "2026-12-07", now);
  assert.equal(completed.length, 1);
  assert.equal(completed[0].startedAt, active.startedAt);
  assert.equal(completed[0].endedAt, now);
  assert.equal(completed[0].status, "完了");
});

test("実行履歴をリセットすると対象タスクの全期間の履歴だけを削除する", () => {
  const executions = [
    { id: 1, taskId: 1, workDate: "2026-12-06", startedAt: "2026-12-06T09:00:00.000Z", endedAt: "2026-12-06T09:30:00.000Z", status: "中断" },
    { id: 2, taskId: 1, workDate: "2026-12-07", startedAt: "2026-12-07T09:00:00.000Z", endedAt: null, status: "作業中" },
    { id: 3, taskId: 2, workDate: "2026-12-07", startedAt: "2026-12-07T10:00:00.000Z", endedAt: "2026-12-07T10:20:00.000Z", status: "完了" },
  ];
  const reset = resetTaskExecutionHistory(executions, 1);
  assert.deepEqual(reset, [executions[2]]);
  assert.equal(executions.length, 3);
  assert.deepEqual(resetTaskExecutionHistory([], 1), []);
});

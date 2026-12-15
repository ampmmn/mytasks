import assert from "node:assert/strict";
import test from "node:test";

import { buildDailyTimelineItems } from "../.test-build/dailyTimelineItems.js";

const date = "2026-07-17";
const start = new Date(2026, 6, 17, 9, 0);
const end = new Date(2026, 6, 17, 12, 0);
const tasks = [{ id: 1, name: "直接完了したタスク", projectId: 1 }];
const projects = [{ id: 1, name: "開発", color: "blue" }];

const buildItems = (executions) => buildDailyTimelineItems({
  date,
  startMilliseconds: start.getTime(),
  endMilliseconds: end.getTime(),
  currentTime: new Date(2026, 6, 17, 11, 0),
  tasks,
  executions,
  projects,
  overEstimateTaskIds: new Set(),
});

test("開始時刻と終了時刻が同じ完了記録は終了時刻上の点として表示する", () => {
  const completedAt = new Date(2026, 6, 17, 10, 0).toISOString();
  const items = buildItems([
    { id: 1, taskId: 1, projectId: 1, workDate: date, startedAt: completedAt, endedAt: completedAt, status: "完了" },
  ]);
  assert.equal(items.length, 1);
  assert.equal(items[0].isPoint, true);
  assert.equal(items[0].width, 0);
  assert.equal(Math.round(items[0].left * 100) / 100, 33.33);
  assert.equal(items[0].startLabel, "");
  assert.equal(items[0].endLabel, "10:00");
});

test("開始時刻のない完了記録も引き続き点として表示する", () => {
  const items = buildItems([
    { id: 2, taskId: 1, projectId: 1, workDate: date, startedAt: null, endedAt: new Date(2026, 6, 17, 11, 0).toISOString(), status: "完了" },
  ]);
  assert.equal(items.length, 1);
  assert.equal(items[0].isPoint, true);
  assert.equal(items[0].endLabel, "11:00");
});

test("作業区間がある記録は区間として表示する", () => {
  const items = buildItems([
    {
      id: 3,
      taskId: 1,
      projectId: 1,
      workDate: date,
      startedAt: new Date(2026, 6, 17, 9, 0).toISOString(),
      endedAt: new Date(2026, 6, 17, 10, 0).toISOString(),
      status: "完了",
    },
  ]);
  assert.equal(items.length, 1);
  assert.equal(items[0].isPoint, false);
  assert.equal(items[0].startLabel, "09:00");
  assert.equal(items[0].endLabel, "10:00");
});

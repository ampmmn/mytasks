import assert from "node:assert/strict";
import test from "node:test";

import { getRoutineOccurrencesForDate } from "../.test-build/routineSchedule.js";

const makeRoutine = (dateRule, nonWorkingPolicy) => ({
  id: 1,
  name: "テスト用ルーチン",
  projectId: 1,
  tags: [],
  priorityId: 1,
  estimate: 15,
  note: "",
  dateRule,
  workplaceId: null,
  nonWorkingPolicy,
});

const weekend = new Set(["2026-07-18", "2026-07-19"]);

test("前倒し設定では連続する週末の発生日を直前の稼働日に割り当てる", () => {
  const occurrences = getRoutineOccurrencesForDate(
    [makeRoutine({ type: "weekday", weekday: 0 }, "previous")],
    "2026-07-17",
    weekend,
    {},
    "職場",
  );

  assert.deepEqual(occurrences.map(({ scheduledDate, taskDate }) => ({ scheduledDate, taskDate })), [
    { scheduledDate: "2026-07-19", taskDate: "2026-07-17" },
  ]);
});

test("延期設定では連続する週末の発生日を直後の稼働日に割り当てる", () => {
  const occurrences = getRoutineOccurrencesForDate(
    [makeRoutine({ type: "weekday", weekday: 0 }, "next")],
    "2026-07-20",
    weekend,
    {},
    "職場",
  );

  assert.deepEqual(occurrences.map(({ scheduledDate, taskDate }) => ({ scheduledDate, taskDate })), [
    { scheduledDate: "2026-07-19", taskDate: "2026-07-20" },
  ]);
});

test("毎日ルーチンでは連続する非稼働日の発生分をそれぞれ残す", () => {
  const occurrences = getRoutineOccurrencesForDate(
    [makeRoutine({ type: "daily" }, "previous")],
    "2026-07-17",
    weekend,
    {},
    "職場",
  );

  assert.deepEqual(occurrences.map(({ scheduledDate, taskDate }) => ({ scheduledDate, taskDate })), [
    { scheduledDate: "2026-07-17", taskDate: "2026-07-17" },
    { scheduledDate: "2026-07-18", taskDate: "2026-07-17" },
    { scheduledDate: "2026-07-19", taskDate: "2026-07-17" },
  ]);
});

test("スキップ設定では非稼働日の発生分を追加しない", () => {
  const occurrences = getRoutineOccurrencesForDate(
    [makeRoutine({ type: "weekday", weekday: 0 }, "skip")],
    "2026-07-17",
    weekend,
    {},
    "職場",
  );

  assert.equal(occurrences.length, 0);
});

test("非稼働日はロード対象にならない", () => {
  const occurrences = getRoutineOccurrencesForDate(
    [makeRoutine({ type: "daily" }, "previous")],
    "2026-07-18",
    weekend,
    {},
    "職場",
  );

  assert.equal(occurrences.length, 0);
});

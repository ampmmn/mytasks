import assert from "node:assert/strict";
import test from "node:test";

import {
  buildScreenLockNotificationMessage,
  captureScreenLockCandidate,
  reduceScreenLockEvent,
} from "../.test-build/screenLock.js";

const tasks = {
  1: { id: 1, name: "資料作成", projectId: 10, fixedStartTime: null, estimate: 30 },
  2: { id: 2, name: "中断しない資料作成", projectId: 10, noScreenLockInterrupt: true },
  3: { id: 3, name: "削除済みタスク", projectId: 10, isDeleted: true },
  4: { id: 4, name: "固定タスク", projectId: 10, fixedStartTime: "09:00", estimate: 60 },
};

const activeExecution = {
  id: 1,
  taskId: 1,
  projectId: 10,
  workDate: "2026-12-12",
  startedAt: "2026-12-12T00:00:00.000Z",
  endedAt: null,
  status: "作業中",
};

const lockedEvent = { phase: "locked", at: "2026-12-12T01:00:00.000Z", localDate: "2026-12-12" };
const timeoutEvent = { phase: "timeout", at: "2026-12-12T01:00:00.000Z", localDate: "2026-12-12" };
const unlockedEvent = { phase: "unlocked", at: "2026-12-12T01:10:00.000Z", localDate: "2026-12-12" };

const localIso = (date, clock) => {
  const [hours, minutes] = clock.split(":").map(Number);
  const value = new Date(`${date}T00:00:00`);
  value.setHours(hours, minutes, 0, 0);
  return value.toISOString();
};

test("作業中タスクをロック時の候補として選択する", () => {
  const candidate = captureScreenLockCandidate([
    { ...activeExecution, id: 1, startedAt: "2026-12-12T00:00:00.000Z" },
    { ...activeExecution, id: 2, startedAt: "2026-12-12T00:05:00.000Z" },
  ], tasks, lockedEvent.at);

  assert.deepEqual(candidate, {
    taskId: 1,
    executionId: 2,
    workDate: "2026-12-12",
    taskName: "資料作成",
    projectId: 10,
    fixedStartTime: null,
    estimate: 30,
  });
});

test("中断しない設定・削除済み・作業中なしでは候補を選ばない", () => {
  assert.equal(captureScreenLockCandidate([{ ...activeExecution, taskId: 2 }], tasks, lockedEvent.at), null);
  assert.equal(captureScreenLockCandidate([{ ...activeExecution, taskId: 3 }], tasks, lockedEvent.at), null);
  assert.equal(captureScreenLockCandidate([{ ...activeExecution, endedAt: "2026-12-12T00:30:00.000Z", status: "中断" }], tasks, lockedEvent.at), null);
});

test("タイムアウトでロック時刻を終了時刻として中断する", () => {
  const locked = reduceScreenLockEvent({ executions: [activeExecution], candidate: null, interrupted: null }, lockedEvent, tasks);
  const result = reduceScreenLockEvent(locked, timeoutEvent, tasks);

  assert.equal(result.interrupted?.taskId, 1);
  assert.equal(result.executions.length, 1);
  assert.equal(result.executions[0].status, "中断");
  assert.equal(result.executions[0].endedAt, lockedEvent.at);
  assert.equal(result.notification, null);
});

test("中断しない設定ではタイムアウトしても変更しない", () => {
  const execution = { ...activeExecution, taskId: 2 };
  const locked = reduceScreenLockEvent({ executions: [execution], candidate: null, interrupted: null }, lockedEvent, tasks);
  const result = reduceScreenLockEvent(locked, timeoutEvent, tasks);

  assert.equal(result.candidate, null);
  assert.equal(result.executions, locked.executions);
  assert.equal(result.interrupted, null);
  assert.equal(result.notification, null);
});

test("ロックがタイムアウトしなければ解除時に変更しない", () => {
  const locked = reduceScreenLockEvent({ executions: [activeExecution], candidate: null, interrupted: null }, lockedEvent, tasks);
  const result = reduceScreenLockEvent(locked, unlockedEvent, tasks);

  assert.equal(result.executions, locked.executions);
  assert.equal(result.candidate, null);
  assert.equal(result.interrupted, null);
  assert.equal(result.notification, null);
});

test("タイムアウト後の解除で解除時刻を開始時刻として再開する", () => {
  const locked = reduceScreenLockEvent({ executions: [activeExecution], candidate: null, interrupted: null }, lockedEvent, tasks);
  const interrupted = reduceScreenLockEvent(locked, timeoutEvent, tasks);
  const result = reduceScreenLockEvent(interrupted, unlockedEvent, tasks);

  assert.equal(result.executions.length, 2);
  assert.deepEqual(result.executions[1], {
    id: 2,
    taskId: 1,
    projectId: 10,
    workDate: "2026-12-12",
    startedAt: unlockedEvent.at,
    endedAt: null,
    status: "作業中",
  });
  assert.match(result.notification ?? "", /資料作成/);
  assert.match(result.notification ?? "", /再開しました/);
});

test("別タスクが作業中の解除では再開せず中断を通知する", () => {
  const anotherActive = { ...activeExecution, id: 2, taskId: 999 };
  const locked = reduceScreenLockEvent({ executions: [activeExecution], candidate: null, interrupted: null }, lockedEvent, tasks);
  const interrupted = reduceScreenLockEvent(locked, timeoutEvent, tasks);
  const result = reduceScreenLockEvent({ ...interrupted, executions: [...interrupted.executions, anotherActive] }, unlockedEvent, tasks);

  assert.equal(result.executions.length, 2);
  assert.match(result.notification ?? "", /資料作成/);
  assert.doesNotMatch(result.notification ?? "", /再開しました/);
});

test("日付をまたぐ解除では再開せず中断を通知する", () => {
  const locked = reduceScreenLockEvent({ executions: [activeExecution], candidate: null, interrupted: null }, lockedEvent, tasks);
  const interrupted = reduceScreenLockEvent(locked, timeoutEvent, tasks);
  const result = reduceScreenLockEvent(interrupted, { ...unlockedEvent, localDate: "2026-12-13" }, tasks);

  assert.equal(result.executions, interrupted.executions);
  assert.match(result.notification ?? "", /資料作成/);
  assert.doesNotMatch(result.notification ?? "", /再開しました/);
});

test("候補の実行記録が既に中断済みならタイムアウトで何もしない", () => {
  const alreadyInterrupted = { ...activeExecution, status: "中断", endedAt: "2026-12-12T00:30:00.000Z" };
  const executions = [alreadyInterrupted];
  const result = reduceScreenLockEvent(
    { executions, candidate: { taskId: 1, executionId: 1, workDate: "2026-12-12", taskName: "資料作成", projectId: 10 }, interrupted: null },
    timeoutEvent,
    tasks,
  );

  assert.equal(result.executions, executions);
  assert.equal(result.interrupted, null);
});

test("通知文言にタスク名を含める", () => {
  const candidate = { taskId: 1, executionId: 1, workDate: "2026-12-12", taskName: "資料作成", projectId: 10 };
  assert.match(buildScreenLockNotificationMessage(candidate, true), /資料作成/);
  assert.match(buildScreenLockNotificationMessage(candidate, true), /再開しました/);
  assert.doesNotMatch(buildScreenLockNotificationMessage(candidate, false), /再開しました/);
});

test("固定タスクが終了時刻を過ぎた解除では再開しない", () => {
  const fixedExecution = { ...activeExecution, taskId: 4 };
  const lockAt = localIso("2026-12-12", "09:10");
  const locked = reduceScreenLockEvent(
    { executions: [fixedExecution], candidate: null, interrupted: null },
    { phase: "locked", at: lockAt, localDate: "2026-12-12" },
    tasks,
  );
  const interrupted = reduceScreenLockEvent(locked, { phase: "timeout", at: lockAt, localDate: "2026-12-12" }, tasks);
  const result = reduceScreenLockEvent(
    interrupted,
    { phase: "unlocked", at: localIso("2026-12-12", "10:10"), localDate: "2026-12-12" },
    tasks,
  );

  assert.equal(result.executions, interrupted.executions);
  assert.match(result.notification ?? "", /固定タスク/);
  assert.doesNotMatch(result.notification ?? "", /再開しました/);
});

test("固定タスクが終了時刻前の解除では再開する", () => {
  const fixedExecution = { ...activeExecution, taskId: 4 };
  const lockAt = localIso("2026-12-12", "09:10");
  const locked = reduceScreenLockEvent(
    { executions: [fixedExecution], candidate: null, interrupted: null },
    { phase: "locked", at: lockAt, localDate: "2026-12-12" },
    tasks,
  );
  const interrupted = reduceScreenLockEvent(locked, { phase: "timeout", at: lockAt, localDate: "2026-12-12" }, tasks);
  const unlockedAt = localIso("2026-12-12", "09:50");
  const result = reduceScreenLockEvent(
    interrupted,
    { phase: "unlocked", at: unlockedAt, localDate: "2026-12-12" },
    tasks,
  );

  assert.equal(result.executions.length, 2);
  assert.equal(result.executions[1].startedAt, unlockedAt);
  assert.match(result.notification ?? "", /再開しました/);
});

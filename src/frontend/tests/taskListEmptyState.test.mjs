import assert from "node:assert/strict";
import test from "node:test";

import { getTaskListEmptyStateMessage } from "../.test-build/taskListEmptyState.js";

const base = {
  hasTasks: false,
  hasOnlyHiddenTasks: false,
  isReadOnly: false,
  isFutureDate: false,
  isNonWorkingDate: false,
};

test("過去日は読み取り専用と案内する", () => {
  assert.equal(getTaskListEmptyStateMessage({ ...base, isReadOnly: true }), "過去の日付は読み取り専用です。");
});

test("未来日はタスク追加のみ案内する", () => {
  assert.equal(getTaskListEmptyStateMessage({ ...base, isFutureDate: true }), "新しいタスクを追加してください。");
});

test("非稼働日は登録できないと案内する", () => {
  assert.equal(getTaskListEmptyStateMessage({ ...base, isNonWorkingDate: true }), "非稼働日はタスクを登録できません。");
  assert.equal(getTaskListEmptyStateMessage({ ...base, isFutureDate: true, isNonWorkingDate: true }), "非稼働日はタスクを登録できません。");
});

test("当日はロードと追加を案内する", () => {
  assert.equal(getTaskListEmptyStateMessage(base), "ルーチンタスクまたはタスクセットをロードするか、新しいタスクを追加してください。");
});

test("非表示のみの場合は表示方法を案内する", () => {
  assert.equal(getTaskListEmptyStateMessage({ ...base, hasTasks: true, hasOnlyHiddenTasks: true, isReadOnly: true }), "「完了・延期・バックログ移動分を非表示」をオフにすると、該当タスクを表示できます。");
});

test("検索0件は過去日と非稼働日で追加を案内しない", () => {
  assert.equal(getTaskListEmptyStateMessage({ ...base, hasTasks: true, isReadOnly: true }), "検索条件を変えてください。");
  assert.equal(getTaskListEmptyStateMessage({ ...base, hasTasks: true, isNonWorkingDate: true }), "検索条件を変えてください。");
});

test("検索0件は当日と未来日で条件変更と追加を案内する", () => {
  assert.equal(getTaskListEmptyStateMessage({ ...base, hasTasks: true }), "検索条件を変えるか、新しいタスクを追加してください。");
  assert.equal(getTaskListEmptyStateMessage({ ...base, hasTasks: true, isFutureDate: true }), "検索条件を変えるか、新しいタスクを追加してください。");
});

import assert from "node:assert/strict";
import test from "node:test";

import {
  getSearchEscapeAction,
  getSearchResultAction,
  getSearchTaskStatusInfo,
} from "../.test-build/searchTaskInfo.js";

const executions = [
  { taskId: 1, workDate: "2026-12-01", startedAt: "2026-12-01T09:00:00", endedAt: "2026-12-01T10:00:00", status: "完了" },
  { taskId: 1, workDate: "2026-12-02", startedAt: "2026-12-02T09:00:00", endedAt: null, status: "作業中" },
  { taskId: 2, workDate: "2026-12-03", startedAt: "2026-12-03T09:00:00", endedAt: "2026-12-03T11:00:00", status: "完了" },
];

test("割当日の実行履歴を優先して状態と終了日を求める", () => {
  assert.deepEqual(getSearchTaskStatusInfo(1, "2026-12-01", executions), {
    status: "完了",
    completedDate: "2026-12-01",
  });
  assert.deepEqual(getSearchTaskStatusInfo(1, "2026-12-02", executions), {
    status: "作業中",
    completedDate: null,
  });
});

test("未割当日は全実行履歴の最新状態から状態と終了日を求める", () => {
  assert.deepEqual(getSearchTaskStatusInfo(1, null, executions), {
    status: "作業中",
    completedDate: null,
  });
  assert.deepEqual(getSearchTaskStatusInfo(2, null, executions), {
    status: "完了",
    completedDate: "2026-12-03",
  });
});

test("実行履歴がないタスクは未着手として扱う", () => {
  assert.deepEqual(getSearchTaskStatusInfo(1, "2026-12-04", executions), {
    status: "未着手",
    completedDate: null,
  });
  assert.deepEqual(getSearchTaskStatusInfo(99, null, executions), {
    status: "未着手",
    completedDate: null,
  });
});

test("検索結果のキー操作を判定する", () => {
  assert.deepEqual(getSearchResultAction("j", false), { type: "move", delta: 1 });
  assert.deepEqual(getSearchResultAction("J", true), { type: "move", delta: 1 });
  assert.deepEqual(getSearchResultAction("k", false), { type: "move", delta: -1 });
  assert.deepEqual(getSearchResultAction("K", true), { type: "move", delta: -1 });
  assert.deepEqual(getSearchResultAction("G", true), { type: "last" });
  assert.equal(getSearchResultAction("g", false), null);
  assert.deepEqual(getSearchResultAction("/", false), { type: "focus-keyword" });
  assert.deepEqual(getSearchResultAction("y", false), { type: "toggle-pane" });
  assert.equal(getSearchResultAction("Y", true), null);
  assert.deepEqual(getSearchResultAction("e", false), { type: "open-task" });
  assert.equal(getSearchResultAction("E", true), null);
  assert.equal(getSearchResultAction("x", false), null);
});

test("検索画面のEsc操作は検索欄のフォーカスを外し、タスク情報欄では一覧へ戻り、一覧ではペインを閉じる", () => {
  assert.equal(getSearchEscapeAction(true, true, false), "blur-keyword");
  assert.equal(getSearchEscapeAction(true, false, true), "focus-results");
  assert.equal(getSearchEscapeAction(true, false, false), "close-pane");
  assert.equal(getSearchEscapeAction(false, true, false), "blur-keyword");
  assert.equal(getSearchEscapeAction(false, false, false), null);
});

import assert from "node:assert/strict";
import test from "node:test";

import {
  flattenTaskSetTasks,
  getBoundaryCursorId,
  moveCursorId,
  normalizeCursorId,
} from "../.test-build/rowCursor.js";

test("表示中のIDが含まれる場合は選択を維持する", () => {
  assert.equal(normalizeCursorId([1, 2, 3], 2), 2);
});

test("表示対象から外れた場合は先頭を選択する", () => {
  assert.equal(normalizeCursorId([1, 2, 3], 99), 1);
});

test("空の一覧では選択しない", () => {
  assert.equal(normalizeCursorId([], 1), null);
});

test("カーソルを下へ移動する", () => {
  assert.equal(moveCursorId([1, 2, 3], 2, 1), 3);
});

test("カーソルを上へ移動する", () => {
  assert.equal(moveCursorId([1, 2, 3], 2, -1), 1);
});

test("末尾では下へ移動しない", () => {
  assert.equal(moveCursorId([1, 2, 3], 3, 1), 3);
});

test("先頭では上へ移動しない", () => {
  assert.equal(moveCursorId([1, 2, 3], 1, -1), 1);
});

test("未選択の場合は先頭から移動する", () => {
  assert.equal(moveCursorId([1, 2, 3], null, 1), 2);
});

test("空の一覧では移動しない", () => {
  assert.equal(moveCursorId([], 1, 1), null);
});

test("先頭のIDを返す", () => {
  assert.equal(getBoundaryCursorId([1, 2, 3], "first"), 1);
});

test("末尾のIDを返す", () => {
  assert.equal(getBoundaryCursorId([1, 2, 3], "last"), 3);
});

test("空の一覧では先頭・末尾とも選択しない", () => {
  assert.equal(getBoundaryCursorId([], "first"), null);
  assert.equal(getBoundaryCursorId([], "last"), null);
});

test("複数セットのタスクを表示順のまままとめる", () => {
  const taskSets = [
    { id: 10, tasks: [{ id: 1 }, { id: 2 }] },
    { id: 20, tasks: [{ id: 3 }] },
  ];
  assert.deepEqual(flattenTaskSetTasks(taskSets), [
    { taskSetId: 10, task: { id: 1 } },
    { taskSetId: 10, task: { id: 2 } },
    { taskSetId: 20, task: { id: 3 } },
  ]);
});

test("タスクが無いセットはまとめない", () => {
  const taskSets = [
    { id: 10, tasks: [] },
    { id: 20, tasks: [{ id: 3 }] },
  ];
  assert.deepEqual(flattenTaskSetTasks(taskSets), [{ taskSetId: 20, task: { id: 3 } }]);
});

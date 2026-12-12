import assert from "node:assert/strict";
import test from "node:test";

import { getNextTaskIdAfterDelete } from "../.test-build/taskSelection.js";

test("後続のタスクがある場合は後続を選択する", () => {
  assert.equal(getNextTaskIdAfterDelete([1, 2, 3], 2), 3);
});

test("後続が無い場合は末尾のタスクを選択する", () => {
  assert.equal(getNextTaskIdAfterDelete([1, 2, 3], 3), 2);
});

test("先頭を削除した場合は次のタスクを選択する", () => {
  assert.equal(getNextTaskIdAfterDelete([1, 2, 3], 1), 2);
});

test("1件だけの場合は選択解除する", () => {
  assert.equal(getNextTaskIdAfterDelete([1], 1), null);
});

test("存在しないタスクIDの場合は選択解除する", () => {
  assert.equal(getNextTaskIdAfterDelete([1, 2, 3], 99), null);
});

test("空の一覧の場合は選択解除する", () => {
  assert.equal(getNextTaskIdAfterDelete([], 1), null);
});

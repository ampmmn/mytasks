import assert from "node:assert/strict";
import test from "node:test";

import { getTaskDialogTabForKey } from "../.test-build/taskDialogTabs.js";

test("左右キーでタブを循環移動する", () => {
  assert.equal(getTaskDialogTabForKey("basic", "ArrowRight"), "trigger");
  assert.equal(getTaskDialogTabForKey("trigger", "ArrowRight"), "basic");
  assert.equal(getTaskDialogTabForKey("trigger", "ArrowLeft"), "basic");
  assert.equal(getTaskDialogTabForKey("basic", "ArrowLeft"), "trigger");
});

test("HomeとEndで先頭・末尾のタブへ移動する", () => {
  assert.equal(getTaskDialogTabForKey("trigger", "Home"), "basic");
  assert.equal(getTaskDialogTabForKey("basic", "End"), "trigger");
});

test("対象外のキーではタブを移動しない", () => {
  assert.equal(getTaskDialogTabForKey("basic", "Enter"), null);
  assert.equal(getTaskDialogTabForKey("trigger", " "), null);
});

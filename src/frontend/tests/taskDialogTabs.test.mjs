import assert from "node:assert/strict";
import test from "node:test";

import { getTaskDialogFocusForKey, getTaskDialogTabForKey } from "../.test-build/taskDialogTabs.js";

test("左右キーで2つのタブを循環移動する", () => {
  assert.equal(getTaskDialogTabForKey("basic", "ArrowRight"), "trigger");
  assert.equal(getTaskDialogTabForKey("trigger", "ArrowRight"), "basic");
  assert.equal(getTaskDialogTabForKey("trigger", "ArrowLeft"), "basic");
  assert.equal(getTaskDialogTabForKey("basic", "ArrowLeft"), "trigger");
});

test("HomeとEndで先頭・末尾のタブへ移動する", () => {
  assert.equal(getTaskDialogTabForKey("trigger", "Home"), "basic");
  assert.equal(getTaskDialogTabForKey("basic", "End"), "trigger");
});

test("3つのタブでも左右キーで循環移動する", () => {
  const tabs = ["basic", "trigger", "reminder"];
  assert.equal(getTaskDialogTabForKey("basic", "ArrowRight", tabs), "trigger");
  assert.equal(getTaskDialogTabForKey("trigger", "ArrowRight", tabs), "reminder");
  assert.equal(getTaskDialogTabForKey("reminder", "ArrowRight", tabs), "basic");
  assert.equal(getTaskDialogTabForKey("basic", "ArrowLeft", tabs), "reminder");
  assert.equal(getTaskDialogTabForKey("trigger", "ArrowLeft", tabs), "basic");
  assert.equal(getTaskDialogTabForKey("reminder", "Home", tabs), "basic");
  assert.equal(getTaskDialogTabForKey("basic", "End", tabs), "reminder");
});

test("対象外のキーではタブを移動しない", () => {
  assert.equal(getTaskDialogTabForKey("basic", "Enter"), null);
  assert.equal(getTaskDialogTabForKey("trigger", " "), null);
});

test("属性編集ショートカットの2キー目が対応するフォーカス先を返す", () => {
  assert.equal(getTaskDialogFocusForKey("e"), "estimate");
  assert.equal(getTaskDialogFocusForKey("p"), "priority");
  assert.equal(getTaskDialogFocusForKey("a"), "trigger");
  assert.equal(getTaskDialogFocusForKey("m"), "note");
  assert.equal(getTaskDialogFocusForKey("t"), "tags");
});

test("属性編集対象外のキー(その他)はフォーカス先を返さない", () => {
  assert.equal(getTaskDialogFocusForKey("l"), null);
  assert.equal(getTaskDialogFocusForKey("r"), null);
  assert.equal(getTaskDialogFocusForKey("x"), null);
});

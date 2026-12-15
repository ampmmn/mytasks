import assert from "node:assert/strict";
import test from "node:test";

import { getTaskLoadNavigationAction, shouldConfirmTaskLoadOnEnter } from "../.test-build/taskLoadNavigation.js";

test("タスクセットタブでは左キーとhがセット選択へ移動する", () => {
  assert.deepEqual(getTaskLoadNavigationAction("taskSets", "tasks", "h"), { focusedTaskSetPane: "taskSets" });
  assert.deepEqual(getTaskLoadNavigationAction("taskSets", "tasks", "ArrowLeft"), { focusedTaskSetPane: "taskSets" });
});

test("タスクセットタブのセット選択で左キーとhがルーチンタスクへ移動する", () => {
  assert.deepEqual(getTaskLoadNavigationAction("taskSets", "taskSets", "h"), { activeTab: "routines" });
  assert.deepEqual(getTaskLoadNavigationAction("taskSets", "taskSets", "ArrowLeft"), { activeTab: "routines" });
});

test("タスクセットタブのセット選択で右キーとlがタスク選択へ移動する", () => {
  assert.deepEqual(getTaskLoadNavigationAction("taskSets", "taskSets", "l"), { focusedTaskSetPane: "tasks" });
  assert.deepEqual(getTaskLoadNavigationAction("taskSets", "taskSets", "ArrowRight"), { focusedTaskSetPane: "tasks" });
});

test("タスクセットタブのタスク選択で右キーとlは何も変更しない", () => {
  assert.deepEqual(getTaskLoadNavigationAction("taskSets", "tasks", "l"), {});
  assert.deepEqual(getTaskLoadNavigationAction("taskSets", "tasks", "ArrowRight"), {});
});

test("ルーチンタスクタブでは右キーとlがタスクセットタブのセット選択へ移動する", () => {
  assert.deepEqual(getTaskLoadNavigationAction("routines", "taskSets", "l"), { activeTab: "taskSets", focusedTaskSetPane: "taskSets" });
  assert.deepEqual(getTaskLoadNavigationAction("routines", "taskSets", "ArrowRight"), { activeTab: "taskSets", focusedTaskSetPane: "taskSets" });
});

test("ルーチンタスクタブでは左キーとhがルーチンタスクタブのままにする", () => {
  assert.deepEqual(getTaskLoadNavigationAction("routines", "taskSets", "h"), { activeTab: "routines" });
  assert.deepEqual(getTaskLoadNavigationAction("routines", "taskSets", "ArrowLeft"), { activeTab: "routines" });
});

test("左右移動以外のキーでは遷移しない", () => {
  assert.equal(getTaskLoadNavigationAction("taskSets", "taskSets", "j"), null);
  assert.equal(getTaskLoadNavigationAction("taskSets", "tasks", "Enter"), null);
  assert.equal(getTaskLoadNavigationAction("routines", "taskSets", "k"), null);
});

test("タスクセット選択ボタンにフォーカスがあるEnterでは確定する", () => {
  assert.equal(shouldConfirmTaskLoadOnEnter("taskSets", "taskSets", true, true), true);
});

test("ボタン以外にフォーカスがあるEnterでは確定する", () => {
  assert.equal(shouldConfirmTaskLoadOnEnter("taskSets", "tasks", false, false), true);
  assert.equal(shouldConfirmTaskLoadOnEnter("routines", "taskSets", false, false), true);
});

test("タスクセット選択以外のボタンにフォーカスがあるEnterでは確定しない", () => {
  assert.equal(shouldConfirmTaskLoadOnEnter("taskSets", "taskSets", true, false), false);
  assert.equal(shouldConfirmTaskLoadOnEnter("routines", "taskSets", true, false), false);
  assert.equal(shouldConfirmTaskLoadOnEnter("taskSets", "tasks", true, false), false);
});

test("タスクセット選択ボタンでもタブやペインが一致しないEnterでは確定しない", () => {
  assert.equal(shouldConfirmTaskLoadOnEnter("routines", "taskSets", true, true), false);
  assert.equal(shouldConfirmTaskLoadOnEnter("taskSets", "tasks", true, true), false);
});

import assert from "node:assert/strict";
import test from "node:test";

import { canShowNotePane, getNotePaneEscapeAction, isNotePaneNoteReadOnly, isNotePaneToggleKey, shouldCommitNotePane } from "../.test-build/notePane.js";

test("バックログ移動済みのタスクでもメモ・コメント欄を表示できる", () => {
  assert.equal(canShowNotePane({}), true);
  assert.equal(canShowNotePane({ isBacklogMoved: false }), true);
  assert.equal(canShowNotePane({ isBacklogMoved: true }), true);
  assert.equal(canShowNotePane(null), false);
  assert.equal(canShowNotePane(undefined), false);
});

test("バックログ移動済みの行はメモを読み取り専用にし、読み取り専用画面では常に読み取り専用にする", () => {
  assert.equal(isNotePaneNoteReadOnly({ isBacklogMoved: false }, false), false);
  assert.equal(isNotePaneNoteReadOnly({ isBacklogMoved: true }, false), true);
  assert.equal(isNotePaneNoteReadOnly({ isBacklogMoved: false }, true), true);
});

test("yキーだけがメモ欄の表示切替になる", () => {
  assert.equal(isNotePaneToggleKey("y", false), true);
  assert.equal(isNotePaneToggleKey("Y", false), true);
  assert.equal(isNotePaneToggleKey("y", true), false);
  assert.equal(isNotePaneToggleKey("e", false), false);
  assert.equal(isNotePaneToggleKey("Enter", false), false);
});

test("メモ欄にフォーカスがあるEscはタスク一覧へ移動し、外にあるEscは閉じる", () => {
  assert.equal(getNotePaneEscapeAction(true), "focus-task-list");
  assert.equal(getNotePaneEscapeAction(false), "close-pane");
});

test("未確定の編集内容がある場合だけタスクへ反映する", () => {
  assert.equal(shouldCommitNotePane("変更後", "変更前"), true);
  assert.equal(shouldCommitNotePane("同じ内容", "同じ内容"), false);
  assert.equal(shouldCommitNotePane("", ""), false);
});

import assert from "node:assert/strict";
import test from "node:test";

import {
  ADD_COMMENT_NO_ACTIVE_TASK_MESSAGE,
  createTaskComment,
  deleteTaskComment,
  formatTaskCommentTimestamp,
  isOpenCommentDialogMessage,
  isTaskCommentShortcut,
  isValidTaskCommentText,
  normalizeTaskComments,
  resolveAddCommentCommandAction,
  updateTaskComment,
} from "../.test-build/comments.js";

test("tcはtプレフィックスでShiftなしのcだけコメントショートカットと判定する", () => {
  assert.equal(isTaskCommentShortcut("t", "c", false), true);
  assert.equal(isTaskCommentShortcut("t", "C", false), true);
  assert.equal(isTaskCommentShortcut("t", "c", true), false);
  assert.equal(isTaskCommentShortcut("t", "l", false), false);
  assert.equal(isTaskCommentShortcut("g", "c", false), false);
});

test("空白のみのコメントは無効と判定する", () => {
  assert.equal(isValidTaskCommentText("メモ"), true);
  assert.equal(isValidTaskCommentText("  a  "), true);
  assert.equal(isValidTaskCommentText(""), false);
  assert.equal(isValidTaskCommentText(" \n\t "), false);
});

test("保存済みコメントから不正な要素と重複IDを除いて正規化する", () => {
  const normalized = normalizeTaskComments([
    { id: 1, text: "最初", createdAt: "2026-12-17T01:00:00.000Z" },
    { id: 1, text: "重複", createdAt: "2026-12-17T02:00:00.000Z" },
    { id: 0, text: "不正ID", createdAt: "2026-12-17T03:00:00.000Z" },
    { id: 2, text: "   ", createdAt: "2026-12-17T04:00:00.000Z" },
    { id: 3, text: "日時なし", createdAt: "" },
    null,
    "文字列",
    { id: 4, text: "2件目", createdAt: "2026-12-17T05:00:00.000Z" },
  ]);
  assert.deepEqual(normalized, [
    { id: 1, text: "最初", createdAt: "2026-12-17T01:00:00.000Z" },
    { id: 4, text: "2件目", createdAt: "2026-12-17T05:00:00.000Z" },
  ]);
  assert.deepEqual(normalizeTaskComments(undefined), []);
});

test("コメントを追加すると既存の最大IDの次になり、空入力は追加しない", () => {
  const existing = [{ id: 2, text: "既存", createdAt: "2026-12-17T01:00:00.000Z" }];
  assert.deepEqual(createTaskComment(existing, "追加", "2026-12-17T02:00:00.000Z"), {
    id: 3,
    text: "追加",
    createdAt: "2026-12-17T02:00:00.000Z",
  });
  assert.deepEqual(createTaskComment([], "最初", "2026-12-17T02:00:00.000Z"), {
    id: 1,
    text: "最初",
    createdAt: "2026-12-17T02:00:00.000Z",
  });
  assert.equal(createTaskComment(existing, "  ", "2026-12-17T02:00:00.000Z"), null);
  assert.equal(createTaskComment(existing, "追加", ""), null);
});

test("コメントを編集しても作成日時は保持し、空入力では変更しない", () => {
  const comments = [
    { id: 1, text: "元の本文", createdAt: "2026-12-17T01:00:00.000Z" },
    { id: 2, text: "別の本文", createdAt: "2026-12-17T02:00:00.000Z" },
  ];
  assert.deepEqual(updateTaskComment(comments, 1, "編集後"), [
    { id: 1, text: "編集後", createdAt: "2026-12-17T01:00:00.000Z" },
    { id: 2, text: "別の本文", createdAt: "2026-12-17T02:00:00.000Z" },
  ]);
  assert.deepEqual(updateTaskComment(comments, 1, "   "), comments);
  assert.deepEqual(updateTaskComment(comments, 99, "存在しない"), comments);
});

test("対象コメントだけを削除する", () => {
  const comments = [
    { id: 1, text: "1件目", createdAt: "2026-12-17T01:00:00.000Z" },
    { id: 2, text: "2件目", createdAt: "2026-12-17T02:00:00.000Z" },
  ];
  assert.deepEqual(deleteTaskComment(comments, 1), [comments[1]]);
  assert.deepEqual(deleteTaskComment(comments, 99), comments);
});

test("不正な日時は元の文字列をそのまま返す", () => {
  assert.equal(formatTaskCommentTimestamp("不正な日時"), "不正な日時");
});

test("コメント追加要求メッセージの種別を判定する", () => {
  assert.equal(isOpenCommentDialogMessage({ type: "open-comment-dialog" }), true);
  assert.equal(isOpenCommentDialogMessage({ type: "screen-lock" }), false);
  assert.equal(isOpenCommentDialogMessage(null), false);
  assert.equal(isOpenCommentDialogMessage("open-comment-dialog"), false);
});

test("コメント追加要求では作業中タスクがあれば入力欄を開き、なければ通知する", () => {
  assert.deepEqual(resolveAddCommentCommandAction({ id: 7, isDeleted: false }), { type: "open", taskId: 7 });
  assert.deepEqual(resolveAddCommentCommandAction({ id: 7, isDeleted: true }), {
    type: "toast",
    message: ADD_COMMENT_NO_ACTIVE_TASK_MESSAGE,
  });
  assert.deepEqual(resolveAddCommentCommandAction(null), {
    type: "toast",
    message: "コメント追加対象となる作業中タスクがありません",
  });
  assert.deepEqual(resolveAddCommentCommandAction(undefined), {
    type: "toast",
    message: ADD_COMMENT_NO_ACTIVE_TASK_MESSAGE,
  });
});

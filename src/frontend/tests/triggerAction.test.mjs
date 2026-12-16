import assert from "node:assert/strict";
import test from "node:test";

import {
  cloneTriggerAction,
  createTriggerActionForType,
  describeTriggerAction,
  getTriggerActionType,
  getTriggerActionTypeLabel,
  isAbsoluteCommandPath,
  normalizeTriggerAction,
  validateTriggerAction,
} from "../.test-build/triggerAction.js";

test("種別なしは検証を通る", () => {
  assert.equal(validateTriggerAction(undefined), null);
  assert.equal(validateTriggerAction(null), null);
});

test("URLトリガーはアクション内にURLパラメータを持たない", () => {
  assert.equal(validateTriggerAction({ type: "url" }), null);
  assert.equal(getTriggerActionType({ type: "url" }), "url");
});

test("コマンドは絶対パスのみ許可する", () => {
  assert.equal(isAbsoluteCommandPath("C:\\Tools\\app.exe"), true);
  assert.equal(isAbsoluteCommandPath("c:/tools/app.exe"), true);
  assert.equal(isAbsoluteCommandPath("\\\\server\\share\\app.exe"), true);
  assert.equal(isAbsoluteCommandPath("app.exe"), false);

  assert.equal(validateTriggerAction({ type: "command", command: "C:\\Tools\\app.exe", arguments: [] }), null);
  assert.equal(validateTriggerAction({ type: "command", command: "\\\\server\\share\\app.exe", arguments: ["a b"] }), null);
  assert.notEqual(validateTriggerAction({ type: "command", command: "app.exe", arguments: [] }), null);
  assert.notEqual(validateTriggerAction({ type: "command", command: "C:\\Tools\\app.exe", arguments: ["a\nb"] }), null);
});

test("型変更で初期値を作り、なしはnullにする", () => {
  assert.deepEqual(createTriggerActionForType("url"), { type: "url" });
  assert.deepEqual(createTriggerActionForType("command"), { type: "command", command: "", arguments: [] });
  assert.equal(createTriggerActionForType("none"), null);
  assert.equal(getTriggerActionType(undefined), "none");
});

test("保存時にURLパラメータを除去し、コマンドの空白を整える", () => {
  assert.deepEqual(normalizeTriggerAction({ type: "url", url: "https://example.com" }), { type: "url" });
  assert.deepEqual(normalizeTriggerAction({ type: "url" }), { type: "url" });
  assert.deepEqual(
    normalizeTriggerAction({ type: "command", command: "  C:\\Tools\\app.exe  ", arguments: ["--mode", "", "a b"] }),
    { type: "command", command: "C:\\Tools\\app.exe", arguments: ["--mode", "a b"] },
  );
  assert.equal(normalizeTriggerAction({ type: "command", command: "  ", arguments: ["--mode"] }), null);
});

test("複製時に引数配列を共有しない", () => {
  const original = { type: "command", command: "C:\\Tools\\app.exe", arguments: ["--mode"] };
  const cloned = cloneTriggerAction(original);
  assert.deepEqual(cloned, original);
  assert.notEqual(cloned.arguments, original.arguments);
  assert.deepEqual(cloneTriggerAction({ type: "url", url: "https://example.com" }), { type: "url" });
  assert.equal(cloneTriggerAction(undefined), undefined);
});

test("表示用の概要を返す", () => {
  assert.equal(describeTriggerAction(undefined), "なし");
  assert.equal(describeTriggerAction({ type: "url" }), "URLを開く");
  assert.equal(describeTriggerAction({ type: "command", command: "C:\\Tools\\app.exe", arguments: [] }), "コマンド: C:\\Tools\\app.exe");
});

test("タスク一覧用のトリガー種別ラベルを返す", () => {
  assert.equal(getTriggerActionTypeLabel({ type: "url" }), "URL");
  assert.equal(getTriggerActionTypeLabel({ type: "command", command: "C:\\Tools\\app.exe", arguments: [] }), "コマンド");
  assert.equal(getTriggerActionTypeLabel(undefined), null);
  assert.equal(getTriggerActionTypeLabel(null), null);
});

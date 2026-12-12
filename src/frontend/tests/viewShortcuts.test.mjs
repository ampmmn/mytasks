import assert from "node:assert/strict";
import test from "node:test";

import { getMenuViewForShortcut, isHideCompletedToggleShortcut } from "../.test-build/viewShortcuts.js";

test("gに続く各キーが対応するメニュー画面を返す", () => {
  assert.deepEqual([
    getMenuViewForShortcut("g", "t"),
    getMenuViewForShortcut("g", "r"),
    getMenuViewForShortcut("g", "c"),
    getMenuViewForShortcut("g", "u"),
    getMenuViewForShortcut("g", "s"),
    getMenuViewForShortcut("g", "a"),
  ], ["今日のタスク", "レポート", "カレンダー", "ルーチンタスク", "タスクセット", "アプリ設定"]);
});

test("未登録のキー列やg以外のキー列は画面遷移しない", () => {
  assert.equal(getMenuViewForShortcut("g", "x"), null);
  assert.equal(getMenuViewForShortcut("d", "t"), null);
});

test("zhは今日のタスク画面かつ過去日でない場合にフィルタリング切り替えと判定する", () => {
  assert.equal(isHideCompletedToggleShortcut("z", "h", true, false), true);
});

test("zhでもタスク画面以外や過去日ではフィルタリング切り替えと判定しない", () => {
  assert.equal(isHideCompletedToggleShortcut("z", "h", false, false), false);
  assert.equal(isHideCompletedToggleShortcut("z", "h", true, true), false);
});

test("zh以外のキー列はフィルタリング切り替えと判定しない", () => {
  assert.equal(isHideCompletedToggleShortcut("g", "h", true, false), false);
  assert.equal(isHideCompletedToggleShortcut("z", "g", true, false), false);
  assert.equal(isHideCompletedToggleShortcut("d", "h", true, false), false);
});

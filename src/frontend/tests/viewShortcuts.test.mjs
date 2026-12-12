import assert from "node:assert/strict";
import test from "node:test";

import { getMenuViewForShortcut } from "../.test-build/viewShortcuts.js";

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

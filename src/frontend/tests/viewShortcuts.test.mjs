import assert from "node:assert/strict";
import test from "node:test";

import { canChangeDateWithShortcut, getInsertPositionForShortcut, getMenuViewForShortcut, isHideCompletedToggleShortcut, isOpenTaskUrlShortcut, primaryNavigationItems, shouldDelegateBacklogShortcut, shouldMoveReportToToday, shouldResetDateToToday } from "../.test-build/viewShortcuts.js";

test("メインメニューは所定順で表示し、ごみ箱は異体字セレクタでテキスト表示を指定する", () => {
  assert.deepEqual(
    primaryNavigationItems.map((item) => [item.view, item.icon]),
    [
      ["今日のタスク", "▦"],
      ["バックログ", "◫"],
      ["検索", "⌕"],
      ["レポート", "▥"],
      ["カレンダー", "▦"],
      ["ルーチンタスク", "↻"],
      ["タスクセット", "▤"],
      ["ごみ箱", "\u{1F5D1}\uFE0E"],
      ["アプリ設定", "⚙"],
    ],
  );
});

test("gに続くキーが対応するメニュー画面を返す", () => {
  assert.deepEqual([
    getMenuViewForShortcut("g", "t"),
    getMenuViewForShortcut("g", "f"),
    getMenuViewForShortcut("g", "r"),
    getMenuViewForShortcut("g", "c"),
    getMenuViewForShortcut("g", "u"),
    getMenuViewForShortcut("g", "s"),
    getMenuViewForShortcut("g", "b"),
    getMenuViewForShortcut("g", "d"),
    getMenuViewForShortcut("g", "a"),
  ], ["今日のタスク", "検索", "レポート", "カレンダー", "ルーチンタスク", "タスクセット", "バックログ", "ごみ箱", "アプリ設定"]);
});

test("未登録のキー列やg以外のキー列は画面遷移しない", () => {
  assert.equal(getMenuViewForShortcut("g", "x"), null);
  assert.equal(getMenuViewForShortcut("d", "t"), null);
});

test("バックログ画面のguはBacklogViewへ委譲する", () => {
  assert.equal(shouldDelegateBacklogShortcut("バックログ", "g", "u"), true);
  assert.equal(shouldDelegateBacklogShortcut("今日のタスク", "g", "u"), false);
  assert.equal(shouldDelegateBacklogShortcut("バックログ", "g", "t"), false);
  assert.equal(shouldDelegateBacklogShortcut("バックログ", "z", "u"), false);
});

test("zhは今日のタスク画面かつ過去日でない場合にフィルタリング切替えと判定する", () => {
  assert.equal(isHideCompletedToggleShortcut("z", "h", true, false), true);
});

test("zhでもタスク画面以外や過去日ではフィルタリング切替えと判定しない", () => {
  assert.equal(isHideCompletedToggleShortcut("z", "h", false, false), false);
  assert.equal(isHideCompletedToggleShortcut("z", "h", true, true), false);
});

test("zh以外のキー列はフィルタリング切替えと判定しない", () => {
  assert.equal(isHideCompletedToggleShortcut("g", "h", true, false), false);
  assert.equal(isHideCompletedToggleShortcut("z", "g", true, false), false);
  assert.equal(isHideCompletedToggleShortcut("d", "h", true, false), false);
});

test("gtで当日へ移動するのはタスク画面に滞在中のときのみ", () => {
  assert.equal(shouldResetDateToToday("今日のタスク", true), true);
});

test("他画面からgtで戻る場合や当日移動以外の遷移では日付を維持する", () => {
  assert.equal(shouldResetDateToToday("今日のタスク", false), false);
  assert.equal(shouldResetDateToToday("レポート", true), false);
  assert.equal(shouldResetDateToToday(null, true), false);
});

test("日付移動ショートカットはタスク一覧とレポートで有効", () => {
  assert.equal(canChangeDateWithShortcut("今日のタスク"), true);
  assert.equal(canChangeDateWithShortcut("レポート"), true);
  assert.equal(canChangeDateWithShortcut("カレンダー"), false);
  assert.equal(canChangeDateWithShortcut("バックログ"), false);
});

test("今日以外のレポートではgtで今日のレポートへ移動する", () => {
  assert.equal(shouldMoveReportToToday("レポート", "2026-12-01", "2026-12-07", "g", "t", false), true);
});

test("今日のレポートや他画面、Shift付きではgtを今日のレポート移動と判定しない", () => {
  assert.equal(shouldMoveReportToToday("レポート", "2026-12-07", "2026-12-07", "g", "t", false), false);
  assert.equal(shouldMoveReportToToday("今日のタスク", "2026-12-01", "2026-12-07", "g", "t", false), false);
  assert.equal(shouldMoveReportToToday("レポート", "2026-12-01", "2026-12-07", "g", "t", true), false);
  assert.equal(shouldMoveReportToToday("レポート", "2026-12-01", "2026-12-07", "z", "t", false), false);
  assert.equal(shouldMoveReportToToday("レポート", "2026-12-01", "2026-12-07", "g", "r", false), false);
});

test("URLを開くショートカットはShift+Uのみ有効とする", () => {
  assert.equal(isOpenTaskUrlShortcut("u", true), true);
  assert.equal(isOpenTaskUrlShortcut("U", true), true);
  assert.equal(isOpenTaskUrlShortcut("u", false), false);
  assert.equal(isOpenTaskUrlShortcut("U", false), false);
  assert.equal(isOpenTaskUrlShortcut("x", true), false);
});

test("oは現在行の下(after)、Shift+Oは現在行の上(before)に挿入する", () => {
  assert.equal(getInsertPositionForShortcut("o", false), "after");
  assert.equal(getInsertPositionForShortcut("o", true), "before");
});

test("o以外のキーはタスク挿入ショートカットと判定しない", () => {
  assert.equal(getInsertPositionForShortcut("x", false), null);
  assert.equal(getInsertPositionForShortcut("x", true), null);
  assert.equal(getInsertPositionForShortcut("r", true), null);
});

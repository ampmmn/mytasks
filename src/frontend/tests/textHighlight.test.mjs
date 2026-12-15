import assert from "node:assert/strict";
import test from "node:test";

import {
  getLiteralHighlightSegments,
  getLiteralMatchRanges,
  matchesLiteralQuery,
} from "../.test-build/textHighlight.js";

test("インクリメンタル絞り込みの範囲は大文字小文字を無視して全出現箇所を返す", () => {
  assert.deepEqual(getLiteralMatchRanges("SQLiteの設計メモ sqlite", "sqlite"), [
    { start: 0, end: 6 },
    { start: 12, end: 18 },
  ]);
});

test("インクリメンタル絞り込みの範囲は空白を含む入力全体を一つの文字列として扱う", () => {
  assert.deepEqual(getLiteralMatchRanges("foo bar foo", "foo bar"), [{ start: 0, end: 7 }]);
  assert.deepEqual(getLiteralHighlightSegments("foo bar foo", "foo bar"), [
    { text: "foo bar", highlighted: true },
    { text: " foo", highlighted: false },
  ]);
});

test("インクリメンタル絞り込みの範囲は正規表現の特殊文字を文字として扱う", () => {
  assert.deepEqual(getLiteralMatchRanges("a+b (x) a+b", "a+b"), [
    { start: 0, end: 3 },
    { start: 8, end: 11 },
  ]);
  assert.deepEqual(getLiteralMatchRanges("axb a.b", "a.b"), [{ start: 4, end: 7 }]);
});

test("インクリメンタル絞り込みの一致判定は部分一致と空入力を扱う", () => {
  assert.equal(matchesLiteralQuery("タスク プロジェクト tag", "プロジェクト"), true);
  assert.equal(matchesLiteralQuery("タスク プロジェクト tag", "TAG"), true);
  assert.equal(matchesLiteralQuery("タスク プロジェクト tag", "存在しない"), false);
  assert.equal(matchesLiteralQuery("タスク", ""), true);
  assert.equal(matchesLiteralQuery("foo　bar", "foo　bar"), true);
});

test("インクリメンタル絞り込みのセグメントは一致なしと空文字を扱う", () => {
  assert.deepEqual(getLiteralHighlightSegments("本文", ""), [{ text: "本文", highlighted: false }]);
  assert.deepEqual(getLiteralHighlightSegments("本文", "なし"), [{ text: "本文", highlighted: false }]);
  assert.deepEqual(getLiteralHighlightSegments("", "キーワード"), []);
});

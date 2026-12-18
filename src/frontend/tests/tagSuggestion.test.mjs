import assert from "node:assert/strict";
import test from "node:test";

import { applyTagSuggestion, getTagSuggestionMatch } from "../.test-build/tagSuggestion.js";

const complete = (value, caret, tagName, tags) => {
  const match = getTagSuggestionMatch(value, caret, tags);
  return applyTagSuggestion(value, match.tokenStart, match.tokenEnd, tagName);
};

test("編集中のタグに部分一致する既存タグを候補にする", () => {
  const match = getTagSuggestionMatch("集", 1, ["設計", "集中", "確認"]);
  assert.equal(match.query, "集");
  assert.deepEqual(match.suggestions, ["集中"]);
});

test("カンマ区切りの後ろのトークンだけを対象にする", () => {
  const match = getTagSuggestionMatch("設計, 確", 5, ["設計", "設計書", "確認", "確定"]);
  assert.equal(match.tokenStart, 3);
  assert.equal(match.tokenEnd, 5);
  assert.equal(match.query, "確");
  assert.deepEqual(match.suggestions, ["確認", "確定"]);
});

test("カーソル位置を含むトークンを対象にする", () => {
  const match = getTagSuggestionMatch("設計, 集中", 1, ["設計", "設計書", "集中"]);
  assert.equal(match.query, "設計");
  assert.deepEqual(match.suggestions, ["設計書"]);
});

test("英字は大文字小文字を無視して一致する", () => {
  const match = getTagSuggestionMatch("des", 3, ["Design", "desk"]);
  assert.deepEqual(match.suggestions, ["Design", "desk"]);
});

test("完全一致するタグは候補から除外する", () => {
  const match = getTagSuggestionMatch("DESIGN", 6, ["Design", "DesignReview"]);
  assert.deepEqual(match.suggestions, ["DesignReview"]);
});

test("前後の空白を無視し、重複候補を除く", () => {
  const match = getTagSuggestionMatch("設計,  集 ", 7, ["集中", " 集中 ", "集中計画", ""]);
  assert.equal(match.query, "集");
  assert.deepEqual(match.suggestions, ["集中", "集中計画"]);
});

test("空のトークンや一致なしでは候補を返さない", () => {
  assert.deepEqual(getTagSuggestionMatch("", 0, ["集中"]).suggestions, []);
  assert.deepEqual(getTagSuggestionMatch("設計, ", 4, ["集中"]).suggestions, []);
  assert.deepEqual(getTagSuggestionMatch("該当なし", 4, ["集中"]).suggestions, []);
});

test("候補選択時は現在のトークンだけを置換し、後続のトークンを保持する", () => {
  const result = complete("設計, 集, 確認", 5, "集中", ["集中"]);
  assert.equal(result.value, "設計, 集中, 確認");
  assert.equal(result.caret, 6);
});

test("先頭トークンの選択時は区切りの空白を保つ", () => {
  const result = complete("集, 確認", 1, "集中", ["集中"]);
  assert.equal(result.value, "集中, 確認");
  assert.equal(result.caret, 2);
});

test("トークンの後ろの空白を保つ", () => {
  const result = complete("集 , 確認", 1, "集中", ["集中"]);
  assert.equal(result.value, "集中 , 確認");
  assert.equal(result.caret, 2);
});

test("空のトークンからでも候補名を入力できる", () => {
  const result = complete("設計, ", 4, "集中", ["集中"]);
  assert.equal(result.value, "設計, 集中");
  assert.equal(result.caret, 6);
});

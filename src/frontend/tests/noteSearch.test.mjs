import assert from "node:assert/strict";
import test from "node:test";

import {
  emptyNoteSearchFilters,
  filterNoteSearchResults,
  getNotePreview,
  localKeywordMatches,
  matchesNoteSearchFilters,
  shouldBlurNoteSearchKeywordOnEscape,
  validateNoteSearchFilters,
} from "../.test-build/noteSearch.js";

const task = {
  id: 1,
  name: "設計タスク",
  note: "会議の議事録をまとめる",
  projectId: 2,
  tags: ["設計", "会議"],
  estimate: 60,
};

test("検索欄はIME変換中でないEscapeでフォーカスを外す", () => {
  assert.equal(shouldBlurNoteSearchKeywordOnEscape("Escape", false), true);
  assert.equal(shouldBlurNoteSearchKeywordOnEscape("Escape", true), false);
  assert.equal(shouldBlurNoteSearchKeywordOnEscape("Enter", false), false);
});

test("キーワード必須と期間の前後関係を検証する", () => {
  assert.equal(validateNoteSearchFilters(emptyNoteSearchFilters), "キーワードを入力してください。");
  assert.equal(validateNoteSearchFilters({ ...emptyNoteSearchFilters, keyword: "会議", fromDate: "2026-12-10", toDate: "2026-12-01" }), "期間の開始日は終了日以前にしてください。");
  assert.equal(validateNoteSearchFilters({ ...emptyNoteSearchFilters, keyword: "会議" }), null);
});

test("メモの冒頭3行を空行を除いて表示する", () => {
  assert.equal(getNotePreview("1行目\r\n\r\n2行目  \n3行目\n4行目"), "1行目\n2行目\n3行目");
  assert.equal(getNotePreview(""), "");
  assert.equal(getNotePreview("あいうえお", 3, 3), "あいう…");
});

test("ローカル検索は空白区切りの複数語をANDで大文字小文字を無視して検索する", () => {
  assert.equal(localKeywordMatches("SQLiteの設計メモ", "sqlite 設計"), true);
  assert.equal(localKeywordMatches("SQLiteの設計メモ", "sqlite　見積"), false);
  assert.equal(localKeywordMatches("会議のメモ", "会議 メモ"), true);
});

test("期間・プロジェクト・タグで検索結果を絞り込む", () => {
  const filters = { ...emptyNoteSearchFilters, keyword: "会議", fromDate: "2026-12-01", toDate: "2026-12-31" };
  const candidate = { task, assignedDate: "2026-12-06", actualMilliseconds: 0, rank: 0 };
  assert.equal(matchesNoteSearchFilters(candidate, filters), true);
  assert.equal(matchesNoteSearchFilters({ ...candidate, assignedDate: "2026-11-30" }, filters), false);
  assert.equal(matchesNoteSearchFilters({ ...candidate, assignedDate: null }, filters), false);
  assert.equal(matchesNoteSearchFilters(candidate, { ...filters, projectId: 3 }), false);
  assert.equal(matchesNoteSearchFilters(candidate, { ...filters, projectId: 2 }), true);
  assert.equal(matchesNoteSearchFilters(candidate, { ...filters, tag: "会議" }), true);
  assert.equal(matchesNoteSearchFilters(candidate, { ...filters, tag: "見積" }), false);
});

test("見積予実は実績が見積を超えた場合だけ超過として扱う", () => {
  const filters = { ...emptyNoteSearchFilters, keyword: "会議", estimate: "over" };
  const candidate = { task, assignedDate: "2026-12-06", actualMilliseconds: 60 * 60_000, rank: 0 };
  assert.equal(matchesNoteSearchFilters(candidate, filters), false);
  assert.equal(matchesNoteSearchFilters({ ...candidate, actualMilliseconds: 60 * 60_000 + 1 }, filters), true);
  assert.equal(matchesNoteSearchFilters(candidate, { ...filters, estimate: "under" }), true);
  assert.equal(matchesNoteSearchFilters({ ...candidate, actualMilliseconds: 60 * 60_000 + 1 }, { ...filters, estimate: "under" }), false);
});

test("検索結果は順序を維持したまま条件で絞り込む", () => {
  const filters = { ...emptyNoteSearchFilters, keyword: "メモ", projectId: 2 };
  const results = filterNoteSearchResults([
    { task, assignedDate: "2026-12-06", actualMilliseconds: 0, rank: 0 },
    { task: { ...task, id: 2, projectId: 3 }, assignedDate: "2026-12-06", actualMilliseconds: 0, rank: 1 },
  ], filters);
  assert.deepEqual(results.map((result) => result.task.id), [1]);
});

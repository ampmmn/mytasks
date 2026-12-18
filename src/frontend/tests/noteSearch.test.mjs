import assert from "node:assert/strict";
import test from "node:test";

import {
  addNoteSearchDays,
  emptyNoteSearchFilters,
  filterNoteSearchResults,
  getNoteHighlightRanges,
  getNoteHighlightSegments,
  getNotePreview,
  getNoteSearchDateBounds,
  getNoteSearchPreview,
  getNoteSearchTimelineDateAtPosition,
  getNoteSearchTimelineDateMarkers,
  getNoteSearchTimelineMarkerPosition,
  getNoteSearchTimelinePosition,
  getNoteSearchTimelineRangeAtPositions,
  getTaskSearchPreview,
  localKeywordMatches,
  localTaskKeywordMatches,
  matchesNoteSearchFilters,
  matchesNoteSearchTimeline,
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

test("キーワード必須を検証する", () => {
  assert.equal(validateNoteSearchFilters(emptyNoteSearchFilters), "キーワードを入力してください。");
  assert.equal(validateNoteSearchFilters({ ...emptyNoteSearchFilters, keyword: "   " }), "キーワードを入力してください。");
  assert.equal(validateNoteSearchFilters({ ...emptyNoteSearchFilters, keyword: "会議" }), null);
});

test("メモの冒頭3行を空行を除いて表示する", () => {
  assert.equal(getNotePreview("1行目\r\n\r\n2行目  \n3行目\n4行目"), "1行目\n2行目\n3行目");
  assert.equal(getNotePreview(""), "");
  assert.equal(getNotePreview("あいうえお", 3, 3), "あいう…");
});

test("ハイライト範囲は大文字小文字を無視して全出現箇所を返す", () => {
  assert.deepEqual(getNoteHighlightRanges("abc ABC abcd", "abc"), [
    { start: 0, end: 3 },
    { start: 4, end: 7 },
    { start: 8, end: 11 },
  ]);
  assert.deepEqual(getNoteHighlightRanges("SQLiteの設計メモ", "sqlite　設計"), [
    { start: 0, end: 6 },
    { start: 7, end: 9 },
  ]);
});

test("ハイライト範囲は重なり・隣接する語を結合し、正規表現の特殊文字を文字として扱う", () => {
  assert.deepEqual(getNoteHighlightRanges("abcd", "ab bc cd"), [{ start: 0, end: 4 }]);
  assert.deepEqual(getNoteHighlightRanges("abcd", "ab cd"), [{ start: 0, end: 4 }]);
  assert.deepEqual(getNoteHighlightRanges("a+b (x)", "a+b (x)"), [
    { start: 0, end: 3 },
    { start: 4, end: 7 },
  ]);
  assert.deepEqual(getNoteHighlightRanges("a+b", "a.+b"), []);
});

test("ハイライト範囲は絵文字の途中を分割しない", () => {
  assert.deepEqual(getNoteHighlightRanges("😀設計😀メモ", "メモ"), [{ start: 6, end: 8 }]);
  assert.deepEqual(getNoteHighlightRanges("😀ヒット😀", "ヒット"), [{ start: 2, end: 5 }]);
});

test("ハイライトセグメントは一致部分と通常テキストに分割する", () => {
  assert.deepEqual(getNoteHighlightSegments("会議のメモ会議", "会議"), [
    { text: "会議", highlighted: true },
    { text: "のメモ", highlighted: false },
    { text: "会議", highlighted: true },
  ]);
  assert.deepEqual(getNoteHighlightSegments("本文", ""), [{ text: "本文", highlighted: false }]);
  assert.deepEqual(getNoteHighlightSegments("", "キーワード"), []);
});

test("検索結果の抜粋は一致箇所が冒頭にあれば冒頭3行を表示する", () => {
  assert.equal(
    getNoteSearchPreview("会議のメモ\n2行目\n3行目\n4行目", "メモ"),
    "会議のメモ\n2行目\n3行目",
  );
});

test("検索結果の抜粋は一致箇所が後半にあれば一致行を中心に切り出す", () => {
  const lines = ["1行目", "2行目", "3行目", "4行目 ヒット", "5行目", "6行目", "7行目"];
  assert.equal(
    getNoteSearchPreview(lines.join("\n"), "ヒット"),
    "…\n3行目\n4行目 ヒット\n5行目\n…",
  );
});

test("検索結果の抜粋は長い行でも一致箇所を含めて文字数を制限する", () => {
  const preview = getNoteSearchPreview(`${"あ".repeat(20)}ヒット${"い".repeat(20)}`, "ヒット", 1, 10);
  assert.equal(preview, "…あああヒットいいいい…");
  assert.equal(Array.from(preview).length, 12);

  const longPreview = getNoteSearchPreview(`${"あ".repeat(320)}ヒット`, "ヒット");
  assert.match(longPreview, /^…/);
  assert.match(longPreview, /ヒット$/);
  assert.equal(Array.from(longPreview).length, 301);
});

test("検索結果の抜粋はリテラル一致しない場合に冒頭の抜粋を返す", () => {
  assert.equal(
    getNoteSearchPreview("設計、メモ\n2行目", "設計メモ"),
    "設計、メモ\n2行目",
  );
  assert.equal(getNoteSearchPreview("", "メモ"), "");
});

test("ローカル検索は空白区切りの複数語をANDで大文字小文字を無視して検索する", () => {
  assert.equal(localKeywordMatches("SQLiteの設計メモ", "sqlite 設計"), true);
  assert.equal(localKeywordMatches("SQLiteの設計メモ", "sqlite　見積"), false);
  assert.equal(localKeywordMatches("会議のメモ", "会議 メモ"), true);
});

test("ローカル検索はASCII英数字の部分一致を大文字小文字を無視して検索する", () => {
  assert.equal(localKeywordMatches("HogeHogeKit2", "HogeHogeKit"), true);
  assert.equal(localKeywordMatches("HogeHogeKit2", "Kit2"), true);
  assert.equal(localKeywordMatches("HogeHogeKit2", "hOgEhOgEkIt"), true);
  assert.equal(localKeywordMatches("HogeHogeKit2", "Kit"), true);
});

test("ローカル検索はタスク名・メモ・コメントを横断して複数語ANDで検索する", () => {
  const taskWithComments = {
    ...task,
    comments: [{ text: "追加のコメント" }, { text: "Second Comment" }],
  };
  assert.equal(localTaskKeywordMatches(taskWithComments, "設計タスク"), true);
  assert.equal(localTaskKeywordMatches(taskWithComments, "追加"), true);
  assert.equal(localTaskKeywordMatches(taskWithComments, "second"), true);
  assert.equal(localTaskKeywordMatches(taskWithComments, "設計タスク second"), true);
  assert.equal(localTaskKeywordMatches(taskWithComments, "会議 コメント"), true);
  assert.equal(localTaskKeywordMatches(taskWithComments, "設計タスク 存在しない"), false);
});

test("検索結果の抜粋はメモに一致がなくコメントに一致があればコメントを表示する", () => {
  const taskWithComments = {
    ...task,
    comments: [{ text: "コメントの一致箇所" }, { text: "別のコメント" }],
  };
  assert.deepEqual(getTaskSearchPreview(taskWithComments, "一致箇所"), {
    text: "コメントの一致箇所",
    source: "comment",
  });
  assert.deepEqual(getTaskSearchPreview(taskWithComments, "会議"), {
    text: "会議の議事録をまとめる",
    source: "note",
  });
  assert.deepEqual(getTaskSearchPreview({ ...task, note: "", comments: taskWithComments.comments }, "設計"), {
    text: "コメントの一致箇所",
    source: "comment",
  });
  assert.deepEqual(getTaskSearchPreview({ ...task, note: "", comments: [] }, "設計"), {
    text: "",
    source: "none",
  });
});

test("プロジェクト・タグで検索結果を絞り込む", () => {
  const filters = { ...emptyNoteSearchFilters, keyword: "会議" };
  const candidate = { task, assignedDate: "2026-12-06", actualMilliseconds: 0, rank: 0 };
  assert.equal(matchesNoteSearchFilters(candidate, filters), true);
  assert.equal(matchesNoteSearchFilters(candidate, { ...filters, projectId: 3 }), false);
  assert.equal(matchesNoteSearchFilters(candidate, { ...filters, projectId: 2 }), true);
  assert.equal(matchesNoteSearchFilters(candidate, { ...filters, tag: "会議" }), true);
  assert.equal(matchesNoteSearchFilters(candidate, { ...filters, tag: "見積" }), false);
});

test("検索結果に含まれる割当日の最小日と最大日を求める", () => {
  const results = [
    { task, assignedDate: null, actualMilliseconds: 0, rank: 0 },
    { task, assignedDate: "2026-12-06", actualMilliseconds: 0, rank: 1 },
    { task, assignedDate: "2026-11-30", actualMilliseconds: 0, rank: 2 },
    { task, assignedDate: "2026-13-01", actualMilliseconds: 0, rank: 3 },
    { task, assignedDate: "2026-12-31", actualMilliseconds: 0, rank: 4 },
  ];
  assert.deepEqual(getNoteSearchDateBounds(results), { fromDate: "2026-11-30", toDate: "2026-12-31" });
  assert.equal(getNoteSearchDateBounds([{ task, assignedDate: null, actualMilliseconds: 0, rank: 0 }]), null);
});

test("タイムラインマーカーは日付とプロジェクトごとにタスク数を集計する", () => {
  const results = [
    { task: { ...task, id: 1, projectId: 2 }, assignedDate: "2026-12-06", actualMilliseconds: 0, rank: 0 },
    { task: { ...task, id: 2, projectId: 2 }, assignedDate: "2026-12-06", actualMilliseconds: 0, rank: 1 },
    { task: { ...task, id: 3, projectId: 1 }, assignedDate: "2026-12-06", actualMilliseconds: 0, rank: 2 },
    { task: { ...task, id: 4, projectId: 1 }, assignedDate: "2026-12-01", actualMilliseconds: 0, rank: 3 },
    { task: { ...task, id: 5, projectId: 3 }, assignedDate: null, actualMilliseconds: 0, rank: 4 },
    { task: { ...task, id: 6, projectId: 3 }, assignedDate: "2026-13-01", actualMilliseconds: 0, rank: 5 },
  ];
  assert.deepEqual(getNoteSearchTimelineDateMarkers(results), [
    { date: "2026-12-01", projects: [{ projectId: 1, taskCount: 1 }] },
    {
      date: "2026-12-06",
      projects: [
        { projectId: 1, taskCount: 1 },
        { projectId: 2, taskCount: 2 },
      ],
    },
  ]);
  assert.deepEqual(getNoteSearchTimelineDateMarkers([]), []);
});

test("タイムラインの位置と日付を相互変換する", () => {
  const bounds = { fromDate: "2026-03-08", toDate: "2026-03-10" };
  assert.equal(getNoteSearchTimelinePosition("2026-03-08", bounds), 0);
  assert.equal(getNoteSearchTimelinePosition("2026-03-09", bounds), 0.5);
  assert.equal(getNoteSearchTimelinePosition("2026-03-10", bounds), 1);
  assert.equal(getNoteSearchTimelineDateAtPosition(0, bounds), "2026-03-08");
  assert.equal(getNoteSearchTimelineDateAtPosition(0.2, bounds), "2026-03-08");
  assert.equal(getNoteSearchTimelineDateAtPosition(0.5, bounds), "2026-03-09");
  assert.equal(getNoteSearchTimelineDateAtPosition(0.75, bounds), "2026-03-10");
  assert.equal(getNoteSearchTimelineDateAtPosition(1, bounds), "2026-03-10");
  assert.equal(getNoteSearchTimelineDateAtPosition(-1, bounds), "2026-03-08");
  assert.equal(getNoteSearchTimelineDateAtPosition(2, bounds), "2026-03-10");
  assert.equal(getNoteSearchTimelinePosition("2026-03-09", { fromDate: "2026-03-09", toDate: "2026-03-09" }), 0);
  assert.equal(getNoteSearchTimelineDateAtPosition(0.5, { fromDate: "2026-03-09", toDate: "2026-03-09" }), "2026-03-09");
});

test("連続位置の開始・終了から日付範囲を求める", () => {
  const bounds = { fromDate: "2026-03-08", toDate: "2026-03-10" };
  assert.deepEqual(getNoteSearchTimelineRangeAtPositions(0.1, 0.2, bounds), {
    fromDate: "2026-03-08",
    toDate: "2026-03-08",
  });
  assert.deepEqual(getNoteSearchTimelineRangeAtPositions(0.75, 0.25, bounds), {
    fromDate: "2026-03-09",
    toDate: "2026-03-10",
  });
  assert.deepEqual(getNoteSearchTimelineRangeAtPositions(-1, 2, bounds), {
    fromDate: "2026-03-08",
    toDate: "2026-03-10",
  });
});

test("タイムラインマーカーの位置は範囲外もクランプせず返す", () => {
  const bounds = { fromDate: "2026-03-08", toDate: "2026-03-10" };
  assert.equal(getNoteSearchTimelineMarkerPosition("2026-03-08", bounds), 0);
  assert.equal(getNoteSearchTimelineMarkerPosition("2026-03-09", bounds), 0.5);
  assert.equal(getNoteSearchTimelineMarkerPosition("2026-03-10", bounds), 1);
  assert.equal(getNoteSearchTimelineMarkerPosition("2026-03-07", bounds), -0.5);
  assert.equal(getNoteSearchTimelineMarkerPosition("2026-03-11", bounds), 1.5);
  assert.equal(getNoteSearchTimelineMarkerPosition("2026-13-01", bounds), null);
  const singleBounds = { fromDate: "2026-03-09", toDate: "2026-03-09" };
  assert.equal(getNoteSearchTimelineMarkerPosition("2026-03-09", singleBounds), 0.5);
  assert.equal(getNoteSearchTimelineMarkerPosition("2026-03-08", singleBounds), -1);
  assert.equal(getNoteSearchTimelineMarkerPosition("2026-03-10", singleBounds), 2);
});

test("日付キーを日数加減算する", () => {
  assert.equal(addNoteSearchDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addNoteSearchDays("2026-03-01", -1), "2026-02-28");
  assert.equal(addNoteSearchDays("2026-02-28", 1), "2026-03-01");
  assert.equal(addNoteSearchDays("2026-12-06", 0), "2026-12-06");
});

test("タイムラインの選択期間で検索結果を絞り込む", () => {
  const range = { fromDate: "2026-12-01", toDate: "2026-12-31" };
  const candidate = { task, assignedDate: "2026-12-06", actualMilliseconds: 0, rank: 0 };
  assert.equal(matchesNoteSearchTimeline(candidate, null), true);
  assert.equal(matchesNoteSearchTimeline({ ...candidate, assignedDate: null }, null), true);
  assert.equal(matchesNoteSearchTimeline(candidate, range), true);
  assert.equal(matchesNoteSearchTimeline({ ...candidate, assignedDate: "2026-12-01" }, range), true);
  assert.equal(matchesNoteSearchTimeline({ ...candidate, assignedDate: "2026-12-31" }, range), true);
  assert.equal(matchesNoteSearchTimeline({ ...candidate, assignedDate: "2026-11-30" }, range), false);
  assert.equal(matchesNoteSearchTimeline({ ...candidate, assignedDate: "2027-01-01" }, range), false);
  assert.equal(matchesNoteSearchTimeline({ ...candidate, assignedDate: null }, range), false);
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

test("検索結果はタイムラインの選択期間でも順序を維持したまま絞り込む", () => {
  const results = filterNoteSearchResults(
    [
      { task, assignedDate: "2026-12-06", actualMilliseconds: 0, rank: 0 },
      { task: { ...task, id: 2 }, assignedDate: null, actualMilliseconds: 0, rank: 1 },
      { task: { ...task, id: 3 }, assignedDate: "2026-12-20", actualMilliseconds: 0, rank: 2 },
      { task: { ...task, id: 4 }, assignedDate: "2026-11-30", actualMilliseconds: 0, rank: 3 },
    ],
    { ...emptyNoteSearchFilters, keyword: "メモ" },
    { fromDate: "2026-12-01", toDate: "2026-12-31" },
  );
  assert.deepEqual(results.map((result) => result.task.id), [1, 3]);
});

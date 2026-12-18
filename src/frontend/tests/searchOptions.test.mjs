import assert from "node:assert/strict";
import test from "node:test";

import { emptyNoteSearchFilters } from "../.test-build/noteSearch.js";
import {
  getActiveNoteSearchOptionCount,
  getSearchOptionsMenuKeyAction,
} from "../.test-build/searchOptions.js";

test("選択中のオプション条件数を数える", () => {
  assert.equal(getActiveNoteSearchOptionCount(emptyNoteSearchFilters), 0);
  assert.equal(getActiveNoteSearchOptionCount({ ...emptyNoteSearchFilters, projectId: 3 }), 1);
  assert.equal(getActiveNoteSearchOptionCount({ ...emptyNoteSearchFilters, tag: "重要" }), 1);
  assert.equal(getActiveNoteSearchOptionCount({ ...emptyNoteSearchFilters, estimate: "over" }), 1);
  assert.equal(getActiveNoteSearchOptionCount({
    ...emptyNoteSearchFilters,
    projectId: 3,
    tag: "重要",
    estimate: "under",
  }), 3);
  assert.equal(getActiveNoteSearchOptionCount({ ...emptyNoteSearchFilters, estimate: "any" }), 0);
});

test("オプションメニューのキー操作を判定する", () => {
  assert.deepEqual(getSearchOptionsMenuKeyAction("Escape", "categories"), { type: "close" });
  assert.deepEqual(getSearchOptionsMenuKeyAction("Escape", "options"), { type: "back" });
  assert.deepEqual(getSearchOptionsMenuKeyAction("ArrowLeft", "options"), { type: "back" });
  assert.deepEqual(getSearchOptionsMenuKeyAction("ArrowLeft", "categories"), null);
  assert.deepEqual(getSearchOptionsMenuKeyAction("Backspace", "options"), { type: "back" });
  assert.deepEqual(getSearchOptionsMenuKeyAction("ArrowRight", "categories"), { type: "enter-category" });
  assert.deepEqual(getSearchOptionsMenuKeyAction("ArrowRight", "options"), null);
  assert.deepEqual(getSearchOptionsMenuKeyAction("ArrowDown", "categories"), { type: "move", delta: 1 });
  assert.deepEqual(getSearchOptionsMenuKeyAction("ArrowUp", "options"), { type: "move", delta: -1 });
  assert.deepEqual(getSearchOptionsMenuKeyAction("Home", "categories"), { type: "first" });
  assert.deepEqual(getSearchOptionsMenuKeyAction("End", "options"), { type: "last" });
  assert.equal(getSearchOptionsMenuKeyAction("a", "categories"), null);
});

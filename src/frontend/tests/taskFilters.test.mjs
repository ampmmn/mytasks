import assert from "node:assert/strict";
import test from "node:test";

import { shouldHideCompletedTasks } from "../.test-build/taskFilters.js";

test("過去日は設定にかかわらず完了・延期分を表示する", () => {
  assert.equal(shouldHideCompletedTasks(true, "2026-07-17", "2026-07-18"), false);
  assert.equal(shouldHideCompletedTasks(false, "2026-07-17", "2026-07-18"), false);
});

test("今日に戻ると保持していたフィルター設定を反映する", () => {
  assert.equal(shouldHideCompletedTasks(true, "2026-07-18", "2026-07-18"), true);
  assert.equal(shouldHideCompletedTasks(false, "2026-07-18", "2026-07-18"), false);
});

test("将来日は既存のフィルター設定を反映する", () => {
  assert.equal(shouldHideCompletedTasks(true, "2026-07-19", "2026-07-18"), true);
  assert.equal(shouldHideCompletedTasks(false, "2026-07-19", "2026-07-18"), false);
});

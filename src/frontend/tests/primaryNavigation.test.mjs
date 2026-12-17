import assert from "node:assert/strict";
import test from "node:test";

import { getPrimaryNavigationCounts } from "../.test-build/primaryNavigation.js";

test("メインメニューは今日のタスク・バックログ・ごみ箱の件数だけを表示する", () => {
  const counts = getPrimaryNavigationCounts({ todayTasks: 3, backlog: 2, trash: 1 });

  assert.deepEqual(counts, {
    "今日のタスク": 3,
    "バックログ": 2,
    "ごみ箱": 1,
  });
});

test("ルーチンタスクとタスクセットの件数は表示しない", () => {
  const counts = getPrimaryNavigationCounts({ todayTasks: 3, backlog: 2, trash: 1 });

  assert.equal(counts["ルーチンタスク"], undefined);
  assert.equal(counts["タスクセット"], undefined);
});

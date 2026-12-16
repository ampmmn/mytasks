import assert from "node:assert/strict";
import test from "node:test";

import {
  getDeletedTasksForTrash,
  getRestoreBucketId,
  getTrashViewAction,
  isWithinTrashRetention,
  restoreDeletedTask,
  TRASH_RETENTION_DAYS,
} from "../.test-build/trash.js";

const now = new Date("2026-12-16T00:00:00.000Z");

const task = (id, overrides = {}) => ({
  id,
  name: `task-${id}`,
  isDeleted: true,
  deletedAt: "2026-12-01T00:00:00.000Z",
  deletedFrom: "daily",
  ...overrides,
});

test("保管期間は30日とする", () => {
  assert.equal(TRASH_RETENTION_DAYS, 30);
});

test("削除から30日以内のタスクを削除日時の新しい順に返す", () => {
  const tasks = {
    1: task(1, { deletedAt: "2026-12-01T00:00:00.000Z" }),
    2: task(2, { deletedAt: "2026-12-10T00:00:00.000Z" }),
    3: task(3, { isDeleted: false }),
  };
  const result = getDeletedTasksForTrash(tasks, now);
  assert.deepEqual(result.map((item) => item.id), [2, 1]);
});

test("保管期間の境界日時は表示対象に含め、1ミリ秒超過は除外する", () => {
  assert.equal(isWithinTrashRetention("2026-11-16T00:00:00.000Z", now), true);
  assert.equal(isWithinTrashRetention("2026-11-15T23:59:59.999Z", now), false);
});

test("削除日時が未設定・不正・未来のタスクは表示対象外とする", () => {
  const tasks = {
    1: task(1, { deletedAt: undefined }),
    2: task(2, { deletedAt: "invalid" }),
    3: task(3, { deletedAt: "2026-12-17T00:00:00.000Z" }),
    4: task(4, { deletedAt: "2026-12-01T00:00:00.000Z" }),
  };
  const result = getDeletedTasksForTrash(tasks, now);
  assert.deepEqual(result.map((item) => item.id), [4]);
});

test("保管期間を変更して判定できる", () => {
  assert.equal(isWithinTrashRetention("2026-12-14T00:00:00.000Z", now, 1), false);
  assert.equal(isWithinTrashRetention("2026-12-15T00:00:00.000Z", now, 1), true);
});

test("復元時は削除関連の項目だけを初期化する", () => {
  const restored = restoreDeletedTask(task(10, { deletedBacklogBucketId: 3 }));
  assert.equal(restored.isDeleted, false);
  assert.equal(restored.deletedAt, undefined);
  assert.equal(restored.deletedFrom, undefined);
  assert.equal(restored.deletedBacklogBucketId, undefined);
  assert.equal(restored.name, "task-10");
  assert.equal(restored.id, 10);
});

const bucket = (id, name, taskIds = [], isDefault = false, isDeleted = false) => ({
  id,
  name,
  taskIds,
  isDefault,
  isDeleted,
});

test("バックログから削除したタスクは元のバケットへ戻す", () => {
  const buckets = [bucket(1, "Inbox", [], true), bucket(2, "Later", [])];
  const target = getRestoreBucketId(buckets, task(10, { deletedFrom: "backlog", deletedBacklogBucketId: 2 }));
  assert.equal(target, 2);
});

test("元のバケットが削除済みの場合は既定バケットへ戻す", () => {
  const buckets = [bucket(1, "Inbox", [], true), bucket(2, "Later", [], false, true)];
  const target = getRestoreBucketId(buckets, task(10, { deletedFrom: "backlog", deletedBacklogBucketId: 2 }));
  assert.equal(target, 1);
});

test("日付タスクの復元ではバケットを返さない", () => {
  const buckets = [bucket(1, "Inbox", [], true)];
  assert.equal(getRestoreBucketId(buckets, task(10)), null);
});

test("ごみ箱画面ではeキーでタスク情報を開く操作を返す", () => {
  assert.deepEqual(getTrashViewAction("e", false), { type: "open-task" });
  assert.deepEqual(getTrashViewAction("E", false), { type: "open-task" });
});

test("ごみ箱画面ではShift付きやe以外のキーでタスク情報を開かない", () => {
  assert.equal(getTrashViewAction("e", true), null);
  assert.equal(getTrashViewAction("E", true), null);
  assert.equal(getTrashViewAction("j", false), null);
  assert.equal(getTrashViewAction("d", false), null);
});

import assert from "node:assert/strict";
import test from "node:test";

import {
  addBacklogBucket,
  deleteBacklogBucket,
  ensureBacklogBuckets,
  getAdjacentBacklogBucketIndex,
  getDefaultBacklogBucket,
  getHorizontalBacklogBucketIndex,
  getTaskIdsInBacklogBuckets,
  getVerticalBacklogBucketIndex,
  isBacklogBucketNameTaken,
  moveBacklogBucket,
  moveTaskToBacklogBucket,
  moveTaskToBacklogBucketAt,
  removeBacklogMoveNoticesForTask,
  renameBacklogBucket,
} from "../.test-build/backlog.js";

const bucket = (id, name, taskIds = [], isDefault = false, isDeleted = false) => ({ id, name, taskIds, isDefault, isDeleted });

test("有効なバケット内のタスクIDを重複なく集める", () => {
  const buckets = [
    bucket(1, "Inbox", [10, 11], true),
    bucket(2, "Later", [11, 12]),
    bucket(9, "Old", [13], false, true),
  ];

  assert.deepEqual([...getTaskIdsInBacklogBuckets(buckets)].sort((left, right) => left - right), [10, 11, 12]);
});

test("バケットが空の場合はInboxを作成する", () => {
  const buckets = ensureBacklogBuckets([]);
  assert.equal(buckets.length, 1);
  assert.equal(buckets[0].name, "Inbox");
  assert.equal(buckets[0].isDefault, true);
  assert.deepEqual(buckets[0].taskIds, []);
});

test("既存のInboxを既定バケットとして維持する", () => {
  const buckets = ensureBacklogBuckets([bucket(5, "Inbox", [10]), bucket(6, "Other", [11])]);
  assert.equal(getDefaultBacklogBucket(buckets)?.id, 5);
  assert.equal(buckets.filter((item) => item.isDefault).length, 1);
});

test("列数に応じて上下のバケット位置を返す", () => {
  assert.equal(getVerticalBacklogBucketIndex(6, 0, 1, 1), 1);
  assert.equal(getVerticalBacklogBucketIndex(6, 0, 1, 2), 2);
  assert.equal(getVerticalBacklogBucketIndex(6, 1, 1, 3), 4);
  assert.equal(getVerticalBacklogBucketIndex(6, 0, -1, 2), null);
  assert.equal(getVerticalBacklogBucketIndex(5, 3, 1, 3), null);
});

test("左右移動は同じ行の範囲内に限定する", () => {
  assert.equal(getHorizontalBacklogBucketIndex(6, 0, 1, 3), 1);
  assert.equal(getHorizontalBacklogBucketIndex(6, 2, 1, 3), null);
  assert.equal(getHorizontalBacklogBucketIndex(6, 3, -1, 3), null);
  assert.equal(getHorizontalBacklogBucketIndex(6, 4, -1, 3), 3);
});

test("詳細画面の前後バケットは配列順で判定する", () => {
  assert.equal(getAdjacentBacklogBucketIndex(3, 1, 1), 2);
  assert.equal(getAdjacentBacklogBucketIndex(3, 0, -1), null);
});

test("バケットを上下に入れ替えられる", () => {
  const buckets = [bucket(1, "Inbox", [], true), bucket(2, "Later"), bucket(3, "Someday")];
  assert.deepEqual(moveBacklogBucket(buckets, 2, -1).map((item) => item.id), [2, 1, 3]);
  assert.deepEqual(moveBacklogBucket(buckets, 2, 1).map((item) => item.id), [1, 3, 2]);
});

test("削除済みバケットを飛ばして並べ替える", () => {
  const buckets = [bucket(1, "Inbox", [], true), bucket(9, "Old", [], false, true), bucket(2, "Later"), bucket(3, "Someday")];
  const moved = moveBacklogBucket(buckets, 3, -1);
  assert.deepEqual(moved.map((item) => item.id), [1, 9, 3, 2]);
});

test("端や存在しないバケットの並べ替えは変更しない", () => {
  const buckets = [bucket(1, "Inbox", [], true), bucket(2, "Later")];
  assert.equal(moveBacklogBucket(buckets, 1, -1), buckets);
  assert.equal(moveBacklogBucket(buckets, 2, 1), buckets);
  assert.equal(moveBacklogBucket(buckets, 99, 1), buckets);
});

test("バケット間でタスクを移動し、所属は一つだけになる", () => {
  const buckets = [bucket(1, "Inbox", [10, 11], true), bucket(2, "Later", [12])];
  const moved = moveTaskToBacklogBucket(buckets, 10, 2, "start");
  assert.deepEqual(moved[0].taskIds, [11]);
  assert.deepEqual(moved[1].taskIds, [10, 12]);
});

test("指定タスクの前後にタスクを挿入できる", () => {
  const buckets = [bucket(1, "Inbox", [10, 11, 12], true)];
  assert.deepEqual(moveTaskToBacklogBucketAt(buckets, 12, 1, 10, "before")[0].taskIds, [12, 10, 11]);
  assert.deepEqual(moveTaskToBacklogBucketAt(buckets, 10, 1, 12, "after")[0].taskIds, [11, 12, 10]);
});

test("バケット削除時はタスクをInboxへ移動し、論理削除する", () => {
  const buckets = [bucket(1, "Inbox", [10], true), bucket(2, "Later", [11, 12])];
  const deleted = deleteBacklogBucket(buckets, 2);
  assert.deepEqual(deleted[0].taskIds, [10, 11, 12]);
  assert.equal(deleted[1].isDeleted, true);
  assert.deepEqual(deleted[1].taskIds, []);
});

test("既定バケットは削除できない", () => {
  const buckets = [bucket(1, "Inbox", [10], true), bucket(2, "Later", [11])];
  assert.deepEqual(deleteBacklogBucket(buckets, 1), buckets);
});

test("バケット名の重複を大文字小文字を無視して判定する", () => {
  const buckets = [bucket(1, "Inbox", [], true), bucket(2, "Later", [])];
  assert.equal(isBacklogBucketNameTaken(buckets, "inbox"), true);
  assert.equal(isBacklogBucketNameTaken(buckets, "Later", 2), false);
  assert.equal(isBacklogBucketNameTaken(buckets, "New"), false);
});

test("バケット追加とリネームができる", () => {
  const buckets = addBacklogBucket([bucket(1, "Inbox", [], true)], "Later");
  assert.equal(buckets[1].id, 2);
  assert.equal(buckets[1].name, "Later");
  assert.equal(renameBacklogBucket(buckets, 2, "Archive")[1].name, "Archive");
});

test("同日復帰時は該当日の移動通知だけを削除する", () => {
  const moves = [
    { id: 1, taskId: 10, fromDate: "2026-12-12", bucketId: 1, movedAt: "2026-12-12T10:00:00.000Z" },
    { id: 2, taskId: 10, fromDate: "2026-12-11", bucketId: 1, movedAt: "2026-12-11T10:00:00.000Z" },
  ];
  const remaining = removeBacklogMoveNoticesForTask(moves, 10, "2026-12-12");
  assert.deepEqual(remaining.map((move) => move.id), [2]);
});

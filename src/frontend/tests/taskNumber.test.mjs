import assert from "node:assert/strict";
import test from "node:test";

import { allocateTaskNumbers, normalizeTaskNumbers } from "../.test-build/taskNumber.js";

test("空の状態では1から採番する", () => {
  const normalized = normalizeTaskNumbers({}, undefined);
  assert.deepEqual(normalized.taskEntities, {});
  assert.equal(normalized.taskNumberSequence, 1);
});

test("番号のない既存タスクへ1から順に割り当てる", () => {
  const normalized = normalizeTaskNumbers({
    30: { id: 30, name: "c" },
    10: { id: 10, name: "a" },
    20: { id: 20, name: "b" },
  });
  assert.equal(normalized.taskEntities[10].taskNumber, 1);
  assert.equal(normalized.taskEntities[20].taskNumber, 2);
  assert.equal(normalized.taskEntities[30].taskNumber, 3);
  assert.equal(normalized.taskNumberSequence, 4);
});

test("割当済み番号を保持し、未割当タスクには最大番号の次を割り当てる", () => {
  const normalized = normalizeTaskNumbers({
    10: { id: 10, taskNumber: 5 },
    20: { id: 20 },
    30: { id: 30, taskNumber: 2 },
  }, 6);
  assert.equal(normalized.taskEntities[10].taskNumber, 5);
  assert.equal(normalized.taskEntities[30].taskNumber, 2);
  assert.equal(normalized.taskEntities[20].taskNumber, 6);
  assert.equal(normalized.taskNumberSequence, 7);
});

test("重複した番号は最初のタスクを残し、後続を振り直す", () => {
  const normalized = normalizeTaskNumbers({
    10: { id: 10, taskNumber: 3 },
    20: { id: 20, taskNumber: 3 },
    30: { id: 30, taskNumber: 1 },
  }, 4);
  assert.equal(normalized.taskEntities[10].taskNumber, 3);
  assert.equal(normalized.taskEntities[30].taskNumber, 1);
  assert.equal(normalized.taskEntities[20].taskNumber, 4);
  assert.equal(normalized.taskNumberSequence, 5);
});

test("保存済みカウンタが最大番号より大きい場合はその値から採番する", () => {
  const normalized = normalizeTaskNumbers({
    10: { id: 10, taskNumber: 1 },
    20: { id: 20 },
  }, 10);
  assert.equal(normalized.taskEntities[20].taskNumber, 10);
  assert.equal(normalized.taskNumberSequence, 11);
});

test("保存済みカウンタが最大番号以下の場合は最大番号の次へ修復する", () => {
  const normalized = normalizeTaskNumbers({
    10: { id: 10, taskNumber: 7 },
    20: { id: 20 },
  }, 2);
  assert.equal(normalized.taskEntities[20].taskNumber, 8);
  assert.equal(normalized.taskNumberSequence, 9);
});

test("削除済みタスクが状態から消えてもカウンタは再利用しない", () => {
  const normalized = normalizeTaskNumbers({
    10: { id: 10, taskNumber: 1 },
  }, 5);
  assert.equal(normalized.taskNumberSequence, 5);
  const allocated = allocateTaskNumbers(normalized.taskNumberSequence, 2);
  assert.deepEqual(allocated.numbers, [5, 6]);
  assert.equal(allocated.nextSequence, 7);
});

test("件数を指定して連番を一括払い出す", () => {
  const allocated = allocateTaskNumbers(3, 3);
  assert.deepEqual(allocated.numbers, [3, 4, 5]);
  assert.equal(allocated.nextSequence, 6);
  const empty = allocateTaskNumbers(8, 0);
  assert.deepEqual(empty.numbers, []);
  assert.equal(empty.nextSequence, 8);
});

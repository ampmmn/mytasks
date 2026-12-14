import assert from "node:assert/strict";
import test from "node:test";

import { getTaskProgressRatio, getTaskProgressState } from "../.test-build/taskProgress.js";

const minutes = (value) => value * 60_000;

test("見積に対して余裕がある場合は safe を返す", () => {
  assert.equal(getTaskProgressState(60, minutes(30)), "safe");
  assert.equal(getTaskProgressState(60, 0), "safe");
});

test("残りが20%以下になった場合は near を返す", () => {
  assert.equal(getTaskProgressState(100, minutes(79)), "safe");
  assert.equal(getTaskProgressState(100, minutes(80)), "near");
});

test("残りが1分以下になった場合は near を返す", () => {
  assert.equal(getTaskProgressState(2, minutes(1)), "near");
  assert.equal(getTaskProgressState(2, minutes(0)), "safe");
});

test("累積が見積に達した場合または超過した場合は over を返す", () => {
  assert.equal(getTaskProgressState(30, minutes(30)), "over");
  assert.equal(getTaskProgressState(30, minutes(45)), "over");
});

test("見積が0の場合は1分として扱う", () => {
  assert.equal(getTaskProgressState(0, 0), "near");
  assert.equal(getTaskProgressState(0, minutes(1)), "over");
});

test("見積に対する累積の割合を返す", () => {
  assert.equal(getTaskProgressRatio(60, minutes(15)), 0.25);
  assert.equal(getTaskProgressRatio(60, minutes(60)), 1);
  assert.equal(getTaskProgressRatio(60, minutes(90)), 1.5);
  assert.equal(getTaskProgressRatio(60, 0), 0);
  assert.equal(getTaskProgressRatio(60, -1), 0);
});

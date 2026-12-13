import assert from "node:assert/strict";
import test from "node:test";

import { moveProjectRelative } from "../.test-build/projectOrder.js";

const project = (id, isEnded = false) => ({ id, name: `P${id}`, isEnded });

const ids = (projects) => projects.map((item) => item.id);

test("利用中のプロジェクトを前後に入れ替えられる", () => {
  const projects = [project(1), project(2), project(3)];
  assert.deepEqual(ids(moveProjectRelative(projects, 1, 2, "after")), [2, 1, 3]);
  assert.deepEqual(ids(moveProjectRelative(projects, 3, 2, "before")), [1, 3, 2]);
  assert.deepEqual(ids(moveProjectRelative(projects, 1, 3, "after")), [2, 3, 1]);
});

test("終了済みプロジェクトを飛ばして並べ替える", () => {
  const projects = [project(1), project(9, true), project(2), project(3)];
  const moved = moveProjectRelative(projects, 1, 2, "after");
  assert.deepEqual(ids(moved), [2, 9, 1, 3]);
  assert.deepEqual(ids(moveProjectRelative(projects, 3, 1, "before")), [3, 9, 1, 2]);
});

test("終了済みプロジェクトは移動元・移動先にできない", () => {
  const projects = [project(1), project(9, true), project(2)];
  assert.equal(moveProjectRelative(projects, 9, 2, "after"), projects);
  assert.equal(moveProjectRelative(projects, 1, 9, "after"), projects);
});

test("同じ項目・存在しない項目では配列を変更しない", () => {
  const projects = [project(1), project(2)];
  assert.equal(moveProjectRelative(projects, 1, 1, "after"), projects);
  assert.equal(moveProjectRelative(projects, 99, 1, "after"), projects);
  assert.equal(moveProjectRelative(projects, 1, 99, "after"), projects);
});

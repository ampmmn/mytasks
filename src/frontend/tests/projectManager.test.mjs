import assert from "node:assert/strict";
import test from "node:test";

import { validateProjectName } from "../.test-build/projectManager.js";

const projects = [
  { id: 1, name: "個人" },
  { id: 2, name: "仕事" },
];

test("空のプロジェクト名はエラーにする", () => {
  assert.equal(validateProjectName(projects, ""), "プロジェクト名を入力してください。");
  assert.equal(validateProjectName(projects, "   "), "プロジェクト名を入力してください。");
});

test("既存プロジェクトと同じ名前は大文字小文字を区別せずエラーにする", () => {
  assert.equal(validateProjectName(projects, "仕事"), "同じ名前のプロジェクトが既にあります。");
  assert.equal(validateProjectName([{ id: 1, name: "Work" }], "work"), "同じ名前のプロジェクトが既にあります。");
});

test("編集対象自身の名前は重複として扱わない", () => {
  assert.equal(validateProjectName(projects, "仕事", 2), "");
});

test("重複しない名前は通す", () => {
  assert.equal(validateProjectName(projects, "学習"), "");
});

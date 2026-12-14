import assert from "node:assert/strict";
import test from "node:test";

import { shouldOpenOnDoubleClick } from "../.test-build/doubleClick.js";

const target = (closestResult) => ({ closest: () => closestResult });

test("通常の行要素ではダブルクリックで開く", () => {
  assert.equal(shouldOpenOnDoubleClick(target(null)), true);
});

test("ボタンの内側ではダブルクリックで開かない", () => {
  assert.equal(shouldOpenOnDoubleClick(target({ tagName: "BUTTON" })), false);
});

test("入力要素の内側ではダブルクリックで開かない", () => {
  assert.equal(shouldOpenOnDoubleClick(target({ tagName: "INPUT" })), false);
});

test("リンクの内側ではダブルクリックで開かない", () => {
  assert.equal(shouldOpenOnDoubleClick(target({ tagName: "A" })), false);
});

test("対象がnullの場合は開かない", () => {
  assert.equal(shouldOpenOnDoubleClick(null), false);
});

test("closestを持たない対象の場合は開かない", () => {
  assert.equal(shouldOpenOnDoubleClick({}), false);
});

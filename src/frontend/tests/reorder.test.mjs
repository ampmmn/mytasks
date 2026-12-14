import assert from "node:assert/strict";
import test from "node:test";

import { moveItemByOffset } from "../.test-build/reorder.js";

const getId = (item) => item.id;
const items = [{ id: 1 }, { id: 2 }, { id: 3 }];

test("項目を1つ下へ移動する", () => {
  assert.deepEqual(moveItemByOffset(items, 1, 1, getId), [{ id: 2 }, { id: 1 }, { id: 3 }]);
});

test("項目を1つ上へ移動する", () => {
  assert.deepEqual(moveItemByOffset(items, 2, -1, getId), [{ id: 2 }, { id: 1 }, { id: 3 }]);
});

test("先頭を上へ移動しても順序は変わらない", () => {
  assert.equal(moveItemByOffset(items, 1, -1, getId), items);
});

test("末尾を下へ移動しても順序は変わらない", () => {
  assert.equal(moveItemByOffset(items, 3, 1, getId), items);
});

test("存在しないIDは移動しない", () => {
  assert.equal(moveItemByOffset(items, 99, 1, getId), items);
});

test("offsetが0の場合は移動しない", () => {
  assert.equal(moveItemByOffset(items, 2, 0, getId), items);
});

import assert from "node:assert/strict";
import test from "node:test";

import { parseJumpDate } from "../.test-build/dateJump.js";

test("YYYY-MM-DD形式の日付を受け付ける", () => {
  assert.equal(parseJumpDate("2026-12-12"), "2026-12-12");
  assert.equal(parseJumpDate("2026-01-01"), "2026-01-01");
  assert.equal(parseJumpDate("2026-01-31"), "2026-01-31");
  assert.equal(parseJumpDate("2024-02-29"), "2024-02-29");
});

test("YYYYMMDD形式の日付を受け付ける", () => {
  assert.equal(parseJumpDate("20261212"), "2026-12-12");
  assert.equal(parseJumpDate("20260201"), "2026-02-01");
});

test("YYYY/MM/DD形式の日付を受け付ける", () => {
  assert.equal(parseJumpDate("2026/12/12"), "2026-12-12");
  assert.equal(parseJumpDate("2026/02/01"), "2026-02-01");
});

test("前後の空白は無視する", () => {
  assert.equal(parseJumpDate("  2026-12-12  "), "2026-12-12");
  assert.equal(parseJumpDate("\t20261212\n"), "2026-12-12");
});

test("実在しない日付は拒否する", () => {
  assert.equal(parseJumpDate("2026-02-30"), null);
  assert.equal(parseJumpDate("2026-13-01"), null);
  assert.equal(parseJumpDate("2026-00-10"), null);
  assert.equal(parseJumpDate("2026-04-31"), null);
  assert.equal(parseJumpDate("2023-02-29"), null);
});

test("形式に合わない入力は拒否する", () => {
  assert.equal(parseJumpDate(""), null);
  assert.equal(parseJumpDate("   "), null);
  assert.equal(parseJumpDate("2026-1-1"), null);
  assert.equal(parseJumpDate("2026.12.12"), null);
  assert.equal(parseJumpDate("2026-12/12"), null);
  assert.equal(parseJumpDate("202612"), null);
  assert.equal(parseJumpDate("2026121"), null);
  assert.equal(parseJumpDate("202612123"), null);
  assert.equal(parseJumpDate("abcd-ef-gh"), null);
});

test("年の下限と上限を超えた入力は拒否する", () => {
  assert.equal(parseJumpDate("1900-01-01"), "1900-01-01");
  assert.equal(parseJumpDate("9999-12-31"), "9999-12-31");
  assert.equal(parseJumpDate("1899-12-31"), null);
});

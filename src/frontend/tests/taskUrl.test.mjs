import assert from "node:assert/strict";
import test from "node:test";

import {
  normalizeTaskUrl,
  validateTaskUrl,
  validateTaskUrlForTrigger,
} from "../.test-build/taskUrl.js";

test("URLは前後の空白を除き、空文字は未設定にする", () => {
  assert.equal(normalizeTaskUrl("  https://example.com/path  "), "https://example.com/path");
  assert.equal(normalizeTaskUrl("   "), undefined);
  assert.equal(normalizeTaskUrl(undefined), undefined);
});

test("未設定のURLは検証を通る", () => {
  assert.equal(validateTaskUrl(undefined), null);
  assert.equal(validateTaskUrl(""), null);
  assert.equal(validateTaskUrl("   "), null);
});

test("http/httpsのURLのみ許可する", () => {
  assert.equal(validateTaskUrl("https://example.com/path"), null);
  assert.equal(validateTaskUrl("http://127.0.0.1:8080/"), null);
  assert.notEqual(validateTaskUrl("file:///C:/secret"), null);
  assert.notEqual(validateTaskUrl("javascript:alert(1)"), null);
  assert.notEqual(validateTaskUrl("https://example.com/a b"), null);
  assert.notEqual(validateTaskUrl("https://example.com/a\nb"), null);
  assert.notEqual(validateTaskUrl(`https://example.com/${"a".repeat(32760)}`), null);
});

test("URLトリガーではタスクURLの設定を必須にする", () => {
  assert.equal(validateTaskUrlForTrigger("none", undefined), null);
  assert.equal(validateTaskUrlForTrigger("command", ""), null);
  assert.notEqual(validateTaskUrlForTrigger("url", undefined), null);
  assert.notEqual(validateTaskUrlForTrigger("url", "   "), null);
  assert.equal(validateTaskUrlForTrigger("url", "https://example.com"), null);
  assert.notEqual(validateTaskUrlForTrigger("url", "file:///C:/secret"), null);
});

import assert from "node:assert/strict";
import test from "node:test";

import {
  buildExternalEditorRequest,
  decodeBase64,
  decodeExternalEditorResult,
  isExternalEditorResult,
  normalizeExternalEditorSettings,
  utf8ByteLength,
  validateExternalEditorSettings,
} from "../.test-build/externalEditor.js";

const toBase64 = (bytes) => Buffer.from(bytes).toString("base64");
const bytes = (...values) => new Uint8Array(values);

const validSettings = {
  command: "C:\\Tools\\editor.exe",
  arguments: ["--wait", "$target"],
};

test("引数の配列を正規化する", () => {
  assert.deepEqual(normalizeExternalEditorSettings(undefined, ["--wait", 1, "$target"]), {
    command: "",
    arguments: ["--wait", "$target"],
  });
});

test("未設定は検証エラーにしない", () => {
  assert.equal(validateExternalEditorSettings({ command: "", arguments: [] }), null);
  assert.equal(validateExternalEditorSettings({ command: "   ", arguments: [] }), null);
});

test("設定を検証する", () => {
  assert.equal(validateExternalEditorSettings(validSettings), null);
  assert.match(validateExternalEditorSettings({ command: "relative.exe", arguments: ["$target"] }) ?? "", /絶対パス/);
  assert.match(validateExternalEditorSettings({ command: "C:\\Tools\\editor.exe", arguments: ["--wait"] }) ?? "", /\$target/);
  assert.match(validateExternalEditorSettings({ command: "C:\\Tools\\editor.exe", arguments: ["a\nb", "$target"] }) ?? "", /制御文字/);
});

test("外部エディタの要求を組み立てる", () => {
  const request = buildExternalEditorRequest("req-1", "メモ", validSettings);
  assert.equal(request.error, undefined);
  assert.deepEqual(request.message, {
    type: "edit-note-external",
    requestId: "req-1",
    text: "メモ",
    command: "C:\\Tools\\editor.exe",
    arguments: ["--wait", "$target"],
  });
});

test("未設定や上限超過の要求は拒否する", () => {
  assert.match(buildExternalEditorRequest("req-1", "", { command: "", arguments: [] }).error ?? "", /設定されていません/);
  const longNote = "あ".repeat(Math.floor(65535 / 3) + 1);
  assert.ok(utf8ByteLength(longNote) > 65535);
  assert.match(buildExternalEditorRequest("req-1", longNote, validSettings).error ?? "", /65,535/);
});

test("結果メッセージの形を判定する", () => {
  assert.equal(isExternalEditorResult({ type: "external-editor-result", requestId: "r", ok: true, contentBase64: "" }), true);
  assert.equal(isExternalEditorResult({ type: "external-editor-result", requestId: "r", ok: false, error: "x" }), true);
  assert.equal(isExternalEditorResult({ type: "other", requestId: "r", ok: true, contentBase64: "" }), false);
  assert.equal(isExternalEditorResult({ type: "external-editor-result", requestId: "r", ok: true }), false);
});

test("Base64をデコードする", () => {
  assert.deepEqual(decodeBase64("YWJj"), bytes(0x61, 0x62, 0x63));
  assert.deepEqual(decodeBase64("YQ=="), bytes(0x61));
  assert.deepEqual(decodeBase64(""), new Uint8Array());
  assert.equal(decodeBase64("YQ="), null);
  assert.equal(decodeBase64("!!!!"), null);
});

test("要求IDが異なる結果は無視する", () => {
  const outcome = decodeExternalEditorResult(
    { type: "external-editor-result", requestId: "other", ok: true, contentBase64: "" },
    "req-1",
  );
  assert.deepEqual(outcome, { kind: "ignored" });
});

test("成功結果の本文をデコードする", () => {
  const outcome = decodeExternalEditorResult(
    { type: "external-editor-result", requestId: "req-1", ok: true, contentBase64: toBase64(bytes(0xe3, 0x81, 0x93, 0xe3, 0x82, 0x93)) },
    "req-1",
  );
  assert.deepEqual(outcome, { kind: "text", text: "こん" });
});

test("BOM付きUTF-8とShift_JISをデコードし、空のメモも許可する", () => {
  assert.deepEqual(
    decodeExternalEditorResult(
      { type: "external-editor-result", requestId: "r", ok: true, contentBase64: toBase64(bytes(0xef, 0xbb, 0xbf, 0xe3, 0x81, 0x93)) },
      "r",
    ),
    { kind: "text", text: "こ" },
  );
  assert.deepEqual(
    decodeExternalEditorResult(
      { type: "external-editor-result", requestId: "r", ok: true, contentBase64: toBase64(bytes(0x89, 0xef, 0x8b, 0x63)) },
      "r",
    ),
    { kind: "text", text: "会議" },
  );
  assert.deepEqual(
    decodeExternalEditorResult({ type: "external-editor-result", requestId: "r", ok: true, contentBase64: "" }, "r"),
    { kind: "text", text: "" },
  );
});

test("失敗結果と上限超過結果はエラーにする", () => {
  assert.deepEqual(
    decodeExternalEditorResult({ type: "external-editor-result", requestId: "r", ok: false, error: "failed" }, "r"),
    { kind: "error", error: "failed" },
  );
  const tooLarge = decodeExternalEditorResult(
    { type: "external-editor-result", requestId: "r", ok: true, contentBase64: toBase64(new Uint8Array(65536)) },
    "r",
  );
  assert.equal(tooLarge.kind, "error");
  assert.match(tooLarge.error, /65,535/);
});

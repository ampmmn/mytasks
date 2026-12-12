import assert from "node:assert/strict";
import test from "node:test";

import { decodeNoteFileBytes, insertNoteText, NOTE_IMPORT_MAX_BYTES, validateNoteImportFiles } from "../.test-build/noteImport.js";

const bytes = (...values) => new Uint8Array(values);

test("上限ちょうどのファイルは取り込める", () => {
  assert.equal(NOTE_IMPORT_MAX_BYTES, 65535);
  assert.equal(validateNoteImportFiles([{ name: "note.txt", size: 65535 }]), null);
});

test("上限を超えるファイルは拒否する", () => {
  const error = validateNoteImportFiles([{ name: "note.txt", size: 65536 }]);
  assert.match(error ?? "", /65,535/);
});

test("空のファイルと複数ファイルは拒否する", () => {
  assert.equal(validateNoteImportFiles([{ name: "empty.txt", size: 0 }]), "空のファイルは取り込めません。");
  assert.equal(validateNoteImportFiles([{ name: "a.txt", size: 1 }, { name: "b.txt", size: 1 }]), "メモ欄に取り込めるファイルは1つだけです。");
  assert.equal(validateNoteImportFiles([]), null);
});

test("UTF-8のBOMは除去される", () => {
  const decoded = decodeNoteFileBytes(bytes(0xef, 0xbb, 0xbf, 0xe3, 0x81, 0x93, 0xe3, 0x82, 0x93));
  assert.equal(decoded.text, "こん");
});

test("UTF-16LEのBOMを解釈する", () => {
  const decoded = decodeNoteFileBytes(bytes(0xff, 0xfe, 0x1a, 0x4f, 0x70, 0x8b));
  assert.equal(decoded.text, "会議");
});

test("UTF-16BEのBOMを解釈する", () => {
  const decoded = decodeNoteFileBytes(bytes(0xfe, 0xff, 0x4f, 0x1a, 0x8b, 0x70));
  assert.equal(decoded.text, "会議");
});

test("UTF-8として不正な場合はShift_JISで読み直す", () => {
  const decoded = decodeNoteFileBytes(bytes(0x89, 0xef, 0x8b, 0x63));
  assert.equal(decoded.text, "会議");
});

test("NULバイトを含むファイルはテキストとして拒否する", () => {
  const decoded = decodeNoteFileBytes(bytes(0x61, 0x00, 0x62));
  assert.equal(decoded.text, undefined);
  assert.equal(decoded.error, "テキストファイルとして読み込めませんでした。");
});

test("空のバイト列は拒否する", () => {
  const decoded = decodeNoteFileBytes(new Uint8Array());
  assert.equal(decoded.error, "空のファイルは取り込めません。");
});

test("カーソル位置に挿入する", () => {
  assert.deepEqual(insertNoteText("abcd", "XY", 2, 2), { value: "abXYcd", caret: 4 });
});

test("選択範囲を置換する", () => {
  assert.deepEqual(insertNoteText("abcd", "XY", 1, 3), { value: "aXYd", caret: 3 });
});

test("範囲外の位置は文字列の範囲に丸める", () => {
  assert.deepEqual(insertNoteText("ab", "X", 99, 99), { value: "abX", caret: 3 });
  assert.deepEqual(insertNoteText("ab", "X", -5, -5), { value: "Xab", caret: 1 });
});

import assert from "node:assert/strict";
import test from "node:test";

import { shouldCloseDialogOnEscape } from "../.test-build/dialogEscape.js";

test("Escキーはダイアログを閉じる対象になる", () => {
  assert.equal(shouldCloseDialogOnEscape("Escape", false), true);
});

test("IME変換中のEscはダイアログを閉じない", () => {
  assert.equal(shouldCloseDialogOnEscape("Escape", true), false);
});

test("Esc以外のキーはダイアログを閉じない", () => {
  assert.equal(shouldCloseDialogOnEscape("Enter", false), false);
  assert.equal(shouldCloseDialogOnEscape("Esc", false), false);
});

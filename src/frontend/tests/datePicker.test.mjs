import assert from "node:assert/strict";
import test from "node:test";

import { openDatePicker } from "../.test-build/datePicker.js";

test("showPickerが利用可能な場合はネイティブの日付ピッカーを開く", () => {
  let showPickerCalls = 0;
  let focusCalls = 0;
  const opened = openDatePicker({
    showPicker: () => { showPickerCalls += 1; },
    focus: () => { focusCalls += 1; },
  });
  assert.equal(opened, true);
  assert.equal(showPickerCalls, 1);
  assert.equal(focusCalls, 0);
});

test("showPickerが利用できない場合はフォーカスへフォールバックする", () => {
  let focusCalls = 0;
  const opened = openDatePicker({
    focus: () => { focusCalls += 1; },
  });
  assert.equal(opened, false);
  assert.equal(focusCalls, 1);
});

test("showPickerが例外を投げた場合はフォーカスへフォールバックする", () => {
  let focusCalls = 0;
  const opened = openDatePicker({
    showPicker: () => { throw new Error("NotAllowedError"); },
    focus: () => { focusCalls += 1; },
  });
  assert.equal(opened, false);
  assert.equal(focusCalls, 1);
});

test("入力要素がない場合は何もしない", () => {
  assert.equal(openDatePicker(null), false);
});

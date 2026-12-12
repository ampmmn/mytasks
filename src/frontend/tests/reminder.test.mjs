import assert from "node:assert/strict";
import test from "node:test";

import {
  getDefaultReminderTime,
  getReminderNotificationMessage,
  isReminderDue,
  normalizeReminder,
  validateReminder,
} from "../.test-build/reminder.js";

const at = (year, month, day, hours, minutes) => new Date(year, month - 1, day, hours, minutes, 0, 0);

test("未設定のリマインダーは検証を通り、正規化すると未設定になる", () => {
  assert.equal(validateReminder(undefined, "2026-12-12", at(2026, 12, 12, 12, 0)), null);
  assert.equal(validateReminder(null, "2026-12-12", at(2026, 12, 12, 12, 0)), null);
  assert.equal(normalizeReminder(undefined), undefined);
});

test("時刻はHH:MMのみ許可する", () => {
  assert.equal(validateReminder({ time: "09:30", message: "" }, "2026-12-12", at(2026, 12, 12, 9, 0)), null);
  assert.notEqual(validateReminder({ time: "9:30", message: "" }, "2026-12-12", at(2026, 12, 12, 9, 0)), null);
  assert.notEqual(validateReminder({ time: "24:00", message: "" }, "2026-12-12", at(2026, 12, 12, 9, 0)), null);
  assert.deepEqual(normalizeReminder({ time: "09:30", message: " 開始  " }), { time: "09:30", message: "開始" });
  assert.equal(normalizeReminder({ time: "9:30", message: "開始" }), undefined);
});

test("今日のタスクは現在時刻以前の時刻を拒否する", () => {
  const now = at(2026, 12, 12, 12, 0);
  assert.notEqual(validateReminder({ time: "11:59", message: "" }, "2026-12-12", now), null);
  assert.notEqual(validateReminder({ time: "12:00", message: "" }, "2026-12-12", now), null);
  assert.equal(validateReminder({ time: "12:01", message: "" }, "2026-12-12", now), null);
});

test("未来日は時刻の形式だけを検証する", () => {
  const now = at(2026, 12, 12, 12, 0);
  assert.equal(validateReminder({ time: "09:00", message: "" }, "2026-12-13", now), null);
  assert.notEqual(validateReminder({ time: "9:00", message: "" }, "2026-12-13", now), null);
});

test("メッセージの改行は空白へ、前後の空白は除去する", () => {
  assert.deepEqual(normalizeReminder({ time: "09:30", message: "  一行目\r\n二行目  " }), { time: "09:30", message: "一行目 二行目" });
});

test("未着手かつ時刻を過ぎたタスクだけが通知対象になる", () => {
  const now = at(2026, 12, 12, 12, 0);
  assert.equal(isReminderDue({ time: "12:00", message: "" }, "未着手", now), true);
  assert.equal(isReminderDue({ time: "12:01", message: "" }, "未着手", now), false);
  assert.equal(isReminderDue({ time: "11:59", message: "" }, "作業中", now), false);
  assert.equal(isReminderDue({ time: "11:59", message: "" }, "中断", now), false);
  assert.equal(isReminderDue({ time: "11:59", message: "" }, "完了", now), false);
  assert.equal(isReminderDue(undefined, "未着手", now), false);
});

test("通知本文は設定メッセージを優先し、空なら既定文を返す", () => {
  assert.equal(getReminderNotificationMessage({ time: "09:00", message: "準備してください" }, "資料作成"), "準備してください");
  assert.equal(getReminderNotificationMessage({ time: "09:00", message: "" }, "資料作成"), "資料作成 に着手してください。");
});

test("既定時刻は30分単位の直近未来を返す", () => {
  assert.equal(getDefaultReminderTime(at(2026, 12, 12, 9, 0)), "09:30");
  assert.equal(getDefaultReminderTime(at(2026, 12, 12, 9, 1)), "09:30");
  assert.equal(getDefaultReminderTime(at(2026, 12, 12, 9, 31)), "10:00");
  assert.equal(getDefaultReminderTime(at(2026, 12, 12, 23, 30)), "23:59");
});

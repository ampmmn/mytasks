import { formatClockMinutes, getClockMinutes } from "./fixedSchedule.js";

export type Reminder = {
  time: string;
  message: string;
};

const formatLocalDate = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

// リマインダー設定を保存できる形に正規化する。時刻が不正な場合は未設定として扱う。
export function normalizeReminder(reminder: Reminder | null | undefined): Reminder | undefined {
  if (!reminder) return undefined;
  const minutes = getClockMinutes(reminder.time.trim());
  if (minutes === null) return undefined;
  const time = formatClockMinutes(minutes);
  if (!time) return undefined;
  return { time, message: reminder.message.replace(/[\r\n]+/g, " ").trim() };
}

// 今日のタスクでは現在時刻以前の時刻を拒否し、未来日では時刻の形式だけを検証する。
export function validateReminder(reminder: Reminder | null | undefined, selectedDate: string, now: Date): string | null {
  if (!reminder) return null;
  const minutes = getClockMinutes(reminder.time.trim());
  if (minutes === null) return "リマインド時刻を HH:MM で入力してください。";
  if (selectedDate === formatLocalDate(now)) {
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    if (minutes <= nowMinutes) return "リマインド時刻は現在時刻より後に設定してください。";
  }
  return null;
}

// リマインダー時刻を過ぎても未着手のままのタスクを通知対象とする。
export function isReminderDue(reminder: Reminder | null | undefined, status: string, now: Date): boolean {
  if (!reminder || status !== "未着手") return false;
  const minutes = getClockMinutes(reminder.time);
  if (minutes === null) return false;
  return now.getHours() * 60 + now.getMinutes() >= minutes;
}

// リマインダーを有効にしたときの初期時刻として、30分単位の直近未来時刻を返す。
export function getDefaultReminderTime(now: Date): string {
  const nextHalfHour = Math.ceil((now.getHours() * 60 + now.getMinutes() + 1) / 30) * 30;
  return formatClockMinutes(Math.min(nextHalfHour, 23 * 60 + 59)) ?? "23:59";
}

// 通知本文を返す。メッセージが空の場合はタスク名を含む既定文を使う。
export function getReminderNotificationMessage(reminder: Reminder, taskName: string): string {
  return reminder.message || `${taskName} に着手してください。`;
}

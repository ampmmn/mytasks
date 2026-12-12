// 日付ジャンプ入力の受理形式を解決する。
// YYYY-MM-DD / YYYYMMDD / YYYY/MM/DD を受け付け、正規化した YYYY-MM-DD を返す。
// 実在しない日付や範囲外の年は null を返す。
const MIN_YEAR = 1900;
const MAX_YEAR = 9999;

const dateFormats: RegExp[] = [
  /^(\d{4})-(\d{2})-(\d{2})$/,
  /^(\d{4})\/(\d{2})\/(\d{2})$/,
  /^(\d{4})(\d{2})(\d{2})$/,
];

export const parseJumpDate = (input: string): string | null => {
  const trimmed = input.trim();
  if (!trimmed) return null;

  for (const format of dateFormats) {
    const match = format.exec(trimmed);
    if (!match) continue;

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (year < MIN_YEAR || year > MAX_YEAR) return null;

    // Date.UTC のラウンドトリップで実在する日付かを確認する
    const parsed = new Date(Date.UTC(year, month - 1, day));
    if (
      parsed.getUTCFullYear() !== year ||
      parsed.getUTCMonth() !== month - 1 ||
      parsed.getUTCDate() !== day
    ) {
      return null;
    }

    return `${match[1]}-${match[2]}-${match[3]}`;
  }

  return null;
};

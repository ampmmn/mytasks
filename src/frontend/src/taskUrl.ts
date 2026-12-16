const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;
const MAXIMUM_TASK_URL_LENGTH = 32760;

export const normalizeTaskUrl = (value: string | null | undefined): string | undefined => {
  const url = value?.trim() ?? "";
  return url ? url : undefined;
};

export const validateTaskUrl = (value: string | null | undefined): string | null => {
  const url = normalizeTaskUrl(value);
  if (!url) return null;
  if (url.length > MAXIMUM_TASK_URL_LENGTH) return "URLが長すぎます。";
  if (CONTROL_CHARACTER.test(url) || /\s/.test(url)) return "URLに空白や制御文字は使用できません。";
  try {
    const parsed = new URL(url);
    if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || !parsed.hostname) {
      return "URLはhttp://またはhttps://で始まる必要があります。";
    }
  } catch {
    return "URLの形式が正しくありません。";
  }
  return null;
};

export const validateTaskUrlForTrigger = (actionType: string | null | undefined, taskUrl: string | null | undefined): string | null => {
  if (actionType !== "url") return null;
  const url = normalizeTaskUrl(taskUrl);
  if (!url) return "URLを開くトリガーを使用するには、タスクのURLを設定してください。";
  return validateTaskUrl(url);
};

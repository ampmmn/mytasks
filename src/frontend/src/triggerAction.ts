export type TriggerAction =
  | { type: "url"; url: string }
  | { type: "command"; command: string; arguments: string[] };

export type TriggerActionType = "none" | "url" | "command";

const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;

export const getTriggerActionType = (action: TriggerAction | null | undefined): TriggerActionType => action?.type ?? "none";

export const getTriggerActionTypeLabel = (action: TriggerAction | null | undefined): string | null => {
  if (action?.type === "url") return "URL";
  if (action?.type === "command") return "コマンド";
  return null;
};

export const createTriggerActionForType = (type: TriggerActionType): TriggerAction | null => {
  if (type === "url") return { type: "url", url: "" };
  if (type === "command") return { type: "command", command: "", arguments: [] };
  return null;
};

export const isAbsoluteCommandPath = (value: string): boolean =>
  /^[a-zA-Z]:[\\/]/.test(value) || /^\\\\[^\\]/.test(value);

export const validateTriggerAction = (action: TriggerAction | null | undefined): string | null => {
  if (!action) return null;

  if (action.type === "url") {
    const url = action.url.trim();
    if (!url) return "トリガーアクションのURLを入力してください。";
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
  }

  const command = action.command.trim();
  if (!command) return "トリガーアクションのコマンドを入力してください。";
  if (CONTROL_CHARACTER.test(command)) return "コマンドに制御文字は使用できません。";
  if (!isAbsoluteCommandPath(command)) return "コマンドは絶対パスで指定してください。";
  if (action.arguments.some((argument) => CONTROL_CHARACTER.test(argument))) {
    return "引数に制御文字は使用できません。";
  }
  return null;
};

export const normalizeTriggerAction = (action: TriggerAction | null | undefined): TriggerAction | null => {
  if (!action) return null;

  if (action.type === "url") {
    const url = action.url.trim();
    return url ? { type: "url", url } : null;
  }

  const command = action.command.trim();
  const argumentsWithoutEmpty = action.arguments.filter((argument) => argument.length > 0);
  if (!command) return null;
  return { type: "command", command, arguments: argumentsWithoutEmpty };
};

export const describeTriggerAction = (action: TriggerAction | null | undefined): string => {
  if (!action) return "なし";
  if (action.type === "url") return `URL: ${action.url}`;
  return `コマンド: ${action.command}`;
};

export const cloneTriggerAction = (action: TriggerAction | null | undefined): TriggerAction | undefined => {
  if (!action) return undefined;
  if (action.type === "url") return { type: "url", url: action.url };
  return { type: "command", command: action.command, arguments: [...action.arguments] };
};

export type TaskDialogTab = "basic" | "trigger" | "reminder";

export type TaskDialogFocus = "name" | "tags" | "estimate" | "priority" | "note" | "trigger";

export const taskDialogTabLabels: Record<TaskDialogTab, string> = {
  basic: "基本設定",
  trigger: "トリガーアクション",
  reminder: "リマインダー",
};

export const defaultTaskDialogTabs: TaskDialogTab[] = ["basic", "trigger"];

export function getTaskDialogTabForKey(current: TaskDialogTab, key: string, tabs: TaskDialogTab[] = defaultTaskDialogTabs): TaskDialogTab | null {
  if (tabs.length === 0) return null;
  if (key === "Home") return tabs[0];
  if (key === "End") return tabs[tabs.length - 1];
  if (key === "ArrowLeft" || key === "ArrowRight") {
    const index = tabs.indexOf(current);
    if (index < 0) return tabs[0];
    const offset = key === "ArrowRight" ? 1 : -1;
    return tabs[(index + offset + tabs.length) % tabs.length];
  }
  return null;
}

// 属性編集ショートカット(tプレフィックス)の2キー目から、
// タスク詳細ダイアログで初期フォーカスする属性を返す。
export function getTaskDialogFocusForKey(key: string): TaskDialogFocus | null {
  switch (key) {
    case "e":
      return "estimate";
    case "p":
      return "priority";
    case "a":
      return "trigger";
    case "m":
      return "note";
    case "t":
      return "tags";
    default:
      return null;
  }
}

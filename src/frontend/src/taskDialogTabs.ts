export type TaskDialogTab = "basic" | "trigger";

export type TaskDialogFocus = "name" | "tags" | "estimate" | "priority" | "note" | "trigger";

export const taskDialogTabLabels: Record<TaskDialogTab, string> = {
  basic: "基本設定",
  trigger: "トリガーアクション",
};

export function getTaskDialogTabForKey(current: TaskDialogTab, key: string): TaskDialogTab | null {
  if (key === "Home") return "basic";
  if (key === "End") return "trigger";
  if (key === "ArrowLeft" || key === "ArrowRight") return current === "basic" ? "trigger" : "basic";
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

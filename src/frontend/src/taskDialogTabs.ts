export type TaskDialogTab = "basic" | "trigger";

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

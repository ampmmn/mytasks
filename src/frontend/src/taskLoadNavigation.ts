export type TaskLoadTab = "routines" | "taskSets";
export type TaskLoadPane = "taskSets" | "tasks";

export type TaskLoadNavigationAction = {
  activeTab?: TaskLoadTab;
  focusedTaskSetPane?: TaskLoadPane;
};

// タスクロード画面の左右移動キーから、タブとペインの遷移先を返す。
// タスクセットタブでは h/l と ←/→ を同じ操作として扱う。
export function getTaskLoadNavigationAction(
  activeTab: TaskLoadTab,
  focusedTaskSetPane: TaskLoadPane,
  key: string,
): TaskLoadNavigationAction | null {
  const normalizedKey = key.toLowerCase();

  if (activeTab === "taskSets") {
    if (normalizedKey === "h" || normalizedKey === "arrowleft") {
      return focusedTaskSetPane === "tasks"
        ? { focusedTaskSetPane: "taskSets" }
        : { activeTab: "routines" };
    }
    if (normalizedKey === "l" || normalizedKey === "arrowright") {
      return focusedTaskSetPane === "taskSets" ? { focusedTaskSetPane: "tasks" } : {};
    }
  }

  if (normalizedKey === "arrowleft" || (activeTab === "routines" && normalizedKey === "h")) {
    return { activeTab: "routines" };
  }
  if (normalizedKey === "arrowright" || (activeTab === "routines" && normalizedKey === "l")) {
    return { activeTab: "taskSets", focusedTaskSetPane: "taskSets" };
  }
  return null;
}

// Enterキーでタスクロードを確定するか判定する。
// ボタン上のEnterは通常ネイティブ動作に任せるが、タスクセット選択ボタンだけは確定操作として扱う。
export function shouldConfirmTaskLoadOnEnter(
  activeTab: TaskLoadTab,
  focusedTaskSetPane: TaskLoadPane,
  targetIsButtonOrLink: boolean,
  targetIsTaskSetOption: boolean,
): boolean {
  if (!targetIsButtonOrLink) return true;
  return activeTab === "taskSets" && focusedTaskSetPane === "taskSets" && targetIsTaskSetOption;
}

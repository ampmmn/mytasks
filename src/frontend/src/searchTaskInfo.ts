// 検索結果画面のタスク情報欄とキーボード操作で使う純粋関数群。

export type SearchTaskExecutionStatus = "未着手" | "作業中" | "中断" | "完了";

export type SearchTaskExecutionLike = {
  taskId: number;
  workDate: string;
  startedAt: string | null;
  endedAt: string | null;
  status: Exclude<SearchTaskExecutionStatus, "未着手">;
};

export type SearchTaskStatusInfo = {
  status: SearchTaskExecutionStatus;
  completedDate: string | null;
};

const sortExecutions = <T extends SearchTaskExecutionLike>(executions: readonly T[]): T[] =>
  [...executions].sort((left, right) => {
    const dateComparison = left.workDate.localeCompare(right.workDate);
    if (dateComparison !== 0) return dateComparison;
    return (left.startedAt ?? left.endedAt ?? "").localeCompare(right.startedAt ?? right.endedAt ?? "");
  });

// 割当日の実行履歴を優先し、未割当日は全実行履歴の最新状態から状態と終了日を求める。
export function getSearchTaskStatusInfo(
  taskId: number,
  assignedDate: string | null,
  executions: readonly SearchTaskExecutionLike[],
): SearchTaskStatusInfo {
  const targetExecutions = executions.filter((execution) =>
    execution.taskId === taskId && (assignedDate === null || execution.workDate === assignedDate));
  if (targetExecutions.length === 0) return { status: "未着手", completedDate: null };

  const sorted = sortExecutions(targetExecutions);
  const latest = sorted[sorted.length - 1];
  const status: SearchTaskExecutionStatus = latest?.status ?? "未着手";
  const completedDate = status === "完了"
    ? [...sorted].reverse().find((execution) => execution.status === "完了")?.workDate ?? null
    : null;
  return { status, completedDate };
}

export type SearchResultAction =
  | { type: "move"; delta: number }
  | { type: "last" }
  | { type: "focus-keyword" }
  | { type: "toggle-pane" }
  | { type: "open-task" };

// 検索結果一覧で受け付けるキー操作を返す。ggの先頭選択は呼び出し側で連続入力を判定する。
export function getSearchResultAction(key: string, shiftKey: boolean): SearchResultAction | null {
  const lowerKey = key.toLowerCase();
  if (lowerKey === "j") return { type: "move", delta: 1 };
  if (lowerKey === "k") return { type: "move", delta: -1 };
  if (lowerKey === "g" && shiftKey) return { type: "last" };
  if (key === "/") return { type: "focus-keyword" };
  if (lowerKey === "y" && !shiftKey) return { type: "toggle-pane" };
  if (lowerKey === "e" && !shiftKey) return { type: "open-task" };
  return null;
}

export type SearchEscapeAction = "blur-keyword" | "focus-results" | "close-pane";

// 検索画面のEscキーで実行する操作を返す。
export function getSearchEscapeAction(
  paneOpen: boolean,
  keywordFocused: boolean,
  paneFocused: boolean,
): SearchEscapeAction | null {
  if (keywordFocused) return "blur-keyword";
  if (paneFocused) return "focus-results";
  if (paneOpen) return "close-pane";
  return null;
}

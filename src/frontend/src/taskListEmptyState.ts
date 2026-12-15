export type TaskListEmptyStateParams = {
  hasTasks: boolean;
  hasOnlyHiddenTasks: boolean;
  isReadOnly: boolean;
  isFutureDate: boolean;
  isNonWorkingDate: boolean;
};

export const getTaskListEmptyStateMessage = ({
  hasTasks,
  hasOnlyHiddenTasks,
  isReadOnly,
  isFutureDate,
  isNonWorkingDate,
}: TaskListEmptyStateParams) => {
  if (hasOnlyHiddenTasks) return "「完了・延期・バックログ移動分を非表示」をオフにすると、該当タスクを表示できます。";
  if (hasTasks) {
    if (isReadOnly || isNonWorkingDate) return "検索条件を変えてください。";
    return "検索条件を変えるか、新しいタスクを追加してください。";
  }
  if (isReadOnly) return "過去の日付は読み取り専用です。";
  if (isNonWorkingDate) return "非稼働日はタスクを登録できません。";
  if (isFutureDate) return "新しいタスクを追加してください。";
  return "ルーチンタスクまたはタスクセットをロードするか、新しいタスクを追加してください。";
};

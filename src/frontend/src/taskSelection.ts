// タスク削除後に選択するタスクIDを求める。
// 後続のタスクがあればそれを、無ければ末尾のタスクを返す。残りが0件なら null。
export function getNextTaskIdAfterDelete(visibleTaskIds: readonly number[], deletedTaskId: number): number | null {
  const deletedIndex = visibleTaskIds.indexOf(deletedTaskId);
  if (deletedIndex < 0) return null;

  const remainingTaskIds = visibleTaskIds.filter((taskId) => taskId !== deletedTaskId);
  if (remainingTaskIds.length === 0) return null;

  const nextIndex = Math.min(deletedIndex, remainingTaskIds.length - 1);
  return remainingTaskIds[nextIndex] ?? null;
}

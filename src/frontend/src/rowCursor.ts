// 一覧のカーソル位置を、現在表示中のID配列に対して補正する。
// 選択中のIDが表示対象から外れた場合は先頭へ戻す。
export function normalizeCursorId(ids: readonly number[], currentId: number | null): number | null {
  if (currentId !== null && ids.includes(currentId)) return currentId;
  return ids[0] ?? null;
}

// カーソルを前後に移動する。一覧の端では移動しない。
export function moveCursorId(ids: readonly number[], currentId: number | null, delta: number): number | null {
  if (ids.length === 0) return null;
  const currentIndex = currentId === null ? -1 : ids.indexOf(currentId);
  const baseIndex = currentIndex < 0 ? 0 : currentIndex;
  const nextIndex = Math.max(0, Math.min(ids.length - 1, baseIndex + delta));
  return ids[nextIndex] ?? null;
}

// 先頭または末尾のIDを返す。
export function getBoundaryCursorId(ids: readonly number[], position: "first" | "last"): number | null {
  if (ids.length === 0) return null;
  return position === "first" ? ids[0] ?? null : ids[ids.length - 1] ?? null;
}

export type FlattenedTaskSetTask<T> = {
  taskSetId: number;
  task: T;
};

// 複数タスクセットのタスクを、画面上の表示順のまま1本の一覧にまとめる。
export function flattenTaskSetTasks<T extends { id: number }>(
  taskSets: readonly { id: number; tasks: readonly T[] }[],
): FlattenedTaskSetTask<T>[] {
  return taskSets.flatMap((taskSet) => taskSet.tasks.map((task) => ({ taskSetId: taskSet.id, task })));
}

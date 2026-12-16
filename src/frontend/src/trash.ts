export const TRASH_RETENTION_DAYS = 30;

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

export type TrashTaskLike = {
  id: number;
  isDeleted?: boolean;
  deletedAt?: string;
  deletedFrom?: "daily" | "backlog";
  deletedBacklogBucketId?: number;
};

type TrashBacklogBucket = {
  id: number;
  name?: string;
  isDefault?: boolean;
  isDeleted?: boolean;
};

// 削除日時が有効なISO形式の日時であり、指定した保管期間内かを判定する。
export function isWithinTrashRetention(
  deletedAt: unknown,
  now: Date,
  retentionDays = TRASH_RETENTION_DAYS,
): boolean {
  if (typeof deletedAt !== "string") return false;
  const deletedMilliseconds = Date.parse(deletedAt);
  const nowMilliseconds = now.getTime();
  if (!Number.isFinite(deletedMilliseconds) || !Number.isFinite(nowMilliseconds)) return false;
  const elapsed = nowMilliseconds - deletedMilliseconds;
  return elapsed >= 0 && elapsed <= Math.max(0, retentionDays) * MILLISECONDS_PER_DAY;
}

// 保管期間内に削除されたタスクを削除日時の新しい順で返す。
export function getDeletedTasksForTrash<T extends TrashTaskLike>(
  taskEntities: Record<number, T>,
  now: Date,
  retentionDays = TRASH_RETENTION_DAYS,
): T[] {
  return Object.values(taskEntities)
    .filter((task): task is T =>
      Boolean(task)
      && task.isDeleted === true
      && isWithinTrashRetention(task.deletedAt, now, retentionDays))
    .sort((left, right) =>
      Date.parse(right.deletedAt ?? "") - Date.parse(left.deletedAt ?? "")
      || right.id - left.id);
}

export type TrashViewAction = { type: "open-task" };

// ごみ箱画面で受け付けるキー操作を返す。
export function getTrashViewAction(key: string, shiftKey: boolean): TrashViewAction | null {
  return key.toLowerCase() === "e" && !shiftKey ? { type: "open-task" } : null;
}

// ごみ箱から復元したタスクの削除関連項目を初期化する。
export function restoreDeletedTask<T extends TrashTaskLike>(task: T): T {
  return {
    ...task,
    isDeleted: false,
    deletedAt: undefined,
    deletedFrom: undefined,
    deletedBacklogBucketId: undefined,
  };
}

// バックログから削除したタスクの復元先バケットIDを返す。
// 元のバケットが削除済みの場合は既定バケットへ戻す。
export function getRestoreBucketId(
  buckets: TrashBacklogBucket[],
  task: TrashTaskLike,
): number | null {
  if (task.deletedFrom !== "backlog") return null;
  const activeBuckets = buckets.filter((bucket) => !bucket.isDeleted);
  const originalBucket = Number.isInteger(task.deletedBacklogBucketId)
    ? activeBuckets.find((bucket) => bucket.id === task.deletedBacklogBucketId)
    : undefined;
  if (originalBucket) return originalBucket.id;
  const defaultBucket = activeBuckets.find((bucket) => bucket.isDefault)
    ?? activeBuckets.find((bucket) => bucket.name === "Inbox");
  return defaultBucket?.id ?? activeBuckets[0]?.id ?? null;
}

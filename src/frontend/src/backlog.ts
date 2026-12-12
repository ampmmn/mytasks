export type BacklogBucket = {
  id: number;
  name: string;
  isDefault?: boolean;
  isDeleted?: boolean;
  taskIds: number[];
};

export type TaskBacklogMove = {
  id: number;
  taskId: number;
  fromDate: string;
  bucketId: number;
  movedAt: string;
};

export const DEFAULT_BACKLOG_BUCKET_NAME = "Inbox";

export function ensureBacklogBuckets(value: unknown): BacklogBucket[] {
  const buckets: BacklogBucket[] = [];
  if (Array.isArray(value)) {
    for (const item of value) {
      if (!item || typeof item !== "object") continue;
      const raw = item as Record<string, unknown>;
      const id = Number(raw.id);
      if (!Number.isInteger(id)) continue;
      const taskIds = Array.isArray(raw.taskIds)
        ? raw.taskIds.filter((taskId): taskId is number => Number.isInteger(taskId))
        : [];
      buckets.push({
        id,
        name: typeof raw.name === "string" ? raw.name : "",
        isDefault: raw.isDefault === true,
        isDeleted: raw.isDeleted === true,
        taskIds: Array.from(new Set(taskIds)),
      });
    }
  }

  const activeBuckets = buckets.filter((bucket) => !bucket.isDeleted);
  let defaultBucket = activeBuckets.find((bucket) => bucket.isDefault)
    ?? activeBuckets.find((bucket) => bucket.name === DEFAULT_BACKLOG_BUCKET_NAME);
  if (!defaultBucket) {
    const nextId = buckets.reduce((maximum, bucket) => Math.max(maximum, bucket.id), 0) + 1;
    defaultBucket = {
      id: nextId,
      name: DEFAULT_BACKLOG_BUCKET_NAME,
      isDefault: true,
      isDeleted: false,
      taskIds: [],
    };
    buckets.push(defaultBucket);
  }

  return buckets.map((bucket) => ({
    ...bucket,
    isDefault: bucket.id === defaultBucket.id,
  }));
}

export function normalizeTaskBacklogMoves(value: unknown): TaskBacklogMove[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const raw = item as Record<string, unknown>;
    const id = Number(raw.id);
    const taskId = Number(raw.taskId);
    const bucketId = Number(raw.bucketId);
    if (!Number.isInteger(id) || !Number.isInteger(taskId) || !Number.isInteger(bucketId)) return [];
    if (typeof raw.fromDate !== "string" || typeof raw.movedAt !== "string") return [];
    return [{ id, taskId, fromDate: raw.fromDate, bucketId, movedAt: raw.movedAt }];
  });
}

export function getActiveBacklogBuckets(buckets: BacklogBucket[]): BacklogBucket[] {
  return buckets.filter((bucket) => !bucket.isDeleted);
}

export function getDefaultBacklogBucket(buckets: BacklogBucket[]): BacklogBucket | null {
  const activeBuckets = getActiveBacklogBuckets(buckets);
  return activeBuckets.find((bucket) => bucket.isDefault)
    ?? activeBuckets.find((bucket) => bucket.name === DEFAULT_BACKLOG_BUCKET_NAME)
    ?? null;
}

export function getBacklogBucketName(buckets: BacklogBucket[], bucketId: number): string {
  return buckets.find((bucket) => bucket.id === bucketId)?.name ?? "";
}

export function isBacklogBucketNameTaken(buckets: BacklogBucket[], name: string, exceptBucketId?: number): boolean {
  const normalizedName = name.trim().toLocaleLowerCase("ja");
  return getActiveBacklogBuckets(buckets).some((bucket) =>
    bucket.id !== exceptBucketId && bucket.name.trim().toLocaleLowerCase("ja") === normalizedName);
}

export function addBacklogBucket(buckets: BacklogBucket[], name: string): BacklogBucket[] {
  const nextId = buckets.reduce((maximum, bucket) => Math.max(maximum, bucket.id), 0) + 1;
  return [...buckets, { id: nextId, name: name.trim(), isDefault: false, isDeleted: false, taskIds: [] }];
}

export function renameBacklogBucket(buckets: BacklogBucket[], bucketId: number, name: string): BacklogBucket[] {
  return buckets.map((bucket) => bucket.id === bucketId ? { ...bucket, name: name.trim() } : bucket);
}

export function removeTaskFromBacklogBuckets(buckets: BacklogBucket[], taskId: number): BacklogBucket[] {
  return buckets.map((bucket) => bucket.taskIds.includes(taskId)
    ? { ...bucket, taskIds: bucket.taskIds.filter((id) => id !== taskId) }
    : bucket);
}

export function moveTaskToBacklogBucket(
  buckets: BacklogBucket[],
  taskId: number,
  bucketId: number,
  position: "start" | "end" = "end",
): BacklogBucket[] {
  const target = buckets.find((bucket) => bucket.id === bucketId && !bucket.isDeleted);
  if (!target) return buckets;

  const withoutTask = removeTaskFromBacklogBuckets(buckets, taskId);
  return withoutTask.map((bucket) => {
    if (bucket.id !== bucketId) return bucket;
    return {
      ...bucket,
      taskIds: position === "start" ? [taskId, ...bucket.taskIds] : [...bucket.taskIds, taskId],
    };
  });
}

export function moveTaskToBacklogBucketAt(
  buckets: BacklogBucket[],
  taskId: number,
  bucketId: number,
  targetTaskId: number,
  position: "before" | "after",
): BacklogBucket[] {
  const target = buckets.find((bucket) => bucket.id === bucketId && !bucket.isDeleted);
  if (!target) return buckets;

  const withoutTask = removeTaskFromBacklogBuckets(buckets, taskId);
  return withoutTask.map((bucket) => {
    if (bucket.id !== bucketId) return bucket;
    const targetIndex = bucket.taskIds.indexOf(targetTaskId);
    if (targetIndex < 0) return { ...bucket, taskIds: [...bucket.taskIds, taskId] };
    const insertIndex = targetIndex + (position === "after" ? 1 : 0);
    return {
      ...bucket,
      taskIds: [...bucket.taskIds.slice(0, insertIndex), taskId, ...bucket.taskIds.slice(insertIndex)],
    };
  });
}

export function moveBacklogBucket(
  buckets: BacklogBucket[],
  bucketId: number,
  direction: -1 | 1,
): BacklogBucket[] {
  const activeIndices = buckets.flatMap((bucket, index) => bucket.isDeleted ? [] : [index]);
  const sourceIndex = buckets.findIndex((bucket) => bucket.id === bucketId && !bucket.isDeleted);
  if (sourceIndex < 0) return buckets;

  const activePosition = activeIndices.indexOf(sourceIndex);
  const targetIndex = activeIndices[activePosition + direction];
  if (activePosition < 0 || targetIndex === undefined) return buckets;

  const next = [...buckets];
  [next[sourceIndex], next[targetIndex]] = [next[targetIndex], next[sourceIndex]];
  return next;
}

export function deleteBacklogBucket(buckets: BacklogBucket[], bucketId: number): BacklogBucket[] {
  const normalizedBuckets = ensureBacklogBuckets(buckets);
  const target = normalizedBuckets.find((bucket) => bucket.id === bucketId && !bucket.isDeleted);
  const inbox = getDefaultBacklogBucket(normalizedBuckets);
  if (!target || !inbox || target.id === inbox.id) return normalizedBuckets;

  const movedTaskIds = target.taskIds;
  return normalizedBuckets.map((bucket) => {
    if (bucket.id === target.id) {
      return { ...bucket, isDeleted: true, taskIds: [] };
    }
    if (bucket.id !== inbox.id) return bucket;
    const mergedTaskIds = [...bucket.taskIds];
    for (const taskId of movedTaskIds) {
      if (!mergedTaskIds.includes(taskId)) mergedTaskIds.push(taskId);
    }
    return { ...bucket, taskIds: mergedTaskIds };
  });
}

export function getTaskIdsInBacklogBuckets(buckets: BacklogBucket[]): Set<number> {
  return new Set(getActiveBacklogBuckets(buckets).flatMap((bucket) => bucket.taskIds));
}

export function getVerticalBacklogBucketIndex(
  bucketCount: number,
  bucketIndex: number,
  direction: -1 | 1,
  columns: number,
): number | null {
  const columnCount = Math.max(1, Math.min(5, Math.trunc(columns)));
  const targetIndex = bucketIndex + direction * columnCount;
  return targetIndex >= 0 && targetIndex < bucketCount ? targetIndex : null;
}

export function getHorizontalBacklogBucketIndex(
  bucketCount: number,
  bucketIndex: number,
  direction: -1 | 1,
  columns: number,
): number | null {
  const columnCount = Math.max(1, Math.min(5, Math.trunc(columns)));
  const row = Math.floor(bucketIndex / columnCount);
  const targetIndex = bucketIndex + direction;
  if (targetIndex < 0 || targetIndex >= bucketCount) return null;
  return Math.floor(targetIndex / columnCount) === row ? targetIndex : null;
}

export function getAdjacentBacklogBucketIndex(
  bucketCount: number,
  bucketIndex: number,
  direction: -1 | 1,
): number | null {
  const targetIndex = bucketIndex + direction;
  return targetIndex >= 0 && targetIndex < bucketCount ? targetIndex : null;
}

export function getBacklogMovesForDate(moves: TaskBacklogMove[], date: string): TaskBacklogMove[] {
  return moves.filter((move) => move.fromDate === date);
}

export function removeBacklogMoveNoticesForTask(
  moves: TaskBacklogMove[],
  taskId: number,
  fromDate: string,
): TaskBacklogMove[] {
  return moves.filter((move) => move.taskId !== taskId || move.fromDate !== fromDate);
}

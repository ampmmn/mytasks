export type TaskNumberLike = {
  id: number;
  taskNumber?: unknown;
};

export type NormalizedTaskNumbers<T extends TaskNumberLike> = {
  taskEntities: Record<number, T>;
  taskNumberSequence: number;
};

const isValidTaskNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value > 0;

// 次回採番値から指定件数分の連番を払い出す
export function allocateTaskNumbers(sequence: unknown, count: number): { numbers: number[]; nextSequence: number } {
  const start = isValidTaskNumber(sequence) ? sequence : 1;
  const safeCount = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  const numbers = Array.from({ length: safeCount }, (_, index) => start + index);
  return { numbers, nextSequence: start + safeCount };
}

// 既存タスクの番号を保持しつつ、未割当・重複・不整合を補正する
export function normalizeTaskNumbers<T extends TaskNumberLike>(
  taskEntities: Record<number, T>,
  storedSequence?: unknown,
): NormalizedTaskNumbers<T> {
  const entries = Object.entries(taskEntities).map(([key, task]) => ({
    key,
    numericKey: Number(key),
    task,
  }));
  entries.sort((left, right) => {
    const leftKey = Number.isFinite(left.numericKey) ? left.numericKey : Number.MAX_SAFE_INTEGER;
    const rightKey = Number.isFinite(right.numericKey) ? right.numericKey : Number.MAX_SAFE_INTEGER;
    return leftKey - rightKey || left.key.localeCompare(right.key);
  });

  const used = new Set<number>();
  const needsNumber = new Set<string>();
  let highest = 0;
  for (const entry of entries) {
    const value = entry.task.taskNumber;
    if (isValidTaskNumber(value) && !used.has(value)) {
      used.add(value);
      highest = Math.max(highest, value);
    } else {
      needsNumber.add(entry.key);
    }
  }

  const validStoredSequence = isValidTaskNumber(storedSequence) ? storedSequence : null;
  let nextSequence = Math.max(highest + 1, validStoredSequence ?? 1);
  const normalizedByKey = new Map<string, T>();
  for (const { key, task } of entries) {
    if (!needsNumber.has(key)) {
      normalizedByKey.set(key, task);
      continue;
    }
    const taskNumber = nextSequence;
    nextSequence += 1;
    normalizedByKey.set(key, { ...task, taskNumber });
  }

  const normalized: Record<number, T> = {};
  for (const [key, task] of Object.entries(taskEntities)) {
    normalized[Number(key)] = normalizedByKey.get(key) ?? task;
  }
  return { taskEntities: normalized, taskNumberSequence: nextSequence };
}

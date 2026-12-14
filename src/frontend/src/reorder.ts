export type DropPosition = "before" | "after";

export function insertItemsBefore<T>(items: T[], insertedItems: T[], anchorId: number | null, getId: (item: T) => number): T[] {
  if (insertedItems.length === 0) return items;
  if (anchorId === null) return [...items, ...insertedItems];

  const anchorIndex = items.findIndex((item) => getId(item) === anchorId);
  if (anchorIndex < 0) return [...items, ...insertedItems];
  return [...items.slice(0, anchorIndex), ...insertedItems, ...items.slice(anchorIndex)];
}

export function moveItemRelative<T>(
  items: T[],
  sourceId: number,
  targetId: number,
  getId: (item: T) => number,
  position: DropPosition,
): T[] {
  if (sourceId === targetId) return items;

  const sourceIndex = items.findIndex((item) => getId(item) === sourceId);
  const targetIndex = items.findIndex((item) => getId(item) === targetId);
  if (sourceIndex < 0 || targetIndex < 0) return items;

  const next = [...items];
  const [source] = next.splice(sourceIndex, 1);
  const adjustedTargetIndex = next.findIndex((item) => getId(item) === targetId);
  next.splice(adjustedTargetIndex + (position === "after" ? 1 : 0), 0, source);
  return next;
}

// 指定した項目を前後へ1つ移動する。一覧の端では何もしない。
export function moveItemByOffset<T>(items: T[], itemId: number, offset: number, getId: (item: T) => number): T[] {
  if (offset === 0) return items;
  const index = items.findIndex((item) => getId(item) === itemId);
  if (index < 0) return items;
  const targetIndex = index + offset;
  if (targetIndex < 0 || targetIndex >= items.length) return items;
  const next = [...items];
  [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
  return next;
}

export function moveItemRelativeAmongVisible<T>(
  items: T[],
  sourceId: number,
  targetId: number,
  getId: (item: T) => number,
  isVisible: (item: T) => boolean,
  position: DropPosition,
): T[] {
  const visibleItems = items.filter(isVisible);
  const movedVisibleItems = moveItemRelative(visibleItems, sourceId, targetId, getId, position);
  if (movedVisibleItems === visibleItems) return items;

  let visibleIndex = 0;
  return items.map((item) => isVisible(item) ? movedVisibleItems[visibleIndex++] : item);
}

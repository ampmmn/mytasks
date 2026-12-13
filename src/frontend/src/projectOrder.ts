import { moveItemRelativeAmongVisible, type DropPosition } from "./reorder.js";

type OrderedProject = {
  id: number;
  isEnded: boolean;
};

// 終了済みプロジェクトは表示されないため、利用中の並び順だけを入れ替える。
export function moveProjectRelative<T extends OrderedProject>(
  projects: T[],
  sourceId: number,
  targetId: number,
  position: DropPosition,
): T[] {
  return moveItemRelativeAmongVisible(
    projects,
    sourceId,
    targetId,
    (project) => project.id,
    (project) => !project.isEnded,
    position,
  );
}

import type { MenuView } from "./viewShortcuts";

export type PrimaryNavigationCountInput = {
  todayTasks: number;
  backlog: number;
  trash: number;
};

// 左メインメニューに表示する件数を返す。ルーチンタスクとタスクセットはカタログのため件数を表示しない。
export const getPrimaryNavigationCounts = ({ todayTasks, backlog, trash }: PrimaryNavigationCountInput): Partial<Record<MenuView, number>> => ({
  "今日のタスク": todayTasks,
  "バックログ": backlog,
  "ごみ箱": trash,
});

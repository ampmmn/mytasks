export type MenuView = "今日のタスク" | "レポート" | "カレンダー" | "ルーチンタスク" | "タスクセット" | "アプリ設定";

const menuViewsByShortcut: Record<string, MenuView> = {
  t: "今日のタスク",
  r: "レポート",
  c: "カレンダー",
  u: "ルーチンタスク",
  s: "タスクセット",
  a: "アプリ設定",
};

export const getMenuViewForShortcut = (prefix: string, key: string): MenuView | null =>
  prefix === "g" ? menuViewsByShortcut[key] ?? null : null;

// 完了・延期分を非表示フィルタリングのトグルショートカット(zh)を判定する。
// タスク一覧画面かつ過去日でない場合のみ有効とする。
export const isHideCompletedToggleShortcut = (
  prefix: string,
  key: string,
  isTaskView: boolean,
  isReadOnly: boolean,
): boolean => prefix === "z" && key === "h" && isTaskView && !isReadOnly;

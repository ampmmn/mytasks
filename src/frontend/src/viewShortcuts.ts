export type MenuView = "今日のタスク" | "レポート" | "カレンダー" | "ルーチンタスク" | "タスクセット" | "バックログ" | "アプリ設定";

const menuViewsByShortcut: Record<string, MenuView> = {
  t: "今日のタスク",
  r: "レポート",
  c: "カレンダー",
  u: "ルーチンタスク",
  s: "タスクセット",
  b: "バックログ",
  a: "アプリ設定",
};

export const getMenuViewForShortcut = (prefix: string, key: string): MenuView | null =>
  prefix === "g" ? menuViewsByShortcut[key] ?? null : null;

// バックログ画面のguは、バケット一覧へ戻る操作としてBacklogViewに委譲する。
export const shouldDelegateBacklogShortcut = (activeView: string, prefix: string, key: string): boolean =>
  activeView === "バックログ" && prefix === "g" && key === "u";

// gtで当日へ移動するのは、既にタスク画面に滞在している場合のみとする。
// 他画面からgtで戻る場合は選択中の日付を維持する。
export const shouldResetDateToToday = (nextView: MenuView | null, isTaskView: boolean): boolean =>
  nextView === "今日のタスク" && isTaskView;

// 完了・延期分を非表示フィルタリングのトグルショートカット(zh)を判定する。
// タスク一覧画面かつ過去日でない場合のみ有効とする。
export const isHideCompletedToggleShortcut = (
  prefix: string,
  key: string,
  isTaskView: boolean,
  isReadOnly: boolean,
): boolean => prefix === "z" && key === "h" && isTaskView && !isReadOnly;

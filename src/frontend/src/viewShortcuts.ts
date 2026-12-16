export type MenuView = "今日のタスク" | "検索" | "レポート" | "カレンダー" | "ルーチンタスク" | "タスクセット" | "バックログ" | "ごみ箱" | "アプリ設定";

export type PrimaryNavigationItem = {
  view: MenuView;
  icon: string;
};

// 左メニューの表示順とアイコン。絵文字はテキスト表示指定(U+FE0E)を付けてモノトーン表示を優先する。
export const primaryNavigationItems: readonly PrimaryNavigationItem[] = [
  { view: "今日のタスク", icon: "▦" },
  { view: "バックログ", icon: "◫" },
  { view: "検索", icon: "⌕" },
  { view: "レポート", icon: "▥" },
  { view: "カレンダー", icon: "▦" },
  { view: "ルーチンタスク", icon: "↻" },
  { view: "タスクセット", icon: "▤" },
  // ごみ箱の絵文字に異体字セレクタU+FE0Eを付けてテキスト表示を優先する。
  { view: "ごみ箱", icon: "\u{1F5D1}\uFE0E" },
  { view: "アプリ設定", icon: "⚙" },
];

const menuViewsByShortcut: Record<string, MenuView> = {
  t: "今日のタスク",
  f: "検索",
  r: "レポート",
  c: "カレンダー",
  u: "ルーチンタスク",
  s: "タスクセット",
  b: "バックログ",
  d: "ごみ箱",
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

export const canChangeDateWithShortcut = (activeView: string): boolean =>
  activeView === "今日のタスク" || activeView === "レポート";

export const shouldMoveReportToToday = (
  activeView: string,
  selectedDate: string,
  todayDate: string,
  prefix: string,
  key: string,
  shiftKey: boolean,
): boolean =>
  activeView === "レポート" && selectedDate !== todayDate && prefix === "g" && key === "t" && !shiftKey;

// 完了・延期分を非表示フィルタリングのトグルショートカット(zh)を判定する。
// タスク一覧画面かつ過去日でない場合のみ有効とする。
export const isHideCompletedToggleShortcut = (
  prefix: string,
  key: string,
  isTaskView: boolean,
  isReadOnly: boolean,
): boolean => prefix === "z" && key === "h" && isTaskView && !isReadOnly;

// タスク一覧で選択中タスクのURLを開くショートカット(Shift+U)を判定する。
export const isOpenTaskUrlShortcut = (key: string, shiftKey: boolean): boolean =>
  key.toLowerCase() === "u" && shiftKey;

// タスク挿入ショートカット(o / Shift+O)の挿入位置を返す。
// Vimに合わせて o は現在行の下(after)、Shift+O は現在行の上(before)とする。
export const getInsertPositionForShortcut = (
  key: string,
  shiftKey: boolean,
): "before" | "after" | null => {
  if (key !== "o") return null;
  return shiftKey ? "before" : "after";
};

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

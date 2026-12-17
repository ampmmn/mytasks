export type TaskComment = {
  id: number;
  text: string;
  createdAt: string;
};

// tプレフィックスで開くコメント入力ショートカット(tc)かどうかを判定する。
export function isTaskCommentShortcut(prefix: string, key: string, shiftKey: boolean): boolean {
  return prefix === "t" && !shiftKey && key.toLowerCase() === "c";
}

// 空白のみのコメントは登録・更新できないようにする。
export function isValidTaskCommentText(text: string): boolean {
  return text.trim().length > 0;
}

// 保存済みのコメント配列を検証し、不正な要素を除いて正規化する。
export function normalizeTaskComments(value: unknown): TaskComment[] {
  if (!Array.isArray(value)) return [];
  const usedIds = new Set<number>();
  const comments: TaskComment[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const raw = item as Record<string, unknown>;
    const id = Number(raw.id);
    if (!Number.isInteger(id) || id <= 0 || usedIds.has(id)) continue;
    if (typeof raw.text !== "string" || !isValidTaskCommentText(raw.text)) continue;
    if (typeof raw.createdAt !== "string" || raw.createdAt.trim().length === 0) continue;
    usedIds.add(id);
    comments.push({ id, text: raw.text, createdAt: raw.createdAt });
  }
  return comments;
}

// 既存コメントの最大IDの次のIDで新しいコメントを作成する。
export function createTaskComment(comments: readonly TaskComment[] | undefined, text: string, createdAt: string): TaskComment | null {
  if (!isValidTaskCommentText(text) || createdAt.trim().length === 0) return null;
  const nextId = (comments ?? []).reduce((maximum, comment) => Math.max(maximum, comment.id), 0) + 1;
  return { id: nextId, text, createdAt };
}

// コメント本文のみ更新し、作成日時は変更しない。
export function updateTaskComment(comments: readonly TaskComment[], commentId: number, text: string): TaskComment[] {
  if (!isValidTaskCommentText(text) || !comments.some((comment) => comment.id === commentId)) return [...comments];
  return comments.map((comment) => comment.id === commentId ? { ...comment, text } : comment);
}

// 対象のコメントを削除した新しい配列を返す。
export function deleteTaskComment(comments: readonly TaskComment[], commentId: number): TaskComment[] {
  return comments.filter((comment) => comment.id !== commentId);
}

export const ADD_COMMENT_NO_ACTIVE_TASK_MESSAGE = "コメント追加対象となる作業中タスクがありません";

// コマンドラインからのコメント追加要求メッセージかどうかを判定する。
export function isOpenCommentDialogMessage(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  return (value as { type?: unknown }).type === "open-comment-dialog";
}

// コマンドラインからのコメント追加要求に対して実行する内容を決める。
export function resolveAddCommentCommandAction(activeTask: { id: number; isDeleted?: boolean } | null | undefined):
  { type: "open"; taskId: number } | { type: "toast"; message: string } {
  if (!activeTask || activeTask.isDeleted === true) return { type: "toast", message: ADD_COMMENT_NO_ACTIVE_TASK_MESSAGE };
  return { type: "open", taskId: activeTask.id };
}

// コメントの作成日時を画面表示用のローカル日時文字列へ変換する。
export function formatTaskCommentTimestamp(createdAt: string): string {
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) return createdAt;
  return date.toLocaleString("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

// タスク一覧の右半分に表示するメモ欄で使う純粋関数群。

export type NotePaneTask = {
  isBacklogMoved?: boolean;
};

// バックログへ移動済みの行でもコメント確認・編集のためペインを開ける。
export function canShowNotePane(task: NotePaneTask | null | undefined): boolean {
  return Boolean(task);
}

// バックログへ移動済みの行はメモを読み取り専用にし、コメントのみ編集可能とする。
export function isNotePaneNoteReadOnly(task: NotePaneTask | null | undefined, isReadOnly: boolean): boolean {
  return isReadOnly || Boolean(task?.isBacklogMoved);
}

// メモ欄の表示・非表示を切り替えるショートカットかどうか。
export function isNotePaneToggleKey(key: string, shiftKey: boolean): boolean {
  return key.toLowerCase() === "y" && !shiftKey;
}

// メモ欄表示中のEscキーで実行する操作を返す。
export function getNotePaneEscapeAction(isNotePaneFocused: boolean): "focus-task-list" | "close-pane" {
  return isNotePaneFocused ? "focus-task-list" : "close-pane";
}

// フォーカスを外したときにタスクへ反映する必要があるかどうか。
export function shouldCommitNotePane(draft: string, committed: string): boolean {
  return draft !== committed;
}

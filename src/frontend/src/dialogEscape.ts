// Escキーがダイアログを閉じる操作として扱えるかを判定する。
// IME変換中のEscは変換取消を優先するため、ダイアログは閉じない。
export function shouldCloseDialogOnEscape(key: string, isComposing: boolean): boolean {
  return key === "Escape" && !isComposing;
}

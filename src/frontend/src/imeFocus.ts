type FocusTarget = {
  tagName?: unknown;
  type?: unknown;
} | null | undefined;

type ImeWebViewHost = {
  postMessage: (message: string) => void;
};

const TEXT_INPUT_TYPES = new Set([
  "text",
  "search",
  "email",
  "url",
  "tel",
  "password",
  "number",
  "date",
  "time",
  "datetime-local",
  "month",
  "week",
]);

// text/textarea（IME制御の対象）かどうかを判定する。
export function isTextEntryTarget(target: FocusTarget): boolean {
  if (!target || typeof target.tagName !== "string") return false;
  const tagName = target.tagName.toLowerCase();
  if (tagName === "textarea") return true;
  if (tagName !== "input") return false;
  const type = typeof target.type === "string" ? target.type.toLowerCase() : "text";
  return TEXT_INPUT_TYPES.has(type);
}

// 対象要素にフォーカスが移った/外れたときにIME無効化をホストへ依頼する。
export function notifyImeDisableOnFocus(target: FocusTarget, webview: ImeWebViewHost | null | undefined): boolean {
  if (!isTextEntryTarget(target) || !webview) return false;
  try {
    webview.postMessage(JSON.stringify({ type: "ime-disable" }));
    return true;
  } catch {
    return false;
  }
}

// アプリ起動時に一度だけ呼び、text/textareaのフォーカス変化を監視する。
export function installImeFocusBridge(
  webview: ImeWebViewHost | null | undefined,
  documentHost: Document | null | undefined = typeof document === "undefined" ? null : document,
): () => void {
  if (!webview || !documentHost) return () => {};

  const handleFocusChange = (event: FocusEvent) => {
    notifyImeDisableOnFocus(event.target as FocusTarget, webview);
  };
  documentHost.addEventListener("focusin", handleFocusChange, true);
  documentHost.addEventListener("focusout", handleFocusChange, true);
  return () => {
    documentHost.removeEventListener("focusin", handleFocusChange, true);
    documentHost.removeEventListener("focusout", handleFocusChange, true);
  };
}

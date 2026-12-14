import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import {
  buildExternalEditorRequest,
  createExternalEditorRequestId,
  decodeExternalEditorResult,
  isExternalEditorResult,
  type ExternalEditorSettings,
} from "./externalEditor";

type WebViewHost = {
  postMessage: (message: string) => void;
  addEventListener?: (type: "message", listener: (event: MessageEvent) => void) => void;
  removeEventListener?: (type: "message", listener: (event: MessageEvent) => void) => void;
};

const getWebViewHost = () => (window as Window & { chrome?: { webview?: WebViewHost } }).chrome?.webview;

type UseExternalNoteEditorOptions = {
  note: string;
  settings: ExternalEditorSettings;
  enabled: boolean;
  focusRef: RefObject<HTMLTextAreaElement | null>;
  onApply: (text: string) => void;
};

// メモ欄から外部エディタを起動し、編集結果をメモへ反映する共通処理。
export function useExternalNoteEditor({ note, settings, enabled, focusRef, onApply }: UseExternalNoteEditorOptions) {
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [flashNonce, setFlashNonce] = useState(0);
  const pendingIdRef = useRef<string | null>(null);
  const noteRef = useRef(note);
  const settingsRef = useRef(settings);
  const enabledRef = useRef(enabled);
  const onApplyRef = useRef(onApply);

  noteRef.current = note;
  settingsRef.current = settings;
  enabledRef.current = enabled;
  onApplyRef.current = onApply;

  useEffect(() => {
    const webview = getWebViewHost();
    if (!webview?.addEventListener) return;

    const handleExternalEditorMessage = (event: MessageEvent) => {
      const pending = pendingIdRef.current;
      if (!pending) return;
      const data = event.data as { type?: unknown; requestId?: unknown } | null;
      if (!data || data.type !== "external-editor-result" || typeof data.requestId !== "string" || data.requestId !== pending) return;
      if (!isExternalEditorResult(data)) {
        // 応答形式が不正でも待機モーダルが残らないようにする。
        pendingIdRef.current = null;
        setPendingId(null);
        setError("外部エディタの編集結果を読み込めませんでした。");
        requestAnimationFrame(() => focusRef.current?.focus());
        return;
      }
      const outcome = decodeExternalEditorResult(data, pending);
      if (outcome.kind === "ignored") return;
      pendingIdRef.current = null;
      setPendingId(null);
      if (outcome.kind === "text") {
        onApplyRef.current(outcome.text);
        setError("");
        setFlashNonce((current) => current + 1);
        requestAnimationFrame(() => {
          const textarea = focusRef.current;
          if (!textarea) return;
          textarea.focus();
          textarea.setSelectionRange(outcome.text.length, outcome.text.length);
        });
      } else {
        setError(outcome.error);
        requestAnimationFrame(() => focusRef.current?.focus());
      }
    };

    webview.addEventListener("message", handleExternalEditorMessage);
    return () => webview.removeEventListener?.("message", handleExternalEditorMessage);
  }, [focusRef]);

  const launch = useCallback(() => {
    if (!enabledRef.current || pendingIdRef.current) return;
    const webview = getWebViewHost();
    if (!webview) {
      setError("Mock画面では外部エディタを起動できません。");
      return;
    }
    const requestId = createExternalEditorRequestId();
    const request = buildExternalEditorRequest(requestId, noteRef.current, settingsRef.current);
    if (!request.message) {
      setError(request.error ?? "外部エディタを起動できません。");
      return;
    }

    setError("");
    pendingIdRef.current = requestId;
    setPendingId(requestId);
    try {
      webview.postMessage(JSON.stringify(request.message));
    } catch {
      pendingIdRef.current = null;
      setPendingId(null);
      setError("外部エディタを起動できませんでした。");
    }
  }, []);

  return { launch, isOpen: pendingId !== null, error, setError, flashNonce };
}

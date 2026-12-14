import { useEffect, useRef } from "react";
import { shouldCloseDialogOnEscape } from "./dialogEscape";

// ダイアログ表示中にEscキーが押されたらキャンセル（クローズ）するための共通フック。
// enabledがfalseの間はキー入力を監視しない。
export function useEscapeToClose(onClose: () => void, enabled = true) {
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!enabled) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!shouldCloseDialogOnEscape(event.key, event.isComposing || event.keyCode === 229)) return;
      event.preventDefault();
      onCloseRef.current();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [enabled]);
}

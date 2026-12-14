import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

type ExternalEditorBlockerProps = {
  open: boolean;
};

// 外部エディタの終了待ちであることを示し、その間のキー入力を遮断する。
export function ExternalEditorBlocker({ open }: ExternalEditorBlockerProps) {
  const blockerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    blockerRef.current?.focus();
    // 待機中はEscapeによるダイアログ終了やTab移動も含め、すべてのキー入力を遮断する。
    const blockKeyboard = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
    };
    window.addEventListener("keydown", blockKeyboard, true);
    window.addEventListener("keyup", blockKeyboard, true);
    return () => {
      window.removeEventListener("keydown", blockKeyboard, true);
      window.removeEventListener("keyup", blockKeyboard, true);
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div className="external-editor-blocker" role="dialog" aria-modal="true" aria-busy="true" aria-labelledby="external-editor-blocker-title" aria-describedby="external-editor-blocker-description" tabIndex={-1} ref={blockerRef} onMouseDown={(event) => event.stopPropagation()} onKeyDown={(event) => { event.preventDefault(); event.stopPropagation(); }} onKeyUp={(event) => { event.preventDefault(); event.stopPropagation(); }}>
      <div className="external-editor-blocker-card">
        <span className="external-editor-spinner" aria-hidden="true" />
        <h2 id="external-editor-blocker-title">外部エディタで編集中です</h2>
        <p id="external-editor-blocker-description">編集を終了すると自動的にメモへ反映されます。終了するまでこの画面は操作できません。</p>
      </div>
    </div>,
    document.body,
  );
}

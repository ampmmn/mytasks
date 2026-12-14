import { useEffect, useId, useRef, useState, type DragEvent, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react";
import { decodeNoteFileBytes, insertNoteText, validateNoteImportFiles } from "./noteImport";

type NoteFieldProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  rows?: number;
  readOnly?: boolean;
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
  onExternalEdit?: () => void;
  externalEditorAvailable?: boolean;
  externalEditorError?: string;
  flashNonce?: number;
  onBlur?: () => void;
};

function hasFileTransfer(event: DragEvent<HTMLElement>) {
  return Array.from(event.dataTransfer.types).includes("Files");
}

export function NoteField({ label, value, onChange, placeholder, rows = 2, readOnly = false, textareaRef, onExternalEdit, externalEditorAvailable = false, externalEditorError = "", flashNonce = 0, onBlur }: NoteFieldProps) {
  const internalRef = useRef<HTMLTextAreaElement>(null);
  const targetRef = textareaRef ?? internalRef;
  const [isDragActive, setIsDragActive] = useState(false);
  const [importError, setImportError] = useState("");
  const errorId = useId();

  useEffect(() => {
    if (!flashNonce) return;
    const element = targetRef.current;
    if (!element || typeof element.animate !== "function") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    element.animate(
      [
        { boxShadow: "0 0 0 3px rgba(120, 101, 213, 0.45)" },
        { boxShadow: "0 0 0 0 rgba(120, 101, 213, 0)" },
      ],
      { duration: 700, easing: "ease-out" },
    );
  }, [flashNonce, targetRef]);

  const handleExternalEditorShortcut = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (!onExternalEdit) return;
    if (event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey && event.key.toLowerCase() === "i" && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.stopPropagation();
      onExternalEdit();
    }
  };

  const handleDragEnter = (event: DragEvent<HTMLLabelElement>) => {
    if (readOnly || !hasFileTransfer(event)) return;
    event.preventDefault();
    event.stopPropagation();
    setIsDragActive(true);
  };

  const handleDragOver = (event: DragEvent<HTMLLabelElement>) => {
    if (readOnly || !hasFileTransfer(event)) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "copy";
    setIsDragActive(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLLabelElement>) => {
    if (readOnly) return;
    const relatedTarget = event.relatedTarget;
    if (relatedTarget instanceof Node && event.currentTarget.contains(relatedTarget)) return;
    event.preventDefault();
    event.stopPropagation();
    setIsDragActive(false);
  };

  const handleDrop = async (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragActive(false);
    if (readOnly) return;

    const files = Array.from(event.dataTransfer.files);
    const validationError = validateNoteImportFiles(files);
    if (validationError) {
      setImportError(validationError);
      return;
    }
    if (files.length === 0) return;

    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await files[0].arrayBuffer());
    } catch {
      setImportError("テキストファイルとして読み込めませんでした。");
      return;
    }

    const decoded = decodeNoteFileBytes(bytes);
    if (decoded.error !== undefined) {
      setImportError(decoded.error);
      return;
    }

    const element = targetRef.current;
    const currentValue = element?.value ?? value;
    const isFocused = element !== null && document.activeElement === element;
    const start = isFocused ? element.selectionStart : currentValue.length;
    const end = isFocused ? element.selectionEnd : currentValue.length;
    const inserted = insertNoteText(currentValue, decoded.text, start, end);

    setImportError("");
    onChange(inserted.value);
    requestAnimationFrame(() => {
      const textarea = targetRef.current;
      if (!textarea) return;
      textarea.focus();
      textarea.setSelectionRange(inserted.caret, inserted.caret);
    });
  };

  const handleChange = (nextValue: string) => {
    setImportError("");
    onChange(nextValue);
  };

  const className = `form-field note-field${isDragActive ? " note-field--drop-active" : ""}`;

  return <label className={className} onDragEnter={handleDragEnter} onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={handleDrop}>
    <span>{label}{!readOnly && <small>ファイルをドロップで取り込み（65,535バイトまで）</small>}{!readOnly && externalEditorAvailable && <small>Ctrl+Iで外部エディタ</small>}</span>
    <textarea
      ref={targetRef}
      rows={rows}
      readOnly={readOnly}
      value={value}
      onChange={(event) => handleChange(event.target.value)}
      onKeyDown={handleExternalEditorShortcut}
      onBlur={onBlur}
      placeholder={placeholder}
      aria-invalid={importError || externalEditorError ? true : undefined}
      aria-describedby={importError ? errorId : undefined}
    />
    {importError && <span id={errorId} className="task-form-error note-field-error" role="alert">{importError}</span>}
    {externalEditorError && <span className="task-form-error note-field-error" role="alert">{externalEditorError}</span>}
  </label>;
}

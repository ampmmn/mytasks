import type { RefObject } from "react";
import { ExternalEditorBlocker } from "./ExternalEditorBlocker";
import { isExternalEditorConfigured, type ExternalEditorSettings } from "./externalEditor";
import { NoteField } from "./NoteField";
import { useExternalNoteEditor } from "./useExternalNoteEditor";
import type { TaskComment } from "./comments";
import { TaskCommentSection } from "./TaskCommentSection";
import "./taskNotePane.css";

type TaskNotePaneProps = {
  taskName: string;
  value: string;
  readOnly: boolean;
  comments: readonly TaskComment[];
  commentsReadOnly?: boolean;
  externalEditor: ExternalEditorSettings;
  paneRef: RefObject<HTMLElement | null>;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  onChange: (value: string) => void;
  onCommit: () => void;
  onApplyExternal: (text: string) => void;
  onUpdateComment: (commentId: number, text: string) => void;
  onDeleteComment: (commentId: number) => void;
  onClose: () => void;
};

export function TaskNotePane({ taskName, value, readOnly, comments, commentsReadOnly = readOnly, externalEditor, paneRef, textareaRef, onChange, onCommit, onApplyExternal, onUpdateComment, onDeleteComment, onClose }: TaskNotePaneProps) {
  const externalNoteEditor = useExternalNoteEditor({
    note: value,
    settings: externalEditor,
    enabled: !readOnly,
    focusRef: textareaRef,
    onApply: onApplyExternal,
  });

  return <aside ref={paneRef} className="task-panel task-note-pane" aria-label="タスクメモ">
    <div className="task-panel-heading task-note-pane-heading">
      <div className="task-panel-title"><h2>メモ</h2><span className="task-total task-note-pane-name" title={taskName}>{taskName}</span></div>
      <button type="button" className="dialog-close" onClick={onClose} aria-label="メモ欄を閉じる" title="メモ欄を閉じる（Esc）">×</button>
    </div>
    <div className="task-note-pane-body">
      <NoteField label={readOnly ? "メモ（読み取り専用）" : "メモ"} value={value} onChange={onChange} onBlur={onCommit} readOnly={readOnly} rows={18} placeholder="タスクの補足情報" textareaRef={textareaRef} onExternalEdit={externalNoteEditor.launch} externalEditorAvailable={!readOnly && isExternalEditorConfigured(externalEditor)} externalEditorError={externalNoteEditor.error} flashNonce={externalNoteEditor.flashNonce} />
      <TaskCommentSection comments={comments} readOnly={commentsReadOnly} onUpdate={onUpdateComment} onDelete={onDeleteComment} />
    </div>
    <ExternalEditorBlocker open={externalNoteEditor.isOpen} />
  </aside>;
}

import { useState, type FormEvent } from "react";
import { isValidTaskCommentText } from "./comments";
import "./taskComments.css";

type TaskCommentDialogProps = {
  taskName: string;
  onConfirm: (text: string) => void;
  onClose: () => void;
};

export function TaskCommentDialog({ taskName, onConfirm, onClose }: TaskCommentDialogProps) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const canSubmit = isValidTaskCommentText(text);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit) {
      setError("コメントを入力してください。");
      return;
    }
    setError("");
    onConfirm(text);
  };

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <form className="task-dialog task-comment-dialog" role="dialog" aria-modal="true" aria-labelledby="task-comment-dialog-title" onSubmit={submit} onKeyDown={(event) => {
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) {
        event.preventDefault();
        event.currentTarget.requestSubmit();
      }
    }}>
      <div className="dialog-heading">
        <div><span className="dialog-kicker">TASK COMMENT</span><h2 id="task-comment-dialog-title">コメントを追加</h2></div>
        <button type="button" className="dialog-close" onClick={onClose} aria-label="閉じる">×</button>
      </div>
      <p className="dialog-description task-comment-dialog-task" title={taskName}>{taskName}</p>
      <label className="form-field task-comment-dialog-field">
        <span>コメント</span>
        <textarea autoFocus aria-label="コメント" rows={5} value={text} onChange={(event) => { setText(event.target.value); setError(""); }} placeholder="コメントを入力してください" aria-invalid={error ? true : undefined} />
      </label>
      {error && <p className="task-form-error" role="alert">{error}</p>}
      <div className="dialog-footer">
        <span className="required-note">Ctrl+Enterで決定 ・ Escでキャンセル</span>
        <div>
          <button type="button" className="cancel-button" onClick={onClose}>キャンセル</button>
          <button type="submit" className="primary-button" disabled={!canSubmit}>決定</button>
        </div>
      </div>
    </form>
  </div>;
}

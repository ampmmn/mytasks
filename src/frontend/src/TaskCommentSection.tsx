import { useState, type FormEvent } from "react";
import { splitCommentLinks } from "./commentLinks";
import { formatTaskCommentTimestamp, isValidTaskCommentText, type TaskComment } from "./comments";
import { openExternalUrl } from "./externalUrl";

type TaskCommentSectionProps = {
  comments: readonly TaskComment[];
  readOnly: boolean;
  onUpdate: (commentId: number, text: string) => void;
  onDelete: (commentId: number) => void;
};

export function TaskCommentSection({ comments, readOnly, onUpdate, onDelete }: TaskCommentSectionProps) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingText, setEditingText] = useState("");
  const [error, setError] = useState("");

  const startEditing = (comment: TaskComment) => {
    setEditingId(comment.id);
    setEditingText(comment.text);
    setError("");
  };

  const cancelEditing = () => {
    setEditingId(null);
    setEditingText("");
    setError("");
  };

  const saveEditing = (event: FormEvent<HTMLFormElement>, commentId: number) => {
    event.preventDefault();
    if (!isValidTaskCommentText(editingText)) {
      setError("コメントを入力してください。");
      return;
    }
    onUpdate(commentId, editingText);
    cancelEditing();
  };

  const deleteComment = (comment: TaskComment) => {
    if (!window.confirm("このコメントを削除しますか？")) return;
    if (editingId === comment.id) cancelEditing();
    onDelete(comment.id);
  };

  return <section className="task-comments" aria-label="コメント">
    <div className="task-comments-heading">
      <h3>コメント</h3>
      <span className="task-total">{comments.length} 件</span>
    </div>
    {comments.length === 0
      ? <p className="task-comments-empty">コメントはありません。</p>
      : <ol className="task-comment-list">
        {comments.map((comment) => {
          const isEditing = editingId === comment.id;
          const timestamp = formatTaskCommentTimestamp(comment.createdAt);
          return <li className="task-comment-item" key={comment.id}>
            <div className="task-comment-meta">
              <time dateTime={comment.createdAt} title={comment.createdAt}>{timestamp}</time>
              {!readOnly && !isEditing && <div className="task-comment-actions">
                <button type="button" onClick={() => startEditing(comment)} aria-label={`${timestamp}のコメントを編集`}>編集</button>
                <button type="button" className="task-comment-delete" onClick={() => deleteComment(comment)} aria-label={`${timestamp}のコメントを削除`}>削除</button>
              </div>}
            </div>
            {isEditing
              ? <form className="task-comment-edit-form" onSubmit={(event) => saveEditing(event, comment.id)}>
                <textarea autoFocus aria-label="コメントを編集" rows={3} value={editingText} onChange={(event) => { setEditingText(event.target.value); setError(""); }} aria-invalid={error ? true : undefined} />
                {error && <p className="task-form-error" role="alert">{error}</p>}
                <div className="task-comment-edit-actions">
                  <button type="button" className="cancel-button" onClick={cancelEditing}>キャンセル</button>
                  <button type="submit" className="primary-button" disabled={!isValidTaskCommentText(editingText)}>保存</button>
                </div>
              </form>
              : <p className="task-comment-text">
                {splitCommentLinks(comment.text).map((segment, index) => segment.type === "link"
                  ? <a key={index} href={segment.url} onClick={(event) => openExternalUrl(event, segment.url)}>{segment.text}</a>
                  : <span key={index}>{segment.text}</span>)}
              </p>}
          </li>;
        })}
      </ol>}
  </section>;
}

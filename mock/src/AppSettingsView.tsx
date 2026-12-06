import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { SettingsEntry } from "./appSettings";

type ManagedNameListProps = {
  title: string;
  description: string;
  entries: SettingsEntry[];
  addLabel: string;
  onAdd: (name: string) => void;
  onRename: (id: number, name: string) => void;
  onDelete: (id: number) => void;
  onRestore: (id: number) => void;
  canDelete?: (entry: SettingsEntry) => boolean;
  accessory?: ReactNode;
};

function ManagedNameList({ title, description, entries, addLabel, onAdd, onRename, onDelete, onRestore, canDelete, accessory }: ManagedNameListProps) {
  const [newName, setNewName] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingName, setEditingName] = useState("");
  const [error, setError] = useState("");
  const activeEntries = entries.filter((entry) => !entry.isDeleted);
  const deletedEntries = entries.filter((entry) => entry.isDeleted);

  const validateName = (value: string, exceptId?: number) => {
    const name = value.trim();
    if (!name) return "名前を入力してください。";
    if (entries.some((entry) => entry.id !== exceptId && entry.name.toLocaleLowerCase("ja") === name.toLocaleLowerCase("ja"))) {
      return "同じ名前が既にあります。";
    }
    return "";
  };

  const addEntry = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validationError = validateName(newName);
    if (validationError) {
      setError(validationError);
      return;
    }
    onAdd(newName.trim());
    setNewName("");
    setError("");
  };

  const renameEntry = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (editingId === null) return;
    const validationError = validateName(editingName, editingId);
    if (validationError) {
      setError(validationError);
      return;
    }
    onRename(editingId, editingName.trim());
    setEditingId(null);
    setEditingName("");
    setError("");
  };

  return <section className="admin-card settings-card">
    <div className="admin-card-heading settings-card-heading"><div><h2>{title}</h2><p>{description}</p></div>{accessory}</div>
    <form className="settings-add-form" onSubmit={addEntry}>
      <label className="settings-field"><span>{addLabel}</span><input value={newName} maxLength={40} onChange={(event) => { setNewName(event.target.value); setError(""); }} placeholder="名前を入力" /></label>
      <button type="submit" className="primary-button">追加</button>
    </form>
    {error && <p className="settings-error" role="alert">{error}</p>}
    <ul className="settings-entry-list">
      {activeEntries.map((entry) => <li className="settings-entry" key={entry.id}>
        {editingId === entry.id ? <form className="settings-rename-form" onSubmit={renameEntry}>
          <input autoFocus aria-label={`${entry.name}の新しい名前`} value={editingName} maxLength={40} onChange={(event) => { setEditingName(event.target.value); setError(""); }} />
          <button type="submit" className="primary-button">保存</button>
          <button type="button" className="cancel-button" onClick={() => { setEditingId(null); setError(""); }}>取消</button>
        </form> : <>
          <span className="settings-entry-name">{entry.name}</span>
          <div className="settings-entry-actions"><button type="button" className="text-button" onClick={() => { setEditingId(entry.id); setEditingName(entry.name); setError(""); }}>名前変更</button><button type="button" className="settings-delete-button" disabled={canDelete ? !canDelete(entry) : false} title={canDelete && !canDelete(entry) ? "少なくとも1件は登録が必要です。" : undefined} onClick={() => onDelete(entry.id)}>削除</button></div>
        </>}
      </li>)}
      {activeEntries.length === 0 && <li className="settings-empty">登録されていません。</li>}
    </ul>
    {deletedEntries.length > 0 && <details className="settings-deleted-list">
      <summary>削除済み（{deletedEntries.length}）</summary>
      <ul className="settings-entry-list">{deletedEntries.map((entry) => <li className="settings-entry is-deleted" key={entry.id}><span className="settings-entry-name">{entry.name}</span><button type="button" className="text-button" onClick={() => onRestore(entry.id)}>復元</button></li>)}</ul>
    </details>}
  </section>;
}

type AppSettingsViewProps = {
  defaultPlannedEndTime: string;
  onDefaultPlannedEndTimeChange: (value: string) => void;
  defaultTaskEstimateMinutes: number;
  onDefaultTaskEstimateMinutesChange: (value: number) => void;
  workplaces: SettingsEntry[];
  defaultWorkplace: string;
  onDefaultWorkplaceChange: (name: string) => void;
  onAddWorkplace: (name: string) => void;
  onRenameWorkplace: (id: number, name: string) => void;
  onDeleteWorkplace: (id: number) => void;
  onRestoreWorkplace: (id: number) => void;
  tags: SettingsEntry[];
  onAddTag: (name: string) => void;
  onRenameTag: (id: number, name: string) => void;
  onDeleteTag: (id: number) => void;
  onRestoreTag: (id: number) => void;
  databasePath: string;
  onDatabasePathChange: (path: string) => void;
};

export function AppSettingsView({ defaultPlannedEndTime, onDefaultPlannedEndTimeChange, defaultTaskEstimateMinutes, onDefaultTaskEstimateMinutesChange, workplaces, defaultWorkplace, onDefaultWorkplaceChange, onAddWorkplace, onRenameWorkplace, onDeleteWorkplace, onRestoreWorkplace, tags, onAddTag, onRenameTag, onDeleteTag, onRestoreTag, databasePath, onDatabasePathChange }: AppSettingsViewProps) {
  const [databasePathDraft, setDatabasePathDraft] = useState(databasePath);
  const [databasePathSaved, setDatabasePathSaved] = useState(true);
  const [taskEstimateDraft, setTaskEstimateDraft] = useState(String(defaultTaskEstimateMinutes));
  const [vacuumMessage, setVacuumMessage] = useState("");
  const activeWorkplaces = workplaces.filter((workplace) => !workplace.isDeleted);
  useEffect(() => setTaskEstimateDraft(String(defaultTaskEstimateMinutes)), [defaultTaskEstimateMinutes]);

  const commitTaskEstimate = () => {
    const value = Number(taskEstimateDraft);
    if (Number.isInteger(value) && value > 0) {
      onDefaultTaskEstimateMinutesChange(value);
      setTaskEstimateDraft(String(value));
    } else {
      setTaskEstimateDraft(String(defaultTaskEstimateMinutes));
    }
  };

  const updateDatabasePathDraft = (value: string) => {
    setDatabasePathDraft(value);
    setDatabasePathSaved(value === databasePath);
  };

  return <section className="admin-page settings-page">
    <div className="page-heading admin-page-heading"><div className="heading-copy"><h1>アプリ設定</h1><p>アプリ全体で使用する既定値や一覧を管理します。</p></div></div>
    <div className="settings-grid">
      <section className="admin-card settings-card">
        <div className="admin-card-heading settings-card-heading"><div><h2>予定終業時刻</h2><p>日ごとに個別の時刻が設定されている場合は、その設定が優先されます。</p></div></div>
        <label className="settings-time-field"><span>デフォルトの予定終業時刻</span><input type="time" value={defaultPlannedEndTime} onChange={(event) => onDefaultPlannedEndTimeChange(event.target.value)} /></label>
        <p className="settings-help-text">今日のタスク画面で、日ごとの予定終業時刻に上書きできます。</p>
      </section>

      <section className="admin-card settings-card">
        <div className="admin-card-heading settings-card-heading"><div><h2>タスク見積所要時間</h2><p>新規タスクと新規ルーチンタスクを作成するときの初期値です。</p></div></div>
        <label className="settings-time-field"><span>デフォルトの見積所要時間（分）</span><input type="number" min="1" step="1" value={taskEstimateDraft} onChange={(event) => setTaskEstimateDraft(event.target.value)} onBlur={commitTaskEstimate} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} /></label>
        <p className="settings-help-text">1分以上の整数を指定してください。作成後はタスクごとに変更できます。</p>
      </section>

      <ManagedNameList title="作業場所" description="カレンダーやルーチンタスクで使用します。デフォルトを先頭に、他は名前順で表示します。削除した場所は既存データに残ります。" entries={workplaces} addLabel="作業場所を追加" onAdd={onAddWorkplace} onRename={onRenameWorkplace} onDelete={onDeleteWorkplace} onRestore={onRestoreWorkplace} canDelete={() => activeWorkplaces.length > 1} accessory={<label className="settings-default-place"><span>デフォルト</span><select value={defaultWorkplace} onChange={(event) => onDefaultWorkplaceChange(event.target.value)}>{activeWorkplaces.map((place) => <option value={place.name} key={place.id}>{place.name}</option>)}</select></label>} />

      <ManagedNameList title="タグ一覧" description="タスクやルーチンタスクに付けるタグを管理します。既存のタグを変更すると、関連する項目にも反映されます。" entries={tags} addLabel="タグを追加" onAdd={onAddTag} onRename={onRenameTag} onDelete={onDeleteTag} onRestore={onRestoreTag} />

      <section className="admin-card settings-card database-settings-card">
        <div className="admin-card-heading settings-card-heading"><div><h2>データベース設定</h2><p>Mockでは実際のデータ保存やデータベース操作は行いません。</p></div><span className="settings-mock-badge">MOCK</span></div>
        <form className="settings-database-form" onSubmit={(event) => { event.preventDefault(); onDatabasePathChange(databasePathDraft.trim()); setDatabasePathDraft(databasePathDraft.trim()); setDatabasePathSaved(true); }}>
          <label className="settings-field"><span>保存先パス</span><input value={databasePathDraft} onChange={(event) => updateDatabasePathDraft(event.target.value)} spellCheck={false} /></label>
          <button type="submit" className="primary-button" disabled={!databasePathDraft.trim() || databasePathSaved}>保存</button>
        </form>
        <p className="settings-help-text">デフォルト: ~/.config/mytasks/data.sqlite3</p>
        <div className="settings-vacuum-row"><div><strong>データベースファイルの掃除</strong><p>不要領域を整理してデータベースを最適化します。</p></div><button type="button" className="secondary-button" onClick={() => setVacuumMessage("Mock操作を完了しました。データベースには変更を加えていません。")}>掃除を実行</button></div>
        {vacuumMessage && <p className="settings-status" role="status">{vacuumMessage}</p>}
      </section>
    </div>
    <footer className="page-footer"><span>mytasks <b>·</b> 自分のペースで進めよう</span><span>モック画面 <b>·</b> 設定はブラウザー内の仮データです</span></footer>
  </section>;
}

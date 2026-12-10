import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { Project } from "./AdminViews";
import { projectColorOptions, workplaceMarkerColorOptions, type AppTheme, type BreakPeriod, type PriorityEntry, type ProjectColor, type SettingsEntry, type WorkplaceMarkerColor, type WorkplaceSettingsEntry } from "./appSettings";
import { vacuumDatabase } from "./api";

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
  renderEntryAccessory?: (entry: SettingsEntry) => ReactNode;
};

function ManagedNameList({ title, description, entries, addLabel, onAdd, onRename, onDelete, onRestore, canDelete, accessory, renderEntryAccessory }: ManagedNameListProps) {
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
          {renderEntryAccessory?.(entry)}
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

type PrioritySettingsProps = {
  priorities: PriorityEntry[];
  defaultPriorityId: number;
  onDefaultPriorityChange: (id: number) => void;
  onAdd: (name: string, description: string) => void;
  onUpdate: (id: number, name: string, description: string) => void;
  onDelete: (id: number) => void;
  onRestore: (id: number) => void;
  onMove: (id: number, direction: -1 | 1) => void;
};

function PrioritySettings({ priorities, defaultPriorityId, onDefaultPriorityChange, onAdd, onUpdate, onDelete, onRestore, onMove }: PrioritySettingsProps) {
  const [newName, setNewName] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingName, setEditingName] = useState("");
  const [editingDescription, setEditingDescription] = useState("");
  const [error, setError] = useState("");
  const activePriorities = [...priorities].filter((priority) => !priority.isDeleted).sort((left, right) => left.sortOrder - right.sortOrder);
  const deletedPriorities = priorities.filter((priority) => priority.isDeleted);

  const validate = (nameValue: string, exceptId?: number) => {
    const name = nameValue.trim();
    if (!name) return "優先度名を入力してください。";
    if (priorities.some((priority) => priority.id !== exceptId && priority.name.toLocaleLowerCase("ja") === name.toLocaleLowerCase("ja"))) {
      return "同じ優先度名が既にあります。";
    }
    return "";
  };

  const addPriority = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validationError = validate(newName);
    if (validationError) {
      setError(validationError);
      return;
    }
    onAdd(newName.trim(), newDescription.trim());
    setNewName("");
    setNewDescription("");
    setError("");
  };

  const savePriority = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (editingId === null) return;
    const validationError = validate(editingName, editingId);
    if (validationError) {
      setError(validationError);
      return;
    }
    onUpdate(editingId, editingName.trim(), editingDescription.trim());
    setEditingId(null);
    setError("");
  };

  return <section className="admin-card settings-card priority-settings-card">
    <div className="admin-card-heading settings-card-heading"><div><h2>優先度</h2><p>優先度の名称・説明・表示順を管理します。タスク一覧の手動の並び順には影響しません。</p></div></div>
    <label className="settings-default-priority"><span>新規タスク・ルーチンタスクの既定値</span><select value={defaultPriorityId} onChange={(event) => onDefaultPriorityChange(Number(event.target.value))}>{activePriorities.map((priority) => <option value={priority.id} key={priority.id}>{priority.name}</option>)}</select></label>
    <form className="priority-add-form" onSubmit={addPriority}>
      <label className="settings-field"><span>優先度を追加</span><input value={newName} maxLength={40} onChange={(event) => { setNewName(event.target.value); setError(""); }} placeholder="例：緊急" /></label>
      <label className="settings-field"><span>説明</span><input value={newDescription} maxLength={120} onChange={(event) => setNewDescription(event.target.value)} placeholder="任意" /></label>
      <button type="submit" className="primary-button">追加</button>
    </form>
    {error && <p className="settings-error" role="alert">{error}</p>}
    <ol className="priority-entry-list">
      {activePriorities.map((priority, index) => <li className="priority-entry" key={priority.id}>
        {editingId === priority.id ? <form className="priority-edit-form" onSubmit={savePriority}>
          <label className="settings-field"><span>優先度名</span><input autoFocus value={editingName} maxLength={40} onChange={(event) => { setEditingName(event.target.value); setError(""); }} /></label>
          <label className="settings-field"><span>説明</span><input value={editingDescription} maxLength={120} onChange={(event) => setEditingDescription(event.target.value)} /></label>
          <div className="priority-entry-actions"><button type="submit" className="primary-button">保存</button><button type="button" className="cancel-button" onClick={() => { setEditingId(null); setError(""); }}>取消</button></div>
        </form> : <>
          <span className="priority-order">{index + 1}</span>
          <span className="priority-entry-copy"><strong>{priority.name}</strong><small>{priority.description || "説明なし"}</small>{priority.id === defaultPriorityId && <small className="priority-default-label">既定</small>}</span>
          <div className="priority-entry-actions">
            <button type="button" className="text-button" aria-label={`${priority.name}を上へ`} title="上へ" disabled={index === 0} onClick={() => onMove(priority.id, -1)}>↑</button>
            <button type="button" className="text-button" aria-label={`${priority.name}を下へ`} title="下へ" disabled={index === activePriorities.length - 1} onClick={() => onMove(priority.id, 1)}>↓</button>
            <button type="button" className="text-button" onClick={() => { setEditingId(priority.id); setEditingName(priority.name); setEditingDescription(priority.description); setError(""); }}>編集</button>
            <button type="button" className="settings-delete-button" disabled={activePriorities.length <= 1 || priority.id === defaultPriorityId} title={priority.id === defaultPriorityId ? "先に既定優先度を変更してください。" : activePriorities.length <= 1 ? "有効な優先度を1件以上残してください。" : undefined} onClick={() => onDelete(priority.id)}>削除</button>
          </div>
        </>}
      </li>)}
    </ol>
    {deletedPriorities.length > 0 && <details className="settings-deleted-list">
      <summary>削除済み（{deletedPriorities.length}）</summary>
      <ul className="priority-deleted-list">{deletedPriorities.map((priority) => <li className="priority-deleted-entry" key={priority.id}><span><strong>{priority.name}</strong><small>{priority.description || "説明なし"}</small></span><button type="button" className="text-button" onClick={() => onRestore(priority.id)}>復元</button></li>)}</ul>
    </details>}
  </section>;
}

type BreakPeriodSettingsProps = {
  periods: BreakPeriod[];
  onAdd: (name: string, startTime: string, endTime: string) => void;
  onUpdate: (id: number, name: string, startTime: string, endTime: string) => void;
  onDelete: (id: number) => void;
};

const clockMinutes = (value: string) => {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours <= 23 && minutes <= 59 ? hours * 60 + minutes : null;
};

function validateBreakPeriod(nameValue: string, startTime: string, endTime: string, periods: BreakPeriod[], exceptId?: number) {
  const name = nameValue.trim();
  const start = clockMinutes(startTime);
  const end = clockMinutes(endTime);
  if (!name) return "休憩時間の名称を入力してください。";
  if (start === null || end === null) return "開始時刻と終了時刻を入力してください。";
  if (start >= end) return "終了時刻は開始時刻より後にしてください。";
  if (periods.some((period) => period.id !== exceptId && period.name.toLocaleLowerCase("ja") === name.toLocaleLowerCase("ja"))) {
    return "同じ名称の休憩時間が既にあります。";
  }
  const overlaps = periods.some((period) => {
    if (period.id === exceptId) return false;
    const otherStart = clockMinutes(period.startTime);
    const otherEnd = clockMinutes(period.endTime);
    return otherStart !== null && otherEnd !== null && start < otherEnd && otherStart < end;
  });
  return overlaps ? "休憩時間が既存の時間帯と重複しています。" : "";
}

function BreakPeriodSettings({ periods, onAdd, onUpdate, onDelete }: BreakPeriodSettingsProps) {
  const [newName, setNewName] = useState("");
  const [newStartTime, setNewStartTime] = useState("");
  const [newEndTime, setNewEndTime] = useState("");
  const [error, setError] = useState("");
  const sortedPeriods = [...periods].sort((left, right) => left.startTime.localeCompare(right.startTime));

  const addPeriod = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validationError = validateBreakPeriod(newName, newStartTime, newEndTime, periods);
    if (validationError) {
      setError(validationError);
      return;
    }
    onAdd(newName.trim(), newStartTime, newEndTime);
    setNewName("");
    setError("");
  };

  return <section className="admin-card settings-card break-period-settings-card">
    <div className="admin-card-heading settings-card-heading"><div><h2>休憩時間</h2><p>毎日繰り返す休憩時間です。見込時刻と今日の見積合計に反映します。</p></div></div>
    <form className="break-period-add-form" onSubmit={addPeriod}>
      <label className="settings-field"><span>名称</span><input required value={newName} maxLength={40} onChange={(event) => { setNewName(event.target.value); setError(""); }} placeholder="例：昼休み" /></label>
      <label className="settings-field"><span>開始</span><input required type="time" value={newStartTime} onChange={(event) => { setNewStartTime(event.target.value); setError(""); }} /></label>
      <label className="settings-field"><span>終了</span><input required type="time" value={newEndTime} onChange={(event) => { setNewEndTime(event.target.value); setError(""); }} /></label>
      <button type="submit" className="primary-button">追加</button>
    </form>
    {error && <p className="settings-error" role="alert">{error}</p>}
    <ul className="break-period-list">
      {sortedPeriods.map((period) => <BreakPeriodRow key={period.id} period={period} periods={periods} onUpdate={onUpdate} onDelete={onDelete} />)}
      {sortedPeriods.length === 0 && <li className="settings-empty">休憩時間は設定されていません。</li>}
    </ul>
    <p className="settings-help-text">時間帯は同日内で設定してください。重複する時間帯は登録できません。</p>
  </section>;
}

type BreakPeriodRowProps = {
  period: BreakPeriod;
  periods: BreakPeriod[];
  onUpdate: (id: number, name: string, startTime: string, endTime: string) => void;
  onDelete: (id: number) => void;
};

function BreakPeriodRow({ period, periods, onUpdate, onDelete }: BreakPeriodRowProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [name, setName] = useState(period.name);
  const [startTime, setStartTime] = useState(period.startTime);
  const [endTime, setEndTime] = useState(period.endTime);
  const [error, setError] = useState("");

  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validationError = validateBreakPeriod(name, startTime, endTime, periods, period.id);
    if (validationError) {
      setError(validationError);
      return;
    }
    onUpdate(period.id, name.trim(), startTime, endTime);
    setIsEditing(false);
    setError("");
  };

  const cancel = () => {
    setName(period.name);
    setStartTime(period.startTime);
    setEndTime(period.endTime);
    setError("");
    setIsEditing(false);
  };

  return <li className="break-period-entry">
    {isEditing ? <form className="break-period-edit-form" onSubmit={save}>
      <label className="settings-field"><span>名称</span><input required autoFocus value={name} maxLength={40} onChange={(event) => { setName(event.target.value); setError(""); }} /></label>
      <label className="settings-field"><span>開始</span><input required type="time" value={startTime} onChange={(event) => { setStartTime(event.target.value); setError(""); }} /></label>
      <label className="settings-field"><span>終了</span><input required type="time" value={endTime} onChange={(event) => { setEndTime(event.target.value); setError(""); }} /></label>
      <div className="break-period-actions"><button type="submit" className="primary-button">保存</button><button type="button" className="cancel-button" onClick={cancel}>取消</button></div>
      {error && <p className="settings-error" role="alert">{error}</p>}
    </form> : <>
      <span className="break-period-copy"><strong>{period.name}</strong><small>{period.startTime}–{period.endTime}</small></span>
      <div className="break-period-actions"><button type="button" className="text-button" onClick={() => setIsEditing(true)}>編集</button><button type="button" className="settings-delete-button" onClick={() => onDelete(period.id)}>削除</button></div>
    </>}
  </li>;
}

type AppSettingsViewProps = {
  theme: AppTheme;
  onThemeChange: (value: AppTheme) => void;
  projects: Project[];
  onProjectColorChange: (projectId: number, color: ProjectColor) => void;
  defaultPlannedEndTime: string;
  onDefaultPlannedEndTimeChange: (value: string) => void;
  defaultTaskEstimateMinutes: number;
  onDefaultTaskEstimateMinutesChange: (value: number) => void;
  priorities: PriorityEntry[];
  defaultPriorityId: number;
  onDefaultPriorityChange: (id: number) => void;
  onAddPriority: (name: string, description: string) => void;
  onUpdatePriority: (id: number, name: string, description: string) => void;
  onDeletePriority: (id: number) => void;
  onRestorePriority: (id: number) => void;
  onMovePriority: (id: number, direction: -1 | 1) => void;
  breakPeriods: BreakPeriod[];
  onAddBreakPeriod: (name: string, startTime: string, endTime: string) => void;
  onUpdateBreakPeriod: (id: number, name: string, startTime: string, endTime: string) => void;
  onDeleteBreakPeriod: (id: number) => void;
  workplaces: WorkplaceSettingsEntry[];
  defaultWorkplace: string;
  onDefaultWorkplaceChange: (name: string) => void;
  onAddWorkplace: (name: string) => void;
  onRenameWorkplace: (id: number, name: string, markerColor?: WorkplaceMarkerColor | null) => void;
  onDeleteWorkplace: (id: number) => void;
  onRestoreWorkplace: (id: number) => void;
  tags: SettingsEntry[];
  onAddTag: (name: string) => void;
  onRenameTag: (id: number, name: string) => void;
  onDeleteTag: (id: number) => void;
  onRestoreTag: (id: number) => void;
  databasePath: string;
  onDatabasePathChange?: (path: string) => void;
  isPersistentApplication?: boolean;
};

export function AppSettingsView({ theme, onThemeChange, projects, onProjectColorChange, defaultPlannedEndTime, onDefaultPlannedEndTimeChange, defaultTaskEstimateMinutes, onDefaultTaskEstimateMinutesChange, priorities, defaultPriorityId, onDefaultPriorityChange, onAddPriority, onUpdatePriority, onDeletePriority, onRestorePriority, onMovePriority, breakPeriods, onAddBreakPeriod, onUpdateBreakPeriod, onDeleteBreakPeriod, workplaces, defaultWorkplace, onDefaultWorkplaceChange, onAddWorkplace, onRenameWorkplace, onDeleteWorkplace, onRestoreWorkplace, tags, onAddTag, onRenameTag, onDeleteTag, onRestoreTag, databasePath, isPersistentApplication = new URLSearchParams(window.location.search).has("session") }: AppSettingsViewProps) {
  const [taskEstimateDraft, setTaskEstimateDraft] = useState(String(defaultTaskEstimateMinutes));
  const [vacuumMessage, setVacuumMessage] = useState("");
  const [isVacuuming, setIsVacuuming] = useState(false);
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

  const runVacuum = async () => {
    setVacuumMessage("");
    if (!isPersistentApplication) {
      setVacuumMessage("モックではデータベース操作を行いません。");
      return;
    }
    setIsVacuuming(true);
    try {
      await vacuumDatabase();
      setVacuumMessage("データベースの掃除が完了しました。");
    } catch {
      setVacuumMessage("データベースの掃除に失敗しました。");
    } finally {
      setIsVacuuming(false);
    }
  };

  return <section className="admin-page settings-page">
    <div className="page-heading admin-page-heading"><div className="heading-copy"><h1>アプリ設定</h1><p>アプリ全体で使用する既定値や一覧を管理します。</p></div></div>
    <div className="settings-grid">
      <section className="admin-card settings-card">
        <div className="admin-card-heading settings-card-heading"><div><h2>カラーテーマ</h2><p>アプリ全体の配色を設定します。</p></div></div>
        <label className="settings-time-field settings-theme-field"><span>テーマ</span><select value={theme} onChange={(event) => onThemeChange(event.target.value as AppTheme)}><option value="light">ライト</option><option value="dark">ダーク</option><option value="zenburn">Zenburn（低コントラスト）</option></select></label>
        <p className="settings-help-text">{isPersistentApplication ? "変更はすぐに反映され、アプリの設定として保存されます。" : "変更はすぐに反映されます。Mock画面ではブラウザー内の仮データです。"}</p>
      </section>

      <section className="admin-card settings-card">
        <div className="admin-card-heading settings-card-heading"><div><h2>プロジェクト色</h2><p>タスク実施状況タイムラインで使用する色を設定します。</p></div></div>
        <ul className="project-color-settings-list">{projects.map((project) => <li className="project-color-settings-entry" key={project.id}>
          <span className={`project-dot ${project.color}`} aria-hidden="true" />
          <span className="project-color-settings-name">{project.name}{project.isEnded ? "（終了）" : ""}</span>
          <label className="project-color-settings-field"><span className="visually-hidden">{project.name}の色</span><select aria-label={`${project.name}の色`} value={project.color} onChange={(event) => onProjectColorChange(project.id, event.target.value as ProjectColor)}>{projectColorOptions.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}</select></label>
        </li>)}</ul>
        {projects.length === 0 && <p className="settings-help-text">プロジェクトがありません。</p>}
      </section>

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

      <PrioritySettings priorities={priorities} defaultPriorityId={defaultPriorityId} onDefaultPriorityChange={onDefaultPriorityChange} onAdd={onAddPriority} onUpdate={onUpdatePriority} onDelete={onDeletePriority} onRestore={onRestorePriority} onMove={onMovePriority} />

      <BreakPeriodSettings periods={breakPeriods} onAdd={onAddBreakPeriod} onUpdate={onUpdateBreakPeriod} onDelete={onDeleteBreakPeriod} />

      <ManagedNameList title="作業場所" description="カレンダーやルーチンタスクで使用します。デフォルトの作業場所は常に無印です。削除した場所は既存データに残ります。" entries={workplaces} addLabel="作業場所を追加" onAdd={onAddWorkplace} onRename={onRenameWorkplace} onDelete={onDeleteWorkplace} onRestore={onRestoreWorkplace} canDelete={() => activeWorkplaces.length > 1} accessory={<label className="settings-default-place"><span>デフォルト</span><select value={defaultWorkplace} onChange={(event) => onDefaultWorkplaceChange(event.target.value)}>{activeWorkplaces.map((place) => <option value={place.name} key={place.id}>{place.name}</option>)}</select></label>} renderEntryAccessory={(entry) => {
        const workplace = entry as WorkplaceSettingsEntry;
        const isDefault = workplace.name === defaultWorkplace;
        const markerColor = isDefault ? null : workplace.markerColor;
        return <label className="workplace-marker-setting"><span className={`workplace-color-swatch ${markerColor ? `workplace-color-swatch--${markerColor}` : "is-unmarked"}`} aria-hidden="true" /><select aria-label={`${workplace.name}のカレンダー印`} value={markerColor ?? ""} disabled={isDefault} onChange={(event) => onRenameWorkplace(workplace.id, workplace.name, event.target.value ? event.target.value as WorkplaceMarkerColor : null)}>{workplaceMarkerColorOptions.map((option) => <option value={option.value ?? ""} key={option.label}>{option.label}</option>)}</select></label>;
      }} />

      <ManagedNameList title="タグ一覧" description="タスクやルーチンタスクに付けるタグを管理します。既存のタグを変更すると、関連する項目にも反映されます。" entries={tags} addLabel="タグを追加" onAdd={onAddTag} onRename={onRenameTag} onDelete={onDeleteTag} onRestore={onRestoreTag} />

      <section className="admin-card settings-card database-settings-card">
        <div className="admin-card-heading settings-card-heading"><div><h2>データベース設定</h2><p>{isPersistentApplication ? "データベースの保存先と保守操作を確認できます。" : "Mockでは実際のデータ保存やデータベース操作は行いません。"}</p></div>{!isPersistentApplication && <span className="settings-mock-badge">MOCK</span>}</div>
        <div className="settings-database-form">
          <label className="settings-field"><span>保存先パス</span><input value={databasePath} readOnly aria-readonly="true" spellCheck={false} /></label>
        </div>
        <p className="settings-help-text">保存先は `%USERPROFILE%\.config\mytasks\data.sqlite3` です。</p>
        <div className="settings-vacuum-row"><div><strong>データベースファイルの掃除</strong><p>不要領域を整理してデータベースを最適化します。</p></div><button type="button" className="secondary-button" disabled={isVacuuming || !isPersistentApplication} onClick={() => void runVacuum()}>{isVacuuming ? "実行中…" : "掃除を実行"}</button></div>
        {vacuumMessage && <p className="settings-status" role="status">{vacuumMessage}</p>}
      </section>
    </div>
    <footer className="page-footer"><span>mytasks <b>·</b> 自分のペースで進めよう</span><span>{isPersistentApplication ? "設定はSQLiteデータベースに保存" : "モック画面 · 設定はブラウザー内の仮データです"}</span></footer>
  </section>;
}

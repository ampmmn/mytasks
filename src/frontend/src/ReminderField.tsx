import { getDefaultReminderTime, type Reminder } from "./reminder";

type ReminderFieldProps = {
  value: Reminder | null | undefined;
  onChange: (reminder: Reminder | null) => void;
  disabled?: boolean;
  error?: string;
};

export function ReminderField({ value, onChange, disabled = false, error }: ReminderFieldProps) {
  const enabled = Boolean(value);

  return <fieldset className="reminder-field" disabled={disabled}>
    <legend>リマインダー</legend>
    <label className="reminder-toggle">
      <input
        type="checkbox"
        checked={enabled}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked ? value ?? { time: getDefaultReminderTime(new Date()), message: "" } : null)}
      />
      <span>リマインダーを使う</span>
    </label>
    {value && <>
      <label className="form-field reminder-time-field">
        <span>リマインド時刻</span>
        <input
          type="time"
          step="60"
          value={value.time}
          disabled={disabled}
          onChange={(event) => onChange({ ...value, time: event.target.value })}
        />
      </label>
      <label className="form-field">
        <span>メッセージ <small>1行</small></span>
        <input
          value={value.message}
          disabled={disabled}
          maxLength={200}
          onChange={(event) => onChange({ ...value, message: event.target.value })}
          placeholder="例：資料の作成に着手してください"
        />
      </label>
      <small className="reminder-field-hint">設定時刻になっても未着手のとき、Windowsの通知で知らせます。</small>
    </>}
    {error && <p className="task-form-error" role="alert">{error}</p>}
  </fieldset>;
}

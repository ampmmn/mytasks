type FixedStartTimeFieldProps = {
  value: string | null | undefined;
  onChange: (value: string | null) => void;
  disabled?: boolean;
};

export function FixedStartTimeField({ value, onChange, disabled = false }: FixedStartTimeFieldProps) {
  return <div className="fixed-start-time-field">
    <label className="fixed-start-time-toggle"><input type="checkbox" checked={Boolean(value)} disabled={disabled} onChange={(event) => onChange(event.target.checked ? value || "09:00" : null)} /><span>開始時刻を固定する</span></label>
    {value && <><label className="form-field"><span>固定開始時刻</span><input type="time" step="60" value={value} disabled={disabled} onChange={(event) => onChange(event.target.value || null)} /></label><small className="fixed-start-time-hint">見積時間を終了時刻として予約し、開始時に自動着手します。</small></>}
  </div>;
}

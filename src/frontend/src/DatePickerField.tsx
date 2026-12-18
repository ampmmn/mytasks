import { openDatePicker } from "./datePicker";

type DatePickerFieldProps = {
  value: string;
  onChange: (date: string) => void;
  label: string;
  ariaLabel: string;
  className?: string;
};

export function DatePickerField({ value, onChange, label, ariaLabel, className }: DatePickerFieldProps) {
  const classNames = ["date-picker", className].filter(Boolean).join(" ");
  return <label className={classNames}>
    <span className="calendar-icon">▦</span>
    <span>{label}</span>
    <input
      aria-label={ariaLabel}
      type="date"
      value={value}
      onClick={(event) => openDatePicker(event.currentTarget)}
      onChange={(event) => onChange(event.target.value)}
    />
  </label>;
}

// 日付入力欄のネイティブカレンダーを開く。
// showPickerが未対応または失敗した場合はフォーカスへフォールバックする。
type DatePickerInput = {
  showPicker?: () => void;
  focus: () => void;
};

export const openDatePicker = (input: DatePickerInput | null): boolean => {
  if (!input) return false;
  if (typeof input.showPicker !== "function") {
    input.focus();
    return false;
  }
  try {
    input.showPicker();
    return true;
  } catch {
    input.focus();
    return false;
  }
};

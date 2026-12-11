export const shouldHideCompletedTasks = (hideCompletedPreference: boolean, selectedDate: string, todayDate: string) =>
  hideCompletedPreference && selectedDate >= todayDate;

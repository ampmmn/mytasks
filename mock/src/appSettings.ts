export const appSettings = {
  defaultPlannedEndTime: "17:30",
  defaultTaskEstimateMinutes: 30,
} as const;

export const defaultDatabasePath = "~/.config/mytasks/data.sqlite3";

export type SettingsEntry = {
  id: number;
  name: string;
  isDeleted: boolean;
};

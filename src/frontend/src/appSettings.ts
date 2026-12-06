export const appSettings = {
  defaultPlannedEndTime: "17:30",
  defaultTaskEstimateMinutes: 30,
  defaultTheme: "light",
} as const;

export type AppTheme = "light" | "dark" | "zenburn";

export const isAppTheme = (value: unknown): value is AppTheme =>
  value === "light" || value === "dark" || value === "zenburn";

export const defaultDatabasePath = "%USERPROFILE%\\.config\\mytasks\\data.sqlite3";

export type PriorityEntry = {
  id: number;
  name: string;
  description: string;
  sortOrder: number;
  isDeleted: boolean;
};

export const initialPriorityEntries: PriorityEntry[] = [
  { id: 1, name: "高", description: "", sortOrder: 0, isDeleted: false },
  { id: 2, name: "中", description: "", sortOrder: 1, isDeleted: false },
  { id: 3, name: "低", description: "", sortOrder: 2, isDeleted: false },
];

export const initialDefaultPriorityId = 2;

export type BreakPeriod = {
  id: number;
  name: string;
  startTime: string;
  endTime: string;
};

export const initialBreakPeriods: BreakPeriod[] = [];

export type SettingsEntry = {
  id: number;
  name: string;
  isDeleted: boolean;
};

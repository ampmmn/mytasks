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

export type WorkplaceMarkerColor = "red" | "orange" | "green" | "blue" | "purple" | "teal";

export type WorkplaceSettingsEntry = SettingsEntry & {
  markerColor: WorkplaceMarkerColor | null;
};

export const workplaceMarkerColorOptions: { value: WorkplaceMarkerColor | null; label: string }[] = [
  { value: null, label: "無印" },
  { value: "red", label: "赤" },
  { value: "orange", label: "橙" },
  { value: "green", label: "緑" },
  { value: "blue", label: "青" },
  { value: "purple", label: "紫" },
  { value: "teal", label: "青緑" },
];

export const isWorkplaceMarkerColor = (value: unknown): value is WorkplaceMarkerColor =>
  value === "red" || value === "orange" || value === "green" || value === "blue" || value === "purple" || value === "teal";

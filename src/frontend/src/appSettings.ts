export const appSettings = {
  defaultPlannedEndTime: "17:30",
  defaultTaskEstimateMinutes: 30,
  defaultTheme: "light",
} as const;

export type AppTheme = "light" | "dark" | "zenburn";

export const isAppTheme = (value: unknown): value is AppTheme =>
  value === "light" || value === "dark" || value === "zenburn";

export const defaultDatabasePath = "%USERPROFILE%\\.config\\mytasks\\data.sqlite3";

export type ProjectColor = "violet" | "blue" | "orange" | "green" | "teal" | "red" | "pink" | "gray";

export const projectColorOptions: { value: ProjectColor; label: string }[] = [
  { value: "violet", label: "紫" },
  { value: "blue", label: "青" },
  { value: "orange", label: "橙" },
  { value: "green", label: "緑" },
  { value: "teal", label: "青緑" },
  { value: "red", label: "赤" },
  { value: "pink", label: "桃" },
  { value: "gray", label: "灰" },
];

export const isProjectColor = (value: unknown): value is ProjectColor =>
  value === "violet" || value === "blue" || value === "orange" || value === "green" || value === "teal" || value === "red" || value === "pink" || value === "gray";

export const defaultProjectColor = (projectId: number): ProjectColor =>
  projectColorOptions[Math.abs(projectId - 1) % projectColorOptions.length].value;

export const nextProjectColor = (projects: { color?: ProjectColor }[], projectId: number): ProjectColor => {
  const colorCounts = new Map(projectColorOptions.map((option) => [option.value, 0]));
  projects.forEach((project) => {
    if (project.color) colorCounts.set(project.color, (colorCounts.get(project.color) ?? 0) + 1);
  });
  const firstOptionIndex = Math.abs(projectId - 1) % projectColorOptions.length;
  return projectColorOptions
    .map((_, offset) => ({
      color: projectColorOptions[(firstOptionIndex + offset) % projectColorOptions.length].value,
      order: offset,
    }))
    .sort((left, right) => (colorCounts.get(left.color) ?? 0) - (colorCounts.get(right.color) ?? 0) || left.order - right.order)[0].color;
};

export const projectColorHex: Record<ProjectColor, string> = {
  violet: "#8675e6",
  blue: "#5b9bea",
  orange: "#eca45a",
  green: "#51b892",
  teal: "#2faaa3",
  red: "#d76b75",
  pink: "#d981b0",
  gray: "#9296a4",
};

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

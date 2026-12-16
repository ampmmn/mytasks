export type PersistedAppState = {
  taskEntities: Record<number, unknown>;
  taskNumberSequence?: number;
  taskIdsByDate: Record<string, number[]>;
  taskExecutions: unknown[];
  taskDeferrals: unknown[];
  backlogBuckets?: unknown[];
  taskBacklogMoves?: unknown[];
  plannedEndTimes: Record<string, string>;
  defaultPlannedEndTime: string;
  defaultTaskEstimateMinutes: number;
  theme?: string;
  priorityEntries: unknown[];
  defaultPriorityId: number;
  breakPeriods: unknown[];
  workplaceSettings: unknown[];
  defaultWorkplace: string;
  tagSettings: unknown[];
  nonWorkingDates: string[];
  workplaceByDate: Record<string, string>;
  routines: unknown[];
  taskSets: unknown[];
  projects: unknown[];
  sidebarTags: string[];
  externalEditorCommand?: string;
  externalEditorArguments?: string[];
};

export type PersistedAppSettings = {
  defaultPlannedEndTime: string;
  defaultTaskEstimateMinutes: number;
  defaultWorkplace: string;
  defaultPriorityId: number;
  theme: string;
  externalEditorCommand: string;
  externalEditorArguments: string[];
};

export type ApplicationStartup = {
  state: PersistedAppState | null;
  settings?: Record<string, unknown>;
  databasePath: string;
  applicationSessions: { id: number; startedAt: string; endedAt: string | null }[];
};

const sessionToken = new URLSearchParams(window.location.search).get("session") ?? "";
let pendingSave = Promise.resolve();

export class BackendUnavailableError extends Error {}

async function request(path: string, method = "GET", body?: unknown) {
  const headers: Record<string, string> = {};
  if (sessionToken) headers["X-MyTasks-Session"] = sessionToken;
  if (body !== undefined) headers["Content-Type"] = "application/json";

  const response = await fetch(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  if (!response.headers.has("X-MyTasks-Server")) throw new BackendUnavailableError();
  if (!response.ok) throw new Error(`ローカルサーバー応答: ${response.status}`);
  return response;
}

export async function loadApplicationState() {
  const response = await request("/api/state");
  return await response.json() as ApplicationStartup;
}

export function saveApplicationState(state: PersistedAppState, settings: PersistedAppSettings) {
  const serializedState = JSON.parse(JSON.stringify(state)) as PersistedAppState;
  const serializedSettings = JSON.parse(JSON.stringify(settings)) as PersistedAppSettings;
  pendingSave = pendingSave
    .catch(() => undefined)
    .then(async () => {
      await request("/api/state", "PUT", { ...serializedState, settings: serializedSettings });
    });
  return pendingSave;
}

export async function vacuumDatabase() {
  await request("/api/vacuum", "POST", {});
}

export async function triggerTask(taskId: number) {
  await request(`/api/tasks/${taskId}/trigger`, "POST");
}

export async function openTaskUrl(taskId: number) {
  await request(`/api/tasks/${taskId}/open-url`, "POST");
}

export type TaskNoteSearchResponse = {
  taskIds: number[];
};

export async function searchTaskNotes(keyword: string) {
  await pendingSave.catch(() => undefined);
  const response = await request("/api/tasks/note-search", "POST", { keyword });
  return await response.json() as TaskNoteSearchResponse;
}

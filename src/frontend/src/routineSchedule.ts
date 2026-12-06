import type { RoutineDateRule, RoutineTemplate } from "./AdminViews";

export type RoutineOccurrence = {
  routine: RoutineTemplate;
  scheduledDate: string;
  taskDate: string;
};

const toDateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const fromDateKey = (dateKey: string) => new Date(`${dateKey}T00:00:00`);

const offsetDate = (date: Date, offset: number) => {
  const result = new Date(date);
  result.setDate(result.getDate() + offset);
  return result;
};

const isWorkingDate = (date: Date, nonWorkingDates: Set<string>) => !nonWorkingDates.has(toDateKey(date));

const getWorkingDatesInWeek = (date: Date, nonWorkingDates: Set<string>) => {
  const mondayOffset = (date.getDay() + 6) % 7;
  const monday = offsetDate(date, -mondayOffset);
  return Array.from({ length: 7 }, (_, index) => offsetDate(monday, index)).filter((day) => isWorkingDate(day, nonWorkingDates));
};

const getWorkingDatesInMonth = (date: Date, nonWorkingDates: Set<string>) => {
  const count = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  return Array.from({ length: count }, (_, index) => new Date(date.getFullYear(), date.getMonth(), index + 1)).filter((day) => isWorkingDate(day, nonWorkingDates));
};

const getWorkingDatesInYear = (date: Date, nonWorkingDates: Set<string>) => {
  const count = Math.round((new Date(date.getFullYear() + 1, 0, 1).getTime() - new Date(date.getFullYear(), 0, 1).getTime()) / 86_400_000);
  return Array.from({ length: count }, (_, index) => new Date(date.getFullYear(), 0, index + 1)).filter((day) => isWorkingDate(day, nonWorkingDates));
};

const getCachedWorkingDates = (period: "week" | "month" | "year", date: Date, nonWorkingDates: Set<string>, cache: Map<string, string[]>) => {
  const periodKey = period === "week"
    ? toDateKey(offsetDate(date, -((date.getDay() + 6) % 7)))
    : period === "month"
      ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`
      : String(date.getFullYear());
  const key = `${period}:${periodKey}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const dates = (period === "week"
    ? getWorkingDatesInWeek(date, nonWorkingDates)
    : period === "month"
      ? getWorkingDatesInMonth(date, nonWorkingDates)
      : getWorkingDatesInYear(date, nonWorkingDates)).map(toDateKey);
  cache.set(key, dates);
  return dates;
};

const matchesDateRule = (rule: RoutineDateRule, date: Date, nonWorkingDates: Set<string>, cache: Map<string, string[]>) => {
  const dateKey = toDateKey(date);
  switch (rule.type) {
    case "daily":
      return true;
    case "weekday":
      return date.getDay() === rule.weekday;
    case "week-first": {
      const workingDates = getCachedWorkingDates("week", date, nonWorkingDates, cache);
      return workingDates.length > 0 && workingDates[0] === dateKey;
    }
    case "week-last": {
      const workingDates = getCachedWorkingDates("week", date, nonWorkingDates, cache);
      return workingDates.length > 0 && workingDates[workingDates.length - 1] === dateKey;
    }
    case "month-first": {
      const workingDates = getCachedWorkingDates("month", date, nonWorkingDates, cache);
      return workingDates.length > 0 && workingDates[0] === dateKey;
    }
    case "month-last": {
      const workingDates = getCachedWorkingDates("month", date, nonWorkingDates, cache);
      return workingDates.length > 0 && workingDates[workingDates.length - 1] === dateKey;
    }
    case "month-day":
      return date.getDate() === rule.day;
    case "year-first": {
      const workingDates = getCachedWorkingDates("year", date, nonWorkingDates, cache);
      return workingDates.length > 0 && workingDates[0] === dateKey;
    }
    case "year-last": {
      const workingDates = getCachedWorkingDates("year", date, nonWorkingDates, cache);
      return workingDates.length > 0 && workingDates[workingDates.length - 1] === dateKey;
    }
    case "year-date":
      return date.getMonth() + 1 === rule.month && date.getDate() === rule.day;
  }
};

const resolveTaskDate = (scheduledDate: string, routine: RoutineTemplate, nonWorkingDates: Set<string>) => {
  let date = fromDateKey(scheduledDate);
  if (!nonWorkingDates.has(scheduledDate)) return scheduledDate;
  if (routine.nonWorkingPolicy === "skip") return null;

  const direction = routine.nonWorkingPolicy === "previous" ? -1 : 1;
  for (let offset = 0; offset <= nonWorkingDates.size; offset += 1) {
    date = offsetDate(date, direction);
    const dateKey = toDateKey(date);
    if (!nonWorkingDates.has(dateKey)) return dateKey;
  }
  return null;
};

export function getRoutineOccurrencesForDate(
  routines: RoutineTemplate[],
  targetDate: string,
  nonWorkingDates: Set<string>,
  workplaceByDate: Record<string, string>,
  defaultWorkplace: string,
) {
  if (nonWorkingDates.has(targetDate)) return [];

  const targetWorkplace = workplaceByDate[targetDate] ?? defaultWorkplace;
  const target = fromDateKey(targetDate);
  const occurrences: RoutineOccurrence[] = [];
  const workingDatesCache = new Map<string, string[]>();

  routines.forEach((routine) => {
    const scheduledDates = [targetDate];
    const shiftDirection = routine.nonWorkingPolicy === "previous" ? 1 : routine.nonWorkingPolicy === "next" ? -1 : 0;
    if (shiftDirection !== 0) {
      let candidate = offsetDate(target, shiftDirection);
      while (nonWorkingDates.has(toDateKey(candidate))) {
        scheduledDates.push(toDateKey(candidate));
        candidate = offsetDate(candidate, shiftDirection);
      }
    }

    scheduledDates.forEach((scheduledDate) => {
      if (!matchesDateRule(routine.dateRule, fromDateKey(scheduledDate), nonWorkingDates, workingDatesCache)) return;
      const taskDate = resolveTaskDate(scheduledDate, routine, nonWorkingDates);
      if (taskDate !== targetDate) return;
      if (routine.workplaceId !== null && routine.workplaceId !== targetWorkplace) return;
      occurrences.push({ routine, scheduledDate, taskDate });
    });
  });

  return occurrences;
}

import type { BreakPeriod } from "./appSettings";

const getClockMinutes = (value: string) => {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours <= 23 && minutes <= 59 ? hours * 60 + minutes : null;
};

const getPeriodsForDate = (date: Date, periods: BreakPeriod[]) => periods
  .map((period) => ({ period, startMinutes: getClockMinutes(period.startTime), endMinutes: getClockMinutes(period.endTime) }))
  .filter((item): item is { period: BreakPeriod; startMinutes: number; endMinutes: number } => item.startMinutes !== null && item.endMinutes !== null && item.startMinutes < item.endMinutes)
  .sort((left, right) => left.startMinutes - right.startMinutes)
  .map(({ period, startMinutes, endMinutes }) => {
    const start = new Date(date);
    start.setHours(Math.floor(startMinutes / 60), startMinutes % 60, 0, 0);
    const end = new Date(date);
    end.setHours(Math.floor(endMinutes / 60), endMinutes % 60, 0, 0);
    return { start, end, id: period.id };
  });

export function getWorkingTimeDifference(start: Date, end: Date, periods: BreakPeriod[]) {
  const difference = end.getTime() - start.getTime();
  if (difference <= 0) return difference;

  const breakMilliseconds = getPeriodsForDate(start, periods).reduce((total, period) => {
    const overlapStart = Math.max(start.getTime(), period.start.getTime());
    const overlapEnd = Math.min(end.getTime(), period.end.getTime());
    return total + Math.max(0, overlapEnd - overlapStart);
  }, 0);

  return difference - breakMilliseconds;
}

export function moveToNextWorkTime(value: Date, periods: BreakPeriod[]) {
  let cursor = new Date(value);
  while (true) {
    const currentPeriods = getPeriodsForDate(cursor, periods);
    const containingPeriod = currentPeriods.find(({ start, end }) => cursor >= start && cursor < end);
    if (!containingPeriod) return cursor;
    cursor = containingPeriod.end;
  }
}

export function addWorkingMinutes(start: Date, workMinutes: number, periods: BreakPeriod[]) {
  let cursor = moveToNextWorkTime(start, periods);
  let remainingMilliseconds = Math.max(0, workMinutes) * 60_000;

  while (remainingMilliseconds > 0) {
    const currentPeriods = getPeriodsForDate(cursor, periods);
    let skippedPeriod = false;

    for (const period of currentPeriods) {
      if (cursor >= period.start && cursor < period.end) {
        cursor = period.end;
        skippedPeriod = true;
        break;
      }
      if (period.start >= cursor) {
        const availableMilliseconds = period.start.getTime() - cursor.getTime();
        if (remainingMilliseconds <= availableMilliseconds) {
          cursor = new Date(cursor.getTime() + remainingMilliseconds);
          return cursor;
        }
        remainingMilliseconds -= availableMilliseconds;
        cursor = period.end;
        skippedPeriod = true;
        break;
      }
    }

    if (!skippedPeriod) {
      cursor = new Date(cursor.getTime() + remainingMilliseconds);
      return cursor;
    }
  }

  return cursor;
}

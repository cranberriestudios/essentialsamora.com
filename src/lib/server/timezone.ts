function partsAt(instant: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const value = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value);
  return { year: value("year"), month: value("month"), day: value("day"), hour: value("hour"), minute: value("minute"), second: value("second") };
}

function localMidnight(date: string, timeZone: string): Date {
  const [year, month, day] = date.split("-").map(Number);
  if (!year || !month || !day) throw new RangeError("Invalid local date");
  const desired = Date.UTC(year, month - 1, day);
  let instant = new Date(desired);
  for (let iteration = 0; iteration < 3; iteration += 1) {
    const actual = partsAt(instant, timeZone);
    const offset = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute, actual.second) - instant.getTime();
    instant = new Date(desired - offset);
  }
  return instant;
}

export function localDateAt(instant: Date, timeZone: string): string {
  const parts = partsAt(instant, timeZone);
  return `${parts.year.toString().padStart(4, "0")}-${parts.month.toString().padStart(2, "0")}-${parts.day.toString().padStart(2, "0")}`;
}

export function addLocalDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  if (!year || !month || !day) throw new RangeError("Invalid local date");
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

export function localDateRange(date: string, timeZone: string): { startAt: string; endAt: string } {
  return {
    startAt: localMidnight(date, timeZone).toISOString(),
    endAt: localMidnight(addLocalDays(date, 1), timeZone).toISOString(),
  };
}

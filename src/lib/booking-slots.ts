const PREFERRED_START_MINUTES = new Set([9 * 60, 10 * 60 + 30, 12 * 60, 13 * 60 + 30, 15 * 60]);

export function isPreferredBookingStart(startAt: string, timezone: string): boolean {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(startAt));
  const hour = Number(parts.find((part) => part.type === "hour")?.value);
  const minute = Number(parts.find((part) => part.type === "minute")?.value);
  return PREFERRED_START_MINUTES.has(hour * 60 + minute);
}

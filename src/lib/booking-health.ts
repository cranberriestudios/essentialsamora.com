export type BookingHealth = "checking" | "operational" | "degraded" | "unavailable";

export function classifyBookingHealth(status: unknown, availability: boolean): BookingHealth {
  if (!status || typeof status !== "object" || !("enabled" in status) ||
      status.enabled !== true || !availability) return "unavailable";
  return "renewalHealthy" in status && status.renewalHealthy === true ? "operational" : "degraded";
}

export function nextBookingProbeDate(now: Date): string {
  const local = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
  const date = new Date(local + "T12:00:00Z");
  date.setUTCDate(date.getUTCDate() + 1);
  while ([0, 6].includes(date.getUTCDay())) date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

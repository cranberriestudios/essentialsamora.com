// Non-mutating production canary. No booking, customer or payment creation.
const base = process.env.BASE_URL || "https://www.essentialsamora.com";
const serviceKey = process.env.BOOKING_CANARY_SERVICE || "deep-tissue-swedish-massage:60";
async function json(path, init) {
  const r = await fetch(new URL(path, base), { ...init, signal: AbortSignal.timeout(45_000), headers: { Accept: "application/json", ...init?.headers } });
  if (!r.ok || !r.headers.get("content-type")?.includes("application/json")) {
    throw new Error(path + ": expected JSON success; HTTP " + r.status);
  }
  return r.json();
}
async function main() {
  const status = await json("/api/booking/status");
  if (status.enabled !== true || status.renewalHealthy !== true) {
    throw new Error("Booking disabled, or OAuth renewal overdue/missing readiness signal");
  }
  // Use the studio's calendar, not the CI runner's timezone.
  const local = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const tomorrow = new Date(local + "T12:00:00Z");
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  while ([0, 6].includes(tomorrow.getUTCDay())) tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const date = tomorrow.toISOString().slice(0, 10);
  const availability = await json("/api/booking/availability", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ serviceKey, date }),
  });
  if (availability.date !== date || availability.timezone !== "America/New_York" ||
      availability.durationMinutes !== Number(serviceKey.split(":")[1]) || !Array.isArray(availability.slots) ||
      !availability.slots.every(s => typeof s.label === "string" && Number.isFinite(Date.parse(s.startAt)))) {
    throw new Error("Unexpected availability contract");
  }
  console.log("Booking canary passed; Square returned " + availability.slots.length + " slots for " + date + " (zero may be legitimate).");
}
for (let attempt = 1; attempt <= 3; attempt++) {
  try { await main(); break; }
  catch (error) {
    console.error("Booking canary attempt " + attempt + ": " + error.message);
    if (attempt === 3) process.exitCode = 1;
    else await new Promise(resolve => setTimeout(resolve, 5000 * attempt));
  }
}

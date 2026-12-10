<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { classifyBookingHealth, nextBookingProbeDate, type BookingHealth } from "../../lib/booking-health";


const health = ref<BookingHealth>("checking");
const busy = ref(false);
const checked = ref("");
const details = computed(() => ({
  checking: { label: "Checking booking", message: "Waiting for a live response.", color: "bg-slate-500" },
  operational: { label: "Booking operational", message: "Square authorization, renewal and live availability checks passed.", color: "bg-green-600" },
  degraded: { label: "Maintenance required", message: "Availability is responding, but automatic authorization renewal needs attention or is unverified.", color: "bg-amber-500" },
  unavailable: { label: "Booking unavailable or unverified", message: "A live booking check failed. Review the production canary and Square connection.", color: "bg-red-600" },
}[health.value]));

async function check() {
  if (busy.value) return;
  busy.value = true;
  try {
    const statusResponse = await fetch("/api/booking/status", { cache: "no-store", signal: AbortSignal.timeout(40000) });
    const status: unknown = await statusResponse.json();
    if (!statusResponse.ok || !status || typeof status !== "object" || !("enabled" in status) || status.enabled !== true) {
      health.value = "unavailable";
      return;
    }
    const catalogResponse = await fetch("/api/catalog", { cache: "no-store", signal: AbortSignal.timeout(40000) });
    const catalog = await catalogResponse.json();
    const first = catalog.services?.find((service: { durations?: number[] }) => service.durations?.length);
    if (!catalogResponse.ok || !first) { health.value = "unavailable"; return; }
    const serviceKey = first.slug + ":" + first.durations[0];
    const date = nextBookingProbeDate(new Date());
    const response = await fetch("/api/booking/availability", {
      method: "POST", cache: "no-store", signal: AbortSignal.timeout(40000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ serviceKey: serviceKey, date }),
    });
    const availability = await response.json();
    const valid = response.ok && availability?.date === date &&
      availability.timezone === "America/New_York" &&
      availability.durationMinutes === Number(serviceKey.split(":")[1]) &&
      Array.isArray(availability.slots) &&
      availability.slots.every((slot: { label?: unknown; startAt?: unknown }) =>
        typeof slot?.label === "string" && typeof slot.startAt === "string" && Number.isFinite(Date.parse(slot.startAt)));
    health.value = classifyBookingHealth(status, valid);
  } catch {
    health.value = "unavailable";
  } finally {
    checked.value = new Date().toLocaleString();
    busy.value = false;
  }
}
let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  void check();
  timer = setInterval(() => { if (!document.hidden) void check(); }, 60000);
});
onUnmounted(() => { if (timer !== undefined) clearInterval(timer); });
</script>

<template>
  <div class="rounded-2xl border border-amora-line bg-amora-card p-6 sm:p-8 shadow-sm">
    <div role="status" aria-live="polite" class="flex items-start gap-4">
      <span aria-hidden="true" class="mt-1 h-5 w-5 shrink-0 rounded-full" :class="details.color"></span>
      <div>
        <h2 class="m-0 font-display text-3xl">{{ details.label }}</h2>
        <p class="mt-2 text-amora-ink-soft">{{ details.message }}</p>
        <p class="mt-3 text-sm text-amora-ink-soft">{{ checked ? 'Last checked: ' + checked : 'No live check completed yet.' }}{{ busy ? ' Checking…' : '' }}</p>
      </div>
    </div>
    <button type="button" class="mt-5 rounded-full border border-amora-line px-5 py-2 font-semibold disabled:opacity-50" :disabled="busy" @click="check">Check now</button>
    <p class="mt-5 text-sm text-amora-ink-soft">Refreshes every minute while open. This check does not make appointments, create customer records or charge cards. A green light verifies authorization and availability, not a completed appointment.</p>
  </div>
</template>

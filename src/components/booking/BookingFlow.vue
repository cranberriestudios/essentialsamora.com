<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import PaymentForm from "./PaymentForm.vue";
import { customerSchema, type AvailabilityResponse, type BookingConfirmation } from "../../lib/contracts/booking";
import { business } from "../../data/business";

interface FlowService {
  slug: string;
  name: string;
  shortName: string;
  tagline: string;
  durations: number[];
  priceLabel: string;
}

const props = defineProps<{
  services: FlowService[];
  preselect?: string;
}>();

type Step = "service" | "time" | "details" | "payment" | "done";

const steps: { id: Step; label: string }[] = [
  { id: "service", label: "Service" },
  { id: "time", label: "Date & time" },
  { id: "details", label: "Your details" },
  { id: "payment", label: "Payment" },
];

const initial = props.services.find((s) => s.slug === props.preselect);

const step = ref<Step>(initial ? "time" : "service");
const service = ref<FlowService | undefined>(initial);
const duration = ref<number | undefined>(initial?.durations[0]);
const date = ref<string>("");
const slots = ref<AvailabilityResponse["slots"]>([]);
const selectedSlot = ref<string>("");
const loadingSlots = ref(false);
const submitting = ref(false);
const error = ref<string>("");
const notice = ref<string>("");
const confirmation = ref<BookingConfirmation | null>(null);
const paymentForm = ref<InstanceType<typeof PaymentForm> | null>(null);

const customer = ref({ givenName: "", familyName: "", email: "", phone: "" });
const note = ref("");

const maxDate = (() => {
  const d = new Date();
  d.setDate(d.getDate() + 31);
  return d.toISOString().slice(0, 10);
})();
const minDate = new Date().toISOString().slice(0, 10);

const serviceKey = computed(() =>
  service.value && duration.value ? `${service.value.slug}:${duration.value}` : ""
);
const amountLabel = computed(() => service.value?.priceLabel ?? "");

const stepIndex = computed(() => steps.findIndex((s) => s.id === step.value));

onMounted(() => {
  const slug = props.preselect ?? new URLSearchParams(window.location.search).get("service");
  const selected = props.services.find((s) => s.slug === slug);
  if (!selected) return;

  service.value = selected;
  duration.value = selected.durations[0];
  step.value = "time";
});

function chooseService(s: FlowService) {
  service.value = s;
  duration.value = s.durations[0];
  slots.value = [];
  selectedSlot.value = "";
}

async function loadSlots() {
  if (!serviceKey.value || !date.value) return;
  loadingSlots.value = true;
  error.value = "";
  slots.value = [];
  selectedSlot.value = "";
  try {
    const res = await fetch("/api/booking/availability", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ serviceKey: serviceKey.value, date: date.value }),
    });
    if (res.status === 503) {
      error.value = `Online booking isn't open just yet — please call ${business.phone} and we'll get you scheduled.`;
      return;
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      error.value = body?.error?.message ?? "Could not load availability. Please try again.";
      return;
    }
    const data = (await res.json()) as AvailabilityResponse;
    slots.value = data.slots;
    if (data.slots.length === 0) {
      notice.value = "No openings on that day — try another date.";
    } else {
      notice.value = "";
    }
  } catch {
    error.value = "Network problem while loading availability. Please try again.";
  } finally {
    loadingSlots.value = false;
  }
}

function toDetails() {
  error.value = "";
  if (!selectedSlot.value) {
    error.value = "Please choose a time first.";
    return;
  }
  step.value = "details";
}

function toPayment() {
  error.value = "";
  const parsed = customerSchema.safeParse(customer.value);
  if (!parsed.success) {
    error.value = parsed.error.issues[0]?.message ?? "Please check your details.";
    return;
  }
  step.value = "payment";
}

async function onTokenized(token: string) {
  submitting.value = true;
  error.value = "";
  try {
    const res = await fetch("/api/booking/create", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        serviceKey: serviceKey.value,
        startAt: selectedSlot.value,
        customer: customer.value,
        note: note.value || undefined,
        sourceToken: token,
      }),
    });
    const body = (await res.json().catch(() => null)) as
      | (Partial<BookingConfirmation> & { error?: { code?: string; message?: string } })
      | null;
    if (!res.ok || !body || !("bookingId" in body)) {
      error.value = body?.error?.message ?? "Something went wrong. Please try again.";
      if (body?.error?.code === "SLOT_UNAVAILABLE") {
        // Let them pick a new time without re-entering details.
        step.value = "time";
        void loadSlots();
      }
      return;
    }
    confirmation.value = body as BookingConfirmation;
    step.value = "done";
    notice.value = "Your appointment is booked.";
  } catch {
    error.value = "Network problem while confirming. Your card was not charged if no confirmation appears.";
  } finally {
    submitting.value = false;
  }
}

function onPaymentError(message: string) {
  error.value = message;
}

function submitPayment() {
  if (submitting.value) return; // duplicate-click guard
  void paymentForm.value?.tokenize();
}
</script>

<template>
  <div class="rounded-[var(--radius-card)] border border-amora-line bg-amora-card p-5 sm:p-8 shadow-sm">
    <ol v-if="step !== 'done'" class="mb-8 flex list-none flex-wrap gap-x-6 gap-y-2 p-0" aria-label="Booking progress">
      <li
        v-for="(s, i) in steps"
        :key="s.id"
        :aria-current="s.id === step ? 'step' : undefined"
        :class="[
          'text-sm font-semibold',
          s.id === step
            ? 'text-amora-terra-deep'
            : i < stepIndex
              ? 'text-amora-sage'
              : 'text-amora-ink-soft/60',
        ]"
      >
        {{ i + 1 }}. {{ s.label }}
      </li>
    </ol>

    <div aria-live="polite" class="sr-only">{{ notice || error }}</div>

    <p v-if="error" role="alert" class="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
      {{ error }}
    </p>

    <!-- Step 1: choose service + duration -->
    <section v-if="step === 'service'" aria-labelledby="step-service-h">
      <h2 id="step-service-h" class="font-display text-2xl mt-0 mb-4">Choose your session</h2>
      <ul class="grid list-none gap-3 p-0 sm:grid-cols-2">
        <li v-for="s in services" :key="s.slug">
          <button
            type="button"
            :aria-pressed="service?.slug === s.slug"
            :class="[
              'w-full rounded-[var(--radius-card)] border p-4 text-left transition-colors',
              service?.slug === s.slug
                ? 'border-amora-terra bg-amora-cream-deep'
                : 'border-amora-line bg-white hover:border-amora-terra',
            ]"
            @click="chooseService(s)"
          >
            <span class="block font-display text-lg">{{ s.name }}</span>
            <span class="block text-sm text-amora-ink-soft">{{ s.tagline }}</span>
            <span class="mt-1 block text-sm font-semibold text-amora-terra-deep">{{ s.priceLabel }}</span>
          </button>
        </li>
      </ul>

      <fieldset v-if="service && service.durations.length > 1" class="mt-5 border-0 p-0">
        <legend class="mb-2 text-sm font-semibold">Session length</legend>
        <div class="flex flex-wrap gap-2">
          <label
            v-for="d in service.durations"
            :key="d"
            :class="[
              'cursor-pointer rounded-full border px-4 py-2 text-sm font-semibold',
              duration === d ? 'border-amora-terra bg-amora-cream-deep text-amora-terra-deep' : 'border-amora-line bg-white',
            ]"
          >
            <input v-model="duration" type="radio" class="sr-only" name="duration" :value="d" />
            {{ d }} min
          </label>
        </div>
      </fieldset>

      <button
        type="button"
        class="mt-6 rounded-full bg-amora-terra px-6 py-3 font-semibold text-white hover:bg-amora-terra-deep disabled:opacity-50"
        :disabled="!service"
        @click="step = 'time'"
      >
        Choose date &amp; time
      </button>
    </section>

    <!-- Step 2: date + real Square availability -->
    <section v-else-if="step === 'time'" aria-labelledby="step-time-h">
      <h2 id="step-time-h" class="font-display text-2xl mt-0 mb-1">Pick a date &amp; time</h2>
      <p class="m-0 mb-4 text-sm text-amora-ink-soft">
        {{ service?.name }} · {{ duration }} min — times shown in Eastern Time.
      </p>
      <div class="mb-4 max-w-xs">
        <label for="booking-date" class="mb-1 block text-sm font-semibold">Date</label>
        <input
          id="booking-date"
          v-model="date"
          type="date"
          :min="minDate"
          :max="maxDate"
          class="w-full rounded-lg border border-amora-line bg-white px-3 py-2"
          @change="loadSlots"
        />
      </div>

      <p v-if="loadingSlots" class="text-sm text-amora-ink-soft">Checking availability…</p>
      <p v-else-if="notice" class="text-sm text-amora-ink-soft">{{ notice }}</p>

      <fieldset v-if="slots.length" class="border-0 p-0">
        <legend class="mb-2 text-sm font-semibold">Available times</legend>
        <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <label
            v-for="slot in slots"
            :key="slot.startAt"
            :class="[
              'cursor-pointer rounded-lg border px-3 py-2 text-center text-sm font-semibold',
              selectedSlot === slot.startAt ? 'border-amora-terra bg-amora-cream-deep text-amora-terra-deep' : 'border-amora-line bg-white',
            ]"
          >
            <input v-model="selectedSlot" type="radio" class="sr-only" name="slot" :value="slot.startAt" />
            {{ slot.label.split(", ").slice(1).join(", ") }}
          </label>
        </div>
        <p class="mt-1 text-xs text-amora-ink-soft">Availability is live and may fill while you decide.</p>
      </fieldset>

      <div class="mt-6 flex flex-wrap gap-3">
        <button type="button" class="rounded-full border border-amora-terra px-5 py-2.5 font-semibold text-amora-terra-deep" @click="step = 'service'">
          Back
        </button>
        <button
          type="button"
          class="rounded-full bg-amora-terra px-6 py-2.5 font-semibold text-white hover:bg-amora-terra-deep disabled:opacity-50"
          :disabled="!selectedSlot"
          @click="toDetails"
        >
          Continue
        </button>
      </div>
    </section>

    <!-- Step 3: customer details -->
    <section v-else-if="step === 'details'" aria-labelledby="step-details-h">
      <h2 id="step-details-h" class="font-display text-2xl mt-0 mb-4">Your details</h2>
      <div class="grid max-w-lg gap-4">
        <div class="grid gap-4 sm:grid-cols-2">
          <div>
            <label for="given-name" class="mb-1 block text-sm font-semibold">First name</label>
            <input id="given-name" v-model="customer.givenName" type="text" autocomplete="given-name" required
              class="w-full rounded-lg border border-amora-line bg-white px-3 py-2" />
          </div>
          <div>
            <label for="family-name" class="mb-1 block text-sm font-semibold">Last name</label>
            <input id="family-name" v-model="customer.familyName" type="text" autocomplete="family-name" required
              class="w-full rounded-lg border border-amora-line bg-white px-3 py-2" />
          </div>
        </div>
        <div>
          <label for="email" class="mb-1 block text-sm font-semibold">Email</label>
          <input id="email" v-model="customer.email" type="email" autocomplete="email" required
            class="w-full rounded-lg border border-amora-line bg-white px-3 py-2" />
          <p class="mt-1 text-xs text-amora-ink-soft">Confirmation and reminders go here.</p>
        </div>
        <div>
          <label for="phone" class="mb-1 block text-sm font-semibold">Phone</label>
          <input id="phone" v-model="customer.phone" type="tel" autocomplete="tel" required
            class="w-full rounded-lg border border-amora-line bg-white px-3 py-2" />
        </div>
        <div>
          <label for="note" class="mb-1 block text-sm font-semibold">Anything we should know? <span class="font-normal text-amora-ink-soft">(optional)</span></label>
          <textarea id="note" v-model="note" rows="3" maxlength="500"
            class="w-full rounded-lg border border-amora-line bg-white px-3 py-2"></textarea>
        </div>
      </div>
      <div class="mt-6 flex flex-wrap gap-3">
        <button type="button" class="rounded-full border border-amora-terra px-5 py-2.5 font-semibold text-amora-terra-deep" @click="step = 'time'">
          Back
        </button>
        <button
          type="button"
          class="rounded-full bg-amora-terra px-6 py-2.5 font-semibold text-white hover:bg-amora-terra-deep"
          @click="toPayment"
        >
          Continue to payment
        </button>
      </div>
    </section>

    <!-- Step 4: payment -->
    <section v-else-if="step === 'payment'" aria-labelledby="step-payment-h">
      <h2 id="step-payment-h" class="font-display text-2xl mt-0 mb-1">Payment</h2>
      <p class="m-0 mb-4 text-sm text-amora-ink-soft">
        {{ service?.name }} · {{ duration }} min · {{ selectedSlot ? new Date(selectedSlot).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '' }}
      </p>
      <PaymentForm ref="paymentForm" :amount-label="amountLabel" @tokenized="onTokenized" @error="onPaymentError" />
      <div class="mt-6 flex flex-wrap gap-3">
        <button type="button" class="rounded-full border border-amora-terra px-5 py-2.5 font-semibold text-amora-terra-deep" :disabled="submitting" @click="step = 'details'">
          Back
        </button>
        <button
          type="button"
          class="rounded-full bg-amora-terra px-6 py-2.5 font-semibold text-white hover:bg-amora-terra-deep disabled:opacity-50"
          :disabled="submitting"
          @click="submitPayment"
        >
          {{ submitting ? "Confirming…" : `Pay & book — ${amountLabel}` }}
        </button>
      </div>
    </section>

    <!-- Confirmation -->
    <section v-else aria-labelledby="step-done-h" tabindex="-1">
      <h2 id="step-done-h" class="font-display text-3xl mt-0 mb-2">You're booked</h2>
      <p class="mb-4 text-amora-ink-soft">
        See you soon! A confirmation email from Square is on its way to {{ customer.email }}.
      </p>
      <dl v-if="confirmation" class="grid max-w-md grid-cols-[8rem_1fr] gap-y-2 text-sm">
        <dt class="font-semibold">Session</dt>
        <dd class="m-0">{{ confirmation.serviceName }}</dd>
        <dt class="font-semibold">When</dt>
        <dd class="m-0">{{ confirmation.displayTime }}</dd>
        <dt class="font-semibold">Length</dt>
        <dd class="m-0">{{ confirmation.durationMinutes }} minutes</dd>
        <dt class="font-semibold">Paid</dt>
        <dd class="m-0">${{ (confirmation.amountPaid.amount / 100).toFixed(2) }}</dd>
        <dt class="font-semibold">Reference</dt>
        <dd class="m-0 font-mono text-xs">{{ confirmation.bookingId }}</dd>
      </dl>
      <p class="mt-6 text-sm text-amora-ink-soft">
        24 hours' notice required to cancel or reschedule — see our
        <a href="/policies/" class="text-amora-terra-deep font-semibold">booking policies</a>.
      </p>
    </section>
  </div>
</template>

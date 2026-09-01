<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from "vue";
import { customerSchema, type ApiError, type AvailabilityResponse, type BookingConfirmation, type CustomerInput } from "../../lib/contracts/booking";
import { business } from "../../data/business";
import PaymentForm from "./PaymentForm.vue";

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
  { id: "details", label: "Your details" },
  { id: "time", label: "Date & time" },
  { id: "payment", label: "Payment" },
];

const initial = props.services.find((s) => s.slug === props.preselect);

const step = ref<Step>(initial ? "details" : "service");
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
const paymentMethod = ref<"AT_VISIT" | "PAY_NOW">("AT_VISIT");
const promoCode = ref("");
const quote = ref<{ total: { amount: number; currency: string }; discount: { amount: number; code: string } | null } | null>(null);
const loadingQuote = ref(false);
const paymentForm = ref<{ tokenize: () => Promise<void> } | null>(null);
const stepHeading = ref<HTMLElement | null>(null);
const availabilityAnnouncement = ref("");
const bookingStatus = ref<"checking" | "available" | "unavailable">("checking");
let operationId = crypto.randomUUID();
let pendingRequest = "";
let pendingSourceToken = "";
const pendingBookingKey = "amora:pending-booking";

const customer = ref({ givenName: "", familyName: "", email: "", phone: "" });
const note = ref("");

function studioDate(daysFromToday = 0) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + daysFromToday);
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: business.bookingTimezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}
const maxDate = studioDate(31);
const minDate = studioDate();

const serviceKey = computed(() =>
  service.value && duration.value ? `${service.value.slug}:${duration.value}` : ""
);
const visibleSteps = computed(() => steps.filter((s) => s.id !== "payment" || paymentMethod.value === "PAY_NOW"));
const stepIndex = computed(() => visibleSteps.value.findIndex((s) => s.id === step.value));

onMounted(async () => {
  try {
    const response = await fetch("/api/booking/status");
    const body = (await response.json().catch(() => null)) as { enabled?: boolean } | null;
    bookingStatus.value = response.ok && body?.enabled === true ? "available" : "unavailable";
  } catch {
    bookingStatus.value = "unavailable";
  }

  const savedOperation = sessionStorage.getItem(pendingBookingKey);
  if (savedOperation) {
    try {
      const saved = JSON.parse(savedOperation) as { operationId?: string; fingerprint?: string; createdAt?: number };
      if (saved.operationId && saved.fingerprint) {
        operationId = saved.operationId;
        pendingRequest = saved.fingerprint;
        const response = await fetch(`/api/operations/booking/${encodeURIComponent(operationId)}`);
        const operation = (await response.json().catch(() => null)) as
          | { status?: string; result?: BookingConfirmation }
          | null;
        if (response.ok && operation?.status === "completed" && operation.result) {
          confirmation.value = operation.result;
          sessionStorage.removeItem(pendingBookingKey);
          pendingRequest = "";
          await focusStep("done");
          return;
        }
        if (response.ok && operation?.status === "pending") {
          error.value = "A previous booking result is still being confirmed. Retry only with the same details, or check your email before calling the studio.";
        } else if (
          response.status === 404 &&
          typeof saved.createdAt === "number" &&
          Date.now() - saved.createdAt >= 10 * 60_000
        ) {
          sessionStorage.removeItem(pendingBookingKey);
          pendingRequest = "";
          operationId = crypto.randomUUID();
        }
      }
    } catch {
      error.value = "We couldn't check a previous booking result. Please check your email or call the studio before starting another appointment.";
    }
  }

  const slug = props.preselect ?? new URLSearchParams(window.location.search).get("service");
  const selected = props.services.find((s) => s.slug === slug);
  if (!selected) return;

  service.value = selected;
  duration.value = selected.durations[0];
  step.value = "details";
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
  availabilityAnnouncement.value = "Checking availability.";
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
      availabilityAnnouncement.value = "";
      error.value = `Online booking isn't open just yet. Please call ${business.phone} and we'll get you scheduled.`;
      return;
    }
    if (!res.ok) {
      availabilityAnnouncement.value = "";
      const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      error.value = body?.error?.message ?? "Could not load availability. Please try again.";
      return;
    }
    const data = (await res.json()) as AvailabilityResponse;
    slots.value = data.slots;
    availabilityAnnouncement.value = data.slots.length
      ? `${data.slots.length} available times loaded.`
      : "No openings on that day.";
    if (data.slots.length === 0) {
      notice.value = "No openings on that day. Try another date.";
    } else {
      notice.value = "";
    }
  } catch {
    availabilityAnnouncement.value = "";
    error.value = "Network problem while loading availability. Please try again.";
  } finally {
    loadingSlots.value = false;
  }
}

async function focusStep(nextStep: Step) {
  step.value = nextStep;
  await nextTick();
  stepHeading.value?.focus();
}

async function focusCustomerField(field?: keyof CustomerInput) {
  await focusStep("details");
  const fieldIds: Record<keyof CustomerInput, string> = {
    givenName: "given-name",
    familyName: "family-name",
    email: "email",
    phone: "phone",
  };
  if (field) document.getElementById(fieldIds[field])?.focus();
}

async function fingerprintRequest(input: unknown) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(input))
  );
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function toTime() {
  error.value = "";
  const parsed = customerSchema.safeParse(customer.value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    error.value = issue?.message ?? "Please check your details.";
    await nextTick();
    const field = issue?.path[0];
    if (typeof field === "string") {
      await focusCustomerField(field as keyof CustomerInput);
    }
    return;
  }
  await focusStep("time");
}

async function continueFromTime() {
  if (paymentMethod.value === "AT_VISIT") {
    await submitBooking();
    return;
  }
  loadingQuote.value = true;
  error.value = "";
  try {
    const response = await fetch("/api/booking/quote", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ serviceKey: serviceKey.value, email: customer.value.email, promoCode: promoCode.value || undefined }),
    });
    const body = await response.json().catch(() => null) as
      | { total?: { amount: number; currency: string }; discount?: { amount: number; code: string } | null; error?: { message?: string } }
      | null;
    if (!response.ok || !body?.total) {
      error.value = body?.error?.message ?? "Could not confirm the current price. Please try again.";
      return;
    }
    quote.value = { total: body.total, discount: body.discount ?? null };
    await focusStep("payment");
  } catch {
    error.value = "Network problem while confirming the price. Please try again.";
  } finally {
    loadingQuote.value = false;
  }
}

async function submitBooking(sourceToken?: string) {
  error.value = "";
  const parsed = customerSchema.safeParse(customer.value);
  if (!parsed.success) {
    error.value = parsed.error.issues[0]?.message ?? "Please check your details.";
    return;
  }
  submitting.value = true;
  const requestInput = {
    serviceKey: serviceKey.value,
    startAt: selectedSlot.value,
    customer: customer.value,
    note: note.value || undefined,
    paymentMethod: paymentMethod.value,
    promoCode: promoCode.value || undefined,
    expectedTotal: paymentMethod.value === "PAY_NOW" ? quote.value?.total : undefined,
  };
  const requestFingerprint = await fingerprintRequest(requestInput);
  if (pendingRequest && pendingRequest !== requestFingerprint) {
    error.value = "Your details changed after a booking result could not be confirmed. Please check your email or call the studio before trying again.";
    submitting.value = false;
    return;
  }
  pendingRequest = requestFingerprint;
  sessionStorage.setItem(
    pendingBookingKey,
    JSON.stringify({ operationId, fingerprint: requestFingerprint, createdAt: Date.now() })
  );
  try {
    const res = await fetch("/api/booking/create", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        operationId,
        ...requestInput,
        sourceToken,
      }),
    });
    const body = (await res.json().catch(() => null)) as
      | (Partial<BookingConfirmation> & Partial<ApiError>)
      | null;
    if (!res.ok || !body || !("bookingId" in body)) {
      error.value = body?.error?.message ?? "Something went wrong. Please try again.";
      const preserveOperation = body?.error?.code === "BOOKING_STATUS_UNKNOWN" || body?.error?.code === "PAYMENT_STATUS_UNKNOWN" || body?.error?.code === "PAYMENT_FAILED";
      if (body?.error?.code === "PAYMENT_FAILED") pendingSourceToken = "";
      if (!preserveOperation) {
        // A definitive API response is safe to retry with a fresh idempotency key.
        operationId = crypto.randomUUID();
        pendingRequest = "";
        sessionStorage.removeItem(pendingBookingKey);
      }
      if (body?.error?.code === "SLOT_UNAVAILABLE") {
        // Let them pick a new time without re-entering details.
        await focusStep("time");
        void loadSlots();
      } else if (body?.error?.code === "VALIDATION") {
        await focusCustomerField(body.error.field);
      } else if (body?.error?.code === "BOOKING_FAILED") {
        pendingSourceToken = "";
        await focusStep("time");
        void loadSlots();
      } else if (body?.error?.code === "PROMO_NOT_ELIGIBLE") {
        promoCode.value = "";
        quote.value = null;
        await continueFromTime();
      } else if (body?.error?.code === "QUOTE_CHANGED") {
        quote.value = null;
        await continueFromTime();
      }
      return;
    }
    confirmation.value = body as BookingConfirmation;
    pendingRequest = "";
    pendingSourceToken = "";
    sessionStorage.removeItem(pendingBookingKey);
    await focusStep("done");
    notice.value = "Your appointment is booked.";
  } catch {
    error.value = "Network problem while confirming. Please check your email before trying again.";
  } finally {
    submitting.value = false;
  }
}

function submitPayment() {
  error.value = "";
  submitting.value = true;
  if (pendingSourceToken) {
    void submitBooking(pendingSourceToken);
    return;
  }
  if (!paymentForm.value) {
    paymentError("Secure card fields are not ready yet.");
    return;
  }
  void paymentForm.value.tokenize().catch(() => paymentError("Please check your card details and try again."));
}

function paymentTokenized(token: string) {
  pendingSourceToken = token;
  void submitBooking(pendingSourceToken);
}

function paymentError(message: string) {
  error.value = message;
  submitting.value = false;
}

function changeDuration() {
  date.value = "";
  slots.value = [];
  selectedSlot.value = "";
}
</script>

<template>
  <div class="rounded-[var(--radius-card)] border border-amora-line bg-amora-card p-5 sm:p-8 shadow-sm">
    <p v-if="bookingStatus === 'checking'" class="m-0 text-sm text-amora-ink-soft">Checking online booking…</p>

    <section v-else-if="bookingStatus === 'unavailable'" aria-labelledby="booking-unavailable-heading" class="rounded-xl bg-amora-cream-deep p-5 sm:p-6">
      <h2 id="booking-unavailable-heading" class="m-0 font-display text-2xl">Call to book your session</h2>
      <p class="mt-3 max-w-xl leading-relaxed text-amora-ink-soft">Online booking is temporarily unavailable while the studio’s Square calendar is activated. Call or email Erika directly and she’ll get you scheduled.</p>
      <div class="mt-5 flex flex-wrap gap-3">
        <a :href="`tel:${business.phoneHref}`" class="rounded-full bg-amora-terra px-5 py-2.5 font-semibold text-white no-underline">{{ business.phone }}</a>
        <a :href="`mailto:${business.email}`" class="rounded-full border border-amora-terra px-5 py-2.5 font-semibold text-amora-terra-deep no-underline">Email the studio</a>
      </div>
    </section>

    <template v-else>
    <ol v-if="step !== 'done'" class="mb-8 flex list-none flex-wrap gap-x-6 gap-y-2 p-0" aria-label="Booking progress">
      <li
        v-for="(s, i) in visibleSteps"
        :key="s.id"
        :aria-current="s.id === step ? 'step' : undefined"
        :class="[
          'text-sm font-semibold',
          s.id === step
            ? 'text-amora-terra-deep'
            : i < stepIndex
              ? 'text-amora-sage'
               : 'text-amora-ink-soft',
        ]"
      >
        {{ i + 1 }}. {{ s.label }}
      </li>
    </ol>

    <div aria-live="polite" class="sr-only">{{ availabilityAnnouncement }}</div>

    <p v-if="error" role="alert" class="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
      {{ error }}
    </p>

    <!-- Step 1: choose service + duration -->
    <section v-if="step === 'service'" aria-labelledby="step-service-h">
      <h2 id="step-service-h" ref="stepHeading" tabindex="-1" class="font-display text-2xl mt-0 mb-4">Choose your session</h2>
      <ul class="grid list-none gap-3 p-0 sm:grid-cols-2">
        <li v-for="s in services" :key="s.slug">
          <button
            type="button"
            :aria-pressed="service?.slug === s.slug"
            :class="[
               'w-full rounded-[var(--radius-card)] border p-4 text-left transition-colors',
              service?.slug === s.slug
                ? 'border-amora-terra bg-amora-cream-deep'
                 : 'border-amora-ink-soft/70 bg-white hover:border-amora-terra',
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
               'cursor-pointer rounded-full border px-4 py-2 text-sm font-semibold focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-amora-terra',
               duration === d ? 'border-amora-terra bg-amora-cream-deep text-amora-terra-deep' : 'border-amora-ink-soft/70 bg-white',
            ]"
          >
            <input v-model="duration" type="radio" class="sr-only" name="duration" :value="d" @change="changeDuration" />
            {{ d }} min
          </label>
        </div>
      </fieldset>

      <button
        type="button"
        class="mt-6 rounded-full bg-amora-terra px-6 py-3 font-semibold text-white hover:bg-amora-terra-deep disabled:opacity-50"
        :disabled="!service"
         @click="focusStep('details')"
      >
        Choose date &amp; time
      </button>
    </section>

    <!-- Step 3: date + real Square availability -->
    <section v-else-if="step === 'time'" aria-labelledby="step-time-h">
      <h2 id="step-time-h" ref="stepHeading" tabindex="-1" class="font-display text-2xl mt-0 mb-1">Pick a date &amp; time</h2>
      <p class="m-0 mb-4 text-sm text-amora-ink-soft">
        {{ service?.name }} · {{ duration }} min · Times shown in Eastern Time.
      </p>
      <div class="mb-4 max-w-xs">
        <label for="booking-date" class="mb-1 block text-sm font-semibold">Date</label>
        <input
          id="booking-date"
          v-model="date"
          type="date"
          :min="minDate"
          :max="maxDate"
          class="w-full rounded-lg border border-amora-ink-soft/70 bg-white px-3 py-2"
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
               'cursor-pointer rounded-lg border px-3 py-2 text-center text-sm font-semibold focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-amora-terra',
               selectedSlot === slot.startAt ? 'border-amora-terra bg-amora-cream-deep text-amora-terra-deep' : 'border-amora-ink-soft/70 bg-white',
            ]"
          >
            <input v-model="selectedSlot" type="radio" class="sr-only" name="slot" :value="slot.startAt" />
            {{ slot.label.split(", ").slice(1).join(", ") }}
          </label>
        </div>
        <p class="mt-1 text-xs text-amora-ink-soft">Availability is live and may fill while you decide.</p>
      </fieldset>

      <div class="mt-6 flex flex-wrap gap-3">
         <button type="button" class="rounded-full border border-amora-terra px-5 py-2.5 font-semibold text-amora-terra-deep" @click="focusStep('details')">
          Back
        </button>
        <button
          type="button"
          class="rounded-full bg-amora-terra px-6 py-2.5 font-semibold text-white hover:bg-amora-terra-deep disabled:opacity-50"
          :disabled="!selectedSlot || submitting"
          @click="continueFromTime"
        >
          {{ submitting || loadingQuote ? "Confirming…" : paymentMethod === "PAY_NOW" ? "Continue to payment" : "Book appointment" }}
        </button>
      </div>
    </section>

    <!-- Step 2: customer details -->
    <section v-else-if="step === 'details'" aria-labelledby="step-details-h">
      <h2 id="step-details-h" ref="stepHeading" tabindex="-1" class="font-display text-2xl mt-0 mb-4">Your details</h2>
      <form class="grid max-w-lg gap-4" @submit.prevent="toTime">
        <div class="grid gap-4 sm:grid-cols-2">
          <div>
            <label for="given-name" class="mb-1 block text-sm font-semibold">First name</label>
            <input id="given-name" v-model="customer.givenName" type="text" autocomplete="given-name" required
              class="w-full rounded-lg border border-amora-ink-soft/70 bg-white px-3 py-2" />
          </div>
          <div>
            <label for="family-name" class="mb-1 block text-sm font-semibold">Last name</label>
            <input id="family-name" v-model="customer.familyName" type="text" autocomplete="family-name" required
              class="w-full rounded-lg border border-amora-ink-soft/70 bg-white px-3 py-2" />
          </div>
        </div>
        <div>
          <label for="email" class="mb-1 block text-sm font-semibold">Email</label>
          <input id="email" v-model="customer.email" type="email" autocomplete="email" required
            class="w-full rounded-lg border border-amora-ink-soft/70 bg-white px-3 py-2" />
          <p class="mt-1 text-xs text-amora-ink-soft">Confirmation and reminders go here.</p>
        </div>
        <fieldset class="border-0 p-0">
          <legend class="mb-2 text-sm font-semibold">When would you like to pay?</legend>
          <div class="grid gap-2 sm:grid-cols-2">
            <label :class="['cursor-pointer rounded-xl border p-3', paymentMethod === 'AT_VISIT' ? 'border-amora-terra bg-amora-cream-deep' : 'border-amora-ink-soft/70 bg-white']">
              <input v-model="paymentMethod" type="radio" value="AT_VISIT" name="payment-method" />
              <span class="ml-2 font-semibold">Pay at your visit</span>
              <span class="mt-1 block pl-6 text-xs text-amora-ink-soft">Reserve now and pay Erika in person.</span>
            </label>
            <label :class="['cursor-pointer rounded-xl border p-3', paymentMethod === 'PAY_NOW' ? 'border-amora-terra bg-amora-cream-deep' : 'border-amora-ink-soft/70 bg-white']">
              <input v-model="paymentMethod" type="radio" value="PAY_NOW" name="payment-method" />
              <span class="ml-2 font-semibold">Pay now</span>
              <span class="mt-1 block pl-6 text-xs text-amora-ink-soft">Pay securely online after choosing a time.</span>
            </label>
          </div>
        </fieldset>
        <div>
          <label for="promo-code" class="mb-1 block text-sm font-semibold">Promo code <span class="font-normal text-amora-ink-soft">(optional)</span></label>
          <input id="promo-code" v-model="promoCode" type="text" autocomplete="off" maxlength="32" class="w-full rounded-lg border border-amora-ink-soft/70 bg-white px-3 py-2 uppercase" />
          <p class="mt-1 text-xs text-amora-ink-soft">New clients can use <code>FIRST1</code> for $15 off their first visit, including Pay Now.</p>
        </div>
        <div>
          <label for="phone" class="mb-1 block text-sm font-semibold">Phone</label>
          <input id="phone" v-model="customer.phone" type="tel" autocomplete="tel" required
            class="w-full rounded-lg border border-amora-ink-soft/70 bg-white px-3 py-2" />
        </div>
        <div>
          <label for="note" class="mb-1 block text-sm font-semibold">Anything we should know? <span class="font-normal text-amora-ink-soft">(optional)</span></label>
          <textarea id="note" v-model="note" rows="3" maxlength="500"
            class="w-full rounded-lg border border-amora-ink-soft/70 bg-white px-3 py-2"></textarea>
        </div>
        <p class="m-0 rounded-xl bg-amora-cream-deep p-3 text-sm leading-relaxed text-amora-ink-soft">
          Choose Pay Now for secure online payment, or Pay at Your Visit for maximum flexibility.
        </p>
        <div class="mt-2 flex flex-wrap gap-3">
        <button type="button" class="rounded-full border border-amora-terra px-5 py-2.5 font-semibold text-amora-terra-deep" @click="focusStep('service')">
          Back
        </button>
        <button
          type="submit"
          class="rounded-full bg-amora-terra px-6 py-2.5 font-semibold text-white hover:bg-amora-terra-deep"
        >
          Choose date &amp; time
        </button>
        </div>
      </form>
    </section>

    <section v-else-if="step === 'payment'" aria-labelledby="step-payment-h">
      <h2 id="step-payment-h" ref="stepHeading" tabindex="-1" class="font-display text-2xl mt-0 mb-2">Pay securely</h2>
      <p v-if="quote" class="mb-4 text-amora-ink-soft">
        Appointment total: <strong>${{ (quote.total.amount / 100).toFixed(2) }}</strong>
        <span v-if="quote.discount"> after the ${{ (quote.discount.amount / 100).toFixed(2) }} {{ quote.discount.code }} discount</span>.
      </p>
      <PaymentForm
        v-if="quote"
        ref="paymentForm"
        purpose="appointment"
        :amount-label="`$${(quote.total.amount / 100).toFixed(2)}`"
        @tokenized="paymentTokenized"
        @error="paymentError"
      />
      <div class="mt-6 flex flex-wrap gap-3">
        <button type="button" class="rounded-full border border-amora-terra px-5 py-2.5 font-semibold text-amora-terra-deep" :disabled="submitting" @click="focusStep('time')">Back</button>
        <button type="button" class="rounded-full bg-amora-terra px-6 py-2.5 font-semibold text-white hover:bg-amora-terra-deep disabled:opacity-50" :disabled="submitting" @click="submitPayment">
          {{ submitting ? "Confirming…" : "Pay & book appointment" }}
        </button>
      </div>
    </section>

    <!-- Confirmation -->
    <section v-else aria-labelledby="step-done-h">
      <h2 id="step-done-h" ref="stepHeading" tabindex="-1" class="font-display text-3xl mt-0 mb-2">You're booked</h2>
      <p class="mb-4 text-amora-ink-soft">
        See you soon! A confirmation email from Square is on its way to {{ customer.email }}.
      </p>
      <dl v-if="confirmation" class="grid max-w-md grid-cols-1 gap-y-2 text-sm min-[400px]:grid-cols-[8rem_1fr]">
        <dt class="font-semibold">Session</dt>
        <dd class="m-0">{{ confirmation.serviceName }}</dd>
        <dt class="font-semibold">When</dt>
        <dd class="m-0">{{ confirmation.displayTime }}</dd>
        <dt class="font-semibold">Length</dt>
        <dd class="m-0">{{ confirmation.durationMinutes }} minutes</dd>
        <dt class="font-semibold">{{ confirmation.paymentMethod === "PAY_NOW" ? "Paid online" : "Due at visit" }}</dt>
        <dd class="m-0">${{ (((confirmation.amountPaid ?? confirmation.amountDueAtVisit)?.amount ?? confirmation.total.amount) / 100).toFixed(2) }}</dd>
        <dt class="font-semibold">Reference</dt>
        <dd class="m-0 break-all font-mono text-xs">{{ confirmation.bookingId }}</dd>
      </dl>
      <p v-if="confirmation?.discount" class="mt-4 text-sm italic text-amora-ink-soft">{{ confirmation.discount.code }} discount applied: ${{ (confirmation.discount.amount / 100).toFixed(2) }} off.</p>
      <p class="mt-6 text-sm text-amora-ink-soft">
        24 hours' notice required to cancel or reschedule. See our
        <a href="/policies/" class="text-amora-terra-deep font-semibold">booking policies</a>.
      </p>
    </section>
    </template>
  </div>
</template>

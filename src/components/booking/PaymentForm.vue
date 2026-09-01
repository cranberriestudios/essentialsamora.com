<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import type { PublicSquareConfig } from "../../lib/contracts/booking";
import { business } from "../../data/business";

interface SquareCard {
  attach: (selector: string) => Promise<void>;
  tokenize: () => Promise<{ status: string; token?: string; errors?: { message?: string }[] }>;
  destroy?: () => Promise<void>;
}
interface SquarePayments {
  card: () => Promise<SquareCard>;
}
declare global {
  interface Window {
    Square?: { payments: (appId: string, locationId: string) => SquarePayments };
  }
}

const props = withDefaults(defineProps<{ amountLabel: string; purpose?: "order" | "appointment" }>(), {
  purpose: "order",
});
const emit = defineEmits<{
  tokenized: [token: string];
  error: [message: string];
}>();

const cardEl = ref<HTMLElement | null>(null);
const ready = ref(false);
const failed = ref(false);
let card: SquareCard | null = null;
let scriptEl: HTMLScriptElement | null = null;

async function loadSdk(environment: "sandbox" | "production") {
  const src =
    environment === "production"
      ? "https://web.squarecdn.com/v1/square.js"
      : "https://sandbox.web.squarecdn.com/v1/square.js";
  if (window.Square) return;
  await new Promise<void>((resolve, reject) => {
    scriptEl = document.createElement("script");
    scriptEl.src = src;
    scriptEl.async = true;
    scriptEl.onload = () => resolve();
    scriptEl.onerror = () => reject(new Error("sdk load failed"));
    document.head.appendChild(scriptEl);
  });
}

onMounted(async () => {
  try {
    const cfgRes = await fetch("/api/config");
    if (!cfgRes.ok) throw new Error("config unavailable");
    const cfg = (await cfgRes.json()) as PublicSquareConfig;

    await loadSdk(cfg.environment);
    if (!window.Square || !cardEl.value) throw new Error("sdk unavailable");

    const payments = window.Square.payments(cfg.applicationId, cfg.locationId);
    card = await payments.card();
    await card.attach("#amora-card-container");
    ready.value = true;
  } catch {
    failed.value = true;
    emit("error", `Secure card fields could not load. Please refresh or call us to book or order.`);
  }
});

async function tokenize(): Promise<void> {
  if (!card) {
    emit("error", "Card form is not ready yet.");
    return;
  }
  const result = await card.tokenize();
  if (result.status === "OK" && result.token) {
    emit("tokenized", result.token);
  } else {
    const msg = result.errors?.[0]?.message ?? "Please check your card details.";
    emit("error", msg);
  }
}

onBeforeUnmount(() => {
  void card?.destroy?.();
});

defineExpose({ tokenize });
</script>

<template>
  <div>
    <p class="mb-3 text-sm text-amora-ink-soft">
      Secure payment: {{ props.amountLabel }} charged when your {{ props.purpose }} is confirmed. Card details
      are encrypted by Square and never touch our servers.
    </p>
    <div
      id="amora-card-container"
      ref="cardEl"
      class="min-h-24 rounded-[var(--radius-card)] border border-amora-ink-soft/70 bg-white p-3"
      role="group"
      aria-label="Card payment details"
    >
      <p v-if="!ready && !failed" class="text-sm text-amora-ink-soft m-0 p-2" role="status">Loading secure card fields…</p>
      <p v-if="failed" class="text-sm text-red-700 m-0 p-2">
        Card form failed to load. Please refresh the page or call <a :href="`tel:${business.phoneHref}`" class="font-semibold underline">{{ business.phone }}</a>.
      </p>
    </div>
  </div>
</template>

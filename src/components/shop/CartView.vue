<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import { clearCart, readCart, setCartQuantity, subscribeToCart, type CartItem } from "../../lib/client/cart";
import type { StoreCheckoutConfirmation, StoreQuote } from "../../lib/contracts/store";
import { cbdOnlineSalesEnabled } from "../../data/products";
import PaymentForm from "../booking/PaymentForm.vue";

interface ProductSummary {
  slug: string;
  name: string;
  price: number;
  size?: string;
  image: string;
  cbd: boolean;
}

type Stage = "cart" | "details" | "payment" | "done";

const props = defineProps<{ products: ProductSummary[] }>();
const cart = ref<CartItem[]>([]);
const stage = ref<Stage>("cart");
const quote = ref<StoreQuote | null>(null);
const confirmation = ref<StoreCheckoutConfirmation | null>(null);
const error = ref("");
const loading = ref(false);
const operationId = ref("");
const checkoutItems = ref<{ productKey: string; quantity: number }[]>([]);
const paymentStatusUnknown = ref(false);
const pendingSourceToken = ref("");
const pendingCheckoutKey = "amora:pending-checkout";
const paymentForm = ref<InstanceType<typeof PaymentForm> | null>(null);
const detailsForm = ref<HTMLFormElement | null>(null);
const stageHeading = ref<HTMLElement | null>(null);
const recipient = ref({ givenName: "", familyName: "", email: "", phone: "" });
let unsubscribe: (() => void) | undefined;

const lines = computed(() =>
  cart.value.flatMap((item) => {
    const product = props.products.find((candidate) => candidate.slug === item.productKey);
    return product ? [{ ...item, product }] : [];
  })
);
const requestItems = computed(() => lines.value.map((line) => ({ productKey: line.productKey, quantity: line.quantity })));
const itemCount = computed(() => lines.value.reduce((total, line) => total + line.quantity, 0));
const displaySubtotal = computed(() => lines.value.reduce((total, line) => total + line.quantity * line.product.price, 0));
const removedItems = computed(() => cart.value.filter((item) => !props.products.some((product) => product.slug === item.productKey)));
const hasUnavailableItems = computed(() => !cbdOnlineSalesEnabled && lines.value.some((line) => line.product.cbd));

async function focusStage(nextStage: Stage) {
  stage.value = nextStage;
  await nextTick();
  stageHeading.value?.focus();
}

async function clearAndFocusCart() {
  clearCart();
  await nextTick();
  stageHeading.value?.focus();
}

async function updateQuantity(productKey: string, quantity: number) {
  const emptiesCart = quantity === 0 && itemCount.value === (lines.value.find((line) => line.productKey === productKey)?.quantity ?? 0);
  setCartQuantity(productKey, quantity);
  if (emptiesCart) {
    await nextTick();
    stageHeading.value?.focus();
  }
}

function formatMoney(value: { amount: number; currency: string } | undefined): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: value?.currency ?? "USD" }).format((value?.amount ?? 0) / 100);
}

function sync() {
  cart.value = readCart();
}

async function beginCheckout() {
  if (removedItems.value.length) { error.value = "Remove unavailable items before checkout."; return; }
  error.value = "";
  loading.value = true;
  const items = requestItems.value.map((item) => ({ ...item }));
  try {
    const response = await fetch("/api/store/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items }),
    });
    const body = (await response.json()) as StoreQuote & { error?: { message?: string } };
    if (!response.ok) throw new Error(body.error?.message ?? "Square could not confirm this cart.");
    quote.value = body;
    checkoutItems.value = items;
    paymentStatusUnknown.value = false;
    operationId.value = crypto.randomUUID();
    await focusStage("details");
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : "Checkout is temporarily unavailable.";
  } finally {
    loading.value = false;
  }
}

async function toPayment() {
  if (!detailsForm.value?.reportValidity()) return;
  error.value = "";
  await focusStage("payment");
}

async function onTokenized(sourceToken: string) {
  if (!quote.value || loading.value) return;
  loading.value = true;
  error.value = "";
  pendingSourceToken.value ||= sourceToken;
  let responseReceived = false;
  try {
    localStorage.setItem(
      pendingCheckoutKey,
      JSON.stringify({ operationId: operationId.value, createdAt: Date.now() })
    );
    const response = await fetch("/api/store/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        operationId: operationId.value,
        sourceToken: pendingSourceToken.value,
        items: checkoutItems.value,
        fulfillment: "PICKUP",
        recipient: recipient.value,
        expectedTotal: quote.value.total,
      }),
    });
    responseReceived = true;
    const body = (await response.json()) as StoreCheckoutConfirmation & { error?: { code?: string; message?: string } };
    if (!response.ok) {
      if (body.error?.code === "PAYMENT_STATUS_UNKNOWN") {
        paymentStatusUnknown.value = true;
      } else {
        localStorage.removeItem(pendingCheckoutKey);
        pendingSourceToken.value = "";
        operationId.value = crypto.randomUUID();
      }
      if (body.error?.code === "QUOTE_CHANGED") {
        const refreshed = await fetch("/api/store/quote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ items: checkoutItems.value }),
        });
        const refreshedBody = (await refreshed.json()) as StoreQuote & { error?: { message?: string } };
        if (!refreshed.ok) throw new Error(refreshedBody.error?.message ?? "Square could not refresh this cart.");
        quote.value = refreshedBody;
        await focusStage("details");
        error.value = body.error.message ?? "Your total changed. Please review it before paying.";
        return;
      }
      throw new Error(body.error?.message ?? "Square could not complete this order.");
    }
    pendingSourceToken.value = "";
    localStorage.removeItem(pendingCheckoutKey);
    confirmation.value = body;
    clearCart();
    await focusStage("done");
  } catch (cause) {
    error.value = !responseReceived && pendingSourceToken.value
      ? "We couldn't confirm the payment result. Retry once without changing the order, or check your email before contacting the studio."
      : cause instanceof Error ? cause.message : "Checkout is temporarily unavailable.";
  } finally {
    loading.value = false;
  }
}

function submitPayment() {
  if (loading.value) return;
  if (pendingSourceToken.value) void onTokenized(pendingSourceToken.value);
  else void paymentForm.value?.tokenize();
}

onMounted(async () => {
  operationId.value = crypto.randomUUID();
  sync();
  unsubscribe = subscribeToCart(sync);
  const pendingCheckout = localStorage.getItem(pendingCheckoutKey);
  if (!pendingCheckout) return;

  let pendingOperationId: string;
  let pendingCreatedAt: number;
  try {
    const saved = JSON.parse(pendingCheckout) as { operationId?: string; createdAt?: number };
    if (!saved.operationId) return;
    pendingOperationId = saved.operationId;
    pendingCreatedAt = saved.createdAt ?? Date.now();
  } catch {
    return;
  }

  operationId.value = pendingOperationId;
  paymentStatusUnknown.value = true;
  error.value = "A previous payment result still needs confirmation. Do not start another checkout; check your receipt or contact the studio.";
  try {
    const response = await fetch(`/api/operations/checkout/${encodeURIComponent(pendingOperationId)}`);
    const operation = (await response.json().catch(() => null)) as
      | { status?: string; result?: StoreCheckoutConfirmation }
      | null;
    if (response.ok && operation?.status === "completed" && operation.result) {
      confirmation.value = operation.result;
      localStorage.removeItem(pendingCheckoutKey);
      paymentStatusUnknown.value = false;
      clearCart();
      await focusStage("done");
    } else if (response.status === 404 && Date.now() - pendingCreatedAt >= 10 * 60_000) {
      localStorage.removeItem(pendingCheckoutKey);
      paymentStatusUnknown.value = false;
      operationId.value = crypto.randomUUID();
      error.value = "";
    }
  } catch {
    // Keep checkout blocked until the previous operation can be reconciled.
  }
});
onBeforeUnmount(() => unsubscribe?.());
</script>

<template>
  <div v-if="stage === 'done' && confirmation" class="mx-auto max-w-2xl rounded-[var(--radius-card)] border border-amora-line bg-amora-card px-6 py-12 text-center shadow-sm">
    <div class="text-4xl text-amora-teal" aria-hidden="true">♥</div>
    <h2 ref="stageHeading" tabindex="-1" class="mt-3 font-display text-3xl">Order confirmed</h2>
    <p class="mt-3 text-amora-ink-soft">Square securely processed {{ formatMoney(confirmation.total) }}. A receipt is on its way to your email.</p>
    <dl class="mx-auto mt-6 grid max-w-md grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-left text-sm">
      <dt class="font-semibold">Fulfillment</dt><dd class="m-0">Studio pickup</dd>
      <dt class="font-semibold">Order reference</dt><dd class="m-0 break-all font-mono text-xs">{{ confirmation.orderId }}</dd>
    </dl>
    <a href="/shop/" class="mt-7 inline-flex rounded-full bg-amora-terra px-6 py-3 font-semibold text-white no-underline">Continue shopping</a>
  </div>

  <div v-else-if="stage === 'cart' && (lines.length || removedItems.length)" class="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
    <section aria-labelledby="cart-items" class="space-y-4">
      <div class="flex items-end justify-between gap-4">
        <div><p class="m-0 text-xs font-semibold uppercase tracking-[0.2em] text-amora-terra-deep">Your selections</p><h2 id="cart-items" ref="stageHeading" tabindex="-1" class="mt-1 font-display text-3xl">{{ itemCount }} item{{ itemCount === 1 ? "" : "s" }}</h2></div>
        <button type="button" class="py-2 text-sm font-semibold text-amora-ink-soft underline" @click="clearAndFocusCart">Clear cart</button>
      </div>
      <div v-for="item in removedItems" :key="item.productKey" class="rounded-xl border border-amora-line bg-amora-card p-4"><p>This item is no longer available in the Square catalog.</p><button type="button" class="underline" @click="updateQuantity(item.productKey, 0)">Remove unavailable item</button></div>
      <article v-for="line in lines" :key="line.productKey" class="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-4 rounded-[var(--radius-card)] border border-amora-line bg-amora-card p-3 sm:grid-cols-[8rem_minmax(0,1fr)] sm:p-4">
        <img :src="line.product.image.startsWith('https://') ? line.product.image : line.product.image.endsWith('logo-dreamcatcher') ? `${line.product.image}-1280w.jpg` : `${line.product.image}-480w.webp`" :alt="line.product.name" class="aspect-square h-full w-full rounded-xl object-cover" />
        <div class="min-w-0">
          <div class="flex items-start justify-between gap-3"><div><h3 class="m-0 font-display text-xl leading-tight">{{ line.product.name }}</h3><p class="mt-1 text-sm text-amora-ink-soft">${{ line.product.price }}<span v-if="line.product.size"> · {{ line.product.size }}</span></p></div><span class="text-amora-teal" aria-hidden="true">♥</span></div>
          <div class="mt-4 flex flex-wrap items-center gap-3">
            <label class="text-sm font-semibold" :for="`qty-${line.productKey}`">Quantity</label>
             <select :id="`qty-${line.productKey}`" :value="line.quantity" class="min-h-11 rounded-lg border border-amora-ink-soft/70 bg-white px-3" @change="updateQuantity(line.productKey, Number(($event.target as HTMLSelectElement).value))"><option v-for="quantity in 12" :key="quantity" :value="quantity">{{ quantity }}</option></select>
             <button type="button" class="min-h-11 px-2 text-sm font-semibold text-amora-terra-deep underline" @click="updateQuantity(line.productKey, 0)">Remove</button>
          </div>
        </div>
      </article>
    </section>
    <aside class="rounded-[var(--radius-card)] border border-amora-line bg-amora-card p-6 shadow-sm lg:sticky lg:top-24">
      <p class="m-0 text-xs font-semibold uppercase tracking-[0.2em] text-amora-terra-deep">Order summary</p>
      <div class="mt-5 flex items-center justify-between border-b border-amora-line pb-4"><span>Display subtotal</span><strong class="font-display text-2xl">${{ displaySubtotal.toFixed(2) }}</strong></div>
      <p class="mt-4 text-sm leading-relaxed text-amora-ink-soft">Final prices and sales tax are calculated securely by Square before payment.</p>
       <p v-if="hasUnavailableItems" class="mt-4 rounded-xl bg-amora-cream-deep p-3 text-sm text-amora-ink-soft">CBD products are currently available for studio purchase only while online-sale approval is pending.</p>
       <button type="button" class="mt-5 min-h-12 w-full rounded-full bg-amora-terra px-5 py-3 font-semibold text-white hover:bg-amora-terra-deep disabled:opacity-50" :disabled="loading || hasUnavailableItems || !!removedItems.length || !lines.length || paymentStatusUnknown" @click="beginCheckout">{{ loading ? "Confirming with Square…" : "Proceed to secure checkout" }}</button>
      <p v-if="error" class="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-800" role="alert">{{ error }}</p>
    </aside>
  </div>

  <section v-else-if="stage === 'details' && quote" class="mx-auto max-w-3xl rounded-[var(--radius-card)] border border-amora-line bg-amora-card p-5 shadow-sm sm:p-8">
    <p class="m-0 text-xs font-semibold uppercase tracking-[0.2em] text-amora-terra-deep">Checkout</p>
    <h2 ref="stageHeading" tabindex="-1" class="mt-2 font-display text-3xl">Contact &amp; pickup</h2>
    <form ref="detailsForm" class="mt-6 space-y-6" @submit.prevent="toPayment">
      <div class="rounded-xl border border-amora-ink-soft/70 p-4"><strong>Studio pickup</strong><span class="mt-1 block text-sm text-amora-ink-soft">1240 NW 11th Ave, Gainesville. The studio will contact you when your order is ready.</span></div>
      <div class="grid gap-4 sm:grid-cols-2">
         <label class="text-sm font-semibold">First name<input v-model="recipient.givenName" required maxlength="60" autocomplete="given-name" class="mt-1 min-h-11 w-full rounded-lg border border-amora-ink-soft/70 bg-white px-3 font-normal" /></label>
         <label class="text-sm font-semibold">Last name<input v-model="recipient.familyName" required maxlength="60" autocomplete="family-name" class="mt-1 min-h-11 w-full rounded-lg border border-amora-ink-soft/70 bg-white px-3 font-normal" /></label>
         <label class="text-sm font-semibold">Email<input v-model="recipient.email" required type="email" maxlength="254" autocomplete="email" class="mt-1 min-h-11 w-full rounded-lg border border-amora-ink-soft/70 bg-white px-3 font-normal" /></label>
         <label class="text-sm font-semibold">Phone<input v-model="recipient.phone" required type="tel" maxlength="32" autocomplete="tel" class="mt-1 min-h-11 w-full rounded-lg border border-amora-ink-soft/70 bg-white px-3 font-normal" /></label>
      </div>
      <div class="rounded-xl bg-amora-cream-deep p-4 text-sm"><div class="flex justify-between"><span>Subtotal</span><strong>{{ formatMoney(quote.subtotal) }}</strong></div><div class="mt-2 flex justify-between"><span>Tax</span><strong>{{ formatMoney(quote.tax) }}</strong></div><div class="mt-2 flex justify-between"><span>Studio pickup</span><strong>Free</strong></div><div class="mt-3 flex justify-between border-t border-amora-line pt-3 text-base"><span>Total</span><strong>{{ formatMoney(quote.total) }}</strong></div></div>
      <div class="flex flex-wrap gap-3"><button type="button" class="rounded-full border border-amora-terra px-5 py-2.5 font-semibold text-amora-terra-deep" @click="focusStage('cart')">Back to cart</button><button type="submit" class="rounded-full bg-amora-terra px-6 py-2.5 font-semibold text-white">Continue to secure payment</button></div>
    </form>
  </section>

  <section v-else-if="stage === 'payment' && quote" class="mx-auto max-w-2xl rounded-[var(--radius-card)] border border-amora-line bg-amora-card p-5 shadow-sm sm:p-8">
    <p class="m-0 text-xs font-semibold uppercase tracking-[0.2em] text-amora-terra-deep">Secure checkout</p><h2 ref="stageHeading" tabindex="-1" class="mt-2 font-display text-3xl">Payment</h2>
    <p class="mt-2 text-sm text-amora-ink-soft">Studio pickup · {{ itemCount }} item{{ itemCount === 1 ? "" : "s" }}</p>
    <PaymentForm ref="paymentForm" class="mt-6" :amount-label="formatMoney(quote.total)" @tokenized="onTokenized" @error="error = $event" />
    <p v-if="error" class="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-800" role="alert">{{ error }}</p>
    <div class="mt-6 flex flex-wrap gap-3"><button type="button" class="rounded-full border border-amora-terra px-5 py-2.5 font-semibold text-amora-terra-deep disabled:opacity-50" :disabled="loading || Boolean(pendingSourceToken)" @click="focusStage('details')">Back</button><button type="button" class="rounded-full bg-amora-terra px-6 py-2.5 font-semibold text-white disabled:opacity-50" :disabled="loading || paymentStatusUnknown" @click="submitPayment">{{ loading ? "Processing…" : `Place order · ${formatMoney(quote.total)}` }}</button></div>
  </section>

  <div v-else class="rounded-[var(--radius-card)] border border-dashed border-amora-line bg-amora-card px-6 py-16 text-center"><div class="text-4xl text-amora-teal" aria-hidden="true">♥</div><h2 ref="stageHeading" tabindex="-1" class="mt-3 font-display text-3xl">Your cart is waiting</h2><p class="mx-auto mt-3 max-w-md text-amora-ink-soft">Add handcrafted body care from the shop, then return here to review your selections.</p><a href="/shop/" class="mt-6 inline-flex rounded-full bg-amora-terra px-6 py-3 font-semibold text-white no-underline">Browse the shop</a></div>
</template>

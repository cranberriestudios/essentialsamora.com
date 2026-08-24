<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { clearCart, readCart, setCartQuantity, subscribeToCart, type CartItem } from "../../lib/client/cart";

interface ProductSummary {
  slug: string;
  name: string;
  price: number;
  size?: string;
  image: string;
  cbd: boolean;
}

const props = defineProps<{ products: ProductSummary[] }>();
const cart = ref<CartItem[]>([]);
const checkoutMessage = ref("");
let unsubscribe: (() => void) | undefined;

const lines = computed(() =>
  cart.value.flatMap((item) => {
    const product = props.products.find((candidate) => candidate.slug === item.productKey);
    return product ? [{ ...item, product }] : [];
  })
);
const itemCount = computed(() => lines.value.reduce((total, line) => total + line.quantity, 0));
const displaySubtotal = computed(() => lines.value.reduce((total, line) => total + line.quantity * line.product.price, 0));

function sync() {
  cart.value = readCart();
}

async function beginCheckout() {
  checkoutMessage.value = "";
  try {
    const response = await fetch("/api/store/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: lines.value.map((line) => ({ productKey: line.productKey, quantity: line.quantity })) }),
    });
    const body = (await response.json()) as { message?: string };
    checkoutMessage.value = body.message ?? (response.ok ? "Secure checkout is ready." : "Secure checkout is not available yet.");
  } catch {
    checkoutMessage.value = "Secure checkout is temporarily unavailable. Please contact the studio to order.";
  }
}

onMounted(() => {
  sync();
  unsubscribe = subscribeToCart(sync);
});
onBeforeUnmount(() => unsubscribe?.());
</script>

<template>
  <div v-if="lines.length" class="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
    <section aria-labelledby="cart-items" class="space-y-4">
      <div class="flex items-end justify-between gap-4">
        <div>
          <p class="m-0 text-xs font-semibold uppercase tracking-[0.2em] text-amora-terra-deep">Your selections</p>
          <h2 id="cart-items" class="mt-1 font-display text-3xl">{{ itemCount }} item{{ itemCount === 1 ? "" : "s" }}</h2>
        </div>
        <button type="button" class="py-2 text-sm font-semibold text-amora-ink-soft underline" @click="clearCart">Clear cart</button>
      </div>

      <article v-for="line in lines" :key="line.productKey" class="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-4 rounded-[var(--radius-card)] border border-amora-line bg-amora-card p-3 sm:grid-cols-[8rem_minmax(0,1fr)] sm:p-4">
        <img :src="`${line.product.image}-480w.webp`" :alt="line.product.name" class="aspect-square h-full w-full rounded-xl object-cover" />
        <div class="min-w-0">
          <div class="flex items-start justify-between gap-3">
            <div>
              <h3 class="m-0 font-display text-xl leading-tight">{{ line.product.name }}</h3>
              <p class="mt-1 text-sm text-amora-ink-soft">${{ line.product.price }}<span v-if="line.product.size"> · {{ line.product.size }}</span></p>
            </div>
            <span class="text-[#18a9b8]" aria-hidden="true">♥</span>
          </div>
          <div class="mt-4 flex flex-wrap items-center gap-3">
            <label class="text-sm font-semibold" :for="`qty-${line.productKey}`">Quantity</label>
            <select :id="`qty-${line.productKey}`" :value="line.quantity" class="min-h-11 rounded-lg border border-amora-line bg-white px-3" @change="setCartQuantity(line.productKey, Number(($event.target as HTMLSelectElement).value))">
              <option v-for="quantity in 12" :key="quantity" :value="quantity">{{ quantity }}</option>
            </select>
            <button type="button" class="min-h-11 px-2 text-sm font-semibold text-amora-terra-deep underline" @click="setCartQuantity(line.productKey, 0)">Remove</button>
          </div>
        </div>
      </article>
    </section>

    <aside class="rounded-[var(--radius-card)] border border-amora-line bg-amora-card p-6 shadow-sm lg:sticky lg:top-24">
      <p class="m-0 text-xs font-semibold uppercase tracking-[0.2em] text-amora-terra-deep">Order summary</p>
      <div class="mt-5 flex items-center justify-between border-b border-amora-line pb-4">
        <span>Display subtotal</span>
        <strong class="font-display text-2xl">${{ displaySubtotal.toFixed(2) }}</strong>
      </div>
      <p class="mt-4 text-sm leading-relaxed text-amora-ink-soft">Final prices, tax, availability, and fulfillment are confirmed securely from Square before payment.</p>
      <button type="button" class="mt-5 min-h-12 w-full rounded-full bg-amora-terra px-5 py-3 font-semibold text-white transition-colors hover:bg-amora-terra-deep" @click="beginCheckout">Proceed to secure checkout</button>
      <p v-if="checkoutMessage" class="mt-4 rounded-xl bg-amora-cream-deep p-3 text-sm leading-relaxed text-amora-ink" role="status">{{ checkoutMessage }}</p>
      <a href="/contact/" class="mt-4 inline-block text-sm font-semibold text-amora-terra-deep">Contact the studio to order</a>
    </aside>
  </div>

  <div v-else class="rounded-[var(--radius-card)] border border-dashed border-amora-line bg-amora-card px-6 py-16 text-center">
    <div class="text-4xl text-[#18a9b8]" aria-hidden="true">♥</div>
    <h2 class="mt-3 font-display text-3xl">Your cart is waiting</h2>
    <p class="mx-auto mt-3 max-w-md text-amora-ink-soft">Add handcrafted body care from the shop, then return here to review your selections.</p>
    <a href="/shop/" class="mt-6 inline-flex rounded-full bg-amora-terra px-6 py-3 font-semibold text-white no-underline">Browse the shop</a>
  </div>
</template>

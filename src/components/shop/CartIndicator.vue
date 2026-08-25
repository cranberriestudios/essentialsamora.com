<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { readCart, subscribeToCart } from "../../lib/client/cart";

defineProps<{ label?: boolean }>();
const count = ref(0);
const displayCount = computed(() => (count.value > 99 ? "99+" : String(count.value)));
const accessibleLabel = computed(() => count.value ? `View shopping cart, ${count.value} item${count.value === 1 ? "" : "s"}` : "View shopping cart, empty");
let unsubscribe: (() => void) | undefined;

function sync() {
  count.value = readCart().reduce((total, item) => total + item.quantity, 0);
}

onMounted(() => {
  sync();
  unsubscribe = subscribeToCart(sync);
});
onBeforeUnmount(() => unsubscribe?.());
</script>

<template>
  <a
    href="/cart/"
    class="relative inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-amora-line bg-amora-card px-3 text-amora-ink no-underline transition-colors hover:border-amora-terra hover:text-amora-terra-deep"
    :aria-label="accessibleLabel"
    data-cart-target
  >
    <svg aria-hidden="true" class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="9" cy="20" r="1" /><circle cx="19" cy="20" r="1" /><path d="M3 4h2l2.5 11h10.8l2-7H7" />
    </svg>
    <span v-if="label" class="text-sm font-semibold">Cart</span>
    <span v-if="count" aria-hidden="true" class="absolute -right-1 -top-1 min-w-5 rounded-full bg-amora-teal px-1.5 py-0.5 text-center text-[0.65rem] font-bold leading-4 text-white">{{ displayCount }}</span>
  </a>
</template>

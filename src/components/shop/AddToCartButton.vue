<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import { addToCart, readCart, subscribeToCart } from "../../lib/client/cart";

const props = defineProps<{
  productKey: string;
  disabled?: boolean;
  disabledLabel?: string;
  compact?: boolean;
}>();

const quantity = ref(0);
const justAdded = ref(false);
let unsubscribe: (() => void) | undefined;
let resetTimer: number | undefined;

function sync() {
  quantity.value = readCart().find((item) => item.productKey === props.productKey)?.quantity ?? 0;
}

function add() {
  if (props.disabled) return;
  addToCart(props.productKey);
  justAdded.value = true;
  window.clearTimeout(resetTimer);
  resetTimer = window.setTimeout(() => (justAdded.value = false), 1400);
}

onMounted(() => {
  sync();
  unsubscribe = subscribeToCart(sync);
});
onBeforeUnmount(() => {
  unsubscribe?.();
  window.clearTimeout(resetTimer);
});
</script>

<template>
  <button
    type="button"
    :disabled="disabled"
    class="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-amora-terra px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-amora-terra-deep disabled:cursor-not-allowed disabled:bg-amora-line disabled:text-amora-ink-soft"
    :class="compact ? 'px-4 py-2' : ''"
    @click.stop="add"
  >
    <span v-if="disabled">{{ disabledLabel ?? "Studio purchase only" }}</span>
    <template v-else>
      <span class="text-[#36d1d9]" aria-hidden="true">♥</span>
      <span>{{ justAdded ? "Added" : quantity ? `Add another (${quantity})` : "Add to cart" }}</span>
    </template>
  </button>
</template>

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

function visibleCartTarget(): HTMLElement | undefined {
  return Array.from(document.querySelectorAll<HTMLElement>("[data-cart-target]")).find((target) => {
    const rect = target.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });
}

function animateToCart(button: HTMLButtonElement) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const source = button.closest("dialog, article")?.querySelector<HTMLImageElement>("[data-cart-image]");
  const target = visibleCartTarget();
  if (!source || !target) return;

  const sourceRect = source.getBoundingClientRect();
  const targetRect = target.getBoundingClientRect();
  const flyer = source.cloneNode(true) as HTMLImageElement;
  flyer.removeAttribute("data-cart-image");
  flyer.dataset.cartFlyer = "true";
  flyer.setAttribute("aria-hidden", "true");
  Object.assign(flyer.style, {
    position: "fixed",
    zIndex: "9999",
    pointerEvents: "none",
    left: `${sourceRect.left}px`,
    top: `${sourceRect.top}px`,
    width: `${sourceRect.width}px`,
    height: `${sourceRect.height}px`,
    objectFit: "cover",
    borderRadius: "0.875rem",
    boxShadow: "0 18px 45px rgba(46, 31, 26, 0.28)",
  });
  document.body.append(flyer);

  const translateX = targetRect.left + targetRect.width / 2 - (sourceRect.left + sourceRect.width / 2);
  const translateY = targetRect.top + targetRect.height / 2 - (sourceRect.top + sourceRect.height / 2);
  const flight = flyer.animate(
    [
      { transform: "translate3d(0, 0, 0) scale(1)", opacity: 0.96 },
      { offset: 0.68, transform: `translate3d(${translateX * 0.82}px, ${translateY * 0.82}px, 0) scale(0.28)`, opacity: 0.88 },
      { transform: `translate3d(${translateX}px, ${translateY}px, 0) scale(0.06)`, opacity: 0 },
    ],
    { duration: 720, easing: "cubic-bezier(0.22, 0.72, 0.18, 1)" },
  );
  target.animate(
    [
      { transform: "scale(1)" },
      { transform: "scale(1.18)" },
      { transform: "scale(1)" },
    ],
    { delay: 500, duration: 260, easing: "ease-out" },
  );
  void flight.finished.catch(() => undefined).finally(() => flyer.remove());
}

function sync() {
  quantity.value = readCart().find((item) => item.productKey === props.productKey)?.quantity ?? 0;
}

function add(event: MouseEvent) {
  if (props.disabled) return;
  const button = event.currentTarget as HTMLButtonElement;
  animateToCart(button);
  addToCart(props.productKey);
  justAdded.value = true;
  window.clearTimeout(resetTimer);
  resetTimer = window.setTimeout(() => (justAdded.value = false), 1400);

  const dialog = button.closest("dialog");
  if (dialog instanceof HTMLDialogElement) {
    window.setTimeout(() => dialog.close(), 120);
  }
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
    class="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-amora-terra px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-amora-terra-deep disabled:cursor-not-allowed disabled:bg-amora-teal/15 disabled:text-amora-leaf disabled:ring-1 disabled:ring-inset disabled:ring-amora-teal/35"
    :class="compact ? 'px-4 py-2' : ''"
    @click.stop="add"
  >
    <span v-if="disabled">{{ disabledLabel ?? "Studio purchase only" }}</span>
    <template v-else>
      <span>{{ justAdded ? "Added" : quantity ? `Add another (${quantity})` : "Add to cart" }}</span>
    </template>
  </button>
</template>

export interface CartItem {
  productKey: string;
  quantity: number;
}

const STORAGE_KEY = "essentials-amora-cart-v1";
const EVENT_NAME = "essentials-amora:cart-change";
const MAX_QUANTITY = 12;

function sanitize(value: unknown): CartItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const productKey = (item as { productKey?: unknown }).productKey;
    const quantity = (item as { quantity?: unknown }).quantity;
    if (typeof productKey !== "string" || !productKey || !Number.isInteger(quantity)) return [];
    return [{ productKey, quantity: Math.max(1, Math.min(MAX_QUANTITY, quantity as number)) }];
  });
}

export function readCart(): CartItem[] {
  if (typeof window === "undefined") return [];
  try {
    return sanitize(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]"));
  } catch {
    return [];
  }
}

function writeCart(items: CartItem[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitize(items)));
  window.dispatchEvent(new CustomEvent(EVENT_NAME));
}

export function addToCart(productKey: string): void {
  const items = readCart();
  const existing = items.find((item) => item.productKey === productKey);
  if (existing) existing.quantity = Math.min(MAX_QUANTITY, existing.quantity + 1);
  else items.push({ productKey, quantity: 1 });
  writeCart(items);
}

export function setCartQuantity(productKey: string, quantity: number): void {
  const items = readCart().filter((item) => item.productKey !== productKey);
  if (quantity > 0) items.push({ productKey, quantity: Math.min(MAX_QUANTITY, Math.floor(quantity)) });
  writeCart(items);
}

export function clearCart(): void {
  writeCart([]);
}

export function subscribeToCart(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) listener();
  };
  window.addEventListener(EVENT_NAME, listener);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT_NAME, listener);
    window.removeEventListener("storage", onStorage);
  };
}

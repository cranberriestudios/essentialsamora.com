import { z } from "zod";

export const cartItemsSchema = z.array(z.object({
  productKey: z.string().min(1).max(80),
  quantity: z.number().int().min(1).max(12),
})).min(1).max(20).superRefine((items, context) => {
  const seen = new Set<string>();
  items.forEach((item, index) => {
    if (seen.has(item.productKey)) {
      context.addIssue({ code: "custom", message: "Each product may appear only once", path: [index, "productKey"] });
    }
    seen.add(item.productKey);
  });
});

export const storeQuoteRequestSchema = z.object({ items: cartItemsSchema });

const recipientSchema = z.object({
  givenName: z.string().trim().min(1).max(60),
  familyName: z.string().trim().min(1).max(60),
  email: z.string().trim().email().max(254),
  phone: z.string().trim().min(7).max(32),
});

const moneySchema = z.object({
  amount: z.number().int().nonnegative().max(1_000_000),
  currency: z.literal("USD"),
});

const checkoutBase = {
  operationId: z.string().uuid(),
  sourceToken: z.string().min(1),
  items: cartItemsSchema,
  recipient: recipientSchema,
  expectedTotal: moneySchema,
};

export const storeCheckoutRequestSchema = z.object({ ...checkoutBase, fulfillment: z.literal("PICKUP") });

export interface Money { amount: number; currency: string }
export interface StoreQuote {
  lines: { productKey: string; name: string; quantity: number; total: Money }[];
  subtotal: Money;
  tax: Money;
  shipping: Money;
  total: Money;
}

export interface StoreCheckoutConfirmation {
  orderId: string;
  paymentId: string;
  fulfillment: "PICKUP";
  total: Money;
}

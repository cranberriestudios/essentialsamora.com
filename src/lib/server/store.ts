import { resolveProductVariationId, squareProductTaxId } from "../../data/square-store-map";
import { snapshotCatalog, type SquareCatalogContent } from "../../data/catalog-content";
import { cbdOnlineSalesEnabled, productsFrom } from "../../data/products";
import type { Money, StoreQuote } from "../contracts/store";
import { squareFetch, SquareApiError } from "./square";
import type { SquareEnv } from "./env";

interface CartItem { productKey: string; quantity: number }
interface SquareMoney { amount?: number; currency?: string }
interface SquareOrder {
  id?: string;
  version?: number;
  line_items?: { name?: string; quantity?: string; total_money?: SquareMoney }[];
  total_tax_money?: SquareMoney;
  total_money?: SquareMoney;
}
interface SquareCatalogObject {
  id?: string;
  type?: string;
  present_at_all_locations?: boolean;
  present_at_location_ids?: string[];
  absent_at_location_ids?: string[];
  item_variation_data?: {
    track_inventory?: boolean;
    location_overrides?: {
      location_id?: string;
      track_inventory?: boolean;
      sold_out?: boolean;
    }[];
  };
}
interface SquareInventoryCount {
  catalog_object_id?: string;
  location_id?: string;
  state?: string;
  quantity?: string;
}

export class ProductUnavailableError extends Error {
  constructor(message: string, public readonly code = "PRODUCT_UNAVAILABLE") {
    super(message);
    this.name = "ProductUnavailableError";
  }
}

export class QuoteChangedError extends Error {
  constructor() {
    super("Your total changed. Please review the refreshed cart before paying.");
    this.name = "QuoteChangedError";
  }
}

export class PaymentStatusUnknownError extends Error {
  constructor() {
    super("Square is still confirming this payment. Do not retry. Check your email receipt or contact the studio for help.");
    this.name = "PaymentStatusUnknownError";
  }
}

function assertProductsAvailable(items: CartItem[], catalog: SquareCatalogContent) {
  const published = productsFrom(catalog);
  const unavailable = items.find((item) => {
    const product = published.find((candidate) => candidate.slug === item.productKey);
    return product?.cbd && !cbdOnlineSalesEnabled;
  });
  if (unavailable) {
    throw new ProductUnavailableError("CBD products are currently available for studio purchase only.");
  }
}

function money(value: SquareMoney | undefined, field: string): Money {
  if (!Number.isSafeInteger(value?.amount) || value!.amount! < 0 || value?.currency !== "USD") {
    throw new SquareApiError(500, ["ORDER_INCOMPLETE"], `Square ${field} is incomplete`);
  }
  return { amount: value.amount!, currency: value.currency };
}

function productName(productKey: string, catalog: SquareCatalogContent): string {
  return productsFrom(catalog).find((product) => product.slug === productKey)?.name ?? productKey;
}

export async function assertSquareProductsAvailable(
  env: SquareEnv,
  items: CartItem[],
  catalog: SquareCatalogContent = snapshotCatalog,
): Promise<void> {
  const variationIds = items.map((item) => resolveProductVariationId(item.productKey, catalog));
  const retrieved = await squareFetch<{ objects?: SquareCatalogObject[] }>({
    env,
    path: "/v2/catalog/batch-retrieve",
    method: "POST",
    body: { object_ids: variationIds, include_related_objects: false },
  });
  const objects = new Map((retrieved.objects ?? []).map((object) => [object.id, object]));
  const tracked: { variationId: string; item: CartItem }[] = [];

  for (const item of items) {
    const variationId = resolveProductVariationId(item.productKey, catalog);
    const object = objects.get(variationId);
    const override = object?.item_variation_data?.location_overrides?.find(
      (candidate) => candidate.location_id === env.SQUARE_LOCATION_ID,
    );
    const absent = object?.absent_at_location_ids?.includes(env.SQUARE_LOCATION_ID);
    const locationRestricted = object?.present_at_all_locations === false
      && Array.isArray(object.present_at_location_ids)
      && !object.present_at_location_ids.includes(env.SQUARE_LOCATION_ID);
    if (object?.type !== "ITEM_VARIATION" || absent || locationRestricted || override?.sold_out) {
      throw new ProductUnavailableError(`${productName(item.productKey, catalog)} is currently unavailable.`, "OUT_OF_STOCK");
    }
    if (override?.track_inventory ?? object.item_variation_data?.track_inventory ?? false) {
      tracked.push({ variationId, item });
    }
  }

  if (!tracked.length) return;
  const inventory = await squareFetch<{ counts?: SquareInventoryCount[] }>({
    env,
    path: "/v2/inventory/counts/batch-retrieve",
    method: "POST",
    body: {
      catalog_object_ids: tracked.map(({ variationId }) => variationId),
      location_ids: [env.SQUARE_LOCATION_ID],
      states: ["IN_STOCK"],
    },
  });
  for (const { variationId, item } of tracked) {
    const available = (inventory.counts ?? [])
      .filter((count) => count.catalog_object_id === variationId
        && count.location_id === env.SQUARE_LOCATION_ID
        && count.state === "IN_STOCK")
      .reduce((total, count) => total + (Number(count.quantity) || 0), 0);
    if (available < item.quantity) {
      throw new ProductUnavailableError(
        available > 0
          ? `Only ${available} ${productName(item.productKey, catalog)} available.`
          : `${productName(item.productKey, catalog)} is currently out of stock.`,
        "OUT_OF_STOCK",
      );
    }
  }
}

function orderDraft(locationId: string, items: CartItem[], catalog: SquareCatalogContent, fulfillment?: Record<string, unknown>) {
  return {
    location_id: locationId,
    line_items: items.map((item) => ({
      catalog_object_id: resolveProductVariationId(item.productKey, catalog),
      quantity: String(item.quantity),
    })),
    taxes: [{ uid: "product-tax", catalog_object_id: squareProductTaxId, scope: "ORDER" }],
    ...(fulfillment ? { fulfillments: [fulfillment] } : {}),
  };
}

export async function quoteProducts(
  env: SquareEnv,
  items: CartItem[],
  catalog: SquareCatalogContent = snapshotCatalog,
): Promise<StoreQuote> {
  assertProductsAvailable(items, catalog);
  await assertSquareProductsAvailable(env, items, catalog);
  const response = await squareFetch<{ order?: SquareOrder }>({
    env,
    path: "/v2/orders/calculate",
    method: "POST",
    body: { order: orderDraft(env.SQUARE_LOCATION_ID, items, catalog) },
  });
  const order = response.order;
  if (!order?.total_money || !order.total_tax_money || order.line_items?.length !== items.length) {
    throw new SquareApiError(500, ["ORDER_QUOTE"], "Square order quote is incomplete");
  }
  const tax = money(order.total_tax_money, "quote tax");
  const total = money(order.total_money, "quote total");
  return {
    lines: order.line_items.map((line, index) => {
      const item = items[index]!;
      if (Number(line.quantity) !== item.quantity) {
        throw new SquareApiError(500, ["ORDER_INCOMPLETE"], "Square quote quantity does not match the cart");
      }
      return {
        productKey: item.productKey,
        name: line.name ?? productName(item.productKey, catalog),
        quantity: item.quantity,
        total: money(line.total_money, "quote line total"),
      };
    }),
    subtotal: { amount: total.amount - tax.amount, currency: total.currency },
    tax,
    shipping: { amount: 0, currency: total.currency },
    total,
  };
}

export async function createProductOrder(args: {
  env: SquareEnv;
  operationId: string;
  items: CartItem[];
  fulfillment: "PICKUP";
  recipient: { givenName: string; familyName: string; email: string; phone: string };
  catalog?: SquareCatalogContent;
}): Promise<{ orderId: string; version: number; total: Money }> {
  const catalog = args.catalog ?? snapshotCatalog;
  assertProductsAvailable(args.items, catalog);
  await assertSquareProductsAvailable(args.env, args.items, catalog);
  const recipient = {
    display_name: `${args.recipient.givenName} ${args.recipient.familyName}`,
    email_address: args.recipient.email,
    phone_number: args.recipient.phone,
  };
  const fulfillment = { type: "PICKUP", state: "PROPOSED", pickup_details: { recipient, schedule_type: "ASAP" } };
  const response = await squareFetch<{ order?: SquareOrder }>({
    env: args.env,
    path: "/v2/orders",
    method: "POST",
    body: {
      idempotency_key: `${args.operationId}:order`,
      order: orderDraft(args.env.SQUARE_LOCATION_ID, args.items, catalog, fulfillment),
    },
  });
  if (!response.order?.id || response.order.version === undefined || !response.order.total_money) {
    throw new SquareApiError(500, ["ORDER_CREATE"], "Square order is incomplete");
  }
  return { orderId: response.order.id, version: response.order.version, total: money(response.order.total_money, "order total") };
}

export async function cancelProductOrder(env: SquareEnv, orderId: string, version: number): Promise<void> {
  await squareFetch({
    env,
    path: `/v2/orders/${encodeURIComponent(orderId)}`,
    method: "PUT",
    body: { order: { location_id: env.SQUARE_LOCATION_ID, id: orderId, version, state: "CANCELED" } },
  });
}

export async function payProductOrder(args: {
  env: SquareEnv;
  operationId: string;
  sourceToken: string;
  orderId: string;
  customerId: string;
  total: Money;
}): Promise<string> {
  const response = await squareFetch<{ payment?: { id?: string; status?: string } }>({
    env: args.env,
    path: "/v2/payments",
    method: "POST",
    body: {
      idempotency_key: `${args.operationId}:payment`,
      source_id: args.sourceToken,
      order_id: args.orderId,
      customer_id: args.customerId,
      location_id: args.env.SQUARE_LOCATION_ID,
      amount_money: args.total,
      autocomplete: true,
      note: `Essentials Amora website order ${args.orderId}`,
    },
  });
  if (!response.payment?.id || !response.payment.status || ["APPROVED", "PENDING"].includes(response.payment.status)) {
    throw new PaymentStatusUnknownError();
  }
  if (response.payment.status !== "COMPLETED") {
    throw new SquareApiError(402, ["PAYMENT_FAILED"], "Square payment did not complete");
  }
  return response.payment.id;
}

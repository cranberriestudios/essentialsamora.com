import { afterEach, describe, expect, it, vi } from "vitest";
import { squareProductMap, resolveProductVariationId } from "../../src/data/square-store-map";
import { storeCheckoutRequestSchema, storeQuoteRequestSchema } from "../../src/lib/contracts/store";
import { cbdOnlineSalesEnabled, products } from "../../src/data/products";
import {
  PaymentStatusUnknownError,
  payProductOrder,
  quoteProducts,
} from "../../src/lib/server/store";
import type { SquareEnv } from "../../src/lib/server/env";

vi.mock("../../src/lib/server/catalog", async () => {
  const { products } = await import("../../src/data/products");
  const { squareProductMap } = await import("../../src/data/square-store-map");
  return { getLiveCatalog: async () => ({ products, productVariations: squareProductMap, services: [], serviceVariations: {} }) };
});

const recipient = {
  givenName: "Erika",
  familyName: "Gettings",
  email: "erika@example.com",
  phone: "3522346177",
};
const env: SquareEnv = {
  SQUARE_ENVIRONMENT: "production",
  SQUARE_API_VERSION: "2026-08-20",
  SQUARE_APPLICATION_ID: "app-id",
  SQUARE_MERCHANT_ID: "merchant-id",
  SQUARE_LOCATION_ID: "location-id",
  SQUARE_TEAM_MEMBER_ID: "team-member-id",
  SQUARE_ACCESS_TOKEN: "test-token",
  PUBLIC_SITE_URL: "https://example.com",
  BOOKING_TIMEZONE: "America/New_York",
};

afterEach(() => vi.unstubAllGlobals());

describe("Square store contracts", () => {
  it("maps every website product to a Square variation", () => {
    expect(Object.keys(squareProductMap).sort()).toEqual(products.map((product) => product.slug).sort());
    expect(resolveProductVariationId("de-blest-body-butter")).toBe("7MR4E2NEXRK3GTLKOWVVC2MI");
    expect(() => resolveProductVariationId("unknown")).toThrow();
  });

  it("accepts quantities but strips browser-supplied prices", () => {
    const parsed = storeQuoteRequestSchema.parse({
      items: [{ productKey: "solar-flare", quantity: 2, price: 1 }],
    });
    expect(parsed.items[0]).toEqual({ productKey: "solar-flare", quantity: 2 });
  });

  it("accepts pickup and rejects unconfigured shipping", () => {
    const base = {
      operationId: "9e781594-7e56-4ce0-930e-6df371fb0138",
      sourceToken: "cnon:card-token",
      items: [{ productKey: "bengal-butter", quantity: 1 }],
      recipient,
      expectedTotal: { amount: 2688, currency: "USD" },
    };
    expect(storeCheckoutRequestSchema.safeParse({ ...base, fulfillment: "PICKUP" }).success).toBe(true);
    expect(storeCheckoutRequestSchema.safeParse({ ...base, fulfillment: "SHIPMENT" }).success).toBe(false);
  });

  it("rejects duplicate cart lines", () => {
    expect(storeQuoteRequestSchema.safeParse({
      items: [
        { productKey: "solar-flare", quantity: 12 },
        { productKey: "solar-flare", quantity: 1 },
      ],
    }).success).toBe(false);
  });

  it("enables CBD checkout after owner-confirmed Square approval", () => {
    expect(cbdOnlineSalesEnabled).toBe(true);
  });
});

describe("Square store availability and payment safety", () => {
  it("quotes only after confirming the variation is available", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({
        objects: [{
          id: squareProductMap["solar-flare"],
          type: "ITEM_VARIATION",
          present_at_all_locations: true,
          item_variation_data: { track_inventory: false },
        }],
      }))
      .mockResolvedValueOnce(Response.json({
        order: {
          line_items: [{ name: "Solar Flare", quantity: "1", total_money: { amount: 3500, currency: "USD" } }],
          total_tax_money: { amount: 262, currency: "USD" },
          total_money: { amount: 3762, currency: "USD" },
        },
      }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(quoteProducts(env, [{ productKey: "solar-flare", quantity: 1 }])).resolves.toMatchObject({
      subtotal: { amount: 3500, currency: "USD" },
      tax: { amount: 262, currency: "USD" },
      total: { amount: 3762, currency: "USD" },
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("rejects a variation marked sold out in Square", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
      objects: [{
        id: squareProductMap["bengal-butter"],
        type: "ITEM_VARIATION",
        present_at_all_locations: true,
        item_variation_data: {
          location_overrides: [{ location_id: env.SQUARE_LOCATION_ID, sold_out: true }],
        },
      }],
    })));

    await expect(quoteProducts(env, [{ productKey: "bengal-butter", quantity: 1 }]))
      .rejects.toMatchObject({ code: "OUT_OF_STOCK" });
  });

  it("enforces Square stock counts when inventory tracking is enabled", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({
        objects: [{
          id: squareProductMap["de-blest-body-butter"],
          type: "ITEM_VARIATION",
          present_at_all_locations: true,
          item_variation_data: { track_inventory: true },
        }],
      }))
      .mockResolvedValueOnce(Response.json({
        counts: [{
          catalog_object_id: squareProductMap["de-blest-body-butter"],
          location_id: env.SQUARE_LOCATION_ID,
          state: "IN_STOCK",
          quantity: "1",
        }],
      }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(quoteProducts(env, [{ productKey: "de-blest-body-butter", quantity: 2 }]))
      .rejects.toMatchObject({ code: "OUT_OF_STOCK" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("treats a pending payment as unknown instead of failed", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
      payment: { id: "payment-id", status: "PENDING" },
    })));

    await expect(payProductOrder({
      env,
      operationId: "9e781594-7e56-4ce0-930e-6df371fb0138",
      sourceToken: "cnon:card-token",
      orderId: "order-id",
      customerId: "customer-id",
      total: { amount: 3762, currency: "USD" },
    })).rejects.toBeInstanceOf(PaymentStatusUnknownError);
  });

  it("rejects incomplete Square money instead of defaulting to zero", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({
        objects: [{
          id: squareProductMap["solar-flare"],
          type: "ITEM_VARIATION",
          present_at_all_locations: true,
          item_variation_data: { track_inventory: false },
        }],
      }))
      .mockResolvedValueOnce(Response.json({
        order: {
          line_items: [{ name: "Solar Flare", quantity: "1", total_money: { currency: "USD" } }],
          total_tax_money: { amount: 262, currency: "USD" },
          total_money: { amount: 3762, currency: "USD" },
        },
      }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(quoteProducts(env, [{ productKey: "solar-flare", quantity: 1 }])).rejects.toThrow("incomplete");
  });
});

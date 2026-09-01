import { describe, expect, it } from "vitest";
import { normalizeSquareContent } from "../../scripts/sync-square-content.mjs";

const locationId = "LOCATION";
const image = (id, url) => ({ id, type: "IMAGE", image_data: { url, caption: `${id} caption` } });
const variation = (id, itemId, amount, duration, name = "1 oz") => ({
  id,
  type: "ITEM_VARIATION",
  present_at_all_locations: true,
  item_variation_data: {
    item_id: itemId,
    name,
    price_money: { amount, currency: "USD" },
    ...(duration ? { service_duration: duration * 60_000 } : {}),
  },
});

describe("Square website content", () => {
  it("publishes new Square services and products with stable website slugs", () => {
    const serviceVariation = variation("SERVICE-VARIATION", "SERVICE", 9500, 60);
    const productVariation = variation("PRODUCT-VARIATION", "PRODUCT", 2750);
    const result = normalizeSquareContent([
      {
        id: "SERVICE",
        type: "ITEM",
        present_at_all_locations: true,
        item_data: {
          name: "Moon Flow Massage",
          description_plaintext: "A calming full-body massage. Designed for deep rest.",
          product_type: "APPOINTMENTS_SERVICE",
          image_ids: ["SERVICE-IMAGE"],
          variations: [serviceVariation],
        },
      },
      serviceVariation,
      image("SERVICE-IMAGE", "https://items-images-production.s3.us-west-2.amazonaws.com/service.jpg"),
      {
        id: "PRODUCT",
        type: "ITEM",
        present_at_all_locations: true,
        item_data: {
          name: "Calm Balm",
          description_plaintext: "A soothing botanical balm.",
          product_type: "REGULAR",
          image_ids: ["PRODUCT-IMAGE"],
          variations: [productVariation],
        },
      },
      productVariation,
      image("PRODUCT-IMAGE", "https://items-images-production.s3.us-west-2.amazonaws.com/product.jpg"),
    ], locationId);

    expect(result.services["item-service"]).toMatchObject({
      name: "Moon Flow Massage",
      durations: [60],
      priceLabel: "$95 · 1 hr",
    });
    expect(result.serviceVariations["item-service:60"]).toEqual({ variationId: "SERVICE-VARIATION" });
    expect(result.products["item-product"]).toMatchObject({ name: "Calm Balm", price: 27.5, size: "1 oz" });
    expect(result.productVariations["item-product"]).toBe("PRODUCT-VARIATION");
  });

  it("does not publish items absent from the configured office", () => {
    const absentVariation = variation("ABSENT-VARIATION", "ABSENT", 1000);
    expect(() => normalizeSquareContent([
      {
        id: "ABSENT",
        type: "ITEM",
        present_at_all_locations: false,
        present_at_location_ids: ["OTHER"],
        item_data: { name: "Other Office Item", description_plaintext: "Not sold here.", product_type: "REGULAR", image_ids: ["IMAGE"], variations: [absentVariation] },
      },
      absentVariation,
      image("IMAGE", "https://items-images-production.s3.us-west-2.amazonaws.com/image.jpg"),
    ], locationId)).toThrow("publishable website items");
  });

  it("keeps existing owner photography when Square has no image", () => {
    const productVariation = variation("7MR4E2NEXRK3GTLKOWVVC2MI", "PRODUCT", 6000, undefined, "Regular");
    const result = normalizeSquareContent([{
      id: "PRODUCT",
      type: "ITEM",
      present_at_all_locations: true,
      item_data: {
        name: "De'Blest Body Butter",
        description_plaintext: "500mg CBD per oz.",
        product_type: "REGULAR",
        variations: [productVariation],
      },
    }, productVariation], locationId);

    expect(result.products["de-blest-body-butter"].image).toBe("/assets/img/products/de-blest-body-butter");
    expect(result.products["de-blest-body-butter"].size).toBeUndefined();
  });
});

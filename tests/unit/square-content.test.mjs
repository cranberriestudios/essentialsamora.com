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

    expect(result.services["moon-flow-massage"]).toMatchObject({
      name: "Moon Flow Massage",
      durations: [60],
      priceLabel: "$95 · 1 hr",
    });
    expect(result.serviceVariations["moon-flow-massage:60"]).toEqual({ variationId: "SERVICE-VARIATION" });
    expect(result.products["calm-balm"]).toMatchObject({ name: "Calm Balm", price: 27.5, size: "1 oz" });
    expect(result.productVariations["calm-balm"]).toBe("PRODUCT-VARIATION");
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

  it("publishes a service added in Square without owner copy or photography", () => {
    const resetVariation = variation("RESET-VARIATION", "RESET", 11500, 90, "Regular");
    const result = normalizeSquareContent([{
      id: "RESET",
      type: "ITEM",
      present_at_all_locations: true,
      item_data: {
        name: "90 Min Reset ",
        product_type: "APPOINTMENTS_SERVICE",
        variations: [resetVariation],
      },
    }, resetVariation], locationId);

    expect(result.services["90-min-reset"]).toMatchObject({
      name: "90 Min Reset",
      durations: [90],
      priceFrom: 115,
      priceLabel: "$115 · 90 min",
      bookableOnline: false,
      image: "/assets/img/services/treatment-room",
    });
    expect(result.services["90-min-reset"].description).toContain("90 min");
    expect(result.serviceVariations["90-min-reset:90"]).toEqual({ variationId: "RESET-VARIATION" });
  });

  it("honors Square visibility and booking toggles", () => {
    const visibleVariation = variation("VISIBLE-VARIATION", "VISIBLE", 5000, 60);
    visibleVariation.item_variation_data.available_for_booking = true;
    const hiddenVariation = variation("HIDDEN-VARIATION", "HIDDEN", 5000, 60);
    const offVariation = variation("OFF-VARIATION", "OFF", 5000, 60);
    offVariation.item_variation_data.available_for_booking = false;
    const result = normalizeSquareContent([{
      id: "VISIBLE",
      type: "ITEM",
      present_at_all_locations: true,
      item_data: {
        name: "Visible Session",
        description_plaintext: "On the website.",
        product_type: "APPOINTMENTS_SERVICE",
        variations: [visibleVariation],
      },
    }, visibleVariation, {
      id: "HIDDEN",
      type: "ITEM",
      present_at_all_locations: true,
      item_data: {
        name: "Hidden Session",
        description_plaintext: "Not on the website.",
        product_type: "APPOINTMENTS_SERVICE",
        ecom_visibility: "HIDDEN",
        variations: [hiddenVariation],
      },
    }, hiddenVariation, {
      id: "OFF",
      type: "ITEM",
      present_at_all_locations: true,
      item_data: {
        name: "Unbookable Session",
        description_plaintext: "Switched off in Square.",
        product_type: "APPOINTMENTS_SERVICE",
        variations: [offVariation],
      },
    }, offVariation], locationId);

    expect(result.services["visible-session"]).toMatchObject({ bookableOnline: true });
    expect(result.services["hidden-session"]).toBeUndefined();
    expect(result.services["unbookable-session"]).toBeUndefined();
  });
});

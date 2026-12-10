import { afterEach, describe, expect, it, vi } from "vitest";
import { getLiveCatalog, normalizeLiveCatalog, resolveLiveService, type CatalogObject } from "../../src/lib/server/catalog";
import type { SquareEnv } from "../../src/lib/server/env";

const location = "studio";
const staff = "erika";
const photo: CatalogObject = { type: "IMAGE", id: "photo", image_data: { url: "https://items-images-production.s3.us-west-2.amazonaws.com/photo.jpg" } };
const env: SquareEnv = {
  SQUARE_ENVIRONMENT: "production", SQUARE_API_VERSION: "2026-08-19", SQUARE_APPLICATION_ID: "app",
  SQUARE_MERCHANT_ID: "merchant", SQUARE_LOCATION_ID: location, SQUARE_TEAM_MEMBER_ID: staff,
  SQUARE_ACCESS_TOKEN: "test", PUBLIC_SITE_URL: "https://example.com", BOOKING_TIMEZONE: "America/New_York",
};
function service(id: string, minutes: number, amount: number, enabled = true): CatalogObject {
  return { type: "ITEM_VARIATION", id, present_at_all_locations: true, item_variation_data: {
    service_duration: minutes * 60_000, available_for_booking: enabled, team_member_ids: [staff], price_money: { amount, currency: "USD" },
  } };
}
function massage(variations: CatalogObject[], name = "Massage"): CatalogObject {
  return { type: "ITEM", id: "massage", present_at_all_locations: true, item_data: { name, description_plaintext: "A massage", image_ids: ["photo"], product_type: "APPOINTMENTS_SERVICE", variations } };
}
function product(id: string, amount: number): CatalogObject {
  return { type: "ITEM", id: "product", present_at_all_locations: true, item_data: { name: "New body care", description_plaintext: "Handcrafted body care", image_ids: ["photo"], product_type: "REGULAR", variations: [
    { type: "ITEM_VARIATION", id, present_at_all_locations: true, item_variation_data: { price_money: { amount, currency: "USD" }, sellable: true } },
  ] } };
}
afterEach(() => vi.unstubAllGlobals());
describe("live Square catalog", () => {
  it("adds 90 minutes and removes disabled 120 minutes without a deploy", () => {
    const known = service("Y2MPNYB7O5XEKWGJQW3DGZIK", 60, 7500);
    const old = service("SQYFVZOK2SNOCS6NQZC56YS7", 120, 14000);
    const before = normalizeLiveCatalog([massage([known, old])], location, staff);
    const after = normalizeLiveCatalog([massage([known, service("new90", 90, 11000), { ...old, item_variation_data: { ...old.item_variation_data, available_for_booking: false } }], "Updated massage")], location, staff);
    expect(before.services[0]?.durations).toEqual([60, 120]);
    expect(after.services[0]).toMatchObject({ name: "Updated massage", durations: [60, 90], slug: "deep-tissue-swedish-massage" });
    expect(resolveLiveService(after, "deep-tissue-swedish-massage:90").variationId).toBe("new90");
    expect(() => resolveLiveService(after, "deep-tissue-swedish-massage:120")).toThrow();
  });
  it("honors archive, removal, staff, and location restrictions", () => {
    const wrongStaff = service("wrong", 30, 1000);
    wrongStaff.item_variation_data!.team_member_ids = ["other"];
    const absent = { ...service("absent", 45, 2000), absent_at_location_ids: [location] };
    const archived = massage([service("archived", 60, 1000)]);
    archived.item_data!.is_archived = true;
    const result = normalizeLiveCatalog([massage([wrongStaff, absent]), archived], location, staff);
    expect(result.services).toEqual([]);
  });
  it("publishes a complete new fixed-price product and removes deleted items", () => {
    const item = product("new-product", 2500);
    expect(normalizeLiveCatalog([item], location, staff).products).toEqual([]);
    expect(normalizeLiveCatalog([item, photo], location, staff).products[0]).toMatchObject({ slug: "variation-new-product", price: 25 });
    item.item_data!.variations![0]!.item_variation_data!.price_money!.amount = 3000;
    expect(normalizeLiveCatalog([item, photo], location, staff).products[0]?.price).toBe(30);
    expect(normalizeLiveCatalog([{ ...item, is_deleted: true }], location, staff).products).toEqual([]);
  });
  it("uses location prices and reads all Square pages fresh on subsequent requests", async () => {
    const v = service("new", 90, 10000);
    v.item_variation_data!.location_overrides = [{ location_id: location, price_money: { amount: 12000, currency: "USD" } }];
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ objects: [massage([v]), photo], cursor: "next" }))
      .mockResolvedValueOnce(Response.json({ objects: [product("p", 2500)] }))
      .mockResolvedValueOnce(Response.json({ objects: [] }));
    vi.stubGlobal("fetch", fetchMock);
    const first = await getLiveCatalog(env);
    expect(first.services[0]?.priceFrom).toBe(120);
    expect(first.products).toHaveLength(1);
    expect((await getLiveCatalog(env)).services).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
  it("does not replace an API failure with the build snapshot", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ errors: [{ code: "SERVICE_UNAVAILABLE" }] }, { status: 503 })));
    await expect(getLiveCatalog(env)).rejects.toThrow();
  });
});

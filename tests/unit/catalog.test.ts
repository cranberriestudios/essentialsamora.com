import { afterEach, describe, expect, it, vi } from "vitest";
import { CATALOG_CACHE_KEY, invalidateCatalog, loadCatalog } from "../../src/lib/server/catalog";
import type { SquareEnv } from "../../src/lib/server/env";

const env: SquareEnv = {
  SQUARE_ENVIRONMENT: "production",
  SQUARE_API_VERSION: "2026-08-19",
  SQUARE_APPLICATION_ID: "app-id",
  SQUARE_MERCHANT_ID: "merchant-id",
  SQUARE_LOCATION_ID: "location-id",
  SQUARE_TEAM_MEMBER_ID: "team-member-id",
  SQUARE_ACCESS_TOKEN: "test-token",
  PUBLIC_SITE_URL: "https://example.com",
  BOOKING_TIMEZONE: "America/New_York",
};

class MemoryKV {
  private readonly values = new Map<string, string>();

  async get(key: string, type?: "text" | "json"): Promise<unknown> {
    const value = this.values.get(key);
    if (value === undefined) return null;
    return type === "json" ? JSON.parse(value) : value;
  }

  async put(key: string, value: string): Promise<void> {
    this.values.set(key, value);
  }

  async delete(key: string): Promise<void> {
    this.values.delete(key);
  }
}

const store = () => new MemoryKV() as unknown as KVNamespace;

const itemVariation = {
  id: "RESET-VARIATION",
  type: "ITEM_VARIATION",
  present_at_all_locations: true,
  item_variation_data: {
    item_id: "RESET",
    name: "Regular",
    price_money: { amount: 11500, currency: "USD" },
    service_duration: 5_400_000,
    available_for_booking: true,
  },
};

const item = {
  id: "RESET",
  type: "ITEM",
  present_at_all_locations: true,
  item_data: {
    name: "90 Min Reset",
    description_plaintext: "A ninety-minute restorative session.",
    product_type: "APPOINTMENTS_SERVICE",
    image_ids: ["RESET-IMAGE"],
    variations: [itemVariation],
  },
};

const image = {
  id: "RESET-IMAGE",
  type: "IMAGE",
  image_data: { url: "https://items-images-production.s3.us-west-2.amazonaws.com/reset.jpg" },
};

function squareMock() {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/v2/catalog/list")) return Response.json({ objects: [item, itemVariation] });
    if (url.includes("/v2/catalog/batch-retrieve")) return Response.json({ objects: [image] });
    return Response.json({ errors: [{ code: "UNEXPECTED" }] }, { status: 500 });
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("runtime Square catalog", () => {
  it("fetches Square once, then serves the KV cache", async () => {
    const fetchMock = squareMock();
    vi.stubGlobal("fetch", fetchMock);
    const kv = store();

    const first = await loadCatalog(env, kv);
    expect(first.source).toBe("square");
    expect(first.content.services["90-min-reset"]).toMatchObject({
      priceFrom: 115,
      durations: [90],
      image: "https://items-images-production.s3.us-west-2.amazonaws.com/reset.jpg",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const second = await loadCatalog(env, kv);
    expect(second.source).toBe("cache");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("reads Square again after webhook invalidation", async () => {
    const fetchMock = squareMock();
    vi.stubGlobal("fetch", fetchMock);
    const kv = store();

    await loadCatalog(env, kv);
    await invalidateCatalog(kv);
    const refreshed = await loadCatalog(env, kv);

    expect(refreshed.source).toBe("square");
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("serves the checked-in snapshot when Square is unreachable", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await loadCatalog(env, store());

    expect(result.source).toBe("snapshot");
    expect(result.content.services["deep-tissue-swedish-massage"]).toBeDefined();
  });

  it("uses the documented KV cache key", async () => {
    const fetchMock = squareMock();
    vi.stubGlobal("fetch", fetchMock);
    const memory = new MemoryKV();

    await loadCatalog(env, memory as unknown as KVNamespace);

    expect(String(await memory.get(CATALOG_CACHE_KEY))).toContain("90-min-reset");
  });
});

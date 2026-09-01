import { afterEach, describe, expect, it, vi } from "vitest";
import { shouldRefreshSquareContent, triggerSquareContentRefresh } from "../../src/lib/server/webhook";

afterEach(() => vi.unstubAllGlobals());

describe("Square content refresh", () => {
  it("refreshes only for catalog and location changes", () => {
    expect(shouldRefreshSquareContent("catalog.version.updated")).toBe(true);
    expect(shouldRefreshSquareContent("location.updated")).toBe(true);
    expect(shouldRefreshSquareContent("booking.created")).toBe(false);
  });

  it("reports whether the deployment hook accepted the refresh", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 202 })));
    await expect(triggerSquareContentRefresh("https://example.com/deploy")).resolves.toBe(true);
  });
});

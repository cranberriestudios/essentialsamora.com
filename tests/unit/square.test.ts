import { afterEach, describe, expect, it, vi } from "vitest";
import type { SquareEnv } from "../../src/lib/server/env";
import { squareFetch } from "../../src/lib/server/square";

const env: SquareEnv = {
  SQUARE_ENVIRONMENT: "production",
  SQUARE_API_VERSION: "2026-08-20",
  SQUARE_APPLICATION_ID: "application-id",
  SQUARE_MERCHANT_ID: "merchant-id",
  SQUARE_LOCATION_ID: "location-id",
  SQUARE_TEAM_MEMBER_ID: "team-member-id",
  SQUARE_ACCESS_TOKEN: "access-token",
  PUBLIC_SITE_URL: "https://example.com",
  BOOKING_TIMEZONE: "America/New_York",
};

afterEach(() => vi.unstubAllGlobals());

describe("Square transport failures", () => {
  it("treats a response-body failure as an unknown network outcome", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      text: vi.fn().mockRejectedValue(new DOMException("timed out", "AbortError")),
    }));

    const request = squareFetch({ env, path: "/v2/payments", method: "POST", body: {} });

    await expect(request).rejects.toMatchObject({
      name: "SquareApiError",
      status: 0,
      codes: ["NETWORK"],
    });
  });
});

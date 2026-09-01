import { afterEach, describe, expect, it, vi } from "vitest";
import type { SquareEnv } from "../../src/lib/server/env";
import { authorizePayment, completePayment, squareFetch } from "../../src/lib/server/square";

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

describe("appointment payment state", () => {
  it("accepts only an approved authorization", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      payment: { id: "payment-id", status: "APPROVED" },
    }), { status: 200 })));

    await expect(authorizePayment({
      env,
      idempotencyKey: "operation:payment",
      sourceToken: "source-token",
      customerId: "customer-id",
      amount: 8500,
      currency: "USD",
      note: "Appointment",
    })).resolves.toEqual({ id: "payment-id", status: "APPROVED" });
  });

  it("returns a pending authorization for durable reconciliation", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      payment: { id: "payment-id", status: "PENDING" },
    }), { status: 200 })));

    await expect(authorizePayment({
      env,
      idempotencyKey: "operation:payment",
      sourceToken: "source-token",
      customerId: "customer-id",
      amount: 8500,
      currency: "USD",
      note: "Appointment",
    })).resolves.toEqual({ id: "payment-id", status: "PENDING" });
  });

  it("requires a completed capture response", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      payment: { id: "payment-id", status: "APPROVED" },
    }), { status: 200 })));

    await expect(completePayment(env, "payment-id")).rejects.toMatchObject({
      codes: ["PAYMENT_STATUS_UNKNOWN"],
    });
  });
});

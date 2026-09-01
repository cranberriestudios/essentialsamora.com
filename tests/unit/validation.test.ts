import { describe, expect, it } from "vitest";
import {
  availabilityRequestSchema,
  createBookingRequestSchema,
} from "../../src/lib/contracts/booking";

describe("booking contracts", () => {
  it("accepts a valid availability request", () => {
    const parsed = availabilityRequestSchema.parse({
      serviceKey: "herbal-throw:60",
      date: "2026-09-01",
    });
    expect(parsed.serviceKey).toBe("herbal-throw:60");
  });

  it("rejects malformed service keys (no smuggled ids/urls)", () => {
    for (const bad of ["", "HERBAL:60", "a", "drop table:60", "x:60/extra", "x:notanumber"]) {
      expect(
        availabilityRequestSchema.safeParse({ serviceKey: bad, date: "2026-09-01" }).success
      ).toBe(false);
    }
  });

  it("rejects malformed dates", () => {
    expect(
      availabilityRequestSchema.safeParse({ serviceKey: "herbal-throw:60", date: "Sept 1" }).success
    ).toBe(false);
  });

  it("create booking requires an operation id and valid customer", () => {
    const ok = createBookingRequestSchema.safeParse({
      operationId: "9e781594-7e56-4ce0-930e-6df371fb0138",
      serviceKey: "deep-dive:120",
      startAt: "2026-09-01T14:00:00.000-04:00",
      customer: {
        givenName: "Joseph",
        familyName: "Gettings",
        email: "j@example.com",
        phone: "3525550100",
      },
    });
    expect(ok.success).toBe(true);
    expect(ok.success && ok.data.paymentMethod).toBe("AT_VISIT");

    const noOperationId = createBookingRequestSchema.safeParse({
      serviceKey: "deep-dive:120",
      startAt: "2026-09-01T14:00:00.000-04:00",
      customer: {
        givenName: "Joseph",
        familyName: "Gettings",
        email: "j@example.com",
        phone: "3525550100",
      },
    });
    expect(noOperationId.success).toBe(false);

    const badEmail = createBookingRequestSchema.safeParse({
      operationId: "9e781594-7e56-4ce0-930e-6df371fb0138",
      serviceKey: "deep-dive:120",
      startAt: "2026-09-01T14:00:00.000-04:00",
      customer: {
        givenName: "Joseph",
        familyName: "Gettings",
        email: "not-an-email",
        phone: "3525550100",
      },
    });
    expect(badEmail.success).toBe(false);

    const badPhone = createBookingRequestSchema.safeParse({
      operationId: "9e781594-7e56-4ce0-930e-6df371fb0138",
      serviceKey: "deep-dive:120",
      startAt: "2026-09-01T14:00:00.000-04:00",
      customer: {
        givenName: "Joseph",
        familyName: "Gettings",
        email: "j@example.com",
        phone: "1231231234",
      },
    });
    expect(badPhone.success).toBe(false);
  });

  it("accepts optional appointment prepayment without accepting browser prices", () => {
    const parsed = createBookingRequestSchema.parse({
      operationId: "9e781594-7e56-4ce0-930e-6df371fb0138",
      serviceKey: "deep-dive:120",
      startAt: "2026-09-01T14:00:00.000-04:00",
      customer: {
        givenName: "Joseph",
        familyName: "Gettings",
        email: "j@example.com",
        phone: "3525550100",
      },
      paymentMethod: "PAY_NOW",
      sourceToken: "square-card-token",
      promoCode: "first1",
      amount: 1,
    });

    expect(parsed).toMatchObject({
      paymentMethod: "PAY_NOW",
      sourceToken: "square-card-token",
      promoCode: "FIRST1",
    });
    expect("amount" in parsed).toBe(false);
  });

  it("never accepts a browser-supplied amount", () => {
    const parsed = createBookingRequestSchema.parse({
      operationId: "9e781594-7e56-4ce0-930e-6df371fb0138",
      serviceKey: "deep-dive:120",
      startAt: "2026-09-01T14:00:00.000-04:00",
      customer: {
        givenName: "A",
        familyName: "B",
        email: "a@b.co",
        phone: "3525550100",
      },
      amount: 1, // must not survive the schema
    } as Record<string, unknown>);
    expect("amount" in parsed).toBe(false);
  });
});

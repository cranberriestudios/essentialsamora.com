import { describe, expect, it } from "vitest";
import { isPreferredBookingStart } from "../../src/lib/booking-slots";

describe("preferred booking starts", () => {
  it.each([
    "2026-09-07T13:00:00Z",
    "2026-09-07T14:30:00Z",
    "2026-09-07T16:00:00Z",
    "2026-09-07T17:30:00Z",
    "2026-09-07T19:00:00Z",
  ])("allows the requested Eastern start cadence", (startAt) => {
    expect(isPreferredBookingStart(startAt, "America/New_York")).toBe(true);
  });

  it.each(["2026-09-07T13:30:00Z", "2026-09-07T15:00:00Z", "2026-09-07T18:00:00Z"])(
    "filters other Square starts",
    (startAt) => {
      expect(isPreferredBookingStart(startAt, "America/New_York")).toBe(false);
    }
  );
});

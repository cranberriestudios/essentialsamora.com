import { describe, expect, it } from "vitest";
import { classifyBookingHealth, nextBookingProbeDate } from "../../src/lib/booking-health";

describe("booking status light", () => {
  it("is green only after authorization, renewal and availability pass", () => {
    expect(classifyBookingHealth({ enabled: true, renewalHealthy: true }, true)).toBe("operational");
  });
  it.each([{ enabled: true, renewalHealthy: false }, { enabled: true }])("warns when renewal is overdue or unknown", (status) => {
    expect(classifyBookingHealth(status, true)).toBe("degraded");
  });
  it.each([null, {}, { enabled: false }, { enabled: "true" }])("fails closed for invalid booking status", (status) => {
    expect(classifyBookingHealth(status, true)).toBe("unavailable");
  });
  it("fails closed when availability is not confirmed", () => {
    expect(classifyBookingHealth({ enabled: true, renewalHealthy: true }, false)).toBe("unavailable");
  });
  it("uses the studio timezone and skips weekends", () => {
    expect(nextBookingProbeDate(new Date("2026-12-05T02:00:00Z"))).toBe("2026-12-07");
    expect(nextBookingProbeDate(new Date("2026-12-07T18:00:00Z"))).toBe("2026-12-08");
  });
});

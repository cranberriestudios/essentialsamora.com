import { describe, expect, it } from "vitest";
import { localDateAt, localDateRange } from "../../src/lib/server/timezone";

describe("Square availability date boundaries", () => {
  it("uses New York midnight in winter and summer", () => {
    expect(localDateRange("2026-01-15", "America/New_York")).toEqual({
      startAt: "2026-01-15T05:00:00.000Z",
      endAt: "2026-01-16T05:00:00.000Z",
    });
    expect(localDateRange("2026-07-15", "America/New_York")).toEqual({
      startAt: "2026-07-15T04:00:00.000Z",
      endAt: "2026-07-16T04:00:00.000Z",
    });
  });

  it("handles daylight-saving transition days", () => {
    expect(localDateRange("2026-03-08", "America/New_York")).toEqual({
      startAt: "2026-03-08T05:00:00.000Z",
      endAt: "2026-03-09T04:00:00.000Z",
    });
  });

  it("identifies the studio-local date for returned Square slots", () => {
    expect(localDateAt(new Date("2026-07-16T02:00:00Z"), "America/New_York")).toBe("2026-07-15");
  });
});

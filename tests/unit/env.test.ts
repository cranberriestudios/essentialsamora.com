import { describe, expect, it } from "vitest";
import { readEnv, ConfigurationError } from "../../src/lib/server/env";

const goodSandbox = {
  SQUARE_ENVIRONMENT: "sandbox",
  SQUARE_API_VERSION: "2026-08-19",
  SQUARE_APPLICATION_ID: "sandbox-sq0idb-test",
  SQUARE_MERCHANT_ID: "MERCHANT123",
  SQUARE_LOCATION_ID: "LTEST123",
  SQUARE_TEAM_MEMBER_ID: "TMTEST123",
  SQUARE_ACCESS_TOKEN: "EAAATEST",
  PUBLIC_SITE_URL: "https://www.essentialsamora.com",
  BOOKING_TIMEZONE: "America/New_York",
};

describe("environment validation (fail closed)", () => {
  it("accepts a complete sandbox env", () => {
    expect(readEnv(goodSandbox).SQUARE_ENVIRONMENT).toBe("sandbox");
  });

  it("rejects empty/invalid values", () => {
    expect(() => readEnv({})).toThrow(ConfigurationError);
    expect(() => readEnv({ ...goodSandbox, SQUARE_ENVIRONMENT: "staging" })).toThrow();
    expect(() => readEnv({ ...goodSandbox, SQUARE_APPLICATION_ID: "" })).toThrow();
  });

  it("production refuses to boot without an access token", () => {
    const prod = { ...goodSandbox, SQUARE_ENVIRONMENT: "production", SQUARE_ACCESS_TOKEN: "" };
    expect(() => readEnv(prod)).toThrow(ConfigurationError);
  });
});

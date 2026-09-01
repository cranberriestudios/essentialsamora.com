import { describe, expect, it } from "vitest";
import {
  isConfiguredKey,
  resolveVariationId,
  ServiceNotConfiguredError,
  squareServiceMap,
} from "../../src/data/square-map";
import { services } from "../../src/data/services";

describe("square service map", () => {
  it("covers every site service/duration", () => {
    const publishedKeys = services.flatMap((service) => service.durations.map((duration) => `${service.slug}:${duration}`));
    expect(Object.keys(squareServiceMap).sort()).toEqual(publishedKeys.sort());
  });

  it("rejects unknown service keys", () => {
    const unknown = "unknown-service:60" as never;
    expect(isConfiguredKey(unknown)).toBe(false);
    expect(() => resolveVariationId(unknown)).toThrow(ServiceNotConfiguredError);
  });
});

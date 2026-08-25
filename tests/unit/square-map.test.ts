import { describe, expect, it } from "vitest";
import {
  isConfiguredKey,
  resolveVariationId,
  ServiceNotConfiguredError,
  squareServiceMap,
} from "../../src/data/square-map";

describe("square service map", () => {
  it("covers every site service/duration", () => {
    expect(Object.keys(squareServiceMap).sort()).toEqual(
      [
        "deep-dive:120",
        "deep-tissue-swedish-massage:120",
        "deep-tissue-swedish-massage:60",
        "fragrant-flow-aromatherapy:60",
        "herbal-throw:60",
        "luminous-glow-red-light-therapy:60",
      ].sort()
    );
  });

  it("rejects unknown service keys", () => {
    const unknown = "unknown-service:60" as never;
    expect(isConfiguredKey(unknown)).toBe(false);
    expect(() => resolveVariationId(unknown)).toThrow(ServiceNotConfiguredError);
  });
});

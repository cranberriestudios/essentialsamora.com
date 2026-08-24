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
        "deep-tissue-swedish-massage:90",
        "fragrant-flow-aromatherapy:60",
        "herbal-throw:60",
        "luminous-glow-red-light-therapy:60",
      ].sort()
    );
  });

  it("fails closed before Square IDs are populated", () => {
    // Until the Square inventory step fills real IDs, booking must refuse
    // rather than fabricate a catalog reference.
    if (!isConfiguredKey("herbal-throw:60")) {
      expect(() => resolveVariationId("herbal-throw:60")).toThrow(ServiceNotConfiguredError);
    }
  });
});

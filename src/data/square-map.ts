/**
 * Site service/duration → Square Catalog service-variation mapping.
 *
 * Square Catalog is the authoritative transactional source for price,
 * duration and bookability. These IDs come from the Square inventory
 * step (docs/MIGRATION.md, step 6). Square variation IDs are identifiers,
 * not secrets — but EMPTY values fail closed: booking refuses to proceed
 * until the real IDs are populated (see tests + Worker validation).
 */
export interface SquareServiceTarget {
  /** Catalog ITEM_VARIATION id for this service + duration */
  variationId: string;
}

export type ServiceKey =
  | "deep-tissue-swedish-massage:60"
  | "deep-tissue-swedish-massage:90"
  | "deep-tissue-swedish-massage:120"
  | "herbal-throw:60"
  | "luminous-glow-red-light-therapy:60"
  | "fragrant-flow-aromatherapy:60"
  | "deep-dive:120";

export const squareServiceMap: Record<ServiceKey, SquareServiceTarget> = {
  "deep-tissue-swedish-massage:60": { variationId: "" },
  "deep-tissue-swedish-massage:90": { variationId: "" },
  "deep-tissue-swedish-massage:120": { variationId: "" },
  "herbal-throw:60": { variationId: "" },
  "luminous-glow-red-light-therapy:60": { variationId: "" },
  "fragrant-flow-aromatherapy:60": { variationId: "" },
  "deep-dive:120": { variationId: "" },
};

export class ServiceNotConfiguredError extends Error {
  constructor(public readonly key: ServiceKey) {
    super(`Square variation mapping is not configured for "${key}"`);
    this.name = "ServiceNotConfiguredError";
  }
}

export function isConfiguredKey(key: ServiceKey): boolean {
  return Boolean(squareServiceMap[key]?.variationId);
}

export function resolveVariationId(key: ServiceKey): string {
  const target = squareServiceMap[key];
  if (!target?.variationId) throw new ServiceNotConfiguredError(key);
  return target.variationId;
}

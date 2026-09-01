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

export type ServiceKey = `${string}:${number}`;

const configuredServiceMap: Record<ServiceKey, SquareServiceTarget> = {
  "deep-tissue-swedish-massage:60": { variationId: "Y2MPNYB7O5XEKWGJQW3DGZIK" },
  "deep-tissue-swedish-massage:120": { variationId: "SQYFVZOK2SNOCS6NQZC56YS7" },
  "herbal-throw:60": { variationId: "WAIWMX3RL3GOMLMMMR2VCLY2" },
  "luminous-glow-red-light-therapy:60": { variationId: "OHFTC3ETDW443EOAPXHJKJ5W" },
  "fragrant-flow-aromatherapy:60": { variationId: "IFM3JVK5MHXLN7JTB72H2744" },
  "deep-dive:120": { variationId: "X2376IX3GWBFR5JWYMUNK2VM" },
};

export const squareServiceMap: Record<ServiceKey, SquareServiceTarget> = {
  ...(squareContent.syncedAt ? {} : configuredServiceMap),
  ...(squareContent.serviceVariations as Record<ServiceKey, SquareServiceTarget>),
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
import squareContent from "./square-content.generated.json";

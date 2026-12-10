import type { SquareCatalogContent } from "./catalog-content";
import { snapshotCatalog } from "./catalog-content";

/**
 * Site service/duration → Square Catalog service-variation mapping.
 *
 * Square Catalog is the authoritative transactional source for price,
 * duration and bookability. The published map is derived from the active
 * catalog (Square at runtime, checked-in snapshot at build time). Resolution
 * fails CLOSED: unknown or unpublished keys are never guessed.
 */
export interface SquareServiceTarget {
  /** Catalog ITEM_VARIATION id for this service + duration */
  variationId: string;
}

export type ServiceKey = `${string}:${number}`;

/** Snapshot view, retained for build-time compatibility and tests. */
export const squareServiceMap: Record<ServiceKey, SquareServiceTarget> =
  snapshotCatalog.serviceVariations as Record<ServiceKey, SquareServiceTarget>;

export class ServiceNotConfiguredError extends Error {
  constructor(public readonly key: ServiceKey) {
    super(`Square variation mapping is not configured for "${key}"`);
    this.name = "ServiceNotConfiguredError";
  }
}

export function isConfiguredKey(key: ServiceKey, content: SquareCatalogContent = snapshotCatalog): boolean {
  return Boolean(content.serviceVariations[key]?.variationId);
}

export function resolveVariationId(key: ServiceKey, content: SquareCatalogContent = snapshotCatalog): string {
  const target = content.serviceVariations[key];
  if (!target?.variationId) throw new ServiceNotConfiguredError(key);
  return target.variationId;
}

/** Every currently published service/duration key. */
export function publishedServiceKeys(content: SquareCatalogContent = snapshotCatalog): ServiceKey[] {
  return Object.keys(content.serviceVariations) as ServiceKey[];
}

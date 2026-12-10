import snapshot from "./square-content.generated.json";
import type { Product } from "./products";
import type { Service } from "./services";

/**
 * Normalized Square catalog shared by build-time snapshots and the runtime
 * Worker cache. `syncedAt` is null only for a hand-written fallback.
 */
export interface SquareCatalogContent {
  version: number;
  syncedAt: string | null;
  services: Record<string, Service>;
  products: Record<string, Product>;
  /** `"slug:minutes"` → Square service variation */
  serviceVariations: Record<string, { variationId: string }>;
  /** website product slug → Square product variation */
  productVariations: Record<string, string>;
}

/** Checked-in snapshot. Used for builds and as the last-resort runtime fallback. */
export const snapshotCatalog = snapshot as SquareCatalogContent;

export function isSquareCatalogContent(value: unknown): value is SquareCatalogContent {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<SquareCatalogContent>;
  return (
    candidate.version === 1 &&
    typeof candidate.syncedAt === "string" &&
    Boolean(candidate.services) &&
    Boolean(candidate.products) &&
    Boolean(candidate.serviceVariations) &&
    Boolean(candidate.productVariations)
  );
}

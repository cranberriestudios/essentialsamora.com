import type { SquareCatalogContent } from "./catalog-content";
import { snapshotCatalog } from "./catalog-content";

export type ProductKey = string;

/** Snapshot view, retained for build-time compatibility and tests. */
export const squareProductMap: Record<ProductKey, string> = snapshotCatalog.productVariations;

export const squareProductTaxId = "LGEUMQA6DEOOBQWRWZJLL6X4";

export function resolveProductVariationId(
  key: string,
  content: SquareCatalogContent = snapshotCatalog,
): string {
  const variationId = content.productVariations[key as ProductKey];
  if (!variationId) throw new Error(`Square product mapping is not configured for "${key}"`);
  return variationId;
}

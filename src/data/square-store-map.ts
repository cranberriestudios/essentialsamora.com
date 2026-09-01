import squareContent from "./square-content.generated.json";

export type ProductKey = string;

/** Public Square catalog identifiers. Prices remain authoritative in Square. */
const configuredProductMap: Record<ProductKey, string> = {
  "de-blest-body-butter": "7MR4E2NEXRK3GTLKOWVVC2MI",
  "solar-flare": "V5TBZLQEYGBE2FT3DVYAVICK",
  "bengal-butter": "2RUCFJUSULYYYVCA5QM674IW",
};

export const squareProductMap: Record<ProductKey, string> = {
  ...(squareContent.syncedAt ? {} : configuredProductMap),
  ...(squareContent.productVariations as Record<ProductKey, string>),
};

export const squareProductTaxId = "LGEUMQA6DEOOBQWRWZJLL6X4";

export function resolveProductVariationId(key: string): string {
  const variationId = squareProductMap[key as ProductKey];
  if (!variationId) throw new Error(`Square product mapping is not configured for "${key}"`);
  return variationId;
}

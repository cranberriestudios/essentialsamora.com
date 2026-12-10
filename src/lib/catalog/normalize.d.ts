import type { SquareCatalogContent } from "../data/catalog-content";

/** Normalize Square `catalog/list` objects into the website catalog contract. */
export function normalizeSquareContent(catalogObjects: unknown[], locationId: string): SquareCatalogContent;

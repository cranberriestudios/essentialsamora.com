import { snapshotCatalog, type SquareCatalogContent } from "../../data/catalog-content";
import { normalizeSquareContent } from "../catalog/normalize.js";
import { readEnv, type SquareEnv } from "./env";
import { squareFetch } from "./square";

/**
 * Runtime Square catalog.
 *
 * Square owns the published catalog. The Worker reads it from KV so a change
 * made in Square is visible on the next page load (webhook invalidation) or
 * within the 15-minute scheduled refresh. No website rebuild is involved.
 */

export const CATALOG_CACHE_KEY = "catalog:content:v1";
/** A cached catalog older than this is refreshed before it is served. */
export const CATALOG_MAX_AGE_MS = 60_000;

export type CatalogSource = "square" | "cache" | "snapshot";

export interface CatalogResult {
  content: SquareCatalogContent;
  source: CatalogSource;
}

interface SquareCatalogPage {
  objects?: unknown[];
  cursor?: string;
}

interface SquareCatalogItem {
  type?: string;
  item_data?: { image_ids?: string[] };
}

function catalogAge(content: SquareCatalogContent): number {
  const syncedAt = content.syncedAt ? Date.parse(content.syncedAt) : Number.NaN;
  return Number.isFinite(syncedAt) ? Date.now() - syncedAt : Number.POSITIVE_INFINITY;
}

async function listCatalogObjects(env: SquareEnv): Promise<unknown[]> {
  const objects: unknown[] = [];
  let cursor: string | undefined;
  do {
    const query = new URLSearchParams({ types: "ITEM,IMAGE" });
    if (cursor) query.set("cursor", cursor);
    const page = await squareFetch<SquareCatalogPage>({ env, path: `/v2/catalog/list?${query}` });
    objects.push(...(page.objects ?? []));
    cursor = page.cursor;
  } while (cursor);
  return objects;
}

/**
 * `catalog/list` does not always return IMAGE objects alongside ITEMs.
 * Resolve the referenced image IDs explicitly so Square-managed photography
 * still reaches the storefront.
 */
async function attachCatalogImages(env: SquareEnv, objects: unknown[]): Promise<unknown[]> {
  const present = new Set(
    objects
      .filter((object): object is { id?: string; type?: string } => Boolean(object) && typeof object === "object")
      .map((object) => object.id)
      .filter((id): id is string => Boolean(id)),
  );
  const missing = [...new Set(
    (objects as SquareCatalogItem[])
      .flatMap((object) => object?.type === "ITEM" ? object.item_data?.image_ids ?? [] : [])
      .filter((id) => !present.has(id)),
  )];
  if (!missing.length) return objects;

  const images: unknown[] = [];
  for (let index = 0; index < missing.length; index += 200) {
    try {
      const page = await squareFetch<SquareCatalogPage>({
        env,
        path: "/v2/catalog/batch-retrieve",
        method: "POST",
        body: {
          object_ids: missing.slice(index, index + 200),
          include_related_objects: false,
        },
      });
      images.push(...(page.objects ?? []));
    } catch (error) {
      console.warn("Square catalog image lookup failed", {
        kind: error instanceof Error ? error.name : "unknown",
      });
    }
  }
  return [...objects, ...images];
}

/** Read the live Square catalog and normalize it for the website. */
export async function fetchSquareCatalog(env: SquareEnv): Promise<SquareCatalogContent> {
  const objects = await listCatalogObjects(env);
  return normalizeSquareContent(await attachCatalogImages(env, objects), env.SQUARE_LOCATION_ID);
}

export async function readCatalogCache(store: KVNamespace): Promise<SquareCatalogContent | null> {
  try {
    const value = await store.get(CATALOG_CACHE_KEY, "json");
    if (!value || typeof value !== "object") return null;
    const content = value as SquareCatalogContent;
    return content.version === 1 && Boolean(content.services) && Boolean(content.products) ? content : null;
  } catch {
    return null;
  }
}

export async function writeCatalogCache(store: KVNamespace, content: SquareCatalogContent): Promise<void> {
  await store.put(CATALOG_CACHE_KEY, JSON.stringify(content), {
    expirationTtl: 60 * 60 * 24 * 30,
  });
}

/** Fetch from Square and replace the cache. Throws when Square is unavailable. */
export async function refreshCatalog(env: SquareEnv, store: KVNamespace): Promise<SquareCatalogContent> {
  const content = await fetchSquareCatalog(env);
  await writeCatalogCache(store, content);
  return content;
}

/** Drop the cached catalog so the next request reads Square immediately. */
export async function invalidateCatalog(store: KVNamespace): Promise<void> {
  await store.delete(CATALOG_CACHE_KEY);
}

/** Cache-first read with a bounded refresh and a fail-safe snapshot. */
export async function loadCatalog(env: SquareEnv, store: KVNamespace): Promise<CatalogResult> {
  const cached = await readCatalogCache(store);
  if (cached && catalogAge(cached) < CATALOG_MAX_AGE_MS) {
    return { content: cached, source: "cache" };
  }
  try {
    return { content: await refreshCatalog(env, store), source: "square" };
  } catch (error) {
    console.error("Square catalog refresh failed", {
      kind: error instanceof Error ? error.name : "unknown",
    });
    return cached ? { content: cached, source: "cache" } : { content: snapshotCatalog, source: "snapshot" };
  }
}

/**
 * Catalog for one request. Never throws: pages keep rendering from the
 * checked-in snapshot if Square or the binding is unavailable.
 */
export async function catalogForRequest(): Promise<CatalogResult> {
  try {
    const { env } = await import("cloudflare:workers");
    const runtime = env as unknown as Env;
    if (!runtime.SQUARE_CATALOG) throw new Error("SQUARE_CATALOG binding is not configured");
    return await loadCatalog(readEnv(runtime as unknown as Record<string, unknown>), runtime.SQUARE_CATALOG);
  } catch (error) {
    console.error("Live Square catalog unavailable; using snapshot", {
      kind: error instanceof Error ? error.name : "unknown",
    });
    return { content: snapshotCatalog, source: "snapshot" };
  }
}

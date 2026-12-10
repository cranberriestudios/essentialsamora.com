import type { Service } from "../../data/services";
import { services as legacyServices } from "../../data/services";
import type { Product } from "../../data/products";
import { products as legacyProducts } from "../../data/products";
import { squareServiceMap, ServiceNotConfiguredError, type ServiceKey } from "../../data/square-map";
import { squareProductMap } from "../../data/square-store-map";
import { readEnv, type SquareEnv } from "./env";
import { squareFetch, SquareApiError } from "./square";

interface Money { amount?: number; currency?: string }
interface VariationData {
  name?: string;
  service_duration?: number;
  available_for_booking?: boolean;
  team_member_ids?: string[];
  sellable?: boolean;
  pricing_type?: string;
  price_money?: Money;
  location_overrides?: { location_id?: string; price_money?: Money; pricing_type?: string; sold_out?: boolean }[];
}
export interface CatalogObject {
  id: string;
  type: string;
  is_deleted?: boolean;
  present_at_all_locations?: boolean;
  present_at_location_ids?: string[];
  absent_at_location_ids?: string[];
  item_data?: {
    name?: string;
    description_plaintext?: string;
    description?: string;
    product_type?: string;
    is_archived?: boolean;
    image_ids?: string[];
    variations?: CatalogObject[];
  };
  item_variation_data?: VariationData;
  image_data?: { url?: string; caption?: string };
}
export interface LiveCatalog {
  services: Service[];
  products: Product[];
  serviceVariations: Record<string, { variationId: string }>;
  productVariations: Record<string, string>;
}
function present(object: CatalogObject, location: string): boolean {
  return !object.is_deleted &&
    !(object.absent_at_location_ids ?? []).includes(location) &&
    (object.present_at_all_locations === true ||
      (object.present_at_all_locations === undefined && !object.present_at_location_ids?.length) ||
      (object.present_at_location_ids ?? []).includes(location));
}
function price(data: VariationData, location: string): number | undefined {
  const override = data.location_overrides?.find((o) => o.location_id === location);
  if ((override?.pricing_type ?? data.pricing_type) === "VARIABLE_PRICING") return undefined;
  const money = override?.price_money ?? data.price_money;
  return money?.currency === "USD" && typeof money.amount === "number" &&
    Number.isSafeInteger(money.amount) && money.amount >= 0 ? money.amount : undefined;
}
function money(amount: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: amount % 100 ? 2 : 0 }).format(amount / 100);
}
function imageUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && ["items-images-production.s3.us-west-2.amazonaws.com", "items-images-sandbox.s3.us-west-2.amazonaws.com"].includes(url.hostname)) return url.href;
  } catch { /* use website photography instead */ }
  return undefined;
}
const serviceSlugs = new Map(Object.entries(squareServiceMap).map(([key, target]) => [target.variationId, key.split(":")[0]!]));
const productSlugs = new Map(Object.entries(squareProductMap).map(([slug, id]) => [id, slug]));
const itemSlug = (id: string) => "item-" + id.toLowerCase();
const variantSlug = (id: string) => "variation-" + id.toLowerCase();

/** Square decides membership, duration, name and price. The old snapshot
 * supplies only existing URL aliases and local image fallbacks. */
export function normalizeLiveCatalog(objects: CatalogObject[], location: string, teamMemberId: string): LiveCatalog {
  const byId = new Map(objects.map((object) => [object.id, object]));
  const result: LiveCatalog = { services: [], products: [], serviceVariations: {}, productVariations: {} };
  for (const item of objects) {
    const data = item.item_data;
    if (item.type !== "ITEM" || !data?.name?.trim() || data.is_archived || !present(item, location)) continue;
    const isService = data.product_type === "APPOINTMENTS_SERVICE";
    if (!isService && data.product_type !== "REGULAR" && data.product_type !== undefined) continue;
    const all = data.variations ?? [];
    const knownSlug = isService ? all.map((v) => serviceSlugs.get(v.id)).find(Boolean) : undefined;
    const slug = knownSlug ?? itemSlug(item.id);
    const description = data.description_plaintext?.trim() || data.description?.replace(/<[^>]*>/g, " ").trim() || "";
    const tagline = description.match(/^.*?[.!?](?:\s|$)/)?.[0]?.trim() || description || data.name;
    const images = (data.image_ids ?? []).flatMap((id) => {
      const image = byId.get(id);
      const url = image?.type === "IMAGE" && !image.is_deleted ? imageUrl(image.image_data?.url) : undefined;
      return url ? [{ url, alt: image?.image_data?.caption }] : [];
    });
    const variants = all.flatMap((variation) => {
      const detail = variation.item_variation_data;
      if (variation.type !== "ITEM_VARIATION" || !detail || !present(variation, location)) return [];
      const amount = price(detail, location);
      if (amount === undefined) return [];
      return [{ variation, detail, amount }];
    });
    if (isService) {
      const fallback = legacyServices.find((s) => s.slug === slug);
      if (!fallback && (!description || !images.length)) continue;
      const groups = new Map<string, { name: string; options: { id: string; minutes: number; amount: number }[] }>();
      const main = { name: data.name, options: [] as { id: string; minutes: number; amount: number }[] };
      groups.set(slug, main);
      for (const { variation, detail, amount } of variants) {
        const minutes = (detail.service_duration ?? 0) / 60_000;
        if (detail.available_for_booking !== true || !Number.isInteger(minutes) || minutes <= 0) continue;
        if (detail.team_member_ids?.length && !detail.team_member_ids.includes(teamMemberId)) continue;
        const option = { id: variation.id, minutes, amount };
        if (main.options.some((o) => o.minutes === minutes)) {
          groups.set(variantSlug(variation.id), { name: data.name + " — " + (detail.name || minutes + " min"), options: [option] });
        } else main.options.push(option);
      }
      for (const [key, group] of groups) {
        if (!group.options.length) continue;
        group.options.sort((a, b) => a.minutes - b.minutes);
        const minimum = Math.min(...group.options.map((o) => o.amount));
        const durations = group.options.map((o) => o.minutes);
        result.services.push({
          slug: key, name: group.name, shortName: group.name, tagline, description: description || tagline,
          durations, priceFrom: minimum / 100,
          priceLabel: durations.length > 1 ? "From " + money(minimum) : money(minimum) + " · " + durations[0] + " min",
          image: images[0]?.url ?? fallback?.image ?? "/assets/img/services/treatment-room",
          imageAlt: images[0]?.alt ?? fallback?.imageAlt ?? group.name,
        });
        for (const option of group.options) result.serviceVariations[key + ":" + option.minutes] = { variationId: option.id };
      }
    } else {
      for (const { variation, detail, amount } of variants) {
        if (detail.sellable === false || detail.location_overrides?.some((o) => o.location_id === location && o.sold_out)) continue;
        const key = productSlugs.get(variation.id) ?? variantSlug(variation.id);
        const parentAlias = all.map((v) => productSlugs.get(v.id)).find(Boolean);
        const fallback = legacyProducts.find((p) => p.slug === key || p.slug === parentAlias);
        if (!fallback && (!description || !images.length)) continue;
        const size = detail.name && detail.name !== "Regular" ? detail.name : undefined;
        const name = data.name;
        result.products.push({
          slug: key, name, price: amount / 100, ...(size ? { size } : {}), tagline,
          description: description ? description.split(/\n\s*\n/).filter(Boolean) : [name],
          cbd: Boolean(fallback?.cbd || /\bcbd\b/i.test(name + " " + description)),
          image: images[0]?.url ?? fallback?.image ?? "/assets/img/brand/logo-dreamcatcher",
          imageAlt: images[0]?.alt ?? fallback?.imageAlt ?? "Essentials Amora logo",
          extraImages: images.length > 1 ? images.slice(1).map((i) => i.url) : fallback?.extraImages,
        });
        result.productVariations[key] = variation.id;
      }
    }
  }
  return result;
}

/** Read every page afresh. Never substitute old purchasable content on error. */
export async function getLiveCatalog(env: SquareEnv): Promise<LiveCatalog> {
  const objects: CatalogObject[] = [];
  const cursors = new Set<string>();
  let cursor: string | undefined;
  do {
    const query = new URLSearchParams({ types: "ITEM,IMAGE" });
    if (cursor) query.set("cursor", cursor);
    const page = await squareFetch<{ objects?: CatalogObject[]; cursor?: string }>({ env, path: "/v2/catalog/list?" + query });
    if (!Array.isArray(page.objects) && page.objects !== undefined) throw new SquareApiError(502, ["CATALOG_INVALID"], "Square catalog response is invalid");
    objects.push(...(page.objects ?? []));
    cursor = page.cursor;
    if (cursor && cursors.has(cursor)) throw new SquareApiError(502, ["CATALOG_CURSOR"], "Square catalog pagination repeated");
    if (cursor) cursors.add(cursor);
  } while (cursor);
  return normalizeLiveCatalog(objects, env.SQUARE_LOCATION_ID, env.SQUARE_TEAM_MEMBER_ID);
}

export function resolveLiveService(catalog: LiveCatalog, key: string) {
  const target = catalog.serviceVariations[key];
  const service = catalog.services.find((s) => s.slug === key.split(":")[0]);
  if (!target || !service) throw new ServiceNotConfiguredError(key as ServiceKey);
  return { service, variationId: target.variationId };
}

export async function pageCatalog(response: { headers: Headers; status?: number }): Promise<LiveCatalog & { available: boolean }> {
  response.headers.set("Cache-Control", "no-store");
  try {
    const { env } = await import("cloudflare:workers");
    return { ...(await getLiveCatalog(readEnv(env as unknown as Record<string, unknown>))), available: true };
  } catch (error) {
    console.error("Live Square catalog unavailable", { kind: error instanceof Error ? error.name : "unknown" });
    response.status = 503;
    return { services: [], products: [], serviceVariations: {}, productVariations: {}, available: false };
  }
}

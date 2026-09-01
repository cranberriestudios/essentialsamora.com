import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const existingServiceSlugs = new Map([
  ["Y2MPNYB7O5XEKWGJQW3DGZIK", "deep-tissue-swedish-massage"],
  ["SQYFVZOK2SNOCS6NQZC56YS7", "deep-tissue-swedish-massage"],
  ["WAIWMX3RL3GOMLMMMR2VCLY2", "herbal-throw"],
  ["OHFTC3ETDW443EOAPXHJKJ5W", "luminous-glow-red-light-therapy"],
  ["IFM3JVK5MHXLN7JTB72H2744", "fragrant-flow-aromatherapy"],
  ["X2376IX3GWBFR5JWYMUNK2VM", "deep-dive"],
]);

const existingProductSlugs = new Map([
  ["7MR4E2NEXRK3GTLKOWVVC2MI", "de-blest-body-butter"],
  ["V5TBZLQEYGBE2FT3DVYAVICK", "solar-flare"],
  ["2RUCFJUSULYYYVCA5QM674IW", "bengal-butter"],
]);

const fallbackImages = {
  "deep-tissue-swedish-massage": { image: "/assets/img/services/treatment-room", imageAlt: "The Essentials Amora treatment room with houseplants, salt lamp glow, and a massage table" },
  "herbal-throw": { image: "/assets/img/services/herbal-throw", imageAlt: "Handcrafted herbal infusion oils and botanicals used in the Herbal Throw treatment" },
  "luminous-glow-red-light-therapy": { image: "/assets/img/services/luminous-glow-red-light-therapy", imageAlt: "Soft red light glowing across a calm treatment room" },
  "fragrant-flow-aromatherapy": { image: "/assets/img/services/fragrant-flow-aromatherapy", imageAlt: "Essential oil bottles and fresh botanicals arranged for an aromatherapy session" },
  "deep-dive": { image: "/assets/img/brand/soluna-touch-therapy", imageAlt: "The Soluna Touch Therapy studio with warm lamplight, plants, and framed credentials" },
  "de-blest-body-butter": { image: "/assets/img/products/de-blest-body-butter", imageAlt: "Jar of De'Blest Body Butter, a CBD-infused handcrafted body butter", extraImages: ["/assets/img/products/de-blest-body-butter-alt"] },
  "solar-flare": { image: "/assets/img/products/solar-flare", imageAlt: "Bottle of Solar Flare body oil glowing in warm light", extraImages: ["/assets/img/products/solar-flare-alt1", "/assets/img/products/solar-flare-alt2"] },
  "bengal-butter": { image: "/assets/img/products/bengal-butter-v2", imageAlt: "Jar of Bengal Butter, a golden turmeric-infused body butter" },
};

function required(value, field) {
  if (value === undefined || value === null || value === "") throw new Error(`Square catalog is missing ${field}`);
  return value;
}

function money(amount) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: amount % 100 ? 2 : 0 }).format(amount / 100);
}

function durationLabel(minutes) {
  return minutes % 60 === 0 ? `${minutes / 60} hr` : `${minutes} min`;
}

function firstSentence(value) {
  return value.match(/^.*?[.!?](?:\s|$)/)?.[0]?.trim() || value;
}

function itemImages(item, objects) {
  return (item.item_data?.image_ids ?? []).map((id) => objects.get(id)).filter((object) => object?.type === "IMAGE" && object.image_data?.url);
}

function itemDescription(item) {
  return required(item.item_data?.description_plaintext ?? item.item_data?.description, `${item.id} description`).trim();
}

function isPresentAtLocation(object, locationId) {
  if (object.present_at_all_locations === true) return !(object.absent_at_location_ids ?? []).includes(locationId);
  if (object.present_at_all_locations === undefined && !(object.present_at_location_ids ?? []).length) return true;
  return (object.present_at_location_ids ?? []).includes(locationId);
}

export function normalizeSquareContent(catalogObjects, locationId) {
  const objects = new Map(catalogObjects.map((object) => [object.id, object]));
  const services = {};
  const products = {};
  const serviceVariations = {};
  const productVariations = {};
  const usedSlugs = new Set();

  for (const item of catalogObjects.filter((object) => object.type === "ITEM" && !object.is_deleted && isPresentAtLocation(object, locationId))) {
    try {
    const data = item.item_data;
    const variations = (data?.variations ?? []).filter((variation) => !variation.is_deleted && isPresentAtLocation(variation, locationId));
    if (!data?.name || !variations.length) continue;

    const knownSlug = variations.map((variation) => existingServiceSlugs.get(variation.id) ?? existingProductSlugs.get(variation.id)).find(Boolean);
    let slug = knownSlug || `item-${item.id.toLowerCase()}`;
    if (!slug) continue;
    if (usedSlugs.has(slug) && !knownSlug) slug = `${slug}-${item.id.toLowerCase().slice(0, 6)}`;
    usedSlugs.add(slug);

    const description = itemDescription(item);
    const images = itemImages(item, objects);
    const fallback = fallbackImages[slug];
    const image = images[0]?.image_data?.url ?? fallback?.image;
    if (!image) throw new Error("new website item needs an image");
    const prices = variations.map((variation) => Number(required(variation.item_variation_data?.price_money?.amount, `${variation.id} price`)));

    if (data.product_type === "APPOINTMENTS_SERVICE") {
      const durations = variations.map((variation) => Math.round(Number(required(variation.item_variation_data?.service_duration, `${variation.id} duration`)) / 60000));
      const minimum = Math.min(...prices);
      services[slug] = {
        slug,
        name: data.name,
        shortName: data.name,
        tagline: firstSentence(description),
        description,
        durations: durations.toSorted((a, b) => a - b),
        priceLabel: prices.length > 1 ? `From ${money(minimum)}` : `${money(minimum)} · ${durationLabel(durations[0])}`,
        priceFrom: minimum / 100,
        image,
        imageAlt: images[0]?.image_data?.caption || fallback?.imageAlt || data.name,
      };
      variations.forEach((variation, index) => {
        serviceVariations[`${slug}:${durations[index]}`] = { variationId: variation.id };
      });
      continue;
    }

    const configuredVariation = variations.find((entry) => existingProductSlugs.has(entry.id));
    if (!configuredVariation && variations.length !== 1) throw new Error("new website products must have exactly one variation");
    const variation = configuredVariation ?? variations[0];
    const variationIndex = variations.indexOf(variation);
    const cbd = /\bcbd\b/i.test(`${data.name} ${description}`);
    products[slug] = {
      slug,
      name: data.name,
      price: prices[variationIndex] / 100,
      size: variation.item_variation_data?.name && variation.item_variation_data.name !== "Regular"
        ? variation.item_variation_data.name
        : undefined,
      tagline: firstSentence(description),
      description: description.split(/\n\s*\n/).filter(Boolean),
      cbd,
      image,
      imageAlt: images[0]?.image_data?.caption || fallback?.imageAlt || data.name,
      extraImages: images.length > 1 ? images.slice(1).map((entry) => entry.image_data.url) : fallback?.extraImages,
    };
    productVariations[slug] = variation.id;
    } catch (error) {
      console.warn("Skipping Square website item", { itemId: item.id, reason: error instanceof Error ? error.message : "unsupported item" });
    }
  }

  if (!Object.keys(services).length && !Object.keys(products).length) throw new Error("Square catalog did not contain any publishable website items");
  return { version: 1, syncedAt: new Date().toISOString(), services, products, serviceVariations, productVariations };
}

async function squareFetch(path) {
  const environment = required(process.env.SQUARE_ENVIRONMENT, "SQUARE_ENVIRONMENT");
  const token = required(process.env.SQUARE_ACCESS_TOKEN, "SQUARE_ACCESS_TOKEN");
  const apiVersion = required(process.env.SQUARE_API_VERSION, "SQUARE_API_VERSION");
  const base = environment === "production" ? "https://connect.squareup.com" : "https://connect.squareupsandbox.com";
  const response = await fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${token}`, "Square-Version": apiVersion } });
  if (!response.ok) throw new Error(`Square content sync failed (${response.status})`);
  return response.json();
}

export async function syncSquareContent() {
  let locationId;
  let objects;
  if (process.env.SQUARE_CONTENT_URL) {
    const token = required(process.env.SQUARE_CONTENT_EXPORT_TOKEN, "SQUARE_CONTENT_EXPORT_TOKEN");
    const response = await fetch(process.env.SQUARE_CONTENT_URL, { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) throw new Error(`Square content export failed (${response.status})`);
    const exported = await response.json();
    locationId = required(exported.locationId, "exported locationId");
    objects = exported.objects ?? [];
  } else {
    locationId = required(process.env.SQUARE_LOCATION_ID, "SQUARE_LOCATION_ID");
    objects = [];
    let cursor;
    do {
      const query = new URLSearchParams({ types: "ITEM,IMAGE" });
      if (cursor) query.set("cursor", cursor);
      const page = await squareFetch(`/v2/catalog/list?${query}`);
      objects.push(...(page.objects ?? []));
      cursor = page.cursor;
    } while (cursor);
  }

  const output = normalizeSquareContent(objects, locationId);
  await writeFile(new URL("../src/data/square-content.generated.json", import.meta.url), `${JSON.stringify(output, null, 2)}\n`, "utf8");
  console.log(`Synced ${Object.keys(output.services).length} services and ${Object.keys(output.products).length} products from Square.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fileURLToPath(new URL(`file://${process.argv[1]}`))) {
  syncSquareContent().catch((error) => {
    console.error(error instanceof Error ? error.message : "Square content sync failed");
    process.exitCode = 1;
  });
}

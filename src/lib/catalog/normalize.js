/**
 * Square Catalog → website catalog normalization.
 *
 * Shared by the production Worker (runtime catalog) and the build-time
 * snapshot script, so both paths publish exactly the same items.
 *
 * Square is authoritative for membership, names, descriptions, images,
 * prices, durations and bookability. This module only supplies safe,
 * website-owned presentation fallbacks for services.
 */

/** Square variation IDs that keep their established website URL. */
const existingServiceSlugs = new Map([
  ["Y2MPNYB7O5XEKWGJQW3DGZIK", "deep-tissue-swedish-massage"],
  ["SQYFVZOK2SNOCS6NQZC56YS7", "deep-tissue-swedish-massage"],
  ["WAIWMX3RL3GOMLMMMR2VCLY2", "herbal-throw"],
  ["OHFTC3ETDW443EOAPXHJKJ5W", "luminous-glow-red-light-therapy"],
  ["IFM3JVK5MHXLN7JTB72H2744", "fragrant-flow-aromatherapy"],
  ["X2376IX3GWBFR5JWYMUNK2VM", "deep-dive"],
]);

/** Square variation IDs that keep their established website URL. */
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

/** New services without owner photography use the studio image. */
const newServiceImage = {
  image: "/assets/img/services/treatment-room",
  imageAlt: "The Soluna Touch Therapy treatment room",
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

function slugify(value) {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
}

function itemImages(item, objects) {
  return (item.item_data?.image_ids ?? []).map((id) => objects.get(id)).filter((object) => object?.type === "IMAGE" && object.image_data?.url);
}

function itemDescription(item) {
  return (item.item_data?.description_plaintext ?? item.item_data?.description ?? "").trim();
}

function isPresentAtLocation(object, locationId) {
  if (object.present_at_all_locations === true) return !(object.absent_at_location_ids ?? []).includes(locationId);
  if (object.present_at_all_locations === undefined && !(object.present_at_location_ids ?? []).length) return true;
  return (object.present_at_location_ids ?? []).includes(locationId);
}

function isHiddenFromWebsite(item) {
  return item.is_deleted === true || item.item_data?.is_archived === true || item.item_data?.ecom_visibility === "HIDDEN";
}

function uniqueSlug(base, itemId, usedSlugs) {
  if (!usedSlugs.has(base)) return base;
  return `${base}-${itemId.toLowerCase().slice(-6)}`;
}

export function normalizeSquareContent(catalogObjects, locationId) {
  const objects = new Map(catalogObjects.map((object) => [object.id, object]));
  const services = {};
  const products = {};
  const serviceVariations = {};
  const productVariations = {};
  const usedSlugs = new Set();

  for (const item of catalogObjects.filter((object) => object.type === "ITEM" && !isHiddenFromWebsite(object) && isPresentAtLocation(object, locationId))) {
    try {
      const data = item.item_data;
      const variations = (data?.variations ?? []).filter((variation) => !variation.is_deleted && isPresentAtLocation(variation, locationId));
      if (!data?.name || !variations.length) continue;

      const isService = data.product_type === "APPOINTMENTS_SERVICE";
      const bookable = variations.filter((variation) =>
        isService
          ? variation.item_variation_data?.available_for_booking !== false
          : variation.item_variation_data?.sellable !== false
      );
      if (!bookable.length) continue;

      const knownSlug = bookable.map((variation) => existingServiceSlugs.get(variation.id) ?? existingProductSlugs.get(variation.id)).find(Boolean);
      const name = data.name.trim();
      const generatedSlug = slugify(name) || `item-${item.id.toLowerCase()}`;
      const slug = uniqueSlug(knownSlug || generatedSlug, item.id, usedSlugs);
      usedSlugs.add(slug);

      const description = itemDescription(item);
      const images = itemImages(item, objects);
      const fallback = fallbackImages[slug];
      const image = images[0]?.image_data?.url ?? fallback?.image ?? (isService ? newServiceImage.image : undefined);
      if (!image) throw new Error("new website item needs an image");
      const prices = bookable.map((variation) => Number(required(variation.item_variation_data?.price_money?.amount, `${variation.id} price`)));
      if (bookable.some((variation) => variation.item_variation_data?.price_money?.currency !== "USD")) {
        throw new Error("only USD prices are supported");
      }

      if (isService) {
        const durations = bookable.map((variation) => Math.round(Number(required(variation.item_variation_data?.service_duration, `${variation.id} duration`)) / 60000));
        const minimum = Math.min(...prices);
        // Square only offers online booking when every published variation is
        // explicitly flagged. Missing/disabled flags stay visible but route to
        // the studio instead of promising a booking Square will reject.
        const bookableOnline = bookable.every((variation) => variation.item_variation_data?.available_for_booking === true);
        const descriptionText = description || `${name} is a ${durationLabel(durations[0])} Soluna Touch Therapy session tailored to your needs.`;
        services[slug] = {
          slug,
          name,
          shortName: name,
          tagline: firstSentence(descriptionText),
          description: descriptionText,
          durations: durations.toSorted((a, b) => a - b),
          priceLabel: prices.length > 1 ? `From ${money(minimum)}` : `${money(minimum)} · ${durationLabel(durations[0])}`,
          priceFrom: minimum / 100,
          bookableOnline,
          image,
          imageAlt: images[0]?.image_data?.caption || fallback?.imageAlt || newServiceImage.imageAlt,
        };
        bookable.forEach((variation, index) => {
          serviceVariations[`${slug}:${durations[index]}`] = { variationId: variation.id };
        });
        continue;
      }

      const configuredVariation = bookable.find((entry) => existingProductSlugs.has(entry.id));
      if (!configuredVariation && bookable.length !== 1) throw new Error("new website products must have exactly one variation");
      const variation = configuredVariation ?? bookable[0];
      const variationIndex = bookable.indexOf(variation);
      const cbd = /\bcbd\b/i.test(`${name} ${description}`);
      products[slug] = {
        slug,
        name,
        price: prices[variationIndex] / 100,
        size: variation.item_variation_data?.name && variation.item_variation_data.name !== "Regular"
          ? variation.item_variation_data.name
          : undefined,
        tagline: firstSentence(description),
        description: description.split(/\n\s*\n/).filter(Boolean),
        cbd,
        image,
        imageAlt: images[0]?.image_data?.caption || fallback?.imageAlt || name,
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

import type { SquareCatalogContent } from "./catalog-content";
import { snapshotCatalog } from "./catalog-content";

export interface Product {
  slug: string;
  name: string;
  price: number; // USD, display copy of Square Catalog price
  size?: string;
  tagline: string;
  description: string[];
  cbd: boolean;
  image: string;
  imageAlt: string;
  /** Additional owner product shots (ResponsiveImage stems). */
  extraImages?: string[];
}

export const cbdOnlineSalesEnabled = true;

const productDefaults: Product[] = [
  {
    slug: "de-blest-body-butter",
    name: "De'Blest Body Butter",
    price: 60,
    size: "1 oz",
    tagline: "Deep, comforting moisture",
    description: ["500mg CBD per oz, infused to help ease aches and pains."],
    cbd: true,
    image: "/assets/img/products/de-blest-body-butter",
    extraImages: ["/assets/img/products/de-blest-body-butter-alt"],
    imageAlt: "Jar of De'Blest Body Butter, a CBD-infused handcrafted body butter",
  },
  {
    slug: "solar-flare",
    name: "Solar Flare",
    price: 35,
    size: "4 oz",
    tagline: "Ignite your inner radiance",
    description: [
      "A warming blend of sunflower oil, arnica, shea, coconut, and castor oil, crafted to soothe muscles and brighten skin with golden vitality.",
      "Infused with solar energy and intention for confidence, warmth, and creative flow.",
      "Massage onto damp skin after bathing for a luminous, sun-kissed glow.",
    ],
    cbd: false,
    image: "/assets/img/products/solar-flare",
    extraImages: [
      "/assets/img/products/solar-flare-alt1",
      "/assets/img/products/solar-flare-alt2",
    ],
    imageAlt: "Bottle of Solar Flare body oil glowing in warm light",
  },
  {
    slug: "bengal-butter",
    name: "Bengal Butter",
    price: 25,
    size: "1.5 oz",
    tagline: "Ancient spice, modern relief",
    description: [
      "Feel the gold work deep. A carefully crafted blend of turmeric and seven other essential oils to help reduce inflammation, release tension, and support joint and sinus wellness.",
    ],
    cbd: false,
    image: "/assets/img/products/bengal-butter-v2",
    imageAlt: "Jar of Bengal Butter, a golden turmeric-infused body butter",
  },
];

const defaultsBySlug = new Map(productDefaults.map((product, index) => [product.slug, { product, index }]));

/** Square fields win; website defaults fill presentation gaps for known items. */
export function mergeProduct(squareProduct: Product): Product {
  return { ...defaultsBySlug.get(squareProduct.slug)?.product, ...squareProduct };
}

/** Published products, ordered so established items keep their current placement. */
export function productsFrom(content: SquareCatalogContent): Product[] {
  return Object.values(content.products)
    .map(mergeProduct)
    .sort((a, b) => {
      const aIndex = defaultsBySlug.get(a.slug)?.index ?? Number.MAX_SAFE_INTEGER;
      const bIndex = defaultsBySlug.get(b.slug)?.index ?? Number.MAX_SAFE_INTEGER;
      return aIndex === bIndex ? a.name.localeCompare(b.name) : aIndex - bIndex;
    });
}

export function productFrom(content: SquareCatalogContent, slug: string): Product | undefined {
  return productsFrom(content).find((product) => product.slug === slug);
}

/** Checked-in snapshot view, retained for build-time compatibility and tests. */
export const products: Product[] = productsFrom(snapshotCatalog);

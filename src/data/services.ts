import squareContent from "./square-content.generated.json";

/** Website-owned service presentation with Square-owned catalog fields. */
export interface Service {
  slug: string;
  /** Key prefix used in square-map.ts (`${slug}`) */
  name: string;
  shortName: string;
  tagline: string;
  description: string;
  durations: number[]; // minutes
  /** Display-only cached price, in USD. Square Catalog is authoritative. */
  priceLabel: string;
  priceFrom: number;
  /** ResponsiveImage stem (no extension) — derivatives generated from media/originals. */
  image: string;
  imageAlt: string;
}

const serviceDefaults: Service[] = [
  {
    slug: "deep-tissue-swedish-massage",
    name: "Deep Tissue / Swedish Massage",
    shortName: "Deep Tissue & Swedish",
    tagline: "Relax, restore, and release tension with a massage tailored to your needs.",
    description:
      "The perfect blend of relaxation and therapeutic care. Deep tissue and Swedish techniques ease muscle tension, reduce stress and improve circulation while combining trigger point release with soothing polarity work, customized to your comfort level and focus areas. Available in 60 or 120 minutes, with optional add-ons like red light therapy or a CBD infusion for deeper relaxation and recovery.",
    durations: [60, 120],
    priceLabel: "From $75",
    priceFrom: 75,
    image: "/assets/img/services/treatment-room",
    imageAlt: "The Essentials Amora treatment room with houseplants, salt lamp glow, and a massage table",
  },
  {
    slug: "herbal-throw",
    name: "Herbal Throw (CBD or Arnica Infusion)",
    shortName: "Herbal Throw",
    tagline: "Soothing infusion for aching muscles.",
    description:
      "Liquid sunshine for tired muscles. An infusion of CBD or arnica is paired with nourishing oils to calm inflammation, soften soreness, and extend your comfort long after the session ends.",
    durations: [60],
    priceLabel: "$100 · 1 hr",
    priceFrom: 100,
    image: "/assets/img/services/herbal-throw",
    imageAlt: "Handcrafted herbal infusion oils and botanicals used in the Herbal Throw treatment",
  },
  {
    slug: "luminous-glow-red-light-therapy",
    name: "Luminous Glow (Red Light Therapy)",
    shortName: "Luminous Glow",
    tagline: "Renewal through light & touch.",
    description:
      "Bathed in the glow of red light, your body welcomes warmth, renewal and radiant circulation while hands-on healing guides stress out of hiding. Red light rotates around the body while you receive your massage.",
    durations: [60],
    priceLabel: "$90 · 1 hr",
    priceFrom: 90,
    image: "/assets/img/services/luminous-glow-red-light-therapy",
    imageAlt: "Soft red light glowing across a calm treatment room",
  },
  {
    slug: "fragrant-flow-aromatherapy",
    name: "Fragrant Flow (Aromatherapy)",
    shortName: "Fragrant Flow",
    tagline: "Essential oils of your choice to ease, relax and restore.",
    description:
      "A tailored bouquet of one to three essential oils entwined with your massage oil breathes life into your senses, grounds the spirit, and carries your body deeper into rest and renewal.",
    durations: [60],
    priceLabel: "$85 · 1 hr",
    priceFrom: 85,
    image: "/assets/img/services/fragrant-flow-aromatherapy",
    imageAlt: "Essential oil bottles and fresh botanicals arranged for an aromatherapy session",
  },
  {
    slug: "deep-dive",
    name: "Deep Dive: 2-Hour Restorative",
    shortName: "Deep Dive",
    tagline: "Two full hours of unhurried, restorative care.",
    description:
      "The most complete session we offer: two full hours that combine deep tissue and Swedish work, trigger point release and polarity techniques into one continuous restorative treatment. There is time for the body to fully let go, with unhurried head-to-toe attention and space for every focus area.",
    durations: [120],
    priceLabel: "$140 · 2 hr",
    priceFrom: 140,
    image: "/assets/img/brand/soluna-touch-therapy",
    imageAlt: "The Soluna Touch Therapy studio with warm lamplight, plants, and framed credentials",
  },
];

type SquareServiceContent = Service;

const squareServices = squareContent.services as Record<string, SquareServiceContent>;

const defaultsBySlug = new Map(serviceDefaults.map((service) => [service.slug, service]));

export const services: Service[] = squareContent.syncedAt
  ? Object.values(squareServices).map((service) => ({ ...defaultsBySlug.get(service.slug), ...service }))
  : serviceDefaults;

export function serviceBySlug(slug: string): Service | undefined {
  return services.find((s) => s.slug === slug);
}

/** Single source for business identity (NAP) used across pages + JSON-LD. */
export const business = {
  name: "Essentials Amora",
  practice: "Soluna Touch Therapy",
  tagline: "The pulse of the sun, the whisper of the moon",
  phone: "(352) 234-6177",
  phoneHref: "+13522346177",
  email: "ESSENTIALSAMORA@gmail.com",
  address: {
    street: "1240 NW 11th Ave",
    city: "Gainesville",
    region: "FL",
    postalCode: "32601",
    country: "US",
  },
  /** Sentence-embedded form ("... takes place inside Chance Chiropractic Center") */
  locationNote: "inside Chance Chiropractic Center",
  /** Standalone display form (address blocks) */
  locationLine: "Inside Chance Chiropractic Center",
  license: "FL LMT — MA106822",
  practitioner: "Erika",
  since: "2012",
  promoCode: "FIRST1",
  promoNote: "$15 off your first visit",
  bookingTimezone: "America/New_York",
} as const;

export const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
  `${business.address.street}, ${business.address.city}, ${business.address.region} ${business.address.postalCode}`
)}`;

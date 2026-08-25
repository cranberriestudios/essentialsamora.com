/** Single source for business identity (NAP) used across pages + JSON-LD. */
export const business = {
  name: "Essentials Amora",
  practice: "Soluna Touch Therapy",
  tagline: "The pulse of the sun, the whisper of the moon",
  phone: "+1 (352) 234-6177",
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
  license: "FL LMT | MA106822",
  licenseTitle: "Florida Licensed Massage Therapist",
  licenseNumber: "MA106822",
  practitioner: "Erika",
  practitionerFullName: "Erika Gettings",
  since: "2012",
  promoCode: "FIRST1",
  promoNote: "$15 off your first visit",
  bookingTimezone: "America/New_York",
  google: {
    placeName: "SOLUNA TOUCH THERAPY",
    category: "Health and beauty shop",
    placeId: "ChIJZWVdeSGl6IgRp5PbarHYKtE",
    entityId: "/g/11xyxm41t9",
    cid: "0xd12ad8b16adb93a7",
    latitude: 29.6623828,
    longitude: -82.3383752,
    plusCode: "MM66+XJ Gainesville, Florida",
  },
} as const;

/** Add verified profile/review URLs here; empty values render as coming soon. */
export const externalLinks: Record<"instagram" | "solunaInstagram" | "facebook" | "solunaFacebook" | "googleReview", string> = {
  instagram: "",
  solunaInstagram: "",
  facebook: "https://www.facebook.com/essentialsamora",
  solunaFacebook: "https://www.facebook.com/people/Soluna-Touch-Therapy/61587869194630/",
  googleReview: `https://search.google.com/local/writereview?placeid=${business.google.placeId}`,
};

export const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(business.google.placeName)}&query_place_id=${business.google.placeId}`;

export const mapsDirectionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${business.google.latitude}%2C${business.google.longitude}&destination_place_id=${business.google.placeId}`;

export const mapsEmbedUrl = `https://www.google.com/maps?q=place_id%3A${business.google.placeId}&output=embed`;

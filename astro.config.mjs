import { defineConfig } from "astro/config";
import cloudflare from "@astrojs/cloudflare";
import vue from "@astrojs/vue";
import sitemap from "@astrojs/sitemap";
import tailwindcss from "@tailwindcss/vite";
import { readFileSync } from "node:fs";

// Catalog routes render on demand; the sitemap is built from the current
// snapshot so crawlers still get a complete starting map.
const catalogSnapshot = JSON.parse(
  readFileSync(new URL("./src/data/square-content.generated.json", import.meta.url), "utf8"),
);
const catalogPages = [
  "https://www.essentialsamora.com/",
  "https://www.essentialsamora.com/massage/",
  "https://www.essentialsamora.com/shop/",
  "https://www.essentialsamora.com/book/",
  ...Object.keys(catalogSnapshot.services).map((slug) => `https://www.essentialsamora.com/massage/${slug}/`),
  ...Object.keys(catalogSnapshot.products).map((slug) => `https://www.essentialsamora.com/shop/${slug}/`),
];

// https://astro.build/config
export default defineConfig({
  site: "https://www.essentialsamora.com",
  output: "server",
  // No sessions or image binding needed: plain <img> + no Astro session API.
  session: false,
  adapter: cloudflare({ imageService: "passthrough" }),
  markdown: { syntaxHighlight: false },
  security: {
    csp: {
      directives: [
        "default-src 'self'",
        "base-uri 'self'",
        "object-src 'none'",
        "img-src 'self' data: https://web.squarecdn.com https://sandbox.web.squarecdn.com https://items-images-production.s3.us-west-2.amazonaws.com https://items-images-sandbox.s3.us-west-2.amazonaws.com",
        "font-src 'self' https://square-fonts-production-f.squarecdn.com https://d1g145x70srn7h.cloudfront.net https://cash-f.squarecdn.com",
        "frame-src https://www.google.com https://web.squarecdn.com https://sandbox.web.squarecdn.com",
        "connect-src 'self' https://connect.squareup.com https://connect.squareupsandbox.com https://pci-connect.squareup.com https://pci-connect.squareupsandbox.com",
      ],
      scriptDirective: {
        resources: ["'self'", "https://web.squarecdn.com", "https://sandbox.web.squarecdn.com"],
      },
      styleDirective: {
        resources: ["'self'", "https://web.squarecdn.com", "https://sandbox.web.squarecdn.com"],
      },
    },
  },
  integrations: [
    vue(),
    sitemap({
      filter: (page) => !page.endsWith("/404/") && !page.endsWith("/brandkit/") && !page.endsWith("/cart/") && !page.endsWith("/booking-status/"),
      customPages: catalogPages,
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
  },
  // Marketing pages set `export const prerender = true` and are emitted as
  // static HTML. Only /api/* routes render on demand in the Worker.
});

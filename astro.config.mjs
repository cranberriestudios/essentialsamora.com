import { defineConfig } from "astro/config";
import cloudflare from "@astrojs/cloudflare";
import vue from "@astrojs/vue";
import sitemap from "@astrojs/sitemap";
import tailwindcss from "@tailwindcss/vite";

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
        "img-src 'self' data:",
        "font-src 'self'",
        "frame-src https://www.google.com https://web.squarecdn.com https://sandbox.web.squarecdn.com",
        "connect-src 'self' https://connect.squareup.com https://connect.squareupsandbox.com https://pci-connect.squareup.com https://pci-connect.squareupsandbox.com",
      ],
      scriptDirective: {
        resources: ["'self'", "https://web.squarecdn.com", "https://sandbox.web.squarecdn.com"],
      },
      styleDirective: {
        resources: ["'self'"],
      },
    },
  },
  integrations: [
    vue(),
    sitemap({
      filter: (page) => !page.endsWith("/404/") && !page.endsWith("/qrcodes/") && !page.endsWith("/cart/"),
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
  },
  // Marketing pages set `export const prerender = true` and are emitted as
  // static HTML. Only /api/* routes render on demand in the Worker.
});

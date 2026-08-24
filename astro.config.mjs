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
  integrations: [vue(), sitemap()],
  vite: {
    plugins: [tailwindcss()],
  },
  // Marketing pages set `export const prerender = true` and are emitted as
  // static HTML. Only /api/* routes render on demand in the Worker.
});

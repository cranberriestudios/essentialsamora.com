import type { APIRoute } from "astro";
import { getLiveCatalog } from "../lib/server/catalog";
import { readEnv } from "../lib/server/env";
export const prerender = false;
export const GET: APIRoute = async () => {
  try {
    const { env } = await import("cloudflare:workers");
    const catalog = await getLiveCatalog(readEnv(env as unknown as Record<string, unknown>));
    const paths = ["/", "/book/", "/massage/", "/shop/",
      ...catalog.services.map((s) => "/massage/" + encodeURIComponent(s.slug) + "/"),
      ...catalog.products.map((p) => "/shop/" + encodeURIComponent(p.slug) + "/")];
    const xml = '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
      paths.map((path) => "<url><loc>https://www.essentialsamora.com" + path + "</loc></url>").join("") + "</urlset>";
    return new Response(xml, { headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "no-store" } });
  } catch {
    return new Response("Catalog unavailable", { status: 503, headers: { "Cache-Control": "no-store" } });
  }
};

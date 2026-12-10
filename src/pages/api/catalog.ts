import type { APIRoute } from "astro";
import { getLiveCatalog } from "../../lib/server/catalog";
import { readEnv } from "../../lib/server/env";
export const prerender = false;
export const GET: APIRoute = async () => {
  const headers = { "Cache-Control": "no-store" };
  try {
    const { env } = await import("cloudflare:workers");
    const catalog = await getLiveCatalog(readEnv(env as unknown as Record<string, unknown>));
    return Response.json({ services: catalog.services, products: catalog.products }, { headers });
  } catch (error) {
    console.error("Public catalog unavailable", { kind: error instanceof Error ? error.name : "unknown" });
    return Response.json({ error: "Square catalog temporarily unavailable" }, { status: 503, headers });
  }
};

import type { APIRoute } from "astro";
import { storeQuoteRequestSchema } from "../../../lib/contracts/store";
import { readEnv, ConfigurationError } from "../../../lib/server/env";
import { SquareApiError } from "../../../lib/server/square";
import { ProductUnavailableError, quoteProducts } from "../../../lib/server/store";
import { catalogForRequest } from "../../../lib/server/catalog";

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  const { env: workerEnv } = await import("cloudflare:workers");
  try {
    const env = readEnv(workerEnv as unknown as Record<string, unknown>);
    const input = storeQuoteRequestSchema.parse(await request.json());
    const { content } = await catalogForRequest();
    return Response.json(await quoteProducts(env, input.items, content), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof ProductUnavailableError) {
      return Response.json({ error: { code: error.code, message: error.message } }, { status: 409, headers: { "Cache-Control": "no-store" } });
    }
    if (error instanceof ConfigurationError) {
      return Response.json({ error: { message: "Checkout is temporarily unavailable." } }, { status: 503 });
    }
    if (error instanceof SquareApiError) {
      return Response.json({ error: { message: "Square could not confirm this cart." } }, { status: 502 });
    }
    return Response.json({ error: { message: "Please check your cart." } }, { status: 400 });
  }
};

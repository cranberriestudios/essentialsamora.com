import type { APIRoute } from "astro";
import { bookingQuoteRequestSchema, type BookingQuote } from "../../../lib/contracts/booking";
import { resolveVariationId, ServiceNotConfiguredError, type ServiceKey } from "../../../data/square-map";
import { ConfigurationError, readEnv } from "../../../lib/server/env";
import { catalogForRequest } from "../../../lib/server/catalog";
import { getServiceVariation, SquareApiError } from "../../../lib/server/square";

export const prerender = false;

const FIRST_VISIT_DISCOUNT = 1500;

export const POST: APIRoute = async ({ request }) => {
  const { env: workerEnv } = await import("cloudflare:workers");
  try {
    const env = readEnv(workerEnv as unknown as Record<string, unknown>);
    const input = bookingQuoteRequestSchema.parse(await request.json());
    const { content } = await catalogForRequest();
    const slug = input.serviceKey.split(":")[0] ?? "";
    if (content.services[slug]?.bookableOnline === false) {
      return Response.json({ error: { message: "This service is not yet bookable online." } }, { status: 503 });
    }
    const variationId = resolveVariationId(input.serviceKey as ServiceKey, content);
    const variation = await getServiceVariation(env, variationId);
    const discountAmount = input.promoCode === "FIRST1"
      ? Math.min(FIRST_VISIT_DISCOUNT, variation.amount)
      : 0;
    const quote: BookingQuote = {
      total: { amount: variation.amount - discountAmount, currency: variation.currency },
      discount: discountAmount ? { amount: discountAmount, code: "FIRST1" } : null,
    };
    return Response.json(quote, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof ServiceNotConfiguredError) {
      return Response.json({ error: { message: "This service is not yet bookable online." } }, { status: 503 });
    }
    if (error instanceof ConfigurationError || error instanceof SquareApiError) {
      return Response.json({ error: { message: "Square could not confirm this service price." } }, { status: 502 });
    }
    return Response.json({ error: { message: "Please check your booking details." } }, { status: 400 });
  }
};

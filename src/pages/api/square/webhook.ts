import type { APIRoute } from "astro";
import { readEnv } from "../../../lib/server/env";
import { shouldRefreshSquareContent, verifySquareWebhook } from "../../../lib/server/webhook";

export const prerender = false;

/**
 * POST /api/square/webhook — Square event sink.
 *
 * Rules (see docs/ARCHITECTURE.md): verified signature or 401; answer fast;
 * idempotent by design; no PII in logs; no database solely for webhooks.
 */
export const POST: APIRoute = async ({ request }) => {
  const { env: workerEnv } = await import("cloudflare:workers");
  let env;
  try {
    env = readEnv(workerEnv as unknown as Record<string, unknown>);
  } catch {
    return Response.json({ error: "webhook not configured" }, { status: 503 });
  }
  if (!env.SQUARE_WEBHOOK_SIGNATURE_KEY || !env.SQUARE_WEBHOOK_URL) {
    return Response.json({ error: "webhook not configured" }, { status: 503 });
  }

  const rawBody = await request.text();
  const ok = await verifySquareWebhook({
    signatureHeader: request.headers.get("x-square-hmacsha256-signature"),
    signatureKey: env.SQUARE_WEBHOOK_SIGNATURE_KEY,
    notificationUrl: env.SQUARE_WEBHOOK_URL,
    rawBody,
  });
  if (!ok) return Response.json({ error: "invalid signature" }, { status: 401 });

  let eventType = "unknown";
  try {
    eventType = String(JSON.parse(rawBody)?.type ?? "unknown");
  } catch {
    /* malformed JSON after valid signature — acknowledge anyway */
  }

  // Catalog requests read Square directly, so catalog events no longer trigger a rebuild.
  console.log("square webhook", { eventType, catalogChanged: shouldRefreshSquareContent(eventType) });

  return Response.json({ received: true });
};

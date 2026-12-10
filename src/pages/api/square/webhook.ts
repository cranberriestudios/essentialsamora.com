import type { APIRoute } from "astro";
import { readEnv } from "../../../lib/server/env";
import { invalidateCatalog } from "../../../lib/server/catalog";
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
  const runtime = workerEnv as unknown as Env;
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

  let refreshTriggered: boolean | undefined;
  if (shouldRefreshSquareContent(eventType)) {
    try {
      await invalidateCatalog(runtime.SQUARE_CATALOG);
      refreshTriggered = true;
    } catch (error) {
      console.error("Square catalog invalidation failed", {
        kind: error instanceof Error ? error.name : "unknown",
      });
      refreshTriggered = false;
    }
  }
  console.log("square webhook", { eventType, refreshTriggered });

  return Response.json({ received: true });
};

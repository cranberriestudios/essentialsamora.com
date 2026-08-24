import type { APIRoute } from "astro";
import { env as workerEnv } from "cloudflare:workers";
import { publicConfig, readEnv } from "../../lib/server/env";

export const prerender = false;

/** GET /api/config — public, non-secret values for the Web Payments SDK. */
export const GET: APIRoute = () => {
  try {
    const env = readEnv(workerEnv as unknown as Record<string, unknown>);
    return Response.json(publicConfig(env));
  } catch {
    return Response.json(
      { error: { code: "CONFIGURATION", message: "Booking is not yet available." } },
      { status: 503 }
    );
  }
};

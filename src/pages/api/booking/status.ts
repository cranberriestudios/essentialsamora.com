import type { APIRoute } from "astro";
import { readEnv } from "../../../lib/server/env";
import { getBusinessBookingStatus, SquareApiError } from "../../../lib/server/square";
import { checkBookingAuthorization } from "../../../lib/server/square-oauth";

export const prerender = false;

export const GET: APIRoute = async () => {
  const { env: workerEnv } = await import("cloudflare:workers");
  const runtime = workerEnv as unknown as Env;
  const headers = { "Cache-Control": "no-store" };
  try {
    const env = readEnv(runtime as unknown as Record<string, unknown>);
    const status = await getBusinessBookingStatus(env);
    if (!status.bookingEnabled) {
      return Response.json({ enabled: false, renewalHealthy: false }, { status: 503, headers });
    }
    const { renewalHealthy } = await checkBookingAuthorization(env, runtime.SQUARE_BOOKING_OAUTH);
    return Response.json({ enabled: true, renewalHealthy }, { headers });
  } catch (error) {
    console.error("Booking readiness failed", {
      kind: error instanceof Error ? error.name : "Unknown",
      ...(error instanceof SquareApiError ? { status: error.status, codes: error.codes } : {}),
    });
    return Response.json({ enabled: false, renewalHealthy: false }, { status: 503, headers });
  }
};
